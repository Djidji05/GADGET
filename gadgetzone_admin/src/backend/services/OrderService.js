import BaseService from './BaseService.js';
import OrderRepository from '../repositories/OrderRepository.js';
import { Order, Product, User, Referral, OrderLog, Offer, Store, Wallet, OrderItem, OrderTracking, sequelize, LoyaltyAccount, LoyaltyTransaction, FlashSale, Promotion } from '../models/index.js';
import { notifyNewOrder, notifyOrderStatusChange } from '../utils/notificationHelper.js';
import TrustScoreService from './TrustScoreService.js';
import { sendToUser } from '../utils/sseManager.js';
import loyaltyService from './loyaltyService.js';
import crypto from 'crypto';

export default class OrderService extends BaseService {
    constructor() {
        const repository = new OrderRepository();
        super(repository);
    }

    async getMyOrders(userId, options) {
        return await this.repository.findByUser(userId, options);
    }

    async getOrderDetails(id) {
        return await this.repository.findDetailed(id);
    }

    async createOrder(data) {
        console.log('📝 OrderService.createOrder: Processing payload', JSON.stringify(data, null, 2));
        const user_id = data.user_id || data.userId;
        const items = data.items;
        const shipping_address = data.shipping_address || data.shippingAddress;
        const shipping_coordinates = data.shipping_coordinates || data.shippingCoordinates;
        const reference_point = data.reference_point || data.referencePoint;
        const referral_code = data.referral_code || data.referralCode;
        const promo_code = data.promo_code || data.promoCode;
        const payment_method = data.payment_method || data.paymentMethod;
        const points_to_use = data.points_to_use || data.pointsToUse;

        if (!Array.isArray(items) || items.length === 0) {
            throw new Error('Le panier est vide : au moins un article est requis.');
        }

        // Normaliser et agréger par (product_id, color, size) tout en vérifiant le stock total par product_id
        const sanitizeOptions = (raw) => {
            if (!raw || typeof raw !== 'object') return null;
            const color = typeof raw.color === 'string' ? raw.color.trim().slice(0, 60) : '';
            const size = typeof raw.size === 'string' ? raw.size.trim().slice(0, 60) : '';
            if (!color && !size) return null;
            const out = {};
            if (color) out.color = color;
            if (size) out.size = size;
            return out;
        };

        const aggregatedByVariant = new Map();
        const totalQtyByProduct = new Map();
        for (const item of items) {
            const actualProductId = Number(item.product_id || item.productId);
            const qty = Number(item.quantity);
            if (!Number.isInteger(actualProductId) || actualProductId <= 0) {
                throw new Error('Identifiant de produit invalide.');
            }
            if (!Number.isInteger(qty) || qty <= 0) {
                throw new Error(`Quantité invalide pour le produit ${actualProductId}. La quantité doit être un nombre entier positif.`);
            }
            const opts = sanitizeOptions(item.selected_options || item.selectedOptions);
            const variantKey = `${actualProductId}|${(opts?.color || '').toLowerCase()}|${(opts?.size || '').toLowerCase()}`;
            totalQtyByProduct.set(actualProductId, (totalQtyByProduct.get(actualProductId) || 0) + qty);
            const existing = aggregatedByVariant.get(variantKey);
            if (existing) {
                existing.quantity += qty;
            } else {
                aggregatedByVariant.set(variantKey, {
                    ...item,
                    product_id: actualProductId,
                    quantity: qty,
                    selected_options: opts
                });
            }
        }
        // Trier les IDs produits par ordre croissant pour éviter les deadlocks sur FOR UPDATE
        const normalizedItems = Array.from(aggregatedByVariant.values()).sort((a, b) => a.product_id - b.product_id);

        const result = await sequelize.transaction(async (t) => {
            const user = await User.findByPk(user_id, { transaction: t });
            if (!user) throw new Error('User not found');

            // Find user's store (if any) to prevent self-purchases
            const userStore = await Store.findOne({ where: { userId: user_id }, transaction: t });

            // 1. Batch-fetch products, stores & active flash sales (évite N+1 sous verrou)
            const itemsWithOffers = [];
            const { Op } = (await import('sequelize')).default;
            const { applyPromotionsToProduct } = await import('../utils/promotionHelper.js');

            const productIds = [...new Set(normalizedItems.map(i => i.product_id))];
            const now = new Date();

            const lockedProducts = await Product.findAll({
                where: { id: productIds },
                transaction: t,
                lock: t.LOCK.UPDATE
            });
            const productMap = new Map(lockedProducts.map(p => [p.id, p]));

            const storeIds = [...new Set(lockedProducts.map(p => p.storeId).filter(Boolean))];
            const [storesList, activeFlashSales] = await Promise.all([
                storeIds.length > 0
                    ? Store.findAll({ where: { id: storeIds }, transaction: t })
                    : Promise.resolve([]),
                FlashSale.findAll({
                    where: {
                        product_id: productIds,
                        status: 'active',
                        start_at: { [Op.lte]: now },
                        end_at: { [Op.gte]: now }
                    },
                    transaction: t,
                    lock: t.LOCK.UPDATE
                })
            ]);
            const storeMap = new Map(storesList.map(s => [s.id, s]));
            const flashSaleMap = new Map(activeFlashSales.map(fs => [fs.product_id, fs]));

            for (const item of normalizedItems) {
                const actualProductId = item.product_id;

                const product = productMap.get(actualProductId);
                if (!product) throw new Error(`Produit ${actualProductId} introuvable`);

                if (product.status !== 'active' || (product.moderation_status && product.moderation_status !== 'approved')) {
                    throw new Error(`Le produit ${product.name} n'est actuellement pas disponible à la vente.`);
                }

                const totalRequestedForProduct = totalQtyByProduct.get(actualProductId) || item.quantity;
                if (Number(product.stock) < totalRequestedForProduct) {
                    throw new Error(`Stock insuffisant pour le produit ${product.name} (Disponible : ${product.stock}).`);
                }

                if (!product.storeId) {
                    throw new Error(`Le produit ${product.name} n'a pas de vendeur attribué (storeId manquant).`);
                }

                const sellerStore = storeMap.get(product.storeId);
                if (!sellerStore || sellerStore.status !== 'active') {
                    throw new Error(`La boutique du produit ${product.name} n'est pas active.`);
                }

                // 🛡️ SÉCURITÉ : Bloquer le vendeur s'il essaie d'acheter son propre produit
                if (userStore && product.storeId === userStore.id) {
                    throw new Error(`Vous ne pouvez pas acheter vos propres produits (${product.name}).`);
                }

                // ⚡ VENTES FLASH : Vérifier s'il existe une vente flash active pour ce produit
                const activeFlashSale = flashSaleMap.get(actualProductId);

                let itemPrice = Number(product.price);
                if (activeFlashSale) {
                    // Si limite de stock configurée, vérifier la disponibilité
                    if (activeFlashSale.stock_limit === null || activeFlashSale.current_stock > 0) {
                        if (activeFlashSale.stock_limit !== null && activeFlashSale.current_stock < item.quantity) {
                            throw new Error(`Stock insuffisant en Vente Flash pour le produit ${product.name} (Disponible : ${activeFlashSale.current_stock}).`);
                        }
                        itemPrice = Number(activeFlashSale.flash_price);

                        // Réserver le stock de la vente flash
                        if (activeFlashSale.stock_limit !== null) {
                            await activeFlashSale.decrement('current_stock', { by: item.quantity, transaction: t });
                        }
                    }
                } else {
                    // 🏷️ PROMOTIONS AUTOMATIQUES : Appliquer les promotions actives
                    const processedProduct = await applyPromotionsToProduct(product);
                    itemPrice = Number(processedProduct.price);
                }

                itemsWithOffers.push({
                    ...item,
                    product,
                    price: itemPrice,
                    storeId: product.storeId
                });
            }

            // 🛡️ POINTS FIDELITÉ : Calculer et valider la réduction (entier multiple de 100)
            const rawPoints = Number(points_to_use);
            let pointsToUse = Number.isFinite(rawPoints) && rawPoints > 0
                ? Math.floor(Math.floor(rawPoints) / 100) * 100
                : 0;
            let overallDiscount = 0;
            let overallSubtotal = itemsWithOffers.reduce((acc, item) => acc + (Number(item.price) * item.quantity), 0);

            if (pointsToUse > 0) {
                const loyaltyAccount = await LoyaltyAccount.findOne({ 
                    where: { user_id }, 
                    transaction: t,
                    lock: t.LOCK.UPDATE 
                });
                if (!loyaltyAccount || loyaltyAccount.points_balance < pointsToUse) {
                    throw new Error('Solde de points insuffisant');
                }
                
                // Calcul de la réduction (5 HTG par tranche de 100 points)
                let calculatedDiscount = Math.floor(pointsToUse / 100) * 5;
                const maxDiscount = Math.floor(overallSubtotal * 0.5);
                
                if (calculatedDiscount > maxDiscount) {
                    pointsToUse = Math.floor(maxDiscount / 5) * 100;
                    overallDiscount = (pointsToUse / 100) * 5;
                } else {
                    overallDiscount = calculatedDiscount;
                }
                
                // Mettre à jour le solde de points de l'utilisateur avec la valeur ajustée
                if (pointsToUse > 0) {
                    await loyaltyAccount.decrement('points_balance', { by: pointsToUse, transaction: t });
                }
            }

            // 1c. Validation et application du code promo (atomique sous verrou)
            if (promo_code && String(promo_code).trim() !== '') {
                const normalizedPromo = String(promo_code).trim().toUpperCase();
                const promotion = await Promotion.findOne({
                    where: { code: normalizedPromo, isActive: true },
                    transaction: t,
                    lock: t.LOCK.UPDATE
                });
                if (!promotion) {
                    throw new Error('Code promo invalide ou expiré.');
                }
                const nowPromo = new Date();
                if (promotion.startDate && new Date(promotion.startDate) > nowPromo) {
                    throw new Error('Ce code promo n\'est pas encore actif.');
                }
                if (promotion.endDate && new Date(promotion.endDate) < nowPromo) {
                    throw new Error('Ce code promo est expiré.');
                }
                if (promotion.usageLimit && Number(promotion.usageCount || 0) >= Number(promotion.usageLimit)) {
                    throw new Error('La limite d\'utilisation de ce code promo a été atteinte.');
                }
                if (promotion.minAmount && overallSubtotal < Number(promotion.minAmount)) {
                    throw new Error(`Le montant minimum pour ce code promo est de ${promotion.minAmount} HTG.`);
                }
                let promoDiscount = 0;
                if (promotion.discountType === 'percentage') {
                    const pct = Math.min(Math.max(Number(promotion.discount) || 0, 0), 100);
                    promoDiscount = Math.round(overallSubtotal * (pct / 100));
                } else {
                    promoDiscount = Math.max(0, Number(promotion.discount) || 0);
                }
                overallDiscount = Math.min(overallSubtotal, overallDiscount + promoDiscount);
                await promotion.increment('usageCount', { by: 1, transaction: t });
            }

            // 2. Group by Store
            const itemsByStore = {};
            for (const item of itemsWithOffers) {
                const storeId = item.storeId;
                if (!itemsByStore[storeId]) itemsByStore[storeId] = [];
                itemsByStore[storeId].push({
                    product_id: item.product_id || item.productId,
                    quantity: item.quantity,
                    price: item.price,
                    selected_options: item.selected_options || null
                });
            }

            // 3. Create orders per store
            const ambassador = referral_code ? await User.findOne({ where: { referral_code, is_ambassador: true }, transaction: t }) : null;
            const createdOrders = [];
            const groupPaymentToken = `GRP-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

            let remainingPointsToAllocate = pointsToUse;
            const itemsByStoreKeys = Object.keys(itemsByStore);

            for (let i = 0; i < itemsByStoreKeys.length; i++) {
                const storeId = itemsByStoreKeys[i];
                const storeItems = itemsByStore[storeId];
                let subtotalAmount = storeItems.reduce((acc, item) => acc + (Number(item.price) * item.quantity), 0);

                let storeDiscount = 0;
                if (overallDiscount > 0 && overallSubtotal > 0) {
                    const ratio = subtotalAmount / overallSubtotal;
                    storeDiscount = Math.round(overallDiscount * ratio);
                }

                let storePointsSpent = 0;
                if (pointsToUse > 0 && overallSubtotal > 0) {
                    if (i === itemsByStoreKeys.length - 1) {
                        storePointsSpent = remainingPointsToAllocate;
                    } else {
                        const ratio = subtotalAmount / overallSubtotal;
                        storePointsSpent = Math.round(pointsToUse * ratio);
                        remainingPointsToAllocate -= storePointsSpent;
                    }
                }

                const store = storeMap.get(Number(storeId));
                const commissionRate = store ? Number(store.commission_rate || 5) : 5; // Par défaut 5%

                let shippingFee = 250; // Fallback par défaut
                let deliveryCity = '';
                try {
                    const addressObj = typeof shipping_address === 'string' ? JSON.parse(shipping_address) : shipping_address;
                    deliveryCity = addressObj?.city?.trim() || '';
                } catch (e) {
                    deliveryCity = '';
                }

                let deliverable = true;
                const isPickupOrder = data.delivery_method === 'pickup' || data.deliveryMethod === 'pickup';
                if (store) {
                    let settings = store.settings;
                    if (typeof settings === 'string') {
                        try { settings = JSON.parse(settings); } catch (e) { settings = {}; }
                    }
                    const shippingCfg = settings?.shipping;
                    if (isPickupOrder && shippingCfg?.pickupEnabled) {
                        shippingFee = 0;
                    } else if (shippingCfg?.enabledZones && Array.isArray(shippingCfg.enabledZones)) {
                        const matchedZone = shippingCfg.enabledZones.find(z => z.city && z.city.toLowerCase() === deliveryCity.toLowerCase());
                        if (matchedZone) {
                            if (matchedZone.deliverable === false) {
                                deliverable = false;
                            } else {
                                const baseFee = Math.max(0, Number(matchedZone.baseFee) || 0);
                                const perItemFee = Math.max(0, Number(matchedZone.perItemFee) || 0);
                                const totalQty = storeItems.reduce((acc, item) => acc + (Number(item.quantity) || 1), 0);
                                shippingFee = Math.max(0, baseFee + Math.max(0, totalQty - 1) * perItemFee);
                            }
                        } else if (shippingCfg.defaultFeeEnabled && Number(shippingCfg.defaultFee) >= 0) {
                            shippingFee = Math.max(0, Number(shippingCfg.defaultFee) || 0);
                        } else if (shippingCfg.setupCompleted) {
                            deliverable = false;
                        }
                    }

                    // Seuil de livraison gratuite si configuré par le vendeur
                    const freeThreshold = Number(shippingCfg?.freeShippingThreshold || 0);
                    if (deliverable && freeThreshold > 0 && subtotalAmount >= freeThreshold) {
                        shippingFee = 0;
                    }
                }

                if (!deliverable) {
                    throw new Error(`La boutique "${store?.name || 'Vendeur'}" ne livre pas à "${deliveryCity || 'cette destination'}".`);
                }

                let monCashFee = 0;
                const sellerNetAmount = Math.round(Math.max(0, subtotalAmount - storeDiscount) * (1 - (commissionRate / 100)) + shippingFee);
                const totalAmount = Math.max(0, subtotalAmount + shippingFee + monCashFee - storeDiscount);
                const roundedTotal = Math.round(totalAmount);
                const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

                const order = await this.repository.createWithItems({
                    user_id,
                    store_id: Number(storeId), // 🏷️ Attribution directe de la boutique (Phase 13)
                    total_amount: roundedTotal,
                    status: 'payment_pending',
                    order_number: orderNumber,
                    delivery_token: crypto.randomBytes(8).toString('hex').toUpperCase(), // 🔑 Jeton unique pour Scan-to-Confirm
                    seller_commission_rate: commissionRate,
                    seller_net_amount: sellerNetAmount,
                    shipping_address: typeof shipping_address === 'object' ? JSON.stringify(shipping_address) : shipping_address,
                    shipping_coordinates: shipping_coordinates || null,
                    reference_point: reference_point || null,
                    payment_method: payment_method ? JSON.stringify(payment_method) : null,
                    payment_group_id: groupPaymentToken // 🔗 Lien permanent multi-vendeurs
                }, storeItems, { transaction: t });

                // Enregistrer la transaction de fidélité par commande pour remboursement individuel possible
                if (storePointsSpent > 0) {
                    await LoyaltyTransaction.create({
                        user_id,
                        order_id: order.id,
                        points_spent: storePointsSpent,
                        reason: 'purchase_redeem',
                        description: `Points utilisés pour la réduction sur la commande #${order.id}`
                    }, { transaction: t });
                }

