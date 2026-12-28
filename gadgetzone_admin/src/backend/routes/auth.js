import express from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { Sequelize, Op } from 'sequelize';
import { User, Order, SecurityLog } from '../models/index.js';
import { authenticateToken, requireAdmin, requireSuperAdmin, invalidateUserCache, revokeUserTokens } from '../middleware/auth.js';
import { notifyNewSystemUser } from '../utils/notificationHelper.js';
import {
  validateRegister,
  validateLogin,
  validatePasswordChange,
  validateProfileUpdate
} from '../middleware/validation.js';
import { authLimiter, registerLimiter, passwordResetLimiter } from '../middleware/rateLimiter.js';
import crypto from 'crypto';
import { sendEmail } from '../services/emailService.js';

const router = express.Router();

const getCookieOptions = (includeMaxAge = true) => {
  const opts = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax'
  };
  if (includeMaxAge) {
    opts.maxAge = 24 * 60 * 60 * 1000;
  }
  if (process.env.COOKIE_DOMAIN && process.env.COOKIE_DOMAIN.trim() !== '') {
    opts.domain = process.env.COOKIE_DOMAIN.trim();
  }
  return opts;
};

/**
 * POST /api/auth/register
 * Inscription d'un nouvel utilisateur
 */
router.post('/register', registerLimiter, validateRegister, async (req, res) => {
  try {
    const { firstName, lastName, email, password, phone } = req.body;
    // Forcer le rôle 'customer' pour l'inscription publique
    const role = 'customer';

    // Validation
    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({
        error: 'Champs requis',
        message: 'Prénom, nom, email et mot de passe sont requis'
      });
    }

    // === Lire la politique de mot de passe depuis les paramètres de sécurité ===
    try {
      const Setting = (await import('../models/Setting.js')).default;
      const securitySettings = await Setting.findAll({ where: { category: 'security' } });
      const sec = {};
      securitySettings.forEach(s => { sec[s.key] = s.value; });

      const minLength = parseInt(sec.min_password_length || '8');
      const requireUppercase = (sec.require_uppercase || 'true') === 'true';
      const requireNumbers = (sec.require_numbers || 'true') === 'true';
      const requireSpecialChars = (sec.require_special_chars || 'false') === 'true';

      const policyErrors = [];
      if (password.length < minLength) {
        policyErrors.push(`Le mot de passe doit contenir au moins ${minLength} caractères`);
      }
      if (requireUppercase && !/[A-Z]/.test(password)) {
        policyErrors.push('Le mot de passe doit contenir au moins une lettre majuscule');
      }
      if (requireNumbers && !/[0-9]/.test(password)) {
        policyErrors.push('Le mot de passe doit contenir au moins un chiffre');
      }
      if (requireSpecialChars && !/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
        policyErrors.push('Le mot de passe doit contenir au moins un caractère spécial');
      }

      if (policyErrors.length > 0) {
        return res.status(400).json({
          error: 'Mot de passe invalide',
          message: policyErrors[0],
          errors: policyErrors
        });
      }
    } catch (policyErr) {
      console.warn('[Auth] Could not load password policy, using defaults:', policyErr.message);
    }
    // === Fin validation politique ===

    // Combiner firstName et lastName pour le nom complet
    const name = `${firstName.trim()} ${lastName.trim()}`;
    const cleanEmail = String(email).trim().toLowerCase();

    // Vérifier si l'utilisateur existe déjà
    const existingUser = await User.findOne({ where: { email: cleanEmail } });
    if (existingUser) {
      return res.status(409).json({
        error: 'Email existe déjà',
        message: 'Un compte avec cet email existe déjà'
      });
    }

    // Hasher le mot de passe
    const saltRounds = 12;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // Créer l'utilisateur
    const user = await User.create({
      name,
      email: cleanEmail,
      password: hashedPassword,
      role,
      phone
    });

    // Créer le token
    const token = jwt.sign(
      {
        userId: user.id,
        email: user.email,
        role: user.role,
        lastActivity: Date.now()
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    // Retourner les infos utilisateur (sans mot de passe)
    const userResponse = {
      id: user.id,
      name: user.name,
      firstName,
      lastName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      is_ambassador: user.is_ambassador,
      referral_code: user.referral_code,
      created_at: user.created_at
    };

    // Set HttpOnly Cookie
    res.cookie('token', token, getCookieOptions(true));

    res.status(201).json({
      message: 'Utilisateur créé avec succès',
      token,
      user: userResponse,
      customer: userResponse
    });

    // 📧 Envoi de l'email de bienvenue (en arrière-plan)
    try {
      const { emailTemplates } = await import('../services/emailService.js');
      if (emailTemplates.welcomeUser) {
        const welcome = emailTemplates.welcomeUser(firstName, user.email);
        sendEmail(user.email, welcome).catch(e => console.error('Error sending welcome email:', e));
      }
    } catch (e) {
      console.error('Could not send welcome email:', e);
    }

  } catch (error) {
    console.error('Erreur inscription:', error);
    res.status(500).json({
      error: 'Erreur serveur',
      message: 'Erreur lors de la création de l\'utilisateur'
    });
  }
});

/**
 * POST /api/auth/login
 * Connexion d'un utilisateur
 */
router.post('/login', authLimiter, validateLogin, async (req, res) => {
  try {
    const { email, password } = req.body;
    const cleanEmail = String(email || '').trim().toLowerCase();

    // Trouver l'utilisateur (par email minuscules ou tel quel)
    const user = await User.findOne({ where: { email: cleanEmail } }) 
              || await User.findOne({ where: { email: String(email || '').trim() } });

    if (!user) {
      try {
        await SecurityLog.create({
          ip_address: req.ip || req.socket?.remoteAddress || '127.0.0.1',
          event_type: 'failed_login',
          severity: 'low',
          description: `Tentative de connexion échouée avec un email inexistant (${cleanEmail})`,
          user_agent: req.headers['user-agent']
        });
      } catch (logErr) {
        console.warn('SecurityLog Warning:', logErr.message);
      }

      return res.status(401).json({
        error: 'Identifiants invalides',
        message: 'Email ou mot de passe incorrect'
      });
    }

    // Vérifier si le compte est créé via OAuth Google sans mot de passe (réponse générique anti-énumération)
    if (!user.password) {
      return res.status(401).json({
        error: 'Identifiants invalides',
        message: 'Email ou mot de passe incorrect'
      });
    }

    // Vérifier le mot de passe
    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      try {
        await SecurityLog.create({
          ip_address: req.ip || req.socket?.remoteAddress || '127.0.0.1',
          event_type: 'failed_login',
          severity: 'medium',
          description: `Tentative de connexion échouée (mot de passe incorrect pour ${cleanEmail})`,
          user_agent: req.headers['user-agent']
        });
      } catch (logErr) {
        console.warn('SecurityLog Warning:', logErr.message);
      }

      return res.status(401).json({
        error: 'Identifiants invalides',
        message: 'Email ou mot de passe incorrect'
      });
    }

    // Vérifier que le compte est actif
    if (user.status && user.status !== 'Actif') {
      return res.status(403).json({
        error: 'Compte désactivé',
        message: 'Ce compte a été désactivé ou fermé.'
      });
    }

    // Les customers, sellers, admins et gestionnaires peuvent se connecter
    if (!['admin', 'gestionnaire', 'seller', 'customer'].includes(user.role)) {
      return res.status(403).json({
        error: 'Accès refusé',
        message: 'Ce compte n\'est pas autorisé à se connecter.'
      });
    }

    // 🔒 VÉRIFICATION 2FA (par utilisateur OU politique globale admin dans Paramètres → Sécurité)
    let require2FAForUser = Boolean(user.two_factor_enabled);
    if (!require2FAForUser && ['admin', 'gestionnaire'].includes(user.role)) {
      try {
        const Setting = (await import('../models/Setting.js')).default;
        const global2fa = await Setting.findOne({ where: { category: 'security', key: 'two_factor_enabled' } });
        if (global2fa && String(global2fa.value) === 'true') {
          require2FAForUser = true;
        }
      } catch {
        // Ignore si la table settings n'est pas encore initialisée
      }
    }

    if (require2FAForUser) {
      const code = crypto.randomInt(100000, 1000000).toString();
      const expires = new Date(Date.now() + 10 * 60 * 1000); // 10 mins

      await user.update({
        two_factor_code: hashSecret(code),
        two_factor_expires: expires
      });

      const preAuthToken = jwt.sign(
        { userId: user.id, email: user.email, purpose: '2fa_pending' },
        process.env.JWT_SECRET,
        { expiresIn: '10m' }
      );

      // Envoyer l'email
      try {
        const { emailTemplates } = await import('../services/emailService.js');
        const template = emailTemplates.twoFactor(code);
        sendEmail(user.email, template);
      } catch (e) {
        console.error('2FA Email Error:', e);
      }

      return res.json({
        require2FA: true,
        email: user.email,
        preAuthToken,
        message: 'Un code de vérification a été envoyé à votre adresse email.'
      });
    }

    // Créer le token (si pas de 2FA)
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET is not configured');
    }
    const token = jwt.sign(
      {
        userId: user.id,
        email: user.email,
        role: user.role,
        lastActivity: Date.now()
      },
      jwtSecret,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    // Retourner les infos utilisateur (sans mot de passe)
    const [firstName, lastName] = user.name ? user.name.split(' ') : ['', ''];

    // Check if user has a store
    let store = null;
    try {
      const { Store } = await import('../models/index.js');
      store = await Store.findOne({ where: { userId: user.id } });
    } catch (sErr) {
      console.warn('Store fetch warning on login:', sErr.message);
    }

    const userResponse = {
      id: user.id,
      name: user.name,
      firstName,
      lastName,
      email: user.email,
      role: user.role,
      is_ambassador: user.is_ambassador,
      referral_code: user.referral_code,
      created_at: user.created_at,
      storeStatus: store ? store.status : null,
      storeId: store ? store.id : null,
      hasPassword: Boolean(user.password)
    };

    // Set HttpOnly Cookie
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000 // 24h
    };
    if (process.env.COOKIE_DOMAIN) {
      cookieOptions.domain = process.env.COOKIE_DOMAIN;
    }
    res.cookie('token', token, cookieOptions);

    res.json({
      message: 'Connexion réussie',
      token,
      user: userResponse,
      customer: userResponse
    });

  } catch (error) {
    console.error('❌ Erreur connexion [login]:', error);
    res.status(500).json({
      error: 'Erreur serveur',
      message: process.env.NODE_ENV === 'production' ? 'Erreur lors de la connexion' : (error.message || 'Erreur lors de la connexion'),
      details: process.env.NODE_ENV === 'production' ? undefined : error.message
    });
  }
});

