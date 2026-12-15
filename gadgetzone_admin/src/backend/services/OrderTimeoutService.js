import { Order, OrderPayment, OrderItem, Product, Store, User, OrderLog, FlashSale, Referral, LoyaltyAccount, LoyaltyTransaction, sequelize } from '../models/index.js';
import { Op } from 'sequelize';
import { notifyOrderCancelledRefundPending } from '../utils/notificationHelper.js';

export default class OrderTimeoutService {
    /**
     * Vérifie les commandes partiellement payées qui ont dépassé le délai de 24h.
     * Les annule et passe le statut en `cancelled_refund_pending`.
     */
    static async checkExpiredPartialPayments() {
        try {
            console.log('⏳ [OrderTimeoutService] Checking for expired partially paid orders...');
            
            // 24 heures en arrière
            const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

            // Trouver les commandes partially_paid dont le dernier update est < 24h ago
            const expiredOrders = await Order.findAll({
                where: {
                    status: 'partially_paid',
                    updated_at: { [Op.lt]: twentyFourHoursAgo }
                },
                include: ['user', 'items']
            });

            if (expiredOrders.length === 0) {
                console.log('✅ [OrderTimeoutService] No expired partial payments found.');
                return { scanned: 0, expired: 0 };
            }

            console.log(`⚠️ [OrderTimeoutService] Found ${expiredOrders.length} expired orders. Processing cancellations...`);

            let cancelledCount = 0;

            for (const order of expiredOrders) {
                let notifyAmount = null;
                await sequelize.transaction(async (t) => {
                    const lockedOrder = await Order.findByPk(order.id, {
                        transaction: t,
                        lock: t.LOCK.UPDATE
                    });

                    if (!lockedOrder || lockedOrder.status !== 'partially_paid') return;

                    const orderItems = await OrderItem.findAll({
                        where: { order_id: lockedOrder.id },
                        transaction: t
                    });

                    // Restituer les stocks réservés en Vente Flash
                    for (const item of orderItems) {
                        const activeFlashSale = await FlashSale.findOne({
                            where: { product_id: item.product_id, status: 'active' },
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

                    // Annuler les commissions de parrainage associées
                    await Referral.update({ status: 'cancelled' }, { where: { order_id: lockedOrder.id }, transaction: t });

                    // Restituer les points de fidélité dépensés
                    const loyaltyTx = await LoyaltyTransaction.findOne({
                        where: { order_id: lockedOrder.id, reason: 'purchase_redeem' },
                        transaction: t
                    });
                    if (loyaltyTx && loyaltyTx.points_spent > 0) {
                        const loyaltyAccount = await LoyaltyAccount.findOne({
                            where: { user_id: lockedOrder.user_id },
                            transaction: t,
                            lock: t.LOCK.UPDATE
                        });
                        if (loyaltyAccount) {
                            await loyaltyAccount.increment('points_balance', { by: loyaltyTx.points_spent, transaction: t });
                            await LoyaltyTransaction.create({
                                user_id: lockedOrder.user_id,
                                order_id: lockedOrder.id,
                                points_earned: loyaltyTx.points_spent,
                                reason: 'purchase_refund',
                                description: `Restitution de ${loyaltyTx.points_spent} points suite à l'expiration de la commande #${lockedOrder.id}`
                            }, { transaction: t });
                        }
                    }

                    // 1. Changer le statut
                    lockedOrder.status = 'cancelled_refund_pending';
                    lockedOrder.cancelled_at = new Date();
                    await lockedOrder.save({ transaction: t });

                    // 2. Log l'action
                    await OrderLog.create({
                        order_id: lockedOrder.id,
                        action: 'cancelled_due_to_timeout',
                        old_status: 'partially_paid',
                        new_status: 'cancelled_refund_pending',
                        details: `Le délai de 24h a expiré pour régler le solde restant. Montant à rembourser: ${lockedOrder.total_paid} HTG.`
                    }, { transaction: t });

                    notifyAmount = lockedOrder.total_paid;
                    cancelledCount++;
                    console.log(`❌ [OrderTimeoutService] Order #${lockedOrder.id} cancelled (refund pending).`);
                });

                if (notifyAmount !== null) {
                    await notifyOrderCancelledRefundPending(order, notifyAmount);
                }
            }

            return { scanned: expiredOrders.length, expired: cancelledCount };
        } catch (error) {
            console.error('❌ [OrderTimeoutService] Error checking expired payments:', error);
            throw error;
        }
    }
}
