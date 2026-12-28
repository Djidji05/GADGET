import { Worker, Queue } from 'bullmq';
import { Op } from 'sequelize';
import dotenv from 'dotenv';
import { workerLogger } from '../utils/logger.js';
import monCashService from '../services/moncash.service.js';
import { Order, Boost, Product } from '../models/index.js';
import PaymentService from '../services/PaymentService.js';

dotenv.config();

const useRedisWorkers = Boolean(process.env.REDIS_HOST) && process.env.NODE_ENV !== 'test';

const connection = {
    host: process.env.REDIS_HOST || 'localhost',
    port: Number(process.env.REDIS_PORT) || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null
};

const paymentService = new PaymentService();

const reconciliationWorker = useRedisWorkers ? new Worker('reconciliation-queue', async (job) => {
    workerLogger.info(`🔄 Starting Payment Reconciliation Job ${job.id}`);

    try {
        // 1. Find pending orders between 15m and 48h old (bounded batch to avoid unbounded scans)
        const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
        const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
        const pendingOrders = await Order.findAll({
            where: {
                status: { [Op.in]: ['payment_pending', 'partially_paid'] },
                created_at: { [Op.between]: [fortyEightHoursAgo, fifteenMinutesAgo] }
            },
            order: [['created_at', 'DESC']],
            limit: 50
        });

        workerLogger.info(`📦 Found ${pendingOrders.length} pending orders to reconcile.`);

        for (const order of pendingOrders) {
            try {
                workerLogger.info(`🔍 Checking MonCash status for order: #${order.id}`);
                const success = await paymentService.verifyPaymentStatic(order.id);
                if (success) {
                    workerLogger.info(`✅ Payment confirmed for order ${order.id}.`);
                }
            } catch (err) {
                workerLogger.error(`❌ Error reconciling order ${order.id}`, err);
            }
        }

        // 2. Reconcile Pending Boosts
        const pendingBoosts = await Boost.findAll({
            where: {
                status: 'pending',
                created_at: { [Op.lt]: fifteenMinutesAgo }
            }
        });

        workerLogger.info(`🚀 Found ${pendingBoosts.length} pending boosts to reconcile.`);

        for (const boost of pendingBoosts) {
            try {
                workerLogger.info(`🔍 Checking MonCash status for boost: ${boost.id}`);
                const success = await paymentService.verifyPaymentStatic(`BOOST_${boost.id}`);
                if (success) {
                    workerLogger.info(`✅ Payment confirmed for boost ${boost.id}. Activated.`);
                }
            } catch (err) {
                workerLogger.error(`❌ Error reconciling boost ${boost.id}`, err);
            }
        }

        // 3. AUTO-EXPIRATION: Find active boosts that should be expired
        const now = new Date();
        const expiredBoosts = await Boost.findAll({
            where: {
                status: 'active',
                endsAt: { [Op.lt]: now }
            }
        });

        workerLogger.info(`⌛ Found ${expiredBoosts.length} active boosts to expire.`);

        for (const boost of expiredBoosts) {
            try {
                workerLogger.info(`📉 Expiring boost ${boost.id} for product ${boost.productId}`);

                // Update boost status
                await boost.update({
                    status: 'expired',
                    updated_at: now
                });

                // Remove sponsored flag from product
                await Product.update(
                    { is_sponsored: false },
                    { where: { id: boost.productId } }
                );

                workerLogger.info(`✅ Boost ${boost.id} expired successfully.`);
            } catch (err) {
                workerLogger.error(`❌ Error expiring boost ${boost.id}`, err);
            }
        }

        workerLogger.info('🏁 Reconciliation job finished.');
    } catch (error) {
        workerLogger.error('💀 Global reconciliation error', error);
        throw error;
    }
}, { connection }) : null;

if (reconciliationWorker) {
    reconciliationWorker.on('failed', (job, err) => {
        workerLogger.error(`💀 Reconciliation job ${job.id} failed`, err);
    });
} else {
    console.log('🔇 Reconciliation Worker: Skipped initialization (Redis unavailable)');
}

export default reconciliationWorker;
