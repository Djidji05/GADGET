import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SENSITIVE_KEYS = new Set([
  'password',
  'currentPassword',
  'newPassword',
  'confirmPassword',
  'token',
  'secret',
  'cvv',
  'cardNumber',
  'cardCvc',
  'cardExpiry',
  'stripe_secret_key',
  'moncash_client_secret'
]);

const redactObject = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(redactObject);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k) || /password|secret|token|cvv/i.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = redactObject(v);
    } else {
      out[k] = v;
    }
  }
  return out;
};

const redactUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  return rawUrl.replace(/([?&](?:token|secret|code)=)[^&]+/gi, '$1[REDACTED]');
};

const appendLogAsync = (filePath, line) => {
  fs.promises.mkdir(path.dirname(filePath), { recursive: true })
    .then(() => fs.promises.appendFile(filePath, line))
    .catch(() => {});
};

/**
 * Middleware de logging avancé
 */
export const advancedLogger = (req, res, next) => {
  const start = Date.now();
  const safeUrl = redactUrl(req.url);
  const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';

  if (process.env.NODE_ENV !== 'production' && !(req.method === 'GET' && safeUrl.includes('/api/notifications'))) {
    console.log(`🔵 IN: ${req.method} ${safeUrl} - IP: ${ip}`);
  }

  res.on('finish', () => {
    const duration = Date.now() - start;
    const statusCode = res.statusCode;

    if (process.env.NODE_ENV !== 'production' && !(req.method === 'GET' && safeUrl.includes('/api/notifications'))) {
      const statusIcon = statusCode < 400 ? '🟢' : statusCode < 500 ? '🟡' : '🔴';
      console.log(`${statusIcon} OUT: ${req.method} ${safeUrl} - ${statusCode} - ${duration}ms`);
    }

    if (process.env.NODE_ENV === 'production') {
      logToFile({
        timestamp: new Date().toISOString(),
        method: req.method,
        url: safeUrl,
        ip,
        statusCode,
        duration
      });
    }
  });

  next();
};

/**
 * Logger les erreurs avec contexte détaillé (avec masquage des champs sensibles)
 */
export const logError = (error, req = null, additionalContext = {}) => {
  const errorLog = {
    timestamp: new Date().toISOString(),
    level: 'ERROR',
    message: error.message,
    ...(process.env.NODE_ENV !== 'production' && { stack: error.stack }),
    ...(req && {
      method: req.method,
      url: redactUrl(req.url),
      ip: req.ip || req.socket?.remoteAddress || '127.0.0.1',
      userAgent: req.get('User-Agent'),
      body: redactObject(req.body),
      params: req.params,
      query: redactObject(req.query)
    }),
    ...additionalContext
  };

  console.error('❌ ERROR:', JSON.stringify(errorLog, null, 2));

  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_FILE_LOGS === 'true') {
    const logDir = path.join(__dirname, '../../logs');
    const errorLogFile = path.join(logDir, `errors-${new Date().toISOString().split('T')[0]}.log`);
    appendLogAsync(errorLogFile, JSON.stringify(errorLog) + '\n');
  }
};

/**
 * Logger les événements de sécurité
 */
export const logSecurity = (event, req, details = {}) => {
  const securityLog = {
    timestamp: new Date().toISOString(),
    level: 'SECURITY',
    event,
    ip: req.ip || req.socket?.remoteAddress || '127.0.0.1',
    userAgent: req.get('User-Agent'),
    url: redactUrl(req.url),
    method: req.method,
    ...details
  };

  console.warn('🔒 SECURITY:', JSON.stringify(securityLog, null, 2));

  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_FILE_LOGS === 'true') {
    const logDir = path.join(__dirname, '../../logs');
    const securityLogFile = path.join(logDir, `security-${new Date().toISOString().split('T')[0]}.log`);
    appendLogAsync(securityLogFile, JSON.stringify(securityLog) + '\n');
  }
};

/**
 * Logger les performances
 */
export const logPerformance = (operation, duration, metadata = {}) => {
  const perfLog = {
    timestamp: new Date().toISOString(),
    level: 'PERFORMANCE',
    operation,
    duration,
    ...metadata
  };

  console.log(`⚡ PERF: ${operation} - ${duration}ms`);

  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_FILE_LOGS === 'true') {
    const logDir = path.join(__dirname, '../../logs');
    const perfLogFile = path.join(logDir, `performance-${new Date().toISOString().split('T')[0]}.log`);
    appendLogAsync(perfLogFile, JSON.stringify(perfLog) + '\n');
  }
};

/**
 * Logger les activités de l'API
 */
export const logActivity = (action, userId, details = {}) => {
  const activityLog = {
    timestamp: new Date().toISOString(),
    level: 'ACTIVITY',
    action,
    userId,
    ...details
  };

  console.log(`📝 ACTIVITY: ${action} - User: ${userId}`);

  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_FILE_LOGS === 'true') {
    const logDir = path.join(__dirname, '../../logs');
    const activityLogFile = path.join(logDir, `activity-${new Date().toISOString().split('T')[0]}.log`);
    appendLogAsync(activityLogFile, JSON.stringify(activityLog) + '\n');
  }
};

const logToFile = (data) => {
  if (process.env.ENABLE_FILE_LOGS !== 'true') return;
  const logDir = path.join(__dirname, '../../logs');
  const logFile = path.join(logDir, `access-${new Date().toISOString().split('T')[0]}.log`);
  appendLogAsync(logFile, JSON.stringify(data) + '\n');
};

/**
 * Middleware pour capturer les erreurs asynchrones
 */
export const asyncErrorLogger = (err, req, res, next) => {
  logError(err, req, {
    type: 'Async Error',
    statusCode: res.statusCode
  });
  next(err);
};

/**
 * Monitoring de la santé du système
 */
export const healthCheck = async () => {
  const { default: sequelize } = await import('../config/database.js');
  await sequelize.authenticate();

  let redisStatus = 'disabled';
  try {
    const { default: redisClient } = await import('../config/redis.js');
    if (redisClient && typeof redisClient.ping === 'function') {
      const pong = await Promise.race([
        redisClient.ping(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500))
      ]);
      redisStatus = pong === 'PONG' ? 'connected' : 'degraded';
    }
  } catch {
    redisStatus = 'disconnected';
  }

  let meilisearchStatus = 'disabled';
  if (process.env.MEILISEARCH_HOST) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const resp = await fetch(`${process.env.MEILISEARCH_HOST.replace(/\/+$/, '')}/health`, { signal: controller.signal });
      clearTimeout(timer);
      meilisearchStatus = resp.ok ? 'connected' : 'degraded';
    } catch {
      meilisearchStatus = 'disconnected';
    }
  }

  return {
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    database: 'connected',
    redis: redisStatus,
    meilisearch: meilisearchStatus
  };
};
