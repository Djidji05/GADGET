import rateLimit from 'express-rate-limit';
import db from '../models/index.js';

/**
 * Rate limiter général pour toutes les routes API
 * Limite: 1000 requêtes par 15 minutes par IP (augmenté pour le développement)
 */
export const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 1000, // Limite de 1000 requêtes par fenêtre (augmenté pour dev)
    message: {
        error: 'Trop de requêtes',
        message: 'Vous avez dépassé la limite de requêtes. Veuillez réessayer dans 15 minutes.',
        retryAfter: '15 minutes'
    },
    standardHeaders: true, // Retourne les headers `RateLimit-*`
    legacyHeaders: false, // Désactive les headers `X-RateLimit-*`
});

/**
 * Rate limiter strict pour les routes d'authentification
 * Limite: 50 tentatives par 15 minutes par IP (augmenté pour dev)
 */
export const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // Limite stricte de 5 tentatives pour empêcher les attaques par force brute
    message: {
        error: 'Trop de tentatives de connexion',
        message: 'Vous avez dépassé le nombre de tentatives autorisées. Veuillez réessayer dans 15 minutes.',
        retryAfter: '15 minutes'
    },
    skipSuccessfulRequests: true, // Ne compte pas les requêtes réussies
    standardHeaders: true,
    legacyHeaders: false,
    handler: async (req, res, next, options) => {
        try {
            // Pour éviter qu'un attaquant ne sature la base de données (DDoS sur le log),
            // nous n'enregistrons l'alerte 'brute_force' QU'UNE SEULE FOIS par fenêtre de blocage.
            // req.rateLimit.current contient le nombre de requêtes.
            if (req.rateLimit && req.rateLimit.current === options.max + 1) {
                // Loguer l'attaque par force brute dans la base de données
                await db.SecurityLog.create({
                    ip_address: req.ip || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1',
                    event_type: 'brute_force',
                    severity: 'critical',
                    description: `Blocage de l'IP après avoir dépassé la limite de tentatives d'authentification (Max: ${options.max} en 15m)`,
                    user_agent: req.headers['user-agent']
                });
            }
        } catch (error) {
            console.error('Erreur lors du log de sécurité:', error);
        }
        res.status(options.statusCode).send(options.message);
    }
});

/**
 * Rate limiter pour l'inscription (enregistrement)
 * Limite: 5 inscriptions par heure par IP
 */
export const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 heure
    max: 5, // Limite de 5 inscriptions
    message: {
        error: 'Trop d\'inscriptions',
        message: 'Vous avez dépassé la limite d\'inscriptions autorisées. Veuillez réessayer dans 1 heure.',
        retryAfter: '1 heure'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Rate limiter pour la réinitialisation de mot de passe
 * Limite: 5 demandes par 15 minutes par IP
 */
export const passwordResetLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // Limite de 5 demandes
    message: {
        error: 'Trop de demandes de réinitialisation',
        message: 'Vous avez dépassé la limite de demandes de réinitialisation. Veuillez réessayer dans 15 minutes.',
        retryAfter: '15 minutes'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Rate limiter pour les opérations de création
 * Limite: 20 créations par heure par IP
 */
export const createLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 heure
    max: 20, // Limite de 20 créations
    message: {
        error: 'Trop de créations',
        message: 'Vous avez dépassé la limite de créations. Veuillez réessayer dans 1 heure.',
        retryAfter: '1 hour'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Rate limiter pour les opérations de mise à jour/suppression
 * Limite: 30 modifications par heure par IP
 */
export const modifyLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 heure
    max: 30, // Limite de 30 modifications
    message: {
        error: 'Trop de modifications',
        message: 'Vous avez dépassé la limite de modifications. Veuillez réessayer dans 1 heure.',
        retryAfter: '1 hour'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Rate limiter pour le suivi public de commandes
 */
export const publicTrackLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: {
        error: 'Trop de requêtes',
        message: 'Trop de tentatives de suivi. Veuillez réessayer dans 15 minutes.'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Rate limiter pour les formulaires/tracking publics (newsletter, analytics)
 */
export const publicWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: {
        error: 'Trop de requêtes',
        message: 'Limite de requêtes atteinte. Veuillez réessayer plus tard.'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Rate limiter pour les endpoints de recherche/listing
 * Limite: 60 requêtes par minute par IP
 */
export const searchLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 60, // Limite de 60 requêtes
    message: {
        error: 'Trop de requêtes de recherche',
        message: 'Vous avez dépassé la limite de recherches. Veuillez réessayer dans 1 minute.',
        retryAfter: '1 minute'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Rate limiter pour les uploads de fichiers
 * Limite: 10 uploads par heure par IP
 */
export const uploadLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 heure
    max: 10, // Limite de 10 uploads
    message: {
        error: 'Trop d\'uploads',
        message: 'Vous avez dépassé la limite d\'uploads. Veuillez réessayer dans 1 heure.',
        retryAfter: '1 hour'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Rate limiter pour les Webhooks de paiement (protégé par signature HMAC/Stripe)
 * Limite: 200 requêtes par minute par IP pour absorber les pics et retries
 */
export const webhookLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 200,
    message: {
        error: 'Trop de tentatives de Webhook',
        message: 'Accès limité pour protéger l\'infrastructure.'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

export default {
    generalLimiter,
    authLimiter,
    registerLimiter,
    passwordResetLimiter,
    createLimiter,
    modifyLimiter,
    searchLimiter,
    uploadLimiter,
    webhookLimiter
};
