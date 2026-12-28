import BaseService from './BaseService.js';
import OrderRepository from '../repositories/OrderRepository.js';
import monCashService from './moncash.service.js';
import stripeService from './stripe.service.js';
import { OrderLog, Boost, Product, Offer, Referral, User, sequelize } from '../models/index.js';
import { notifyNewOrder, notifyPartialPayment } from '../utils/notificationHelper.js';
import { emailQueue, addJob } from '../config/queues.js';

export default class PaymentService extends BaseService {
    constructor() {
        const repository = new OrderRepository();
        super(repository);
    }

    /**
     * Initie un paiement MonCash
     */
    async initiateMonCashPayment(orderId, amount, userId, returnUrl = null, userRole = null) {
        // Redirection logic for regular orders
        const isBoost = String(orderId).startsWith('BOOST_');
        const isQR = String(orderId).startsWith('QR_');

        let redirectUrl;
        let paymentToken;
        if (!isBoost && !isQR) {
            const order = await this.repository.findById(orderId);
            if (!order) throw new Error('Order not found');

            // 🛡️ SÉCURITÉ : Vérifier que la commande appartient à l'utilisateur (ou admin)
            if (userId && order.user_id !== userId && userRole !== 'admin') {
                console.error(`❌ Security Violation: User ${userId} tried to initiate payment for Order ${orderId} (Owner: ${order.user_id})`);
                throw new Error('Action interdite : Cette commande ne vous appartient pas.');
            }

            const result = await monCashService.createPayment(orderId, amount, returnUrl);
            redirectUrl = result.redirectUrl;
            paymentToken = result.token;
        } else {
            const result = await monCashService.createPayment(orderId, amount, returnUrl);
            redirectUrl = result.redirectUrl;
            paymentToken = result.token;
        }

        const token = paymentToken;

        if (token) {
            if (isBoost) {
                const boostId = orderId.replace('BOOST_', '');
                await Boost.update({ payment_token: token }, { where: { id: boostId } });
            } else if (isQR) {
                const { QRPayment } = await import('../models/index.js');
                const rawRef = String(orderId);
                const strippedRef = rawRef.replace(/^QR_/, '');
                await QRPayment.update(
                    { transaction_id: token },
                    { where: { ref: rawRef } }
                );
                await QRPayment.update(
                    { transaction_id: token },
                    { where: { ref: strippedRef } }
                );
            } else {
                const order = await this.repository.findById(orderId);
                // 🔗 PROPAGATION DU TOKEN : Si la commande fait partie d'un groupe (multi-vendeurs)
                if (order && order.payment_group_id) {
                    const groupId = order.payment_group_id;
                    const { Order, OrderPayment } = await import('../models/index.js');
                    await Order.update(
                        { payment_token: token, payment_method: 'MonCash' },
                        { where: { payment_group_id: groupId, user_id: order.user_id } }
                    );
                    
                    // Create pending OrderPayment for the group
                    const groupOrders = await Order.findAll({ where: { payment_group_id: groupId, user_id: order.user_id } });
                    for(const o of groupOrders) {
                        await OrderPayment.create({
                            order_id: o.id,
                            amount: amount, // Ideally divided, but for simplicity we log the main amount request
                            status: 'pending',
                            transaction_id: token,
                            payment_method: 'MonCash'
                        });
                    }
                } else {
                    const { OrderPayment } = await import('../models/index.js');
                    await this.repository.update(orderId, {
                        payment_token: token,
                        payment_method: 'MonCash'
                    });
                    await OrderPayment.create({
                        order_id: orderId,
                        amount: amount,
                        status: 'pending',
                        transaction_id: token,
                        payment_method: 'MonCash'
                    });
                }
            }
        }

        return redirectUrl;
    }

