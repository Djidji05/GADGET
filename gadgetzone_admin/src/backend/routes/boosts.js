import express from 'express';
import rateLimit from 'express-rate-limit';
import { Boost, Product, sequelize } from '../models/index.js';

const router = express.Router();

const boostTrackLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Trop de requêtes de suivi publicitaire.' }
});

// Déduplication bornée par (boostId, IP, action) pour bloquer l'épuisement de budget (ad-fraud)
const recentEvents = new Map();
const MAX_TRACK_ENTRIES = 10000;
const IMPRESSION_TTL_MS = 5 * 60 * 1000;
const CLICK_TTL_MS = 15 * 60 * 1000;

const isDuplicateBoostEvent = (boostId, ip, action, ttlMs) => {
    const now = Date.now();
    const key = `${action}:${boostId}:${ip || 'unknown'}`;
    const expiresAt = recentEvents.get(key);
    if (expiresAt && expiresAt > now) {
        return true;
    }
    if (recentEvents.size >= MAX_TRACK_ENTRIES) {
        for (const [k, exp] of recentEvents.entries()) {
            if (exp <= now || recentEvents.size >= MAX_TRACK_ENTRIES) {
                recentEvents.delete(k);
                if (recentEvents.size < MAX_TRACK_ENTRIES * 0.9) break;
            }
        }
    }
    recentEvents.set(key, now + ttlMs);
    return false;
};

/**
 * POST /api/boosts/:id/impression
 * Enregistrer une impression (affichage) sur un produit sponsorisé
 */
router.post('/:id/impression', boostTrackLimiter, async (req, res) => {
    try {
        const { id } = req.params;
        if (isDuplicateBoostEvent(id, req.ip, 'impression', IMPRESSION_TTL_MS)) {
            return res.json({ success: true, deduplicated: true });
        }
        
        await sequelize.transaction(async (t) => {
            const boost = await Boost.findByPk(id, {
                transaction: t,
                lock: t.LOCK.UPDATE
            });

            if (!boost || boost.status !== 'active') return;

            // Incrémenter les impressions
            boost.impressions += 1;

            if (boost.cost_model === 'cpm') {
                const cost = Number(boost.cost_per_thousand_impressions || 20.00) / 1000;
                boost.spent = Number(boost.spent) + cost;
            }

            // Vérifier si le budget est épuisé ou si la date de fin est dépassée
            const now = new Date();
            const isExpired = boost.endsAt && now > new Date(boost.endsAt);
            const isBudgetExhausted = boost.budget && Number(boost.spent) >= Number(boost.budget);

            if (isBudgetExhausted || isExpired) {
                boost.status = 'expired';
                
                // Désactiver le sponsoring du produit
                await Product.update(
                    { is_sponsored: false },
                    { where: { id: boost.productId }, transaction: t }
                );
            }

            await boost.save({ transaction: t });
        });

        res.json({ success: true });
    } catch (error) {
        console.error('❌ Boost impression error:', error.message);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * POST /api/boosts/:id/click
 * Enregistrer un clic sur un produit sponsorisé
 */
router.post('/:id/click', boostTrackLimiter, async (req, res) => {
    try {
        const { id } = req.params;
        if (isDuplicateBoostEvent(id, req.ip, 'click', CLICK_TTL_MS)) {
            return res.json({ success: true, deduplicated: true });
        }

        await sequelize.transaction(async (t) => {
            const boost = await Boost.findByPk(id, {
                transaction: t,
                lock: t.LOCK.UPDATE
            });

            if (!boost || boost.status !== 'active') return;

            // Incrémenter les clics
            boost.clicks += 1;

            if (boost.cost_model === 'cpc') {
                const cost = Number(boost.cost_per_click || 5.00);
                boost.spent = Number(boost.spent) + cost;
            }

            // Vérifier si le budget est épuisé ou si la date de fin est dépassée
            const now = new Date();
            const isExpired = boost.endsAt && now > new Date(boost.endsAt);
            const isBudgetExhausted = boost.budget && Number(boost.spent) >= Number(boost.budget);

            if (isBudgetExhausted || isExpired) {
                boost.status = 'expired';

                // Désactiver le sponsoring du produit
                await Product.update(
                    { is_sponsored: false },
                    { where: { id: boost.productId }, transaction: t }
                );
            }

            await boost.save({ transaction: t });
        });

        res.json({ success: true });
    } catch (error) {
        console.error('❌ Boost click error:', error.message);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

export default router;
