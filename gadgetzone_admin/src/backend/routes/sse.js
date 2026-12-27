import express from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { User } from '../models/index.js';
import { authenticateToken, isTokenRevoked } from '../middleware/auth.js';
import { getCache, setCache, delCache } from '../config/redis.js';
import { addConnection, removeConnection } from '../utils/sseManager.js';

const router = express.Router();

// Tickets SSE éphémères à usage unique (évite d'exposer le JWT dans l'URL)
const sseTickets = new Map();
const SSE_TICKET_TTL_MS = 30 * 1000;

/**
 * POST /api/sse/ticket — Génère un ticket SSE à usage unique (valable 30s)
 */
router.post('/ticket', authenticateToken, async (req, res) => {
    const ticket = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    // Nettoyage opportuniste des tickets expirés
    for (const [k, v] of sseTickets.entries()) {
        if (now > v.expiresAt) sseTickets.delete(k);
    }
    const payload = { userId: req.user.id, expiresAt: now + SSE_TICKET_TTL_MS };
    sseTickets.set(ticket, payload);
    await setCache(`sec:sse_ticket:${ticket}`, payload, Math.ceil(SSE_TICKET_TTL_MS / 1000)).catch(() => {});
    res.json({ ticket });
});

/**
 * GET /api/sse/stream — Connexion SSE persistante
 * Authentification via cookie HttpOnly `token` ou ticket éphémère à usage unique `?ticket=`.
 */
router.get('/stream', async (req, res) => {
    let userId;

    const rawTicket = typeof req.query.ticket === 'string' ? req.query.ticket : null;
    if (rawTicket) {
        let entry = sseTickets.get(rawTicket);
        sseTickets.delete(rawTicket); // Usage unique
        if (!entry) {
            entry = await getCache(`sec:sse_ticket:${rawTicket}`).catch(() => null);
        }
        delCache(`sec:sse_ticket:${rawTicket}`).catch(() => {});
        if (!entry || Date.now() > entry.expiresAt) {
            return res.status(401).json({ error: 'Ticket SSE invalide ou expiré' });
        }
        userId = entry.userId;
    } else if (req.cookies?.token) {
        try {
            const decoded = jwt.verify(req.cookies.token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
            if (!decoded?.userId || (await isTokenRevoked(decoded.userId, decoded.iat))) {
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
    } else {
        return res.status(401).json({ error: 'Authentification requise' });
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