    /**
     * Initie un paiement Stripe avec conversion de devises Gourdes -> Dollars
     */
    async initiateStripePayment(orderId, amount, userId, returnUrl = null, userRole = null) {
        const isBoost = String(orderId).startsWith('BOOST_');
        const isQR = String(orderId).startsWith('QR_');
        
        // 1. Récupérer le taux de change USD depuis les paramètres
        const { Setting, Boost } = await import('../models/index.js');
        const rateSetting = await Setting.findOne({ where: { category: 'general', key: 'usd_exchange_rate' } });
        const exchangeRate = rateSetting && rateSetting.value ? Number(rateSetting.value) : 135;

        let redirectUrl;
        let paymentToken;

        if (!isBoost && !isQR) {
            const order = await this.repository.findById(orderId);
            if (!order) throw new Error('Order not found');

            // 🛡️ SÉCURITÉ : Vérifier que la commande appartient à l'utilisateur (ou admin)
            if (userId && order.user_id !== userId && userRole !== 'admin') {
                console.error(`❌ Security Violation: User ${userId} tried to initiate Stripe payment for Order ${orderId} (Owner: ${order.user_id})`);
                throw new Error('Action interdite : Cette commande ne vous appartient pas.');
            }

            const result = await stripeService.createPayment(orderId, amount, exchangeRate, returnUrl);
            redirectUrl = result.redirectUrl;
            paymentToken = result.token;
        } else {
            const result = await stripeService.createPayment(orderId, amount, exchangeRate, returnUrl);
            redirectUrl = result.redirectUrl;
            paymentToken = result.token;
        }

        if (paymentToken) {
            if (isBoost) {
                const boostId = orderId.replace('BOOST_', '');
                await Boost.update({ payment_token: paymentToken }, { where: { id: boostId } });
            } else if (isQR) {
                // QRPayment token tracked via Stripe session metadata
            } else {
                const order = await this.repository.findById(orderId);
                if (order && order.payment_group_id) {
                    const groupId = order.payment_group_id;
                    const { Order } = await import('../models/index.js');
                    await Order.update(
                        { payment_token: paymentToken, payment_method: 'Stripe' },
                        { where: { payment_group_id: groupId, user_id: order.user_id } }
                    );
                } else {
                    await this.repository.update(orderId, {
                        payment_token: paymentToken,
                        payment_method: 'Stripe'
                    });
                }
            }
        }

        return redirectUrl;
    }

