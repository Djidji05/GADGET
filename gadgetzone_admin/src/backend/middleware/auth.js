import jwt from 'jsonwebtoken';
import { Sequelize, Op } from 'sequelize';
import { User, Role } from '../models/index.js';
import sequelize from '../config/database.js';
import { getCache, setCache } from '../config/redis.js';

// Cache pour les utilisateurs (évite de taper la DB à chaque requête)
const userCache = new Map();
const USER_CACHE_TTL = 60 * 1000; // 1 minute
const USER_CACHE_MAX_SIZE = 1000;

// Révocation serveur de JWT par timestamp (iat en secondes)
const revokedTokensBefore = new Map();
const REVOCATION_TTL_MS = 25 * 60 * 60 * 1000; // > 24h max JWT lifetime

export const invalidateUserCache = (userId) => {
  if (userId) userCache.delete(userId);
};

export const revokeUserTokens = (userId) => {
  if (!userId) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const uid = Number(userId);
  revokedTokensBefore.set(uid, { beforeSec: nowSec, expiresAt: Date.now() + REVOCATION_TTL_MS });
  setCache(`sec:revoked:${uid}`, { beforeSec: nowSec }, Math.ceil(REVOCATION_TTL_MS / 1000)).catch(() => {});
  invalidateUserCache(userId);
};

export const isTokenRevoked = async (userId, iatSec) => {
  if (!userId || !iatSec) return false;
  const uid = Number(userId);
  const entry = revokedTokensBefore.get(uid);
  if (entry) {
    if (Date.now() > entry.expiresAt) {
      revokedTokensBefore.delete(uid);
    } else if (iatSec < entry.beforeSec) {
      return true;
    }
  }
  try {
    const redisEntry = await getCache(`sec:revoked:${uid}`);
    if (redisEntry && typeof redisEntry.beforeSec === 'number') {
      revokedTokensBefore.set(uid, { beforeSec: redisEntry.beforeSec, expiresAt: Date.now() + REVOCATION_TTL_MS });
      return iatSec < redisEntry.beforeSec;
    }
  } catch {
    // Fallback to in-memory state if Redis is unavailable
  }
  return false;
};

export const clearUserCache = () => {
  userCache.clear();
};

/**
 * Middleware d'authentification JWT
 */
export const authenticateToken = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = (authHeader && authHeader.split(' ')[1]) || req.cookies.token;

    if (!token) {
      return res.status(401).json({ error: 'Accès refusé', message: 'Token requis' });
    }

    if (!process.env.JWT_SECRET) {
      throw new Error('JWT_SECRET is not configured');
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const userId = decoded.userId;

    if (decoded.purpose && decoded.purpose !== 'auth') {
      return res.status(401).json({ error: 'Accès refusé', message: 'Token invalide' });
    }

    if (await isTokenRevoked(userId, decoded.iat)) {
      return res.status(401).json({ error: 'Session expirée', message: 'Token révoqué, veuillez vous reconnecter.' });
    }

    // Vérifier l'inactivité (60 minutes)
    const INACTIVITY_TIMEOUT = 60 * 60 * 1000;
    if (decoded.lastActivity && (Date.now() - decoded.lastActivity > INACTIVITY_TIMEOUT)) {
      return res.status(401).json({ error: 'Session expirée', message: 'Inactivité prolongée', code: 'SESSION_TIMEOUT' });
    }

    // Vérifier le cache
    const cached = userCache.get(userId);
    if (cached && (Date.now() - cached.timestamp < USER_CACHE_TTL)) {
      if (cached.user.status && cached.user.status !== 'Actif') {
        userCache.delete(userId);
        return res.status(403).json({ error: 'Compte désactivé', message: 'Ce compte a été fermé ou suspendu.' });
      }
      req.user = cached.user;
      return next();
    }

    // Sinon, charger depuis la DB
    const user = await User.findByPk(userId, {
      attributes: { exclude: ['password', 'resetPasswordToken', 'resetPasswordExpires', 'two_factor_code', 'two_factor_expires'] }
    });

    if (!user) {
      return res.status(401).json({ error: 'Accès refusé', message: 'Utilisateur non trouvé' });
    }

    if (user.status && user.status !== 'Actif') {
      userCache.delete(userId);
      return res.status(403).json({ error: 'Compte désactivé', message: 'Ce compte a été fermé ou suspendu.' });
    }

    let permissions = [];
    try {
      const roleName = user.role || 'customer';
      const roleData = await Role.findOne({
        where: { name: roleName }
      });
      if (roleData) {
        permissions = roleData.permissions || [];
      }
    } catch (roleError) {
      console.error('Error fetching role permissions:', roleError);
    }

    if (userCache.size >= USER_CACHE_MAX_SIZE) {
      const oldestKey = userCache.keys().next().value;
      if (oldestKey !== undefined) userCache.delete(oldestKey);
    }

    user.permissions = permissions;

    // Mettre en cache avec permissions
    userCache.set(userId, {
      user,
      permissions,
      timestamp: Date.now()
    });

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      console.log('❌ Auth Middleware: Invalid Token', error.message);
      return res.status(401).json({
        error: 'Accès refusé',
        message: 'Token invalide'
      });
    }

    if (error.name === 'TokenExpiredError') {
      console.log('❌ Auth Middleware: Token Expired', error.expiredAt);
      return res.status(401).json({
        error: 'Accès refusé',
        message: 'Token expiré'
      });
    }

    console.error('Erreur auth middleware:', error);
    return res.status(500).json({
      error: 'Erreur serveur',
      message: 'Erreur lors de l\'authentification'
    });
  }
};

