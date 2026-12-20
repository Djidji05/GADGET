import express from 'express';
import jwt from 'jsonwebtoken';
import { User } from '../models/index.js';
import { addConnection, removeConnection } from '../utils/sseManager.js';

const router = express.Router();

/**
 * GET /api/sse/stream — Connexion SSE persistante
 * Préfère le cookie HttpOnly `token`, avec fallback query param pour compatibilité EventSource.
 */
router.get('/stream', async (req, res) => {
    const token = req.cookies?.token || req.query.token;
    if (!token) {
        return res.status(401).json({ error: 'Token requis' });
    }

    let userId;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
        if (!decoded?.userId) {
            return res.status(401).json({ error: 'Token invalide' });
        }
        const INACTIVITY_TIMEOUT = 60 * 60 * 1000;
        if (decoded.lastActivity && (Date.now() - decoded.lastActivity > INACTIVITY_TIMEOUT)) {
            return res.status(401).json({ error: 'Session expirée' });
        }
        const user = await User.findByPk(decoded.userId, { attributes: ['id', 'status'] });
        if (!user || (user.status && user.status !== 'Actif')) {
            return res.status(403).json({ error: 'Compte désactivé ou introuvable' });
        }
        userId = user.id;
    } catch {
        return res.status(401).json({ error: 'Token invalide' });
    }

    // Headers SSE obligatoires
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Désactiver le buffering Nginx
    res.flushHeaders();

    // Enregistrer la connexion (avec plafond par utilisateur)
    addConnection(userId, res);

    // Message de bienvenue
    res.write(`event: connected\ndata: ${JSON.stringify({ userId, ts: Date.now() })}\n\n`);

    // Nettoyage quand le client se déconnecte
    req.on('close', () => {
        removeConnection(userId, res);
        console.log(`📡 SSE: User ${userId} disconnected`);
    });
});

export default router;
