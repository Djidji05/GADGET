import express from 'express';
import rateLimit from 'express-rate-limit';
import AIController from '../controllers/AIController.js';
import { authenticateToken, isSeller, optionalAuth } from '../middleware/auth.js';

const router = express.Router();

const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Limite de requêtes IA atteinte. Veuillez patienter quelques minutes.' }
});

/**
 * POST /api/ai/chat
 * Endpoint pour l'assistant IA client (boutique publique)
 */
router.post('/chat', aiLimiter, optionalAuth, AIController.handleChat);

/**
 * POST /api/ai/seller-chat
 * Endpoint pour l'assistant IA Vendeur (espace seller)
 */
router.post('/seller-chat', aiLimiter, authenticateToken, isSeller, AIController.handleSellerChat);

/**
 * GET /api/ai/suggestions
 * Récupère des suggestions de questions basées sur le contexte
 */
router.get('/suggestions', AIController.getSuggestions);

export default router;