    /**
     * Traite un webhook MonCash
     */
    async processMonCashWebhook(payload) {
        console.log('🔔 MonCash Webhook Received:', payload);
        const { OrderLog } = await import('../models/index.js');
        const { orderId, transactionId } = payload;

        // 📝 JOURNALISATION D'AUDIT : Tracer la réception brute du webhook
        try {
            if (orderId && !String(orderId).startsWith('BOOST_') && !String(orderId).startsWith('QR_') && !isNaN(Number(orderId))) {
                await OrderLog.create({
                    order_id: Number(orderId),
                    action: 'webhook_received',
                    details: JSON.stringify(payload)
                });
            }
        } catch (logError) {
            console.error('⚠️ Could not log incoming webhook:', logError);
        }

        if (!orderId) {
            console.error('❌ Webhook Error: Missing orderId');
            return false;
        }

        const lookupRef = (!String(orderId).startsWith('BOOST_') && !String(orderId).startsWith('QR_') && !isNaN(Number(orderId)) && transactionId)
            ? transactionId
            : orderId;
        const paymentDetails = await monCashService.retrieveOrder(lookupRef);
        if (paymentDetails && paymentDetails.status === 'successful') {
            const paidAmount = Number(paymentDetails.amount);
            
            if (String(orderId).startsWith('BOOST_')) {
                const boostId = orderId.replace('BOOST_', '');
                const boost = await Boost.findByPk(boostId);
                
                // Vérification du montant pour les boosts
                if (boost && Math.abs(Number(boost.amount) - paidAmount) > 0.01) {
                    console.error(`❌ Webhook Amount Mismatch [Boost ${boostId}]: Expected ${boost.amount}, got ${paidAmount}`);
                    return false;
                }
                
                await this.finalizeBoostPayment(boostId, transactionId || paymentDetails.transaction_id || 'moncash_trans');
            } else if (String(orderId).startsWith('QR_')) {
                const { QRPayment, Wallet, Store, sequelize } = await import('../models/index.js');
                const rawOrderId = String(orderId);
                let ref = rawOrderId.replace(/^QR_/, '');
                let finalizedStoreUserId = null;
                let finalizedQrData = null;

                await sequelize.transaction(async (t) => {
                    let qrPayment = await QRPayment.findOne({ where: { ref: rawOrderId }, transaction: t, lock: t.LOCK.UPDATE })
                        || await QRPayment.findOne({ where: { ref }, transaction: t, lock: t.LOCK.UPDATE });

                    if (!qrPayment) {
                        const lastIdx = ref.lastIndexOf('_');
                        if (lastIdx !== -1) {
                            ref = ref.substring(0, lastIdx);
                            qrPayment = await QRPayment.findOne({ where: { ref }, transaction: t, lock: t.LOCK.UPDATE });
                        }
                    }
                    if (!qrPayment) {
                        throw new Error(`QRPayment ${ref} not found`);
                    }
                    if (qrPayment.status === 'paid') {
                        return;
                    }
                    if (Math.abs(Number(qrPayment.amount) - paidAmount) > 0.01) {
                        throw new Error(`Webhook Amount Mismatch [QR ${ref}]: Expected ${qrPayment.amount}, got ${paidAmount}`);
                    }

                    await qrPayment.update({
                        status: 'paid',
                        transaction_id: transactionId || paymentDetails.transaction_id || 'moncash_qr_trans'
                    }, { transaction: t });

                    const store = await Store.findByPk(qrPayment.store_id, { transaction: t });
                    if (store) {
                        const [wallet] = await Wallet.findOrCreate({
                            where: { storeId: qrPayment.store_id },
                            defaults: { available_balance: 0, pending_balance: 0, total_earned: 0 },
                            transaction: t,
                            lock: t.LOCK.UPDATE
                        });

                        const qrAmt = Number(qrPayment.amount);
                        await wallet.increment({
                            available_balance: qrAmt,
                            total_earned: qrAmt
                        }, { transaction: t });

                        finalizedStoreUserId = store.userId;
                        finalizedQrData = {
                            ref: qrPayment.ref,
                            amount: qrPayment.amount,
                            status: 'paid',
                            created_at: qrPayment.updated_at
                        };
                    }
                });

                if (finalizedStoreUserId && finalizedQrData) {
                    const sseManager = (await import('../utils/sseManager.js')).default;
                    sseManager.sendToUser(finalizedStoreUserId, 'qr_payment_received', finalizedQrData);
                }
            } else {
                const targetOrder = await this.repository.findById(orderId);
                if (!targetOrder) {
                    console.error(`❌ Webhook Error: Order ${orderId} not found`);
                    return false;
                }

                // 📦 GESTION DES PAIEMENTS GROUPÉS (Multi-vendeurs)
                const { Order, sequelize, OrderPayment, OrderLog } = await import('../models/index.js');
                const orderGroup = await Order.findAll({
                    where: targetOrder.payment_group_id
                        ? { payment_group_id: targetOrder.payment_group_id, user_id: targetOrder.user_id }
                        : { id: targetOrder.id },
                    include: ['items', 'user']
                });

                const txRef = transactionId || paymentDetails.transaction_id || targetOrder.payment_token || `moncash_${orderId}`;

                try {
                    await sequelize.transaction(async (t) => {
                        // Lock order rows first (deterministic id ASC order) to prevent double-credit races
                        const sortedIds = orderGroup.map(o => o.id).sort((a, b) => a - b);
                        const lockedOrders = [];
                        for (const oid of sortedIds) {
                            const lockedO = await Order.findByPk(oid, {
                                transaction: t,
                                lock: t.LOCK.UPDATE
                            });
                            if (lockedO) lockedOrders.push(lockedO);
                        }

                        // 🛡️ Idempotency check AFTER acquiring row locks
                        const alreadyApplied = await OrderPayment.findOne({
                            where: {
                                order_id: targetOrder.id,
                                transaction_id: txRef,
                                status: 'paid'
                            },
                            transaction: t
                        });
                        if (alreadyApplied) {
                            console.log(`ℹ️ Idempotent skip: Transaction ${txRef} already applied to Order #${targetOrder.id}`);
                            return;
                        }

                        let remainingPayment = paidAmount;

                        for (const lockedO of lockedOrders) {
                            if (!lockedO || lockedO.status === 'confirmed') continue;

                            const currentTotalPaid = Number(lockedO.total_paid || 0);
                            const orderTotal = Number(lockedO.total_amount);
                            const orderRemainingDue = orderTotal - currentTotalPaid;

                            if (orderRemainingDue <= 0) continue;

                            const amountToApplyToThisOrder = Math.min(orderRemainingDue, remainingPayment);

                            if (amountToApplyToThisOrder > 0) {
                                lockedO.total_paid = currentTotalPaid + amountToApplyToThisOrder;
                                remainingPayment -= amountToApplyToThisOrder;

                                const pendingPayment = await OrderPayment.findOne({
                                    where: { order_id: lockedO.id, status: 'pending' },
                                    transaction: t
                                });

                                if (pendingPayment) {
                                    await pendingPayment.update({ status: 'paid', amount: amountToApplyToThisOrder, transaction_id: txRef }, { transaction: t });
                                } else {
                                    await OrderPayment.create({
                                        order_id: lockedO.id,
                                        amount: amountToApplyToThisOrder,
                                        status: 'paid',
                                        transaction_id: txRef,
                                        payment_method: 'MonCash'
                                    }, { transaction: t });
                                }

                                if (lockedO.total_paid >= orderTotal - 0.01) {
                                    await lockedO.save({ transaction: t });
                                    await this.finalizePayment(lockedO, txRef, 'MonCash', t);
                                } else {
                                    lockedO.status = 'partially_paid';
                                    await lockedO.save({ transaction: t });

                                    await OrderLog.create({
                                        order_id: lockedO.id,
                                        action: 'payment_partial',
                                        details: `Paiement partiel reçu. Montant: ${amountToApplyToThisOrder} HTG. Total payé: ${lockedO.total_paid}/${orderTotal} HTG.`
                                    }, { transaction: t });

                                    notifyPartialPayment(lockedO, amountToApplyToThisOrder, orderTotal - lockedO.total_paid).catch(e => console.error(e));
                                }
                            }
                        }
                    });
                    console.log(`✅ Payment successfully processed. Total applied: ${paidAmount} HTG`);
                } catch (groupError) {
                    console.error('❌ Error during Atomic Group Finalization:', groupError);
                    throw groupError;
                }
            }
            return true;
        }

        console.warn(`⚠️ Payment for Order ${orderId} not verified or failed`);
        return false;
    }

