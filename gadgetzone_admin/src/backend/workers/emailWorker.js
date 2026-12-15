import { Worker } from 'bullmq';
import dotenv from 'dotenv';
import { workerLogger } from '../utils/logger.js';
import { sendEmail, emailTemplates } from '../services/emailService.js';

dotenv.config();

const useRedisWorkers = Boolean(process.env.REDIS_HOST) && process.env.NODE_ENV !== 'test';

const connection = {
    host: process.env.REDIS_HOST || 'localhost',
    port: Number(process.env.REDIS_PORT) || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null, // Required for BullMQ
    enableOfflineQueue: false
};

const emailWorker = useRedisWorkers ? new Worker('email-queue', async (job) => {
    workerLogger.info(`📧 Processing email job ${job.id}: ${job.name}`);
    const { to, subject, html, text, data } = job.data || {};

    try {
        if (!to) {
            workerLogger.warn(`⚠️ Skipping email job ${job.id}: missing recipient`);
            return;
        }

        let templatePayload;
        if (html) {
            templatePayload = { subject: subject || 'Notification Panyem', html, text };
        } else if (job.name === 'order-confirmation' && data?.orderId) {
            templatePayload = emailTemplates.orderConfirmation
                ? emailTemplates.orderConfirmation(data.customerName || 'Client', data.orderId, data.total)
                : {
                    subject: subject || `Confirmation de commande #${data.orderId}`,
                    html: `<p>Bonjour ${String(data.customerName || 'Client').replace(/[<>&"']/g, '')},</p><p>Votre commande #${Number(data.orderId)} d'un montant de ${Number(data.total || 0)} HTG a été confirmée.</p>`
                };
        } else {
            templatePayload = {
                subject: subject || 'Notification Panyem',
                html: `<p>${String(text || subject || 'Notification Panyem').replace(/[<>&"']/g, '')}</p>`
            };
        }

        await sendEmail(to, templatePayload);
        workerLogger.info(`✅ Email sent to ${to}`);
    } catch (error) {
        workerLogger.error(`❌ Failed to send email ${job.id}`, error);
        throw error; // Let BullMQ handle retries
    }
}, { connection }) : null;

if (emailWorker) {
    emailWorker.on('completed', (job) => {
        workerLogger.info(`🎊 Email job ${job.id} completed successfully`);
    });

    emailWorker.on('failed', (job, err) => {
        workerLogger.error(`💀 Email job ${job.id} failed`, err);
    });
} else {
    console.log('🔇 Email Worker: Skipped initialization (Redis not configured)');
}

export default emailWorker;
