import express from 'express';
import Newsletter from '../models/Newsletter.js';
import { Op } from 'sequelize';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { publicWriteLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();

// Subscribe to newsletter
router.post('/subscribe', publicWriteLimiter, async (req, res) => {
    try {
        const { email } = req.body;

        if (!email || !email.includes('@')) {
            return res.status(400).json({ message: 'Email invalide' });
        }

        // Check if already subscribed
        const existing = await Newsletter.findOne({ where: { email } });

        if (existing) {
            if (existing.isActive) {
                return res.status(400).json({ message: 'Cet email est déjà inscrit à notre newsletter' });
            } else {
                // Reactivate subscription
                existing.isActive = true;
                existing.subscribedAt = new Date();
                existing.unsubscribedAt = null;
                await existing.save();
                return res.json({ message: 'Votre inscription a été réactivée avec succès !' });
            }
        }

        // Create new subscription
        await Newsletter.create({ email });

        res.status(201).json({
            message: 'Merci pour votre inscription ! Vous recevrez bientôt nos offres exclusives.'
        });
    } catch (error) {
        console.error('Newsletter subscription error:', error);
        res.status(500).json({ message: 'Erreur lors de l\'inscription' });
    }
});

// Unsubscribe from newsletter (réponse uniforme anti-énumération + rate limit)
router.post('/unsubscribe', publicWriteLimiter, async (req, res) => {
    try {
        const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : '';
        if (!email || !email.includes('@')) {
            return res.status(400).json({ message: 'Email invalide' });
        }

        const subscription = await Newsletter.findOne({ where: { email } });

        if (subscription && subscription.isActive) {
            subscription.isActive = false;
            subscription.unsubscribedAt = new Date();
            await subscription.save();
        }

        res.json({ message: 'Si cet email était inscrit, il a été désinscrit avec succès.' });
    } catch (error) {
        console.error('Newsletter unsubscribe error:', error);
        res.status(500).json({ message: 'Erreur lors de la désinscription' });
    }
});

// Get all subscribers (admin only)
router.get('/subscribers', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const subscribers = await Newsletter.findAll({
            where: { isActive: true },
            order: [['subscribedAt', 'DESC']]
        });

        res.json({
            count: subscribers.length,
            subscribers: subscribers.map(s => ({
                id: s.id,
                email: s.email,
                subscribedAt: s.subscribedAt
            }))
        });
    } catch (error) {
        console.error('Get subscribers error:', error);
        res.status(500).json({ message: 'Erreur lors de la récupération des abonnés' });
    }
});

// Get newsletter stats (admin only)
router.get('/stats', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const totalSubscribers = await Newsletter.count();
        const activeSubscribers = await Newsletter.count({ where: { isActive: true } });
        const inactiveSubscribers = await Newsletter.count({ where: { isActive: false } });

        // Get recent subscribers (last 30 days)
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const recentSubscribers = await Newsletter.count({
            where: {
                subscribedAt: {
                    [Op.gte]: thirtyDaysAgo
                }
            }
        });

        res.json({
            totalSubscribers,
            activeSubscribers,
            inactiveSubscribers,
            recentSubscribers
        });
    } catch (error) {
        console.error('Get newsletter stats error:', error);
        res.status(500).json({ message: 'Erreur lors de la récupération des statistiques' });
    }
});

// Export subscribers as CSV (admin only)
router.get('/export', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const subscribers = await Newsletter.findAll({
            where: { isActive: true },
            order: [['subscribedAt', 'DESC']]
        });

        const escapeCsv = (val) => {
            let s = String(val ?? '');
            if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
            return `"${s.replace(/"/g, '""')}"`;
        };

        let csv = 'ID,Email,DateInscription\n';
        subscribers.forEach(s => {
            csv += `${s.id},${escapeCsv(s.email)},${escapeCsv(s.subscribedAt)}\n`;
        });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="newsletter_subscribers.csv"');
        res.send(csv);
    } catch (error) {
        console.error('Export newsletter error:', error);
        res.status(500).json({ message: 'Erreur lors de l\'exportation des abonnés' });
    }
});

export default router;