    // Removed duplicate verifyPaymentByTransactionId — consolidated below

    /**
     * Finalise le paiement d'une commande
     */
    async finalizePayment(order, transactionId, methodOrT = 'MonCash', externalT = null) {
        let method = 'MonCash';
        let transaction = null;

        if (methodOrT && typeof methodOrT === 'object') {
            transaction = methodOrT;
        } else if (typeof methodOrT === 'string') {
            method = methodOrT;
            transaction = externalT;
        }

        const logic = async (t) => {
            // 🔒 VERROUILLAGE ATOMIQUE : Recharger la commande avec un verrou de ligne
            const { Order, OrderItem, Product, Offer, Referral, Wallet, OrderLog, Store } = await import('../models/index.js');
            const lockedOrder = await Order.findByPk(order.id, { 
                transaction: t,
                lock: t.LOCK.UPDATE 
            });

            const PAYABLE_STATUSES = ['pending', 'payment_pending', 'partially_paid'];
            if (!lockedOrder || !PAYABLE_STATUSES.includes(lockedOrder.status)) return;

            const previousStatus = lockedOrder.status;

            // 1. Mettre à jour le statut de la commande
            await lockedOrder.update({
                status: 'confirmed',
                confirmed_at: new Date(),
                transaction_id: transactionId,
                payment_method: method
            }, { transaction: t });

            // 2. Décomptage du stock (chargement explicite des items dans la transaction)
            const orderItems = await OrderItem.findAll({
                where: { order_id: lockedOrder.id },
                transaction: t
            });
            for (const item of orderItems) {
                await Product.decrement('stock', { where: { id: item.product_id }, by: item.quantity, transaction: t });
                await Product.increment('sales_count', { where: { id: item.product_id }, by: item.quantity, transaction: t });

                if (item.offer_id) {
                    await Offer.decrement('stock', { where: { id: item.offer_id }, by: item.quantity, transaction: t });
                    await Offer.increment('sales_count', { where: { id: item.offer_id }, by: item.quantity, transaction: t });
                }
            }

            // 2.5 LOGIQUE FINANCIÈRE : Créditer les fonds en attente via snapshot
            const netAmount = Number(lockedOrder.seller_net_amount || 0);
            const storeId = lockedOrder.store_id;

            if (storeId) {
                const [wallet] = await Wallet.findOrCreate({ 
                    where: { storeId },
                    defaults: { available_balance: 0, pending_balance: 0 },
                    transaction: t
                });

                await wallet.increment('pending_balance', { by: netAmount, transaction: t });
            }

            // 3. Gestion des commissions de parrainage
            await Referral.update({ status: 'confirmed' }, { where: { order_id: order.id }, transaction: t });

            // 4. Log de l'action
            await OrderLog.create({
                order_id: order.id,
                action: 'payment_confirmed',
                old_status: previousStatus,
                new_status: 'confirmed',
                details: `Paiement confirmé via ${method}. TransID: ${transactionId}. Stock décompté.`
            }, { transaction: t });
        };

        await this.wrapFinalization(transaction, logic);

        // 5. Notifications et Emails (Post-transaction)
        setImmediate(async () => {
            try {
                const detailedOrder = await this.repository.findDetailed(order.id);
                await notifyNewOrder(detailedOrder);

                if (detailedOrder.user && detailedOrder.user.email) {
                    await addJob(emailQueue, 'order-confirmation', {
                        to: detailedOrder.user.email,
                        subject: `Confirmation de commande #${detailedOrder.id}`,
                        data: { orderId: detailedOrder.id, total: detailedOrder.total_amount, customerName: detailedOrder.user.name }
                    });
                }
            } catch (notifyError) {
                console.error('❌ Error during post-payment notifications:', notifyError);
            }
        });
    }

