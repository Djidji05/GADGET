import express from 'express';
import ambassadorController from '../controllers/AmbassadorController.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { Op, fn, col } from 'sequelize';
import { User, Referral } from '../models/index.js';
import ambassadorService from '../services/AmbassadorService.js';

const router = express.Router();

/**
 * POST /api/ambassadors/apply
 */
router.post('/apply', authenticateToken, ambassadorController.apply);

/**
 * GET /api/ambassadors/stats
 */
router.get('/stats', authenticateToken, ambassadorController.getStats);

/**
 * GET /api/ambassadors — Liste des ambassadeurs (Admin)
 */
router.get('/', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const ambassadors = await User.findAll({
            where: { is_ambassador: true },
            attributes: ['id', 'name', 'email', 'phone', 'referral_code', 'status', 'created_at'],
            order: [['created_at', 'DESC']],
            limit: 100
        });

        const ambassadorIds = ambassadors.map((a) => a.id);
        const statsMap = new Map();
        if (ambassadorIds.length > 0) {
            const aggRows = await Referral.findAll({
                where: { ambassador_id: { [Op.in]: ambassadorIds } },
                attributes: [
                    'ambassador_id',
                    [fn('COUNT', col('id')), 'total_referrals'],
                    [fn('COALESCE', fn('SUM', col('commission_amount')), 0), 'total_commissions']
                ],
                group: ['ambassador_id'],
                raw: true
            });
            for (const row of aggRows) {
                statsMap.set(Number(row.ambassador_id), {
                    total_referrals: Number(row.total_referrals || 0),
                    total_commissions: Number(row.total_commissions || 0)
                });
            }
        }

        const enriched = ambassadors.map((amb) => {
            const st = statsMap.get(amb.id) || { total_referrals: 0, total_commissions: 0 };
            return {
                ...amb.toJSON(),
                ...st
            };
        });

        res.json(enriched);
    } catch (error) {
        console.error('Get ambassadors error:', error);
        res.status(500).json({ error: 'Erreur lors de la récupération des ambassadeurs' });
    }
});

/**
 * GET /api/ambassadors/:id — Détail d'un ambassadeur (Admin)
 */
router.get('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const user = await User.findByPk(req.params.id, {
            attributes: ['id', 'name', 'email', 'phone', 'referral_code', 'is_ambassador', 'status', 'created_at']
        });
        if (!user) return res.status(404).json({ error: 'Ambassadeur introuvable' });
        const stats = await ambassadorService.getStats(user.id, true);
        res.json({ ...user.toJSON(), ...stats });
    } catch (error) {
        console.error('Get ambassador error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * GET /api/ambassadors/:id/stats — Statistiques d'un ambassadeur (Admin)
 */
router.get('/:id/stats', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const stats = await ambassadorService.getStats(req.params.id, true);
        res.json(stats);
    } catch (error) {
        console.error('Get ambassador stats error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * PATCH /api/ambassadors/:id/status — Activer/désactiver le statut ambassadeur (Admin)
 */
router.patch('/:id/status', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { status } = req.body;
        const user = await User.findByPk(req.params.id);
        if (!user) return res.status(404).json({ error: 'Utilisateur introuvable' });

        const isAmbassador = status === 'active' || status === true;
        await user.update({ is_ambassador: isAmbassador });
        res.json({ message: 'Statut ambassadeur mis à jour', is_ambassador: user.is_ambassador });
    } catch (error) {
        console.error('Update ambassador status error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

export default router;