const twoFactorAttempts = new Map();
const MAX_2FA_ATTEMPTS = 5;

const hashSecret = (value) => crypto.createHash('sha256').update(String(value || '')).digest('hex');

const timingSafeCodeEquals = (expected, provided) => {
  const a = Buffer.from(String(expected || ''), 'utf8');
  const b = Buffer.from(String(provided || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

/**
 * POST /api/auth/verify-2fa
 * Vérifier le code de double authentification
 */
router.post('/verify-2fa', authLimiter, async (req, res) => {
  try {
    const rawEmail = req.body?.email;
    const code = req.body?.code;
    const preAuthToken = req.body?.preAuthToken;
    const email = rawEmail ? String(rawEmail).trim().toLowerCase() : '';

    if (!email || !code || !preAuthToken) {
      return res.status(400).json({ error: 'Session de vérification invalide ou incomplète' });
    }

    let preAuth;
    try {
      preAuth = jwt.verify(preAuthToken, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
      return res.status(401).json({ error: 'Session de vérification expirée. Veuillez vous reconnecter.' });
    }

    if (preAuth.purpose !== '2fa_pending' || String(preAuth.email || '').toLowerCase() !== email) {
      return res.status(401).json({ error: 'Session de vérification invalide' });
    }

    const user = await User.findByPk(preAuth.userId);
    if (!user || user.email.toLowerCase() !== email) return res.status(401).json({ error: 'Code invalide' });

    if (user.status && user.status !== 'Actif') {
      return res.status(403).json({ error: 'Ce compte a été fermé ou suspendu.' });
    }

    if (!user.two_factor_code || !user.two_factor_expires || new Date() > new Date(user.two_factor_expires)) {
      return res.status(401).json({ error: 'Code invalide ou expiré' });
    }

    if (!timingSafeCodeEquals(user.two_factor_code, hashSecret(String(code).trim()))) {
      const fails = (twoFactorAttempts.get(user.id) || 0) + 1;
      if (fails >= MAX_2FA_ATTEMPTS) {
        twoFactorAttempts.delete(user.id);
        await user.update({ two_factor_code: null, two_factor_expires: null });
        return res.status(401).json({ error: 'Trop de tentatives. Veuillez vous reconnecter.' });
      }
      twoFactorAttempts.set(user.id, fails);
      return res.status(401).json({ error: 'Code invalide' });
    }

    twoFactorAttempts.delete(user.id);
    // Reset code
    await user.update({ two_factor_code: null, two_factor_expires: null });

    // Créer le token
    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role, lastActivity: Date.now() },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    // Get store info
    const { Store } = await import('../models/index.js');
    const store = await Store.findOne({ where: { userId: user.id } });
    const [firstName, lastName] = user.name ? user.name.split(' ') : ['', ''];

    res.cookie('token', token, getCookieOptions(true));

    res.json({
      message: 'Connexion réussie',
      token,
      user: {
        id: user.id,
        name: user.name,
        firstName,
        lastName,
        email: user.email,
        role: user.role,
        storeId: store ? store.id : null
      }
    });

  } catch (error) {
    console.error('Verify 2FA Error:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

/**
 * POST /api/auth/logout
 * Déconnexion de l'utilisateur
 */
router.post('/logout', async (req, res) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = (authHeader && authHeader.split(' ')[1]) || req.cookies?.token;
    if (token && process.env.JWT_SECRET) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (decoded?.userId) revokeUserTokens(decoded.userId);
    }
  } catch {
    // Ignore expired/invalid tokens on logout
  }
  res.clearCookie('token', getCookieOptions(false));
  res.json({ message: 'Déconnexion réussie' });
});

/**
 * GET /api/auth/verify
 * Vérifie la validité du token JWT courant
 */
router.get('/verify', authenticateToken, (req, res) => {
  res.json({ valid: true, user: req.user });
});

/**
 * POST /api/auth/2fa/setup
 * Initier la configuration 2FA (envoyer un code)
 */
router.post('/2fa/setup', authenticateToken, passwordResetLimiter, async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id);
    const code = crypto.randomInt(100000, 1000000).toString();
    const expires = new Date(Date.now() + 10 * 60 * 1000);

    await user.update({
      two_factor_code: hashSecret(code),
      two_factor_expires: expires
    });

    const { emailTemplates } = await import('../services/emailService.js');
    const template = emailTemplates.twoFactor(code);
    await sendEmail(user.email, template);

    res.json({ message: 'Code de vérification envoyé.' });
  } catch (error) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

/**
 * POST /api/auth/2fa/verify-enable
 * Vérifier le code et activer le 2FA
 */
router.post('/2fa/verify-enable', authenticateToken, authLimiter, async (req, res) => {
  try {
    const { code } = req.body;
    const user = await User.findByPk(req.user.id);

    if (!code || !user.two_factor_code || !user.two_factor_expires || new Date() > new Date(user.two_factor_expires)) {
      return res.status(401).json({ error: 'Code invalide ou expiré' });
    }

    if (!timingSafeCodeEquals(user.two_factor_code, hashSecret(String(code).trim()))) {
      const fails = (twoFactorAttempts.get(user.id) || 0) + 1;
      if (fails >= MAX_2FA_ATTEMPTS) {
        twoFactorAttempts.delete(user.id);
        await user.update({ two_factor_code: null, two_factor_expires: null });
        return res.status(401).json({ error: 'Trop de tentatives. Veuillez demander un nouveau code.' });
      }
      twoFactorAttempts.set(user.id, fails);
      return res.status(401).json({ error: 'Code invalide ou expiré' });
    }

    twoFactorAttempts.delete(user.id);
    await user.update({
      two_factor_enabled: true,
      two_factor_code: null,
      two_factor_expires: null
    });
    invalidateUserCache(user.id);

    res.json({ message: 'Double authentification activée avec succès.' });
  } catch (error) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

/**
 * POST /api/auth/2fa/disable
 * Désactiver le 2FA (nécessite mot de passe)
 */
router.post('/2fa/disable', authenticateToken, authLimiter, async (req, res) => {
  try {
    const { password, code } = req.body;
    const user = await User.findByPk(req.user.id);

    if (user.password) {
      if (!password) return res.status(400).json({ error: 'Mot de passe requis' });
      const isValid = await bcrypt.compare(password, user.password);
      if (!isValid) return res.status(401).json({ error: 'Mot de passe incorrect' });
    } else {
      if (!code || !user.two_factor_code || !user.two_factor_expires || new Date() > new Date(user.two_factor_expires)) {
        return res.status(401).json({ error: 'Un code de vérification par email est requis pour désactiver la 2FA sur ce compte.' });
      }
      if (!timingSafeCodeEquals(user.two_factor_code, hashSecret(String(code).trim()))) {
        return res.status(401).json({ error: 'Code de vérification invalide' });
      }
    }

    await user.update({ two_factor_enabled: false, two_factor_code: null, two_factor_expires: null });
    invalidateUserCache(user.id);

    res.json({ message: 'Double authentification désactivée.' });
  } catch (error) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

/**
 * GET /api/auth/profile
 * Obtenir le profil de l'utilisateur connecté
 */
router.get('/profile', authenticateToken, async (req, res) => {
  try {
    const fullUser = await User.findByPk(req.user.id);
    const user = fullUser ? fullUser.toJSON() : (req.user.toJSON ? req.user.toJSON() : req.user);
    const hasPassword = Boolean(fullUser?.password);
    delete user.password;
    delete user.resetPasswordToken;
    delete user.resetPasswordExpires;
    delete user.two_factor_code;
    delete user.two_factor_expires;
    const [firstName, ...lastNameParts] = user.name ? user.name.split(' ') : ['', ''];
    const lastName = lastNameParts.join(' ');

    res.json({
      message: 'Profil récupéré avec succès',
      user: { ...user, firstName, lastName, hasPassword }
    });
  } catch (error) {
    console.error('Erreur profil:', error);
    res.status(500).json({
      error: 'Erreur serveur',
      message: 'Erreur lors de la récupération du profil'
    });
  }
});

/**
 * PUT /api/auth/profile
 * Mettre à jour le profil de l'utilisateur
 */
router.put('/profile', authenticateToken, validateProfileUpdate, async (req, res) => {
  try {
    const { name, firstName, lastName, email, phone, currentPassword, password, notif_email, notif_push, notif_sms } = req.body;
    const userId = req.user.id;

    let fullName = name;
    if (!fullName && (firstName || lastName)) {
      fullName = `${firstName || ''} ${lastName || ''}`.trim();
    }

    const normalizedEmail = email ? String(email).trim().toLowerCase() : undefined;
    const isChangingEmail = Boolean(normalizedEmail && normalizedEmail !== String(req.user.email || '').toLowerCase());

    // Vérifier si l'email est déjà utilisé par un autre utilisateur
    if (isChangingEmail) {
      const existingUser = await User.findOne({
        where: { email: normalizedEmail, id: { [Sequelize.Op.ne]: userId } }
      });

      if (existingUser) {
        return res.status(409).json({
          error: 'Email existe déjà',
          message: 'Cet email est déjà utilisé par un autre compte'
        });
      }

      // Exiger le mot de passe actuel pour changer d'adresse email (protection contre prise de contrôle)
      const dbUserForEmail = await User.findByPk(userId);
      if (dbUserForEmail && dbUserForEmail.password) {
        if (!currentPassword) {
          return res.status(400).json({
            error: 'Mot de passe actuel requis',
            message: 'Veuillez renseigner votre mot de passe actuel pour modifier votre email'
          });
        }
        const isValidPassword = await bcrypt.compare(currentPassword, dbUserForEmail.password);
        if (!isValidPassword) {
          return res.status(401).json({
            error: 'Invalid password',
            message: 'Le mot de passe actuel est incorrect'
          });
        }
      }
    }

    const updates = {};
    if (fullName) updates.name = fullName;
    if (normalizedEmail) updates.email = normalizedEmail;
    if (phone !== undefined) updates.phone = phone;
    if (notif_email !== undefined) updates.notif_email = Boolean(notif_email);
    if (notif_push !== undefined) updates.notif_push = Boolean(notif_push);
    if (notif_sms !== undefined) updates.notif_sms = Boolean(notif_sms);

    // Check if user wants to update password
    if (password) {
      if (typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({
          error: 'Mot de passe invalide',
          message: 'Le nouveau mot de passe doit contenir au moins 8 caractères.'
        });
      }
      const dbUser = await User.findByPk(userId);
      // Verify current password only if user already has a password set
      if (dbUser && dbUser.password) {
        if (!currentPassword) {
          return res.status(400).json({
            error: 'Mot de passe actuel requis',
            message: 'Veuillez renseigner votre mot de passe actuel'
          });
        }
        const isValidPassword = await bcrypt.compare(currentPassword, dbUser.password);
        if (!isValidPassword) {
          return res.status(401).json({
            error: 'Invalid password',
            message: 'Le mot de passe actuel est incorrect'
          });
        }
      }

      // Hash new password
      const saltRounds = 12;
      updates.password = await bcrypt.hash(password, saltRounds);
    }

    // Mettre à jour l'utilisateur
    await User.update(
      updates,
      { where: { id: userId } }
    );
    if (updates.password || isChangingEmail) {
      revokeUserTokens(userId);
    } else {
      invalidateUserCache(userId);
    }

    // Récupérer l'utilisateur mis à jour
    const updatedUser = await User.findByPk(userId, {
      attributes: { exclude: ['password', 'resetPasswordToken', 'resetPasswordExpires', 'two_factor_code', 'two_factor_expires'] }
    });

    const userObj = updatedUser.toJSON ? updatedUser.toJSON() : updatedUser;
    const [parsedFirstName, ...lastNameParts] = userObj.name ? userObj.name.split(' ') : ['', ''];
    const parsedLastName = lastNameParts.join(' ');

    res.json({
      message: 'Profil mis à jour avec succès',
      user: { ...userObj, firstName: parsedFirstName, lastName: parsedLastName }
    });

  } catch (error) {
    console.error('Erreur mise à jour profil:', error);
    res.status(500).json({
      error: 'Erreur serveur',
      message: 'Erreur lors de la mise à jour du profil'
    });
  }
});

/**
 * POST /api/auth/change-password
 * Changer le mot de passe
 */
router.post('/change-password', authenticateToken, validatePasswordChange, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user.id;

    // Récupérer l'utilisateur avec mot de passe
    const user = await User.findByPk(userId);

    // Si l'utilisateur possède déjà un mot de passe, vérifier le mot de passe actuel
    if (user && user.password) {
      if (!currentPassword) {
        return res.status(400).json({
          error: 'Mot de passe actuel requis',
          message: 'Veuillez renseigner votre mot de passe actuel'
        });
      }
      const isValidPassword = await bcrypt.compare(currentPassword, user.password);
      if (!isValidPassword) {
        return res.status(401).json({
          error: 'Mot de passe incorrect',
          message: 'Le mot de passe actuel est incorrect'
        });
      }
    }

    // Hasher le nouveau mot de passe
    const saltRounds = 12;
    const hashedNewPassword = await bcrypt.hash(newPassword, saltRounds);

    // Mettre à jour le mot de passe
    await User.update(
      { password: hashedNewPassword },
      { where: { id: userId } }
    );
    revokeUserTokens(userId);

    res.json({
      message: 'Mot de passe changé avec succès'
    });

  } catch (error) {
    console.error('Erreur changement mot de passe:', error);
    res.status(500).json({
      error: 'Erreur serveur',
      message: 'Erreur lors du changement de mot de passe'
    });
  }
});

/**
 * POST /api/auth/close-account
 * Fermer le compte utilisateur (inactivation)
 */
router.post('/close-account', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    // Vérifier les commandes en cours
    // Ongoing statuses according to typical flowchart: pending, processing, shipped, on-hold
    const ongoingOrders = await Order.findOne({
      where: {
        user_id: userId,
        status: {
          [Op.in]: ['pending', 'processing', 'shipped', 'on-hold']
        }
      }
    });

    if (ongoingOrders) {
      return res.status(400).json({
        error: 'Commandes en cours',
        message: 'Vous ne pouvez pas fermer votre compte tant que vous avez des commandes en cours (en attente, en préparation ou en cours de livraison).'
      });
    }

    // Marquer l'utilisateur comme inactif et invalider session/cache
    await User.update(
      { status: 'Inactif' },
      { where: { id: userId } }
    );
    revokeUserTokens(userId);

    res.clearCookie('token', getCookieOptions(false));

    res.json({
      message: 'Votre compte a été fermé avec succès. Vous allez être déconnecté.'
    });

  } catch (error) {
    console.error('Erreur fermeture compte:', error);
    res.status(500).json({
      error: 'Erreur serveur',
      message: 'Erreur lors de la fermeture du compte'
    });
  }
});

/**
 * POST /api/auth/refresh
 * Rafraîchir le token avec une nouvelle activité
 */
router.post('/refresh', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const email = req.user.email;

    // Créer un nouveau token avec lastActivity mis à jour
    const newToken = jwt.sign(
      {
        userId,
        email,
        role: req.user.role,
        lastActivity: Date.now()
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    // Set HttpOnly Cookie
    res.cookie('token', newToken, getCookieOptions(true));

    res.json({
      message: 'Token rafraîchi avec succès',
      token: newToken
    });

  } catch (error) {
    console.error('Erreur rafraîchissement token:', error);
    res.status(500).json({
      error: 'Erreur serveur',
      message: 'Erreur lors du rafraîchissement du token'
    });
  }
});

/**
 * GET /api/auth/users
 * Lister les utilisateurs admin et gestionnaires
 * Réservé aux administrateurs
 */
router.get('/users', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { search } = req.query;

    const whereClause = {
      role: { [Op.in]: ['admin', 'gestionnaire'] }
    };

    if (search) {
      whereClause[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { email: { [Op.iLike]: `%${search}%` } }
      ];
    }

    const users = await User.findAll({
      where: whereClause,
      attributes: { exclude: ['password', 'resetPasswordToken', 'two_factor_code'] },
      order: [['created_at', 'DESC']]
    });

    res.json(users);
  } catch (error) {
    console.error('Erreur liste utilisateurs:', error);
    res.status(500).json({ error: 'Erreur lors de la récupération des utilisateurs' });
  }
});

/**
 * POST /api/auth/create-user
 * Créer un nouvel administrateur ou gestionnaire
 * Réservé aux administrateurs
 */
router.post('/create-user', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { firstName, lastName, email, password, role, phone } = req.body;

    if (!firstName || !lastName || !email || !password || !role) {
      return res.status(400).json({
        error: 'Champs requis',
        message: 'Tous les champs sont obligatoires'
      });
    }

    // Valider le rôle
    if (!['admin', 'gestionnaire'].includes(role)) {
      return res.status(400).json({
        error: 'Rôle invalide',
        message: 'Le rôle doit être admin ou gestionnaire'
      });
    }

    // Vérifier email unique
    const existingUser = await User.findOne({ where: { email } });
    if (existingUser) {
      return res.status(409).json({
        error: 'Email existe déjà',
        message: 'Cet email est déjà utilisé'
      });
    }

    const name = `${firstName} ${lastName}`;
    const saltRounds = 12;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    const newUser = await User.create({
      name,
      email,
      password: hashedPassword,
      role,
      phone
    });

    const userResponse = {
      id: newUser.id,
      name: newUser.name,
      email: newUser.email,
      role: newUser.role,
      created_at: newUser.created_at
    };

    // Notifier les admins de la création d'un nouvel utilisateur système
    await notifyNewSystemUser(newUser);

    res.status(201).json({
      message: 'Utilisateur créé avec succès',
      user: userResponse
    });

  } catch (error) {
    console.error('Erreur création utilisateur:', error);
    res.status(500).json({
      error: 'Erreur serveur',
      message: 'Erreur lors de la création de l\'utilisateur'
    });
  }
});