    /**
     * Vérifie manuellement un paiement (Polling)
     */
    async verifyPaymentStatic(orderId, reqUser = null) {
        const isBoost = String(orderId).startsWith('BOOST_');
        const isQR = String(orderId).startsWith('QR_');
        let orderOrBoost;

        if (isBoost) {
            const boostId = String(orderId).replace(/^BOOST_/, '');
            orderOrBoost = await Boost.findByPk(boostId, { include: ['store'] });
        } else if (isQR) {
            const { QRPayment } = await import('../models/index.js');
            const rawRef = String(orderId);
            const strippedRef = rawRef.replace(/^QR_/, '');
            orderOrBoost = await QRPayment.findOne({ where: { ref: rawRef } })
                || await QRPayment.findOne({ where: { ref: strippedRef } });
        } else {
            orderOrBoost = await this.repository.findDetailed(orderId);
        }

        if (!orderOrBoost) return null;

        if (reqUser && !isBoost && !isQR && orderOrBoost.user_id !== reqUser.id && reqUser.role !== 'admin') {
            throw new Error('Action interdite : Cette commande ne vous appartient pas.');
        }

        if (reqUser && isBoost && orderOrBoost.store && orderOrBoost.store.userId !== reqUser.id && reqUser.role !== 'admin') {
            throw new Error('Action interdite : Ce boost ne vous appartient pas.');
        }

        if (!['pending', 'payment_pending', 'partially_paid'].includes(orderOrBoost.status)) {
            return ['confirmed', 'active', 'paid'].includes(orderOrBoost.status);
        }

        const lookupToken = orderOrBoost.payment_token || orderOrBoost.transaction_id || orderId;
        const paymentDetails = await monCashService.retrieveOrder(lookupToken);
        if (paymentDetails && paymentDetails.status === 'successful') {
            const paidAmount = Number(paymentDetails.amount);

            if (isBoost) {
                if (Math.abs(Number(orderOrBoost.amount) - paidAmount) > 0.01) {
                    console.error(`❌ Verification Amount Mismatch [Boost ${orderOrBoost.id}]: Expected ${orderOrBoost.amount}, got ${paidAmount}`);
                    return false;
                }
                await this.finalizeBoostPayment(orderOrBoost.id, paymentDetails.transaction_id || 'moncash_verify');
            } else if (isQR) {
                await this.processMonCashWebhook({
                    orderId,
                    transactionId: paymentDetails.transaction_id || lookupToken,
                    amount: paidAmount,
                    status: paymentDetails.status
                });
            } else {
                const { Order, sequelize, OrderPayment, OrderLog } = await import('../models/index.js');
                let ordersToFinalize = [orderOrBoost];

                if (orderOrBoost.payment_group_id) {
                    ordersToFinalize = await Order.findAll({
                        where: { payment_group_id: orderOrBoost.payment_group_id, user_id: orderOrBoost.user_id }
                    });
                }

                const txRef = paymentDetails.transaction_id || lookupToken;

                try {
                    await sequelize.transaction(async (t) => {
                        const sortedIds = ordersToFinalize.map(o => o.id).sort((a, b) => a - b);
                        const lockedOrders = [];
                        for (const oid of sortedIds) {
                            const lockedO = await Order.findByPk(oid, {
                                transaction: t,
                                lock: t.LOCK.UPDATE
                            });
                            if (lockedO) lockedOrders.push(lockedO);
                        }

                        const alreadyApplied = await OrderPayment.findOne({
                            where: { order_id: orderOrBoost.id, transaction_id: txRef, status: 'paid' },
                            transaction: t
                        });
                        if (alreadyApplied) return;

                        let remainingPayment = paidAmount;

                        for (const lockedO of lockedOrders) {
                            if (!lockedO || lockedO.status === 'confirmed') continue;

                            const currentTotalPaid = Number(lockedO.total_paid || 0);
                            const orderTotal = Number(lockedO.total_amount);
                            const orderRemainingDue = orderTotal - currentTotalPaid;

                            if (orderRemainingDue <= 0) continue;

                            const amountToApplyToThisOrder = Math.min(orderRemainingDue, remainingPayment);

                            if (amountToApplyToThisOrder > 0) {
                                lockedO.total_paid = currentTotalPaid + amountToApplyToThisOrder;
                                remainingPayment -= amountToApplyToThisOrder;

                                const pendingPayment = await OrderPayment.findOne({
                                    where: { order_id: lockedO.id, status: 'pending' },
                                    transaction: t
                                });

                                if (pendingPayment) {
                                    await pendingPayment.update({ status: 'paid', amount: amountToApplyToThisOrder, transaction_id: txRef }, { transaction: t });
                                } else {
                                    await OrderPayment.create({
                                        order_id: lockedO.id,
                                        amount: amountToApplyToThisOrder,
                                        status: 'paid',
                                        transaction_id: txRef,
                                        payment_method: 'MonCash'
                                    }, { transaction: t });
                                }

                                if (lockedO.total_paid >= orderTotal - 0.01) {
                                    await lockedO.save({ transaction: t });
                                    await this.finalizePayment(lockedO, txRef, 'MonCash', t);
                                } else {
                                    lockedO.status = 'partially_paid';
                                    await lockedO.save({ transaction: t });

                                    await OrderLog.create({
                                        order_id: lockedO.id,
                                        action: 'payment_partial',
                                        details: `Vérification statique: Paiement partiel reçu. Montant: ${amountToApplyToThisOrder} HTG. Total: ${lockedO.total_paid}/${orderTotal} HTG.`
                                    }, { transaction: t });

                                    notifyPartialPayment(lockedO, amountToApplyToThisOrder, orderTotal - lockedO.total_paid).catch(e => console.error(e));
                                }
                            }
                        }
                    });
                } catch (groupError) {
                    console.error('❌ Error during static verification partial payment:', groupError);
                    return false;
                }
            }
            return true;
        }
        return false;
    }

