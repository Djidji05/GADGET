import PaymentService from '../services/PaymentService.js';
import crypto from 'crypto';

const getFrontendBaseUrl = () => (process.env.FRONTEND_URL || 'https://panyem.com').replace(/\/+$/, '');

const sanitizeReturnUrl = (rawUrl, defaultPath = '/payment/success') => {
    const fallback = `${getFrontendBaseUrl()}${defaultPath}`;
    if (!rawUrl || typeof rawUrl !== 'string') return fallback;
    try {
        const parsed = new URL(rawUrl);
        const allowedHosts = new Set([new URL(getFrontendBaseUrl()).origin]);
        if (process.env.ALLOWED_ORIGINS) {
            process.env.ALLOWED_ORIGINS.split(',').forEach((o) => {
                try { allowedHosts.add(new URL(o.trim()).origin); } catch {}
            });
        }
        if (process.env.NODE_ENV !== 'production') {
            ['http://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:5173'].forEach((o) => allowedHosts.add(o));
        }
        return allowedHosts.has(parsed.origin) ? parsed.toString() : fallback;
    } catch {
        return fallback;
    }
};

class PaymentController {
    constructor() {
        this.paymentService = new PaymentService();
    }

    initMonCash = async (req, res) => {
        try {
            const { orderId, amount, returnUrl } = req.body;
            if (!orderId) {
                return res.status(400).json({ error: 'OrderId is required' });
            }

            const userId = req.user?.id;
            if (!userId) {
                return res.status(401).json({ error: 'Authentification requise' });
            }

            const safeReturnUrl = sanitizeReturnUrl(returnUrl);
            const isBoost = String(orderId).startsWith('BOOST_');
            const isQR = String(orderId).startsWith('QR_');

            let finalAmount = 0;

            if (isBoost) {
                const { Boost, Store } = await import('../models/index.js');
                const boostId = String(orderId).replace(/^BOOST_/, '');
                const boost = await Boost.findByPk(boostId, {
                    include: [{ model: Store, as: 'store' }]
                });
                if (!boost) return res.status(404).json({ error: 'Boost introuvable' });
                if (boost.store && boost.store.userId !== userId && req.user.role !== 'admin') {
                    return res.status(403).json({ error: 'Action interdite' });
                }
                finalAmount = Number(boost.amount);
            } else if (isQR) {
                const { QRPayment } = await import('../models/index.js');
                const rawRef = String(orderId);
                const strippedRef = rawRef.replace(/^QR_/, '');
                const qrPayment = await QRPayment.findOne({ where: { ref: rawRef } })
                    || await QRPayment.findOne({ where: { ref: strippedRef } });
                if (!qrPayment) return res.status(404).json({ error: 'Paiement QR introuvable' });
                if (qrPayment.status !== 'pending') {
                    return res.status(400).json({ error: 'Ce paiement QR a déjà été traité' });
                }
                finalAmount = Number(qrPayment.amount);
            } else {
                const { Order, sequelize } = await import('../models/index.js');
                const targetOrder = await Order.findByPk(orderId);
                if (!targetOrder) {
                    return res.status(404).json({ error: 'Commande introuvable' });
                }

                if (targetOrder.user_id !== userId && req.user.role !== 'admin') {
                    return res.status(403).json({ error: 'Action interdite : Cette commande ne vous appartient pas.' });
                }

                if (!['pending', 'payment_pending', 'partially_paid'].includes(targetOrder.status)) {
                    return res.status(400).json({ error: `Cette commande (statut: ${targetOrder.status}) ne peut plus être payée.` });
                }

                const orderGroup = await Order.findAll({
                    where: targetOrder.payment_group_id
                        ? { payment_group_id: targetOrder.payment_group_id, user_id: targetOrder.user_id }
                        : { id: targetOrder.id },
                    include: ['items']
                });

                const groupTotal = orderGroup.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
                const groupPaid = orderGroup.reduce((sum, o) => sum + Number(o.total_paid || 0), 0);
                const remaining = Math.max(0, groupTotal - groupPaid);

                // Commande gratuite uniquement si le montant DB dû est <= 0
                if (groupTotal <= 0) {
                    await sequelize.transaction(async (t) => {
                        for (const o of orderGroup) {
                            await this.paymentService.finalizePayment(o, 'FREE_ORDER', 'Free', t);
                        }
                    });
                    return res.json({ redirectUrl: null, amountProcessed: 0 });
                }

                if (remaining <= 0.01) {
                    return res.status(400).json({ error: 'Cette commande est déjà intégralement payée.' });
                }

                const requested = Number(amount);
                if (Number.isFinite(requested) && requested > 0) {
                    finalAmount = Math.min(requested, remaining);
                } else {
                    finalAmount = remaining;
                }

                if (groupTotal > 100000 && targetOrder.status === 'pending') {
                    await targetOrder.update({ status: 'partially_paid' });
                }
            }

            if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
                return res.status(400).json({ error: 'Montant de paiement invalide' });
            }

            // Plafond strict MonCash (100 000 HTG par transaction)
            if (finalAmount > 100000) {
                finalAmount = 100000;
            }

            const redirectUrl = await this.paymentService.initiateMonCashPayment(orderId, finalAmount, userId, safeReturnUrl, req.user.role);
            res.json({ redirectUrl, amountProcessed: finalAmount });
        } catch (error) {
            console.error('❌ Controller Error [initMonCash]:', error);
            res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erreur lors de l\'initialisation du paiement MonCash' : error.message });
        }
    };

    initStripe = async (req, res) => {
        try {
            const { orderId, returnUrl } = req.body;
            if (!orderId) {
                return res.status(400).json({ error: 'OrderId is required' });
            }

            const userId = req.user?.id;
            if (!userId) {
                return res.status(401).json({ error: 'Authentification requise' });
            }

            const safeReturnUrl = sanitizeReturnUrl(returnUrl, '/payment/success?session_id={CHECKOUT_SESSION_ID}');
            const isBoost = String(orderId).startsWith('BOOST_');
            const isQR = String(orderId).startsWith('QR_');

            let authoritativeAmount = 0;

            if (isBoost) {
                const { Boost, Store } = await import('../models/index.js');
                const boostId = String(orderId).replace(/^BOOST_/, '');
                const boost = await Boost.findByPk(boostId, {
                    include: [{ model: Store, as: 'store' }]
                });
                if (!boost) return res.status(404).json({ error: 'Boost introuvable' });
                if (boost.store && boost.store.userId !== userId && req.user.role !== 'admin') {
                    return res.status(403).json({ error: 'Action interdite' });
                }
                authoritativeAmount = Number(boost.amount);
            } else if (isQR) {
                const { QRPayment } = await import('../models/index.js');
                const rawRef = String(orderId);
                const strippedRef = rawRef.replace(/^QR_/, '');
                const qrPayment = await QRPayment.findOne({ where: { ref: rawRef } })
                    || await QRPayment.findOne({ where: { ref: strippedRef } });
                if (!qrPayment) return res.status(404).json({ error: 'Paiement QR introuvable' });
                if (qrPayment.status !== 'pending') {
                    return res.status(400).json({ error: 'Ce paiement QR a déjà été traité' });
                }
                authoritativeAmount = Number(qrPayment.amount);
            } else {
                const { Order } = await import('../models/index.js');
                const targetOrder = await Order.findByPk(orderId);
                if (!targetOrder) {
                    return res.status(404).json({ error: 'Commande introuvable' });
                }

                if (targetOrder.user_id !== userId && req.user.role !== 'admin') {
                    return res.status(403).json({ error: 'Action interdite : Cette commande ne vous appartient pas.' });
                }

                if (!['pending', 'payment_pending', 'partially_paid'].includes(targetOrder.status)) {
                    return res.status(400).json({ error: `Cette commande (statut: ${targetOrder.status}) ne peut plus être payée.` });
                }

                const orderGroup = await Order.findAll({
                    where: targetOrder.payment_group_id
                        ? { payment_group_id: targetOrder.payment_group_id, user_id: targetOrder.user_id }
                        : { id: targetOrder.id }
                });
                const groupTotal = orderGroup.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
                const groupPaid = orderGroup.reduce((sum, o) => sum + Number(o.total_paid || 0), 0);
                authoritativeAmount = Math.max(0, groupTotal - groupPaid);

                // Commande gratuite (100% couverte par promo/points) : finaliser directement
                if (groupTotal <= 0) {
                    const { sequelize } = await import('../models/index.js');
                    await sequelize.transaction(async (t) => {
                        for (const o of orderGroup) {
                            await this.paymentService.finalizePayment(o, `FREE-${Date.now()}`, 'Stripe', t);
                        }
                    });
                    return res.json({ redirectUrl: null, amountProcessed: 0 });
                }
            }

            if (!Number.isFinite(authoritativeAmount) || authoritativeAmount <= 0) {
                return res.status(400).json({ error: 'Montant à payer invalide ou commande déjà soldée' });
            }

            const redirectUrl = await this.paymentService.initiateStripePayment(orderId, authoritativeAmount, userId, safeReturnUrl, req.user.role);
            res.json({ redirectUrl });
        } catch (error) {
            console.error('❌ Controller Error [initStripe]:', error);
            res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erreur lors de l\'initialisation du paiement Stripe' : error.message });
        }
    };

    handleMonCashWebhook = async (req, res) => {
        try {
            const webhookSecret = process.env.STARBEE_WEBHOOK_SECRET;
            const signature = req.headers['x-starbee-signature'] || req.headers['signature'] || req.headers['x-webhook-signature'];

            if (!webhookSecret || webhookSecret === 'COLLEZ_LE_SECRET_DU_WEBHOOK_ICI') {
                console.error('🛑 STARBEE_WEBHOOK_SECRET is not configured');
                return res.status(503).json({ error: 'Webhook secret not configured' });
            }

            if (!signature || typeof signature !== 'string') {
                console.warn(`🛑 Missing Starbee Webhook Signature from IP: ${req.ip}`);
                return res.status(403).json({ error: 'Forbidden: Missing HMAC signature' });
            }

            if (!req.rawBody) {
                return res.status(400).json({ error: 'Missing raw request body for HMAC verification' });
            }
            const payloadBuffer = req.rawBody;
            const expectedSignature = crypto.createHmac('sha256', webhookSecret).update(payloadBuffer).digest('hex');

            const sigBuf = Buffer.from(signature.trim(), 'utf8');
            const expBuf = Buffer.from(expectedSignature, 'utf8');

            if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
                console.warn(`🛑 Invalid Starbee Webhook Signature from IP: ${req.ip}`);
                return res.status(403).json({ error: 'Forbidden: Invalid HMAC signature' });
            }

            const success = await this.paymentService.processMonCashWebhook(req.body);
            if (success) {
                res.sendStatus(200);
            } else {
                res.status(400).send('Verification failed');
            }
        } catch (error) {
            console.error('❌ Controller Error [handleMonCashWebhook]:', error);
            res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };

    handleStripeWebhook = async (req, res) => {
        try {
            const sig = req.headers['stripe-signature'];
            if (!sig) {
                return res.status(400).send('Webhook Error: Missing stripe-signature header');
            }

            const { Setting } = await import('../models/index.js');
            const keySetting = await Setting.findOne({ where: { category: 'payment', key: 'stripe_secret_key' } });
            const secretKey = (keySetting && keySetting.value) || process.env.STRIPE_SECRET_KEY;

            const webhookSetting = await Setting.findOne({ where: { category: 'payment', key: 'stripe_webhook_secret' } });
            const webhookSecret = (webhookSetting && webhookSetting.value) || process.env.STRIPE_WEBHOOK_SECRET;

            if (!secretKey || secretKey.includes('placeholder') || !webhookSecret || webhookSecret.includes('placeholder')) {
                console.error('🛑 Stripe keys or webhook secret not configured');
                return res.status(503).send('Stripe webhook not configured');
            }

            const { default: Stripe } = await import('stripe');
            const stripe = new Stripe(secretKey);

            let event;
            try {
                event = stripe.webhooks.constructEvent(req.rawBody || req.body, sig, webhookSecret);
            } catch (err) {
                console.error('❌ Stripe Webhook Signature Verification Failed:', err.message);
                return res.status(400).send(`Webhook Error: ${err.message}`);
            }

            console.log(`🔔 Stripe Webhook Event Received: ${event.type}`);

            if (event.type === 'checkout.session.completed') {
                const session = event.data.object;
                if (session.payment_status !== 'paid') {
                    return res.json({ received: true });
                }

                const orderId = session.metadata?.orderId;
                const transactionId = session.payment_intent || session.id;
                const paidCents = Number(session.amount_total || 0);
                const exchangeRate = Number(session.metadata?.exchangeRate) || 135;

                const verifyExpectedCents = (expectedHTG) => {
                    const expectedCents = Math.max(50, Math.round((Number(expectedHTG) / exchangeRate) * 100));
                    return Math.abs(paidCents - expectedCents) <= 5;
                };

                if (orderId) {
                    const isBoost = String(orderId).startsWith('BOOST_');
                    const isQR = String(orderId).startsWith('QR_');

                    if (isBoost) {
                        const { Boost } = await import('../models/index.js');
                        const boostId = orderId.replace('BOOST_', '');
                        const boost = await Boost.findByPk(boostId);
                        if (!boost || !verifyExpectedCents(boost.amount)) {
                            console.error(`❌ Stripe Amount Mismatch [Boost ${boostId}]: paid ${paidCents} cents`);
                            return res.status(400).json({ error: 'Amount mismatch' });
                        }
                        await this.paymentService.finalizeBoostPayment(boostId, transactionId);
                    } else if (isQR) {
                        const { QRPayment, Wallet, Store, sequelize } = await import('../models/index.js');
                        const rawRef = String(orderId);
                        const strippedRef = rawRef.replace(/^QR_/, '');
                        await sequelize.transaction(async (t) => {
                            const qrPayment = (await QRPayment.findOne({ where: { ref: rawRef }, transaction: t, lock: t.LOCK.UPDATE }))
                                || (await QRPayment.findOne({ where: { ref: strippedRef }, transaction: t, lock: t.LOCK.UPDATE }));
                            if (!qrPayment || qrPayment.status === 'paid') return;
                            if (!verifyExpectedCents(qrPayment.amount)) {
                                throw new Error(`Stripe Amount Mismatch [QR ${qrPayment.ref}]`);
                            }
                            await qrPayment.update({ status: 'paid', transaction_id: transactionId }, { transaction: t });

                            const store = await Store.findByPk(qrPayment.store_id, { transaction: t });
                            if (store) {
                                const [wallet] = await Wallet.findOrCreate({
                                    where: { storeId: qrPayment.store_id },
                                    defaults: { available_balance: 0, pending_balance: 0, total_earned: 0 },
                                    transaction: t,
                                    lock: t.LOCK.UPDATE
                                });
                                await wallet.update({
                                    available_balance: Number(wallet.available_balance) + Number(qrPayment.amount),
                                    total_earned: Number(wallet.total_earned || 0) + Number(qrPayment.amount)
                                }, { transaction: t });
                            }
                        });
                    } else {
                        const { Order, OrderPayment, sequelize } = await import('../models/index.js');
                        const targetOrder = await Order.findByPk(orderId);
                        if (targetOrder) {
                            let mismatch = false;
                            let expectedDueForLog = 0;

                            await sequelize.transaction(async (t) => {
                                // Idempotence sur transaction_id Stripe
                                if (transactionId) {
                                    const existingPayment = await OrderPayment.findOne({
                                        where: { transaction_id: transactionId },
                                        transaction: t
                                    });
                                    if (existingPayment) return;
                                }

                                const orderGroup = await Order.findAll({
                                    where: targetOrder.payment_group_id
                                        ? { payment_group_id: targetOrder.payment_group_id, user_id: targetOrder.user_id }
                                        : { id: targetOrder.id },
                                    transaction: t,
                                    lock: t.LOCK.UPDATE
                                });

                                const payableOrders = orderGroup.filter(o =>
                                    ['pending', 'payment_pending', 'partially_paid'].includes(o.status)
                                );
                                if (payableOrders.length === 0) return;

                                const expectedDueHTG = payableOrders.reduce(
                                    (sum, o) => sum + Math.max(0, Number(o.total_amount || 0) - Number(o.total_paid || 0)),
                                    0
                                );
                                if (expectedDueHTG > 0 && !verifyExpectedCents(expectedDueHTG)) {
                                    mismatch = true;
                                    expectedDueForLog = expectedDueHTG;
                                    return;
                                }

                                for (const o of payableOrders) {
                                    const due = Math.max(0, Number(o.total_amount || 0) - Number(o.total_paid || 0));
                                    if (transactionId && due > 0) {
                                        try {
                                            const paymentTxId = payableOrders.length > 1 ? `${transactionId}#${o.id}` : transactionId;
                                            await OrderPayment.create({
                                                order_id: o.id,
                                                amount: due,
                                                payment_method: 'Stripe',
                                                transaction_id: paymentTxId,
                                                status: 'paid'
                                            }, { transaction: t });
                                        } catch (paymentErr) {
                                            console.warn(`⚠️ OrderPayment create warning [Order ${o.id}]:`, paymentErr.message);
                                        }
                                    }
                                    await o.update({ total_paid: Number(o.total_amount) }, { transaction: t });
                                    await this.paymentService.finalizePayment(o, transactionId, 'Stripe', t);
                                }
                            });

                            if (mismatch) {
                                console.error(`❌ Stripe Amount Mismatch [Order ${orderId}]: expected ~${expectedDueForLog} HTG, paid ${paidCents} cents`);
                                return res.status(400).json({ error: 'Amount mismatch' });
                            }
                        }
                    }
                }
            }

            res.json({ received: true });
        } catch (error) {
            console.error('❌ Controller Error [handleStripeWebhook]:', error);
            res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };

    verifyCallbackPayment = async (req, res) => {
        try {
            const transactionId = req.query.transaction_id;
            if (!transactionId) {
                return res.status(400).json({ error: 'Missing transaction_id' });
            }

            const result = await this.paymentService.verifyPaymentByTransactionId(transactionId, req.user);

            if (result && result.success) {
                res.json({ success: true, orderId: result.orderId });
            } else {
                res.json({ success: false });
            }
        } catch (error) {
            console.error('❌ Controller Error [verifyCallbackPayment]:', error);
            res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };

    verifyPayment = async (req, res) => {
        try {
            const success = await this.paymentService.verifyPaymentStatic(req.params.orderId, req.user);
            res.json({ success });
        } catch (error) {
            console.error('❌ Controller Error [verifyPayment]:', error);
            res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };

    getStats = async (req, res) => {
        res.status(501).json({ message: 'Use integrated Stats API' });
    };
}

export default new PaymentController();
