import express from 'express';
import { Payout, Store, User, Wallet } from '../models/index.js';
import db from '../models/index.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { createNotification } from '../utils/notificationHelper.js';
import { sendEmail, emailTemplates } from '../services/emailService.js';

const router = express.Router();

/**
 * GET /api/admin/payouts
 * Liste toutes les demandes de retrait
 */
router.get('/', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { status, limit = 50, offset = 0 } = req.query;
        const where = {};
        if (status && status !== 'all') {
            where.status = status;
        }

        const { count, rows } = await Payout.findAndCountAll({
            where,
            include: [{
                model: Store,
                as: 'store',
                attributes: ['id', 'name', 'logoUrl']
            }],
            order: [['created_at', 'DESC']],
            limit: parseInt(limit),
            offset: parseInt(offset)
        });

        res.json({
            payouts: rows,
            total: count,
            pagination: {
                limit: parseInt(limit),
                offset: parseInt(offset),
                total: count
            }
        });
    } catch (error) {
        console.error('Get admin payouts error:', error);
        res.status(500).json({ error: 'Erreur serveur lors de la récupération des paiements' });
    }
});

/**
 * PUT /api/admin/payouts/:id/approve
 * Approuve une demande de retrait
 */
router.put('/:id/approve', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        let updatedPayout = null;
        let payoutStore = null;

        // ✅ Transaction atomique avec verrouillage FOR UPDATE (sans LEFT JOIN pour compatibilité PostgreSQL)
        await db.sequelize.transaction(async (t) => {
            const payout = await Payout.findByPk(id, {
                transaction: t,
                lock: t.LOCK.UPDATE
            });

            if (!payout) {
                const err = new Error('Paiement non trouvé');
                err.statusCode = 404;
                throw err;
            }

            if (payout.status !== 'pending') {
                const err = new Error('Seuls les paiements en attente peuvent être approuvés');
                err.statusCode = 400;
                throw err;
            }

            payoutStore = await Store.findByPk(payout.storeId, { transaction: t });

            const wallet = await Wallet.findOne({
                where: { storeId: payout.storeId },
                transaction: t,
                lock: t.LOCK.UPDATE
            });

            if (!wallet) {
                const err = new Error('Portefeuille introuvable pour la boutique.');
                err.statusCode = 400;
                throw err;
            }

            if (Number(wallet.available_balance) < Number(payout.amount)) {
                const err = new Error(`Solde insuffisant dans le portefeuille de la boutique. Solde disponible : ${wallet.available_balance} HTG.`);
                err.statusCode = 400;
                throw err;
            }

            await wallet.decrement('available_balance', { by: Number(payout.amount), transaction: t });
            await wallet.update({ last_payout_at: new Date() }, { transaction: t });

            payout.status = 'completed';
            payout.reference = req.body.reference || payout.reference;
            payout.adminNote = req.body.adminNote || payout.adminNote;
            payout.processedAt = new Date();
            await payout.save({ transaction: t });

            updatedPayout = payout;
        });

        const payout = updatedPayout;


        // Notifier le vendeur
        if (payoutStore && payoutStore.userId) {
            const userId = payoutStore.userId;
            await createNotification(
                userId,
                'success',
                '💸 Retrait traité',
                `Votre demande de retrait de ${payout.amount} HTG a été traitée avec succès.`,
                {
                    relatedId: payout.id,
                    relatedType: 'payout'
                }
            );

            try {
                const vendorUser = await User.findByPk(userId);
                if (vendorUser && vendorUser.email) {
                    const template = emailTemplates.vendorPayoutApproved(
                        vendorUser.name || payoutStore.name || 'Vendeur',
                        payout.amount,
                        payout.method || 'MonCash'
                    );
                    await sendEmail(vendorUser.email, template);
                }
            } catch (mailErr) {
                console.error('Error sending payout approved email:', mailErr);
            }
        }

        res.json({ message: 'Paiement approuvé', payout });
    } catch (error) {
        console.error('Approve payout error:', error);
        const status = error.statusCode || (error.message.includes('Solde insuffisant') || error.message.includes('Portefeuille introuvable') ? 400 : 500);
        res.status(status).json({ error: error.message });
    }
});

/**
 * PUT /api/admin/payouts/:id/reject
 * Rejette une demande de retrait
 */
router.put('/:id/reject', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { reason } = req.body;
        let updatedPayout = null;
        let payoutStore = null;

        await db.sequelize.transaction(async (t) => {
            const payout = await Payout.findByPk(id, {
                transaction: t,
                lock: t.LOCK.UPDATE
            });

            if (!payout) {
                const err = new Error('Paiement non trouvé');
                err.statusCode = 404;
                throw err;
            }

            if (payout.status !== 'pending') {
                const err = new Error('Seuls les paiements en attente peuvent être rejetés');
                err.statusCode = 400;
                throw err;
            }

            payoutStore = await Store.findByPk(payout.storeId, { transaction: t });

            payout.status = 'failed';
            payout.adminNote = reason || payout.adminNote;
            payout.processedAt = new Date();
            await payout.save({ transaction: t });
            updatedPayout = payout;
        });

        const payout = updatedPayout;

        // Notifier le vendeur
        if (payoutStore && payoutStore.userId) {
            const userId = payoutStore.userId;
            await createNotification(
                userId,
                'error',
                '❌ Retrait rejeté',
                `Votre demande de retrait de ${payout.amount} HTG a été rejetée. Raison: ${reason || 'Non spécifiée'}`,
                {
                    relatedId: payout.id,
                    relatedType: 'payout'
                }
            );

            try {
                const vendorUser = await User.findByPk(userId);
                if (vendorUser && vendorUser.email) {
                    const template = emailTemplates.vendorPayoutRejected(
                        vendorUser.name || payout.store.name || 'Vendeur',
                        payout.amount,
                        reason
                    );
                    await sendEmail(vendorUser.email, template);
                }
            } catch (mailErr) {
                console.error('Error sending payout rejected email:', mailErr);
            }
        }

        res.json({ message: 'Paiement rejeté', payout });
    } catch (error) {
        console.error('Reject payout error:', error);
        res.status(error.statusCode || 500).json({ error: error.message || 'Erreur serveur lors du rejet du paiement' });
    }
});

export default router;