    /**
     * Vérifie le paiement via le token (transaction ID Starbee ou session Stripe)
     */
    async verifyPaymentByTransactionId(transactionId, reqUser = null) {
        // Stripe Verification Support
        if (String(transactionId).startsWith('cs_')) {
            const sessionDetails = await stripeService.retrieveSession(transactionId);
            if (!sessionDetails || sessionDetails.status !== 'successful') {
                return { success: false };
            }

            const orderId = sessionDetails.orderId;
            if (!orderId) return { success: false };

            const exchangeRate = Number(sessionDetails.exchangeRate) || 135;
            const paidCents = Math.round(Number(sessionDetails.amount_total || 0) * 100);

            // Support Stripe Boost callbacks
            if (String(orderId).startsWith('BOOST_')) {
                const boostId = String(orderId).replace(/^BOOST_/, '');
                const boost = await Boost.findByPk(boostId, { include: ['store'] });
                if (!boost) return { success: false };
                if (reqUser && boost.store && boost.store.userId !== reqUser.id && reqUser.role !== 'admin') {
                    throw new Error('Action interdite : Ce boost ne vous appartient pas.');
                }
                const expectedCents = Math.max(50, Math.round((Number(boost.amount) / exchangeRate) * 100));
                if (Math.abs(paidCents - expectedCents) > 5) {
                    console.error(`❌ Stripe Boost callback amount mismatch: expected ${expectedCents}c, got ${paidCents}c`);
                    return { success: false };
                }
                await this.finalizeBoostPayment(boost.id, sessionDetails.payment_intent || transactionId);
                return { success: true, orderId };
            }

            // Support Stripe QR Payment callbacks
            if (String(orderId).startsWith('QR_')) {
                const { QRPayment, Wallet, Store, sequelize } = await import('../models/index.js');
                const rawRef = String(orderId);
                const strippedRef = rawRef.replace(/^QR_/, '');
                let finalizedStoreUserId = null;
                let finalizedQrData = null;

                await sequelize.transaction(async (t) => {
                    const qrPayment = await QRPayment.findOne({ where: { ref: rawRef }, transaction: t, lock: t.LOCK.UPDATE })
                        || await QRPayment.findOne({ where: { ref: strippedRef }, transaction: t, lock: t.LOCK.UPDATE });
                    if (!qrPayment) throw new Error('QRPayment not found');
                    if (qrPayment.status === 'paid') return;

                    const expectedCents = Math.max(50, Math.round((Number(qrPayment.amount) / exchangeRate) * 100));
                    if (Math.abs(paidCents - expectedCents) > 5) {
                        throw new Error(`Stripe QR callback amount mismatch: expected ${expectedCents}c, got ${paidCents}c`);
                    }

                    await qrPayment.update({
                        status: 'paid',
                        transaction_id: sessionDetails.payment_intent || transactionId
                    }, { transaction: t });

                    const store = await Store.findByPk(qrPayment.store_id, { transaction: t });
                    if (store) {
                        const [wallet] = await Wallet.findOrCreate({
                            where: { storeId: qrPayment.store_id },
                            defaults: { available_balance: 0, pending_balance: 0, total_earned: 0 },
                            transaction: t,
                            lock: t.LOCK.UPDATE
                        });
                        const qrAmt = Number(qrPayment.amount);
                        await wallet.increment({
                            available_balance: qrAmt,
                            total_earned: qrAmt
                        }, { transaction: t });

                        finalizedStoreUserId = store.userId;
                        finalizedQrData = {
                            ref: qrPayment.ref,
                            amount: qrPayment.amount,
                            status: 'paid',
                            created_at: qrPayment.updated_at
                        };
                    }
                });

                if (finalizedStoreUserId && finalizedQrData) {
                    const sseManager = (await import('../utils/sseManager.js')).default;
                    sseManager.sendToUser(finalizedStoreUserId, 'qr_payment_received', finalizedQrData);
                }
                return { success: true, orderId };
            }

            const { Order, sequelize } = await import('../models/index.js');
            const targetOrder = await Order.findByPk(orderId);
            if (!targetOrder) return { success: false };

            if (reqUser && targetOrder.user_id !== reqUser.id && reqUser.role !== 'admin') {
                throw new Error('Action interdite : Cette commande ne vous appartient pas.');
            }

            const orderGroup = await Order.findAll({
                where: targetOrder.payment_group_id
                    ? { payment_group_id: targetOrder.payment_group_id, user_id: targetOrder.user_id }
                    : { id: targetOrder.id }
            });

            const expectedDueHTG = orderGroup.reduce(
                (sum, o) => sum + Math.max(0, Number(o.total_amount || 0) - Number(o.total_paid || 0)),
                0
            );
            const expectedCents = Math.max(50, Math.round((expectedDueHTG / exchangeRate) * 100));

            if (expectedDueHTG > 0 && Math.abs(paidCents - expectedCents) > 5) {
                console.error(`❌ Stripe callback amount mismatch: expected ${expectedCents}c, got ${paidCents}c`);
                return { success: false };
            }

            await sequelize.transaction(async (t) => {
                const PAYABLE_STATUSES = ['pending', 'payment_pending', 'partially_paid'];
                for (const o of orderGroup) {
                    const lockedO = await Order.findByPk(o.id, { transaction: t, lock: t.LOCK.UPDATE });
                    if (!lockedO || !PAYABLE_STATUSES.includes(lockedO.status)) continue;
                    await lockedO.update({ total_paid: Number(lockedO.total_amount) }, { transaction: t });
                    await this.finalizePayment(lockedO, sessionDetails.payment_intent || transactionId, 'Stripe', t);
                }
            });
            return { success: true, orderId };
        }

        const { Order, QRPayment, OrderPayment, OrderLog } = await import('../models/index.js');
        const order = await Order.findOne({ where: { payment_token: transactionId } });
        
        let orderOrBoost = null;
        let isBoost = false;
        let isQR = false;

        if (order) {
            if (reqUser && order.user_id !== reqUser.id && reqUser.role !== 'admin') {
                throw new Error('Action interdite : Cette commande ne vous appartient pas.');
            }
            orderOrBoost = await this.repository.findDetailed(order.id);
        } else {
            orderOrBoost = await Boost.findOne({ where: { payment_token: transactionId }, include: ['store'] });
            if (orderOrBoost) {
                isBoost = true;
                if (reqUser && orderOrBoost.store && orderOrBoost.store.userId !== reqUser.id && reqUser.role !== 'admin') {
                    throw new Error('Action interdite : Ce boost ne vous appartient pas.');
                }
            } else {
                orderOrBoost = await QRPayment.findOne({ where: { transaction_id: transactionId } });
                isQR = !!orderOrBoost;
            }
        }

        if (!orderOrBoost) {
            console.error(`❌ Verification Error: No order found for transaction ${transactionId}`);
            return { success: false };
        }

        if (['confirmed', 'active', 'paid'].includes(orderOrBoost.status)) {
            return { success: true, orderId: isQR ? `QR_${orderOrBoost.ref}` : orderOrBoost.id }; // Already finalized
        }

        const paymentDetails = await monCashService.retrieveOrder(transactionId);
        if (paymentDetails && paymentDetails.status === 'successful') {
            const paidAmount = Number(paymentDetails.amount);

            if (isBoost) {
                if (Math.abs(Number(orderOrBoost.amount) - paidAmount) > 0.01) {
                    console.error(`❌ Verification Amount Mismatch [Boost ${orderOrBoost.id}]: Expected ${orderOrBoost.amount}, got ${paidAmount}`);
                    return { success: false };
                }
                await this.finalizeBoostPayment(orderOrBoost.id, paymentDetails.transaction_id || transactionId);
            } else if (isQR) {
                const qrRef = String(orderOrBoost.ref).startsWith('QR_') ? orderOrBoost.ref : `QR_${orderOrBoost.ref}`;
                await this.processMonCashWebhook({
                    orderId: qrRef,
                    transactionId: paymentDetails.transaction_id || transactionId,
                    amount: paidAmount,
                    status: paymentDetails.status
                });
                return { success: true, orderId: qrRef };
            } else {
                let ordersToFinalize = [orderOrBoost];

                if (orderOrBoost.payment_group_id) {
                    ordersToFinalize = await Order.findAll({
                        where: { payment_group_id: orderOrBoost.payment_group_id, user_id: orderOrBoost.user_id }
                    });
                }

                const txRef = paymentDetails.transaction_id || transactionId;

                await sequelize.transaction(async (t) => {
                    const sortedIds = ordersToFinalize.map(o => o.id).sort((a, b) => a - b);
                    const lockedOrders = [];
                    for (const oid of sortedIds) {
                        const lockedO = await Order.findByPk(oid, {
                            transaction: t,
                            lock: t.LOCK.UPDATE
                        });
                        if (lockedO) lockedOrders.push(lockedO);
                    }

                    const alreadyApplied = await OrderPayment.findOne({
                        where: { order_id: orderOrBoost.id, transaction_id: txRef, status: 'paid' },
                        transaction: t
                    });
                    if (alreadyApplied) return;

                    let remainingPayment = paidAmount;

                    for (const lockedO of lockedOrders) {
                        if (!lockedO || lockedO.status === 'confirmed') continue;

                        const currentTotalPaid = Number(lockedO.total_paid || 0);
                        const orderTotal = Number(lockedO.total_amount);
                        const orderRemainingDue = orderTotal - currentTotalPaid;
                        if (orderRemainingDue <= 0) continue;

                        const amountToApply = Math.min(orderRemainingDue, remainingPayment);
                        if (amountToApply > 0) {
                            lockedO.total_paid = currentTotalPaid + amountToApply;
                            remainingPayment -= amountToApply;

                            const pendingPayment = await OrderPayment.findOne({
                                where: { order_id: lockedO.id, status: 'pending' },
                                transaction: t
                            });
                            if (pendingPayment) {
                                await pendingPayment.update({ status: 'paid', amount: amountToApply, transaction_id: txRef }, { transaction: t });
                            } else {
                                await OrderPayment.create({
                                    order_id: lockedO.id,
                                    amount: amountToApply,
                                    status: 'paid',
                                    transaction_id: txRef,
                                    payment_method: 'MonCash'
                                }, { transaction: t });
                            }

                            if (lockedO.total_paid >= orderTotal - 0.01) {
                                await lockedO.save({ transaction: t });
                                await this.finalizePayment(lockedO, txRef, 'MonCash', t);
                            } else {
                                lockedO.status = 'partially_paid';
                                await lockedO.save({ transaction: t });
                                await OrderLog.create({
                                    order_id: lockedO.id,
                                    action: 'payment_partial',
                                    details: `Paiement partiel reçu (callback). Montant: ${amountToApply} HTG. Total payé: ${lockedO.total_paid}/${orderTotal} HTG.`
                                }, { transaction: t });
                                notifyPartialPayment(lockedO, amountToApply, orderTotal - lockedO.total_paid).catch(e => console.error(e));
                            }
                        }
                    }
                });
            }
            return { success: true, orderId: orderOrBoost.id };
        }
        
        return { success: false };
    }

