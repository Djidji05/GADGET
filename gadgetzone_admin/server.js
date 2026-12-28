import './src/backend/config/env.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import path from 'path';
import { fileURLToPath } from 'url';

// Import des configurations et routes
import { initDatabase } from './src/backend/config/database.js';
import apiRoutes from './src/backend/routes/index.js';
import { advancedLogger, asyncErrorLogger, logError, healthCheck } from './src/backend/middleware/logging.js';
import { generalLimiter } from './src/backend/middleware/rateLimiter.js';
import { authenticateToken, requireAdmin } from './src/backend/middleware/auth.js';
import { swaggerSpec, swaggerUi } from './src/backend/config/swagger.js';
import { initSentry, sentryRequestHandler, sentryTracingHandler, sentryErrorHandler } from './src/backend/config/sentry.js';

// Configuration
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Global Error Handlers for process stability
process.on('unhandledRejection', (reason) => {
  console.error('🔥 UNHANDLED REJECTION:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('💥 UNCAUGHT EXCEPTION:', error);
  setTimeout(() => process.exit(1), 1000);
});

const app = express();
app.set('trust proxy', 'loopback, linklocal, uniquelocal');

// --- CONFIGURATION CORS (DOIT ÊTRE EN PREMIER) ---
const buildAllowedOrigins = () => {
  const origins = new Set([
    'https://panyem.com',
    'https://www.panyem.com',
    'https://manage.panyem.com'
  ]);

  if (process.env.FRONTEND_URL) {
    try {
      origins.add(new URL(process.env.FRONTEND_URL).origin);
    } catch {
      origins.add(process.env.FRONTEND_URL.replace(/\/+$/, ''));
    }
  }

  if (process.env.ALLOWED_ORIGINS) {
    for (const raw of process.env.ALLOWED_ORIGINS.split(',')) {
      const trimmed = raw.trim().replace(/\/+$/, '');
      if (trimmed) origins.add(trimmed);
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    [
      'http://localhost:5173',
      'http://localhost:5174',
      'http://localhost:3000',
      'http://localhost:3001',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:5174'
    ].forEach((o) => origins.add(o));
  }

  return origins;
};

const ALLOWED_ORIGINS = buildAllowedOrigins();

const corsOptions = {
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);

    let normalizedOrigin = origin;
    try {
      normalizedOrigin = new URL(origin).origin;
    } catch {
      return callback(new Error('Invalid origin'));
    }

    if (ALLOWED_ORIGINS.has(normalizedOrigin)) {
      return callback(null, true);
    }

    if (process.env.NODE_ENV !== 'production' && /^https:\/\/[a-z0-9-]+\.ngrok(-free)?\.(app|dev|io)$/i.test(normalizedOrigin)) {
      return callback(null, true);
    }

    return callback(new Error(`Origin ${normalizedOrigin} not allowed by CORS`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-CSRF-Token', 'ngrok-skip-browser-warning', 'Cache-Control', 'Pragma', 'Accept'],
  exposedHeaders: ['Content-Disposition']
};

app.use(cors(corsOptions));

// Gérer explicitement les requêtes OPTIONS (Preflight)
app.options('*', cors(corsOptions));

// Middleware pour bypass l'avertissement ngrok en dev uniquement
if (process.env.NODE_ENV !== 'production') {
  app.use((req, res, next) => {
    res.setHeader('ngrok-skip-browser-warning', 'true');
    next();
  });
}
// ------------------------------------------------

// Passport Config
import passport from 'passport';
import configurePassport from './src/backend/config/passport.js';
configurePassport();
app.use(passport.initialize());

// Initialize Sentry
initSentry(app);
app.use(sentryRequestHandler());
app.use(sentryTracingHandler());

// Middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
      fontSrc: ["'self'", "data:", "https://fonts.gstatic.com", "https://cdnjs.cloudflare.com"],
      imgSrc: ["'self'", "data:", "blob:", "https:"],
      mediaSrc: ["'self'", "data:", "blob:", "https:"],
      connectSrc: ["'self'", "https://panyem.com", "https://www.panyem.com", "https://manage.panyem.com", "https://api.panyem.com"],
      frameAncestors: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"]
    }
  },
  crossOriginResourcePolicy: false,
}));
app.use(compression({
  threshold: 1024,
  filter: (req, res) => {
    if (req.headers.accept === 'text/event-stream' || req.originalUrl?.startsWith('/api/sse')) {
      return false;
    }
    return compression.filter(req, res);
  }
}));
app.use(cookieParser());
if (process.env.NODE_ENV !== 'production') {
  app.use(morgan('dev', {
    skip: (req) => req.method === 'GET' && req.url.includes('/api/notifications')
  }));
}
app.use(advancedLogger);

const PORT = process.env.BACKEND_PORT || 3001;
app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => {
    if (req.originalUrl && (req.originalUrl.includes('/webhooks/stripe') || req.originalUrl.includes('/webhooks/moncash'))) {
      req.rawBody = buf;
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Apply rate limiting to all API routes
app.use('/api', generalLimiter);

// Serve static files from public directory with safe headers and browser cache
app.use('/uploads', (req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}, express.static(path.join(__dirname, 'public/uploads'), {
  maxAge: '7d',
  etag: true
}));

// Swagger API Documentation (disabled publicly in production; requires admin auth in prod)
if (process.env.NODE_ENV !== 'production') {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'Panyem API Documentation'
  }));
} else {
  app.use('/api-docs', authenticateToken, requireAdmin, swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'Panyem API Documentation'
  }));
}