                // Referral commission (Initialisation en attente de paiement)
                if (ambassador && ambassador.id !== user_id) {
                    await Referral.create({
                        ambassador_id: ambassador.id,
                        referred_user_id: user_id,
                        order_id: order.id,
                        commission_amount: totalAmount * 0.05,
                        status: 'pending'
                    }, { transaction: t });
                }

                createdOrders.push(order);
            }

            return {
                id: createdOrders[0].id,
                orderIds: createdOrders.map(o => o.id),
                storeIds: itemsByStoreKeys.map(Number).filter(Boolean),
                totalOrders: createdOrders.length,
                totalAmount: createdOrders.reduce((acc, o) => acc + Number(o.total_amount), 0)
            };
        });

        // 📡 SSE : Notifier chaque vendeur concerné en temps réel (après commit transaction)
        setImmediate(async () => {
            try {
                const storeIds = result.storeIds || [];
                if (storeIds.length === 0) return;
                const stores = await Store.findAll({
                    where: { id: storeIds },
                    include: [{ model: User, as: 'owner', attributes: ['id'] }]
                });
                for (const store of stores) {
                    if (store?.owner?.id) {
                        sendToUser(store.owner.id, 'new_order', {
                            message: 'Nouvelle commande reçue !',
                            timestamp: new Date().toISOString()
                        });
                    }
                }
            } catch (err) {
                console.error('❌ SSE [new_order]:', err.message);
            }
        });

        return result;
    }

    async updateStatus(id, newStatus, userId) {
        const allowedStatuses = ['pending', 'payment_pending', 'partially_paid', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
        if (!allowedStatuses.includes(newStatus)) {
            throw new Error(`Statut de commande invalide : ${newStatus}`);
        }

        return await sequelize.transaction(async (t) => {
            // 🔒 VERROUILLAGE ATOMIQUE : Bloquer la ligne en base jusqu'à la fin de la transaction.
            const order = await Order.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
            if (!order) throw new Error('Order not found');

            // 🛡️ SÉCURITÉ SCAN-TO-CONFIRM : Interdire le passage manuel à 'delivered'
            // Cette transition ne DOIT se faire que via le scan du code QR client.
            if (newStatus === 'delivered') {
                throw new Error('La transition vers "Livré" nécessite obligatoirement la validation par scan du code client.');
            }

            const oldStatus = order.status;
            if (oldStatus === newStatus) return order;

            // 🛡️ PROTECTION PAIEMENT INTÉGRAL: 
            if (newStatus === 'confirmed' && !order.transaction_id) {
                throw new Error('Action refusée : Impossible de confirmer la commande sans une validation de paiement MonCash (ID de transaction manquant).');
            }

            // 🛡️ PROTECTION FLUX LOGISTIQUE :
            if ((newStatus === 'shipped' || newStatus === 'delivered') && (oldStatus === 'payment_pending' || oldStatus === 'pending')) {
                throw new Error(`Action refusée : Impossible de passer au statut '${newStatus}' car la commande n'a pas encore été confirmée par un paiement.`);
            }

            const updated = await order.update({
                status: newStatus,
                confirmed_at: newStatus === 'confirmed' ? new Date() : order.confirmed_at,
                shipped_at: newStatus === 'shipped' ? new Date() : order.shipped_at,
                delivered_at: newStatus === 'delivered' ? new Date() : order.delivered_at
            }, { transaction: t });

            await OrderLog.create({
                order_id: id,
                user_id: userId,
                action: 'status_change',
                old_status: oldStatus,
                new_status: newStatus,
                details: `Status changed from ${oldStatus} to ${newStatus}`
            }, { transaction: t });

            // ⚖️ LOGIQUE FINANCIÈRE (Incorpée pour intégrité totale)
            if (newStatus === 'delivered') {
                const items = await OrderItem.findAll({ 
                    where: { order_id: id },
                    include: [{ model: Product, as: 'product' }],
                    transaction: t
                });
                
                if (items.length > 0) {
                    const storeId = items[0].product.storeId;
                    const store = await Store.findByPk(storeId, { transaction: t });
                    
                    if (store) {
                        // 💸 UTILISATION DU SNAPSHOT : On utilise le montant net figé lors du paiement
                        // pour garantir la cohérence financière, même si les taux de la boutique changent.
                        const commissionSnapshot = Number(order.seller_commission_rate) > 0
                            ? Number(order.seller_commission_rate)
                            : Number(store.commission_rate || 5);
                        const netAmount = Number(order.seller_net_amount) > 0
                            ? Number(order.seller_net_amount)
                            : (items.reduce((sum, item) => sum + (Number(item.price) * (item.quantity || 1)), 0) * (1 - commissionSnapshot / 100));

                        const [wallet] = await Wallet.findOrCreate({ 
                            where: { storeId },
                            defaults: { available_balance: 0, pending_balance: 0 },
                            transaction: t
                        });
                        const lockedWallet = await Wallet.findByPk(wallet.id, { transaction: t, lock: t.LOCK.UPDATE });

                        // 🔄 TRANSFERT : Libération sécurisée des fonds (Pending -> Available sans solde négatif)
                        const pendingToRelease = Math.min(Math.max(0, Number(lockedWallet.pending_balance || 0)), netAmount);
                        if (pendingToRelease > 0) {
                            await lockedWallet.decrement('pending_balance', { by: pendingToRelease, transaction: t });
                        }
                        await lockedWallet.increment('available_balance', { by: netAmount, transaction: t });
                        await lockedWallet.increment('total_earned', { by: netAmount, transaction: t });
                        
                        // Action asynchrone sécurisée car le score n'est pas critique pour la finance
                        setImmediate(() => TrustScoreService.calculateStoreScore(storeId).catch(console.error));
                    }
                }

                // 🌟 POINTS FIDELITÉ : 1 point par HTG dépensé (non-bloquant)
                setImmediate(async () => {
                    try {
                        const pointsToAdd = Math.floor(Number(order.total_amount));
                        if (pointsToAdd > 0) {
                            await loyaltyService.addPoints(
                                order.user_id,
                                pointsToAdd,
                                `Commande #${id} livrée — +${pointsToAdd} pts`
                            );

                            // Check and unlock achievements
                            await loyaltyService.unlockAchievement(order.user_id, 'first_purchase');

                            const totalSpent = await Order.sum('total_amount', {
                                where: { user_id: order.user_id, status: 'delivered' }
                            });
                            if (totalSpent >= 10000) {
                                await loyaltyService.unlockAchievement(order.user_id, 'big_spender');
                            }
                        }
                    } catch (err) {
                        console.error('❌ Points fidélité [updateOrderStatus]:', err.message);
                    }
                });
            }

            notifyOrderStatusChange(updated, oldStatus, newStatus).catch(console.error);
            return updated;
        });
    }

    async cancelOrder(id, userId, role, externalT = null) {
        const execute = async (t) => {
            const order = await Order.findByPk(id, {
                transaction: t,
                lock: t.LOCK.UPDATE
            });
            if (!order) throw new Error('Order not found');
            if (order.user_id !== userId && role !== 'admin' && role !== 'system') {
                throw new Error('Unauthorized');
            }

            const cancellableStatuses = ['payment_pending', 'pending', 'partially_paid', 'confirmed'];
            if (!cancellableStatuses.includes(order.status)) {
                throw new Error(`Impossible d'annuler une commande au statut '${order.status}'.`);
            }

            const orderItems = await OrderItem.findAll({
                where: { order_id: order.id },
                transaction: t
            });

            const oldStatus = order.status;
            // Le stock principal n'est décompté qu'à la confirmation de paiement (finalizePayment)
            const stockWasDecremented = oldStatus === 'confirmed';

            for (const item of orderItems) {
                if (stockWasDecremented) {
                    await Product.increment('stock', { where: { id: item.product_id }, by: item.quantity, transaction: t });

                    if (item.offer_id) {
                        await Offer.increment('stock', { where: { id: item.offer_id }, by: item.quantity, transaction: t });
                    }
                }

                // ⚡ RÉAPPROVISIONNEMENT DE LA VENTE FLASH (réservée dès createOrder)
                const activeFlashSale = await FlashSale.findOne({
                    where: {
                        product_id: item.product_id,
                        status: 'active'
                    },
                    transaction: t,
                    lock: t.LOCK.UPDATE
                });
                if (activeFlashSale && activeFlashSale.stock_limit !== null) {
                    const toRestore = Math.min(item.quantity, activeFlashSale.stock_limit - activeFlashSale.current_stock);
                    if (toRestore > 0) {
                        await activeFlashSale.increment('current_stock', { by: toRestore, transaction: t });
                    }
                }
            }

            // 🚫 ANNULER LES COMMISSIONS DE PARRAINAGE
            await Referral.update({ status: 'cancelled' }, { where: { order_id: id }, transaction: t });

            // 💸 RÉVERSION DES POINTS DE FIDELITÉ
            const loyaltyTx = await LoyaltyTransaction.findOne({
                where: { order_id: id, reason: 'purchase_redeem' },
                transaction: t
            });
            if (loyaltyTx && loyaltyTx.points_spent > 0) {
                const loyaltyAccount = await LoyaltyAccount.findOne({
                    where: { user_id: order.user_id },
                    transaction: t,
                    lock: t.LOCK.UPDATE
                });
                if (loyaltyAccount) {
                    await loyaltyAccount.increment('points_balance', { by: loyaltyTx.points_spent, transaction: t });
                    await LoyaltyTransaction.create({
                        user_id: order.user_id,
                        order_id: id,
                        points_earned: loyaltyTx.points_spent,
                        reason: 'purchase_refund',
                        description: `Restitution de ${loyaltyTx.points_spent} points suite à l'annulation de la commande #${id}`
                    }, { transaction: t });
                }
            }

            // 💸 RÉVERSION FINANCIÈRE (Pending Balance) uniquement si le paiement avait été confirmé
            if (oldStatus === 'confirmed' && orderItems.length > 0) {
                const firstProduct = await Product.findByPk(orderItems[0].product_id, { attributes: ['id', 'storeId'], transaction: t });
                if (firstProduct) {
                    const storeId = firstProduct.storeId;
                    const wallet = await Wallet.findOne({ where: { storeId }, transaction: t, lock: t.LOCK.UPDATE });

                    if (wallet) {
                        const netToRevert = Number(order.seller_net_amount) > 0
                            ? Number(order.seller_net_amount)
                            : (orderItems.reduce((sum, i) => sum + (Number(i.price) * i.quantity), 0) * (1 - (order.seller_commission_rate || 0) / 100));

                        if (Number(wallet.pending_balance) < netToRevert) {
                            console.warn(`⚠️ Nettoyage financier : Solde en attente insuffisant pour l'ordre #${id}. Mise à zéro du solde.`);
                            await wallet.update({ pending_balance: 0 }, { transaction: t });
                        } else {
                            await wallet.decrement('pending_balance', { by: netToRevert, transaction: t });
                        }
                    }
                }
            }

            const targetCancelStatus = (oldStatus === 'partially_paid' || Number(order.total_paid || 0) > 0)
                ? 'cancelled_refund_pending'
                : 'cancelled';

            const updated = await order.update({ status: targetCancelStatus, cancelled_at: new Date() }, { transaction: t });

            await OrderLog.create({
                order_id: id,
                user_id: userId,
                action: targetCancelStatus,
                old_status: oldStatus,
                new_status: targetCancelStatus,
                details: role === 'system' ? 'Abandoned order auto-cancelled.' : 'Order cancelled by user/admin. Stock and Referral reverted.'
            }, { transaction: t });

            notifyOrderStatusChange(updated, oldStatus, targetCancelStatus).catch(console.error);
            return updated;
        };

        if (externalT) return await execute(externalT);
        return await sequelize.transaction(execute);
    }

    /**
     * Valide la livraison via leScan du Jeton Client (Phase 13 - Scan-to-Confirm)
     * Déclenche automatiquement le paiement du vendeur.
     */
    async verifyDeliveryScan(id, token, actorId) {
        return await sequelize.transaction(async (t) => {
            const order = await Order.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
            if (!order) throw new Error('Commande introuvable.');

            // 1. Vérification du jeton
            if (order.delivery_token !== token.trim().toUpperCase()) {
                throw new Error('Code de livraison invalide.');
            }

            // 2. Vérification d'autorisation (Vendeur assigné ou Admin)
            const actor = await User.findByPk(actorId, { include: ['store'], transaction: t });
            const isOwner = actor.store && actor.store.id === order.store_id;
            const isAdmin = actor.role === 'admin';

            if (!isOwner && !isAdmin) {
                throw new Error('Accès refusé : Seul le vendeur de cette commande peut valider la livraison.');
            }

            // 3. Validation de l'état actuel et du paiement intégral
            if (order.status !== 'shipped' && order.status !== 'confirmed') {
                throw new Error(`La commande doit être en statut "Expédiée" pour être validée (Statut actuel : ${order.status}).`);
            }
            if (Number(order.total_amount || 0) > 0 && (!order.transaction_id || Number(order.total_paid || 0) < Number(order.total_amount) - 0.01)) {
                throw new Error('Impossible de valider la livraison : le paiement de cette commande n\'est pas confirmé.');
            }

            // 4. Exécuter la transition vers Delivered
            const oldStatus = order.status;
            await order.update({
                status: 'delivered',
                delivered_at: new Date()
            }, { transaction: t });

            // 5. Création du log de suivi (Tracking history)
            await OrderTracking.create({
                order_id: id,
                status: 'delivered',
                description: 'Livraison confirmée par scan du code client.',
                location: 'Point de remise'
            }, { transaction: t });

            // ⚖️ LOGIQUE FINANCIÈRE : Libération des fonds (Pending -> Available)
            // Comme l'ordre est déjà divisé par vendeur, on crédite la totalité du net vendeur snapshot.
            const [wallet] = await Wallet.findOrCreate({ 
                where: { storeId: order.store_id },
                defaults: { available_balance: 0, pending_balance: 0 },
                transaction: t 
            });

            const lockedWallet = await Wallet.findByPk(wallet.id, {
                transaction: t,
                lock: t.LOCK.UPDATE
            });

            if (lockedWallet) {
                const netAmount = Number(order.seller_net_amount);
                console.log(`💰 Crédit portefeuille SIM : ${netAmount} G pour la boutique ${order.store_id}`);

                const pendingToRelease = Math.min(Math.max(0, Number(lockedWallet.pending_balance || 0)), netAmount);
                if (pendingToRelease > 0) {
                    await lockedWallet.decrement('pending_balance', { by: pendingToRelease, transaction: t });
                }
                await lockedWallet.increment('available_balance', { by: netAmount, transaction: t });
                await lockedWallet.increment('total_earned', { by: netAmount, transaction: t });
                
                setImmediate(() => TrustScoreService.calculateStoreScore(order.store_id).catch(console.error));

                // 🌟 POINTS FIDELITÉ : 1 point par HTG dépensé (non-bloquant)
                setImmediate(async () => {
                    try {
                        const pointsToAdd = Math.floor(Number(order.total_amount));
                        if (pointsToAdd > 0) {
                            await loyaltyService.addPoints(
                                order.user_id,
                                pointsToAdd,
                                `Commande #${id} livrée — +${pointsToAdd} pts`
                            );

                            // Check and unlock achievements
                            await loyaltyService.unlockAchievement(order.user_id, 'first_purchase');

                            const totalSpent = await Order.sum('total_amount', {
                                where: { user_id: order.user_id, status: 'delivered' }
                            });
                            if (totalSpent >= 10000) {
                                await loyaltyService.unlockAchievement(order.user_id, 'big_spender');
                            }
                        }
                    } catch (err) {
                        console.error('❌ Points fidélité [verifyDeliveryScan]:', err.message);
                    }
                });
            }

            notifyOrderStatusChange(order, oldStatus, 'delivered').catch(console.error);
            return { message: 'Livraison validée avec succès.', orderId: id };
        });
    }

    /**
     * Nettoie les commandes abandonnées en paiement (Phase 12 - Hygiène)
     * Utile pour libérer le stock théorique et nettoyer la base de données.
     */
    async cleanupAbandonedOrders(externalT = null) {
        const { Op } = (await import('sequelize')).default;
        const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);

        const logic = async (t) => {
            const abandonedOrders = await Order.findAll({
                where: {
                    status: 'payment_pending',
                    created_at: { [Op.lt]: twoHoursAgo }
                },
                transaction: t
            });

            for (const order of abandonedOrders) {
                console.log(`🧹 Cleaning up abandoned order #${order.id}`);
                await this.cancelOrder(order.id, null, 'system', t);
            }
            return abandonedOrders.length;
        };

        if (externalT) return await logic(externalT);
        return await sequelize.transaction(logic);
    }

    async calculateShippingFee(items, shippingAddress) {
        if (!items || !Array.isArray(items) || items.length === 0) {
            return { shippingFee: 0, breakdown: {} };
        }
        
        const deliveryCity = shippingAddress?.city?.trim() || '';
        
        // Batch-fetch products and stores to avoid N+1 queries
        const productIds = [...new Set(items.map(i => i.productId || i.product_id).filter(Boolean))];
        const fetchedProducts = productIds.length > 0
            ? await Product.findAll({ where: { id: productIds }, attributes: ['id', 'storeId', 'price'] })
            : [];
        const productById = new Map(fetchedProducts.map(p => [p.id, p]));

        // Group by store
        const storeQuantities = {};
        const storeSubtotals = {};
        for (const item of items) {
            const actualProductId = item.productId || item.product_id;
            const product = productById.get(actualProductId);
            if (!product) continue;

            const storeId = product.storeId;
            if (!storeId) continue;

            storeQuantities[storeId] = (storeQuantities[storeId] || 0) + (Number(item.quantity) || 1);
            storeSubtotals[storeId] = (storeSubtotals[storeId] || 0) + (Number(product.price) * (Number(item.quantity) || 1));
        }

        const storeIds = Object.keys(storeQuantities).map(Number).filter(Boolean);
        const fetchedStores = storeIds.length > 0
            ? await Store.findAll({ where: { id: storeIds }, attributes: ['id', 'name', 'settings'] })
            : [];
        const storeById = new Map(fetchedStores.map(s => [s.id, s]));

        let totalShippingFee = 0;
        const breakdown = {};

        for (const storeId of Object.keys(storeQuantities)) {
            const store = storeById.get(Number(storeId));
            let shippingFee = 250; // Fallback par défaut
            let deliverable = true;
            
            if (store) {
                let settings = store.settings;
                if (typeof settings === 'string') {
                    try { settings = JSON.parse(settings); } catch (e) { settings = {}; }
                }
                if (settings?.shipping?.enabledZones && Array.isArray(settings.shipping.enabledZones)) {
                    const matchedZone = settings.shipping.enabledZones.find(z => z.city && z.city.toLowerCase() === deliveryCity.toLowerCase());
                    if (matchedZone) {
                        if (matchedZone.deliverable === false) {
                            deliverable = false;
                            shippingFee = 0;
                        } else {
                            const baseFee = Number(matchedZone.baseFee) || 0;
                            const perItemFee = Number(matchedZone.perItemFee) || 0;
                            
                            const totalQty = storeQuantities[storeId] || 1;
                            shippingFee = baseFee + Math.max(0, totalQty - 1) * perItemFee;
                        }
                    } else {
                        if (settings.shipping.setupCompleted) {
                            deliverable = false;
                            shippingFee = 0;
                        }
                    }
                }
            }
            breakdown[storeId] = {
                shippingFee,
                deliverable,
                storeName: store?.name || 'Vendeur'
            };
            if (deliverable) {
                totalShippingFee += shippingFee;
            }
        }
        
        const allDeliverable = Object.values(breakdown).every(b => b.deliverable);
        
        return {
            shippingFee: totalShippingFee,
            deliverable: allDeliverable,
            breakdown
        };
    }
}