/**
 * Middleware pour vérifier si l'utilisateur a une permission spécifique
 */
export const hasPermission = (permission) => {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Non authentifié' });
    }

    // Admins have all permissions
    if (req.user.role === 'admin') {
      return next();
    }

    if (!req.user.permissions || !req.user.permissions.includes(permission)) {
      return res.status(403).json({
        error: 'Accès refusé',
        message: `Permission manquante : ${permission}`
      });
    }

    next();
  };
};

/**
 * Middleware pour vérifier le rôle admin
 */
export const requireAdmin = (req, res, next) => {
  if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'gestionnaire')) {
    return res.status(403).json({
      error: 'Accès refusé',
      message: 'Accès réservé aux administrateurs et gestionnaires.'
    });
  }
  next();
};

/**
 * Middleware réservé strictement au Super Administrateur (role === 'admin')
 */
export const requireSuperAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      error: 'Accès refusé',
      message: 'Action réservée au Super Administrateur.'
    });
  }
  next();
};

/**
 * Middleware pour vérifier le rôle vendeur (ou admin/gestionnaire)
 */
export const isSeller = (req, res, next) => {
  if (!req.user || !['seller', 'admin', 'gestionnaire'].includes(req.user.role)) {
    return res.status(403).json({
      error: 'Accès refusé',
      message: 'Compte vendeur requis'
    });
  }
  next();
};

/**
 * Middleware pour vérifier si la boutique du vendeur est active (non suspendue)
 * Doit être placé APRÈS authenticateToken
 */
export const checkStoreActive = async (req, res, next) => {
  try {
    // Lazy load Store model to avoid circular dependency if any
    const { Store } = await import('../models/index.js');

    const store = await Store.findOne({ where: { userId: req.user.id } });

    // Les admins et gestionnaires sont automatiquement rattachés à la boutique officielle Panyem
    if (req.user.role === 'admin' || req.user.role === 'gestionnaire') {
      if (store) {
        req.store = store;
      } else {
        const { getOrCreateOfficialStore } = await import('../utils/officialStoreHelper.js');
        const officialStore = await getOrCreateOfficialStore(req.user.id);
        if (officialStore) req.store = officialStore;
      }
      return next();
    }

    // Si pas de boutique, pas le droit de créer des produits (sauf si admin, déjà géré)
    if (!store) {
      return res.status(403).json({
        error: 'Accès refusé',
        message: 'Vous devez avoir une boutique pour effectuer cette action.'
      });
    }

    if (store.status === 'suspended') {
      return res.status(403).json({
        error: 'Boutique suspendue',
        message: 'Votre boutique est suspendue. Vous ne pouvez pas ajouter ou modifier des produits ou des ventes. Veuillez contacter le support.',
        code: 'STORE_SUSPENDED'
      });
    }

    if (store.status !== 'active') {
      return res.status(403).json({
        error: 'Boutique non active',
        message: `Votre boutique est en statut : ${store.status}. Attendez l'approbation.`,
        code: 'STORE_NOT_ACTIVE'
      });
    }

    req.store = store; // Attach store to request for convenience
    next();
  } catch (error) {
    console.error('Error in checkStoreActive:', error);
    return res.status(500).json({ error: 'Erreur serveur lors de la vérification du statut boutique' });
  }
};

/**
 * Middleware optionnel (n'échoue pas si pas de token)
 */
export const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    // Check Authorization Header OR Cookie
    const token = (authHeader && authHeader.split(' ')[1]) || req.cookies.token;

    if (token) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if ((decoded.purpose && decoded.purpose !== 'auth') || (await isTokenRevoked(decoded.userId, decoded.iat))) {
        return next();
      }
      const user = await User.findByPk(decoded.userId, {
        attributes: { exclude: ['password', 'resetPasswordToken', 'resetPasswordExpires', 'two_factor_code', 'two_factor_expires'] }
      });

      if (user && (!user.status || user.status === 'Actif')) {
        req.user = user;
      }
    }

    next();
  } catch (error) {
    // Ignorer les erreurs pour l'auth optionnelle
    next();
  }
};