// Servir les fichiers statiques du frontend en production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, 'dist'), {
    maxAge: '1y',
    etag: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    }
  }));
}

// Route de santé
app.get('/health', async (req, res) => {
  try {
    const health = await healthCheck();
    res.json({
      status: 'OK',
      timestamp: new Date().toISOString(),
      ...health
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      timestamp: new Date().toISOString(),
      message: 'Health check failed'
    });
  }
});

// Routes API
app.use('/api/v1', apiRoutes);
app.use('/api', apiRoutes);

// 404 JSON pour toute route API inconnue
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: 'Endpoint API introuvable' });
});

// Catch-all handler pour SPA
app.get('*', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    res.sendFile(path.join(__dirname, 'dist', 'index.html'));
  } else {
    res.json({ message: 'Backend API is running' });
  }
});

// Middlewares de gestion des erreurs (DOIVENT ÊTRE EN DERNIER)
app.use(asyncErrorLogger);
app.use(sentryErrorHandler());

app.use((err, req, res, next) => {
  logError(err, req, { type: 'Global Error Handler' });

  const statusCode = err.statusCode || (err.message?.includes('not allowed by CORS') ? 403 : 500);
  const message = process.env.NODE_ENV === 'production' && statusCode >= 500
    ? 'Erreur serveur interne'
    : err.message;

  res.status(statusCode).json({
    error: statusCode === 403 ? 'Accès refusé' : 'Erreur serveur',
    message,
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack })
  });
});

// Démarrage du serveur
const startServer = async () => {
  try {
    // Initialiser les workers & crons hors environnement de test
    await import('./src/backend/workers/emailWorker.js');
    await import('./src/backend/workers/notificationWorker.js');
    await import('./src/backend/workers/paymentReconciliationWorker.js');
    const { default: startAbandonedCartCron } = await import('./src/backend/scripts/abandoned_cart_cron.js');
    const { startPaymentTimeoutCron } = await import('./src/backend/workers/paymentTimeoutCron.js');
    const { repairProductDescriptions } = await import('./src/backend/scripts/repairProductDescriptions.js');

    // Initialiser la base de données
    await initDatabase().catch(err => {
      console.error('⚠️ DB Connection Delay:', err.message);
      return false;
    });

    const httpServer = app.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 Backend server running on port ${PORT}`);
      console.log(`📊 API available at: http://localhost:${PORT}/api`);
      console.log(`🏥 Health check: http://localhost:${PORT}/health`);

      // Lancer les CRON de manière sécurisée
      try { startAbandonedCartCron(); } catch (e) { console.warn('Cron cart error:', e.message); }
      try { startPaymentTimeoutCron(); } catch (e) { console.warn('Cron payment error:', e.message); }

      // Lancer la correction des descriptions, sync Meilisearch et purge des visites > 90 jours
      setTimeout(() => {
        repairProductDescriptions().catch(err => console.warn('[RepairDescriptions] Warning:', err.message));
      }, 3000);

      setTimeout(async () => {
        try {
          const { syncAdminEntitiesToOfficialStore } = await import('./src/backend/utils/officialStoreHelper.js');
          await syncAdminEntitiesToOfficialStore();
        } catch (err) {
          console.warn('[OfficialStoreSync] Warning:', err.message);
        }
      }, 4000);

      setTimeout(async () => {
        try {
          const { default: searchService } = await import('./src/backend/services/SearchService.js');
          const { default: ProductService } = await import('./src/backend/services/ProductService.js');
          await searchService.setupIndex();
          await new ProductService().syncAllToSearch();
        } catch (err) {
          console.warn('[Meilisearch] Startup sync warning:', err.message);
        }
      }, 5000);

      const purgeOldVisits = async () => {
        try {
          const { Op } = await import('sequelize');
          const { Visit } = await import('./src/backend/models/index.js');
          const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
          const deleted = await Visit.destroy({ where: { created_at: { [Op.lt]: cutoff } } });
          if (deleted > 0) console.log(`🧹 Purged ${deleted} visits older than 90 days`);
        } catch (err) {
          console.warn('[VisitsPurge] Warning:', err.message);
        }
      };
      setTimeout(purgeOldVisits, 60000).unref();
      setInterval(purgeOldVisits, 24 * 60 * 60 * 1000).unref();
    });

    // Arrêt propre (SIGTERM / SIGINT) pour préserver les transactions et connexions en cours
    let shuttingDown = false;
    const gracefulShutdown = async (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`🛑 [${signal}] Graceful shutdown started...`);
      const forceTimer = setTimeout(() => {
        console.error('⏱️ Forced shutdown after 10s timeout');
        process.exit(1);
      }, 10000);
      forceTimer.unref();
      try {
        await new Promise((resolve) => httpServer.close(resolve));
        const { default: sequelize } = await import('./src/backend/config/database.js');
        await sequelize.close().catch(() => {});
        const { default: redisClient } = await import('./src/backend/config/redis.js');
        if (redisClient && typeof redisClient.quit === 'function') {
          await redisClient.quit().catch(() => {});
        }
        console.log('✅ Graceful shutdown complete.');
        process.exit(0);
      } catch (err) {
        console.error('❌ Shutdown error:', err.message);
        process.exit(1);
      }
    };
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  } catch (error) {
    console.error('❌ Failed to start server:', error);
  }
};

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export default app;