/**
 * GET /api/auth/users/:id
 * Récupérer un utilisateur par ID
 */
router.get('/users/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { Store } = await import('../models/index.js');
    const user = await User.findByPk(req.params.id, {
      include: [{ model: Store, as: 'store', attributes: ['id', 'name', 'logoUrl'], required: false }],
      attributes: { exclude: ['password', 'resetPasswordToken', 'resetPasswordExpires', 'two_factor_code', 'two_factor_expires'] }
    });

    if (!user) {
      return res.status(404).json({ error: 'Utilisateur non trouvé' });
    }

    res.json(user);
  } catch (error) {
    console.error('Erreur récupération utilisateur:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

/**
 * PUT /api/auth/users/:id
 * Modifier un utilisateur
 */
router.put('/users/:id', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { firstName, lastName, email, role, phone, password } = req.body;
    const userId = req.params.id;

    const user = await User.findByPk(userId);
    if (!user) {
      return res.status(404).json({ error: 'Utilisateur non trouvé' });
    }

    if (role && !['admin', 'gestionnaire'].includes(role)) {
      return res.status(400).json({ error: 'Rôle invalide (admin ou gestionnaire uniquement)' });
    }

    // Vérifier email unique si changé
    if (email && email !== user.email) {
      const existingUser = await User.findOne({
        where: {
          email: String(email).trim().toLowerCase(),
          id: { [Op.ne]: userId }
        }
      });
      if (existingUser) {
        return res.status(409).json({ error: 'Cet email est déjà utilisé' });
      }
    }

    const updates = {};
    if (firstName && lastName) updates.name = `${firstName} ${lastName}`;
    if (email) updates.email = String(email).trim().toLowerCase();
    if (role) updates.role = role;
    if (phone !== undefined) updates.phone = phone;

    // Mot de passe seulement si fourni
    if (password && password.trim() !== '') {
      const saltRounds = 12;
      updates.password = await bcrypt.hash(password, saltRounds);
    }

    const roleChanged = Boolean(updates.role && updates.role !== user.role);
    const passwordChanged = Boolean(updates.password);
    await user.update(updates);
    if (roleChanged || passwordChanged) {
      revokeUserTokens(user.id);
    } else {
      invalidateUserCache(user.id);
    }

    const safeUser = user.toJSON();
    delete safeUser.password;
    delete safeUser.resetPasswordToken;
    delete safeUser.two_factor_code;

    res.json({ message: 'Utilisateur mis à jour avec succès', user: safeUser });
  } catch (error) {
    console.error('Erreur modification utilisateur:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

/**
 * DELETE /api/auth/users/:id
 * Supprimer un utilisateur
 */
router.delete('/users/:id', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id);

    if (!user) {
      return res.status(404).json({ error: 'Utilisateur non trouvé' });
    }

    // Empêcher de se supprimer soi-même
    if (user.id === req.user.id) {
      return res.status(403).json({ error: 'Vous ne pouvez pas supprimer votre propre compte' });
    }

    await user.destroy();
    revokeUserTokens(user.id);
    res.json({ message: 'Utilisateur supprimé avec succès' });
  } catch (error) {
    console.error('Erreur suppression utilisateur:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

/**
 * GOOGLE AUTH ROUTES
 */
import passport from 'passport';

router.get('/google', (req, res, next) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(400).json({
      error: 'Google Auth Not Configured',
      message: 'La connexion avec Google n\'est pas encore configurée sur le serveur (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET manquants).'
    });
  }
  passport.authenticate('google', { scope: ['profile', 'email'] })(req, res, next);
});

router.get(
  '/google/callback',
  (req, res, next) => {
    const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.redirect(`${frontendUrl}/login?error=not_configured&message=` + encodeURIComponent('Google Auth non configuré'));
    }
    passport.authenticate('google', { session: false }, async (err, user, info) => {
      if (err) {
        console.error('❌ Google Auth Error:', err);
        return res.redirect(`${frontendUrl}/login?error=auth_failed&message=` + encodeURIComponent(err.message));
      }
      if (!user) {
        console.error('❌ Google Auth Failed: No user returned', info);
        return res.redirect(`${frontendUrl}/login?error=auth_failed&reason=no_user`);
      }

      if (user.status && user.status !== 'Actif') {
        return res.redirect(`${frontendUrl}/login?error=account_disabled&message=` + encodeURIComponent('Ce compte a été fermé ou suspendu.'));
      }

      // Respecter la double authentification (2FA) si activée
      if (user.two_factor_enabled) {
        try {
          const code2fa = crypto.randomInt(100000, 1000000).toString();
          const expires = new Date(Date.now() + 10 * 60 * 1000);
          await user.update({ two_factor_code: hashSecret(code2fa), two_factor_expires: expires });
          const preAuthToken = jwt.sign(
            { userId: user.id, email: user.email, purpose: '2fa_pending' },
            process.env.JWT_SECRET,
            { expiresIn: '10m' }
          );
          const { emailTemplates } = await import('../services/emailService.js');
          await sendEmail(user.email, emailTemplates.twoFactor(code2fa));
          return res.redirect(`${frontendUrl}/login?require2FA=true&email=${encodeURIComponent(user.email)}&preAuthToken=${encodeURIComponent(preAuthToken)}`);
        } catch (e) {
          console.error('❌ Google 2FA Error:', e);
          return res.redirect(`${frontendUrl}/login?error=auth_failed`);
        }
      }

      // Successful authentication
      const token = jwt.sign(
        {
          userId: user.id,
          email: user.email,
          role: user.role,
          lastActivity: Date.now()
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
      );

      // Set HttpOnly Cookie
      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000, // 24h
        domain: process.env.COOKIE_DOMAIN
      });

      // Utiliser un code à usage unique au lieu d'exposer le JWT dans l'URL
      const oauthCode = crypto.randomBytes(32).toString('hex');
      const expiresAt = Date.now() + 60000;
      oneTimeCodes.set(oauthCode, { userId: user.id, token, expiresAt });
      setTimeout(() => oneTimeCodes.delete(oauthCode), 60000).unref?.();

      res.redirect(`${frontendUrl}/auth/callback?code=${oauthCode}`);
    })(req, res, next);
  }
);

/**
 * FACEBOOK AUTH ROUTES
 */
router.get('/facebook', (req, res, next) => {
  if (!process.env.FACEBOOK_APP_ID || !process.env.FACEBOOK_APP_SECRET) {
    return res.status(400).json({
      error: 'Facebook Auth Not Configured',
      message: 'La connexion avec Facebook n\'est pas encore configurée sur le serveur (FACEBOOK_APP_ID / FACEBOOK_APP_SECRET manquants).'
    });
  }
  passport.authenticate('facebook', { scope: ['email'] })(req, res, next);
});

router.get(
  '/facebook/callback',
  (req, res, next) => {
    const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
    passport.authenticate('facebook', { session: false }, async (err, user) => {
      if (err || !user) {
        return res.redirect(`${frontendUrl}/login?error=facebook_failed&message=` + encodeURIComponent(err?.message || 'Connexion Facebook échouée'));
      }

      if (user.status && user.status !== 'Actif') {
        return res.redirect(`${frontendUrl}/login?error=account_disabled&message=` + encodeURIComponent('Ce compte a été fermé ou suspendu.'));
      }

      if (user.two_factor_enabled) {
        try {
          const code2fa = crypto.randomInt(100000, 1000000).toString();
          const expires = new Date(Date.now() + 10 * 60 * 1000);
          await user.update({ two_factor_code: hashSecret(code2fa), two_factor_expires: expires });
          const preAuthToken = jwt.sign(
            { userId: user.id, email: user.email, purpose: '2fa_pending' },
            process.env.JWT_SECRET,
            { expiresIn: '10m' }
          );
          const { emailTemplates } = await import('../services/emailService.js');
          await sendEmail(user.email, emailTemplates.twoFactor(code2fa));
          return res.redirect(`${frontendUrl}/login?require2FA=true&email=${encodeURIComponent(user.email)}&preAuthToken=${encodeURIComponent(preAuthToken)}`);
        } catch (e) {
          console.error('❌ Facebook 2FA Error:', e);
          return res.redirect(`${frontendUrl}/login?error=facebook_failed`);
        }
      }

      const token = jwt.sign(
        {
          userId: user.id,
          email: user.email,
          role: user.role,
          lastActivity: Date.now()
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
      );

      res.cookie('token', token, getCookieOptions(true));

      const oauthCode = crypto.randomBytes(32).toString('hex');
      const expiresAt = Date.now() + 60000;
      oneTimeCodes.set(oauthCode, { userId: user.id, token, expiresAt });
      setTimeout(() => oneTimeCodes.delete(oauthCode), 60000).unref?.();

      res.redirect(`${frontendUrl}/auth/callback?code=${oauthCode}`);
    })(req, res, next);
  }
);

/**
 * POST /api/auth/forgot-password
 * Demander la réinitialisation du mot de passe
 */
router.post('/forgot-password', passwordResetLimiter, async (req, res) => {
  try {
    const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : '';
    if (!email) {
      return res.json({
        message: 'Si un compte existe avec cet email, vous recevrez un lien de réinitialisation.'
      });
    }

    const user = await User.findOne({ where: { email } });

    // Pour des raisons de sécurité, on ne dit pas si l'utilisateur existe ou non
    // sauf si on veut explicitement le debug
    if (!user) {
      return res.json({
        message: 'Si un compte existe avec cet email, vous recevrez un lien de réinitialisation.'
      });
    }

    // Générer le token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenExpires = Date.now() + 900000; // 15 minutes

    // Sauvegarder le hash du token dans la DB
    await user.update({
      resetPasswordToken: hashSecret(resetToken),
      resetPasswordExpires: resetTokenExpires
    });

    // Envoyer l'email
    // En production: utiliser une vraie URL frontend
    const frontendUrl = process.env.FRONTEND_URL || 'https://panyem.com';
    const resetUrl = `${frontendUrl}/reset-password?token=${resetToken}`;

    const { emailTemplates } = await import('../services/emailService.js');
    if (emailTemplates?.passwordReset) {
      await sendEmail(user.email, emailTemplates.passwordReset(resetUrl, user.name));
    } else {
      await sendEmail(
        user.email,
        'Réinitialisation de mot de passe - Panyem',
        `Cliquez ici pour réinitialiser votre mot de passe : ${resetUrl}`
      );
    }

    res.json({
      message: 'Si un compte existe avec cet email, vous recevrez un lien de réinitialisation.'
    });

  } catch (error) {
    console.error('Erreur forgot-password:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

/**
 * POST /api/auth/reset-password
 * Réinitialiser le mot de passe avec le token
 */
router.post('/reset-password', passwordResetLimiter, async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || typeof token !== 'string' || !newPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({
        error: 'Données invalides',
        message: 'Un token valide et un mot de passe d\'au moins 8 caractères sont requis.'
      });
    }

    // Rechercher l'utilisateur avec le hash du token valide et non expiré
    const user = await User.findOne({
      where: {
        resetPasswordToken: hashSecret(token),
        resetPasswordExpires: { [Op.gt]: Date.now() }
      }
    });

    if (!user) {
      return res.status(400).json({
        error: 'Lien invalide ou expiré',
        message: 'Ce lien de réinitialisation est invalide ou a expiré. Veuillez refaire une demande.'
      });
    }

    // Hasher le nouveau mot de passe
    const saltRounds = 12;
    const hashedPassword = await bcrypt.hash(newPassword, saltRounds);

    // Nettoyer les tokens de reset sans désactiver le 2FA
    await user.update({
      password: hashedPassword,
      resetPasswordToken: null,
      resetPasswordExpires: null,
      two_factor_code: null,
      two_factor_expires: null
    });
    revokeUserTokens(user.id);

    res.json({
      message: 'Mot de passe modifié avec succès. Vous pouvez maintenant vous connecter.'
    });

  } catch (error) {
    console.error('Erreur reset-password:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// In-memory store for one-time login codes
const oneTimeCodes = new Map();

/**
 * POST /api/auth/one-time-code
 * Génère un code d'authentification à usage unique (valable 15 secondes)
 */
router.post('/one-time-code', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId;
    
    // Récupérer le token d'origine depuis les en-têtes Authorization
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    
    if (!token) {
      return res.status(400).json({ error: 'Token manquant' });
    }

    // Générer un code unique aléatoire
    const code = crypto.randomBytes(32).toString('hex');
    
    // Stocker le code avec expiration (15 secondes)
    const expiresAt = Date.now() + 15000;
    oneTimeCodes.set(code, { userId, token, expiresAt });
    
    // Nettoyage automatique après expiration
    setTimeout(() => {
      if (oneTimeCodes.has(code)) {
        oneTimeCodes.delete(code);
      }
    }, 15000);

    res.json({ code });
  } catch (error) {
    console.error('Erreur génération one-time-code:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

/**
 * POST /api/auth/exchange-one-time-code
 * Échange un code d'authentification à usage unique contre le vrai token JWT
 */
router.post('/exchange-one-time-code', authLimiter, async (req, res) => {
  try {
    const { code } = req.body;
    if (!code) {
      return res.status(400).json({ error: 'Code manquant' });
    }

    const data = oneTimeCodes.get(code);
    if (!data) {
      return res.status(400).json({ error: 'Code invalide ou expiré' });
    }

    // Supprimer immédiatement après lecture (usage unique !)
    oneTimeCodes.delete(code);

    if (Date.now() > data.expiresAt) {
      return res.status(400).json({ error: 'Code expiré' });
    }

    // Trouver l'utilisateur
    const user = await User.findByPk(data.userId);
    if (!user) {
      return res.status(404).json({ error: 'Utilisateur introuvable' });
    }
    if (user.status && user.status !== 'Actif') {
      return res.status(403).json({ error: 'Ce compte a été fermé ou suspendu.' });
    }

    // Préparer les infos de réponse (sans mot de passe)
    const { Store } = await import('../models/index.js');
    const userStore = await Store.findOne({ where: { userId: user.id }, attributes: ['id', 'status'] });
    const nameParts = user.name ? user.name.split(' ') : ['', ''];
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ') || '';

    const userResponse = {
      id: user.id,
      name: user.name,
      firstName,
      lastName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      storeId: userStore ? userStore.id : null,
      storeStatus: userStore ? userStore.status : null,
      two_factor_enabled: Boolean(user.two_factor_enabled),
      is_ambassador: user.is_ambassador,
      referral_code: user.referral_code,
      created_at: user.created_at
    };

    res.json({
      token: data.token,
      user: userResponse,
      customer: userResponse
    });
  } catch (error) {
    console.error('Erreur échange one-time-code:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

export default router;