    /**
     * Finalise le paiement d'un Boost
     */
    async finalizeBoostPayment(boostId, transactionId) {
        await sequelize.transaction(async (t) => {
            // 🔒 VERROUILLAGE ATOMIQUE : Recharger le boost avec verrou
            const lockedBoost = await Boost.findByPk(boostId, { 
                transaction: t,
                lock: t.LOCK.UPDATE 
            });

            if (!lockedBoost || lockedBoost.status !== 'pending') return;

            const now = new Date();
            const endsAt = new Date(now.getTime() + lockedBoost.duration_days * 24 * 60 * 60 * 1000);

            await lockedBoost.update({
                status: 'active',
                transaction_id: transactionId,
                startsAt: now,
                endsAt: endsAt,
                updated_at: now
            }, { transaction: t });

            // Activer le flag sur le produit pour un accès rapide
            await Product.update(
                { is_sponsored: true },
                { where: { id: lockedBoost.productId }, transaction: t }
            );
        });

        console.log(`🚀 Boost ${boostId} partially activated and Product marked.`);
    }

    /**
     * Moteur de RÉCONCILIATION : Rattrapage proactif des paiements manqués (Phase 12)
     * Utile si le Webhook ET le Polling échouent simultanément.
     */
    async reconcilePendingPayments() {
        const { Order } = await import('../models/index.js');
        const { Op } = (await import('sequelize')).default;
        
        // On vérifie les commandes de plus de 30 minutes mais de moins de 24h
        const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
        const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

        const pendingOrders = await Order.findAll({
            where: {
                status: { [Op.in]: ['payment_pending', 'partially_paid'] },
                created_at: { [Op.between]: [yesterday, thirtyMinutesAgo] }
            }
        });

        console.log(`🔍 Reconciliation: Scanning ${pendingOrders.length} pending orders...`);
        let recovered = 0;

        for (const order of pendingOrders) {
            try {
                if (!order.payment_token) continue;
                // Interroger MonCash pour connaître le statut réel
                const paymentDetails = await monCashService.retrieveOrder(order.payment_token);
                
                if (paymentDetails && paymentDetails.status === 'successful') {
                    console.log(`🎯 Reconciliation SUCCESS for Order #${order.id}. Finalizing...`);
                    await this.processMonCashWebhook({
                        orderId: order.id,
                        transactionId: order.payment_token,
                        amount: paymentDetails.amount,
                        status: paymentDetails.status
                    });
                    recovered++;
                }
            } catch (err) {
                console.error(`❌ Reconciliation failed for Order #${order.id}:`, err.message);
            }
        }

        return { scanned: pendingOrders.length, recovered };
    }

    // Aide pour gérer la fin du bloc finalizePayment
    async wrapFinalization(externalT, logic) {
        if (externalT) {
            await logic(externalT);
        } else {
            const { sequelize } = await import('../models/index.js');
            await sequelize.transaction(async (t) => {
                await logic(t);
            });
        }
    }
}
