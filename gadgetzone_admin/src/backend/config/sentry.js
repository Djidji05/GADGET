import * as Sentry from '@sentry/node';

/**
 * Initialize Sentry for error tracking and monitoring (@sentry/node v8/v10 API)
 */
export const initSentry = (app) => {
    if (process.env.SENTRY_DSN) {
        Sentry.init({
            dsn: process.env.SENTRY_DSN,
            environment: process.env.NODE_ENV || 'development',
            tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
            beforeSend(event) {
                if (process.env.NODE_ENV === 'development' && !process.env.SENTRY_DEBUG) {
                    return null;
                }
                return event;
            },
            integrations: [
                Sentry.httpIntegration(),
                Sentry.expressIntegration(),
            ],
        });

        console.log('✅ Sentry monitoring initialized');
    } else {
        console.log('ℹ️  Sentry not initialized (no DSN provided)');
    }
};

export const sentryRequestHandler = () => {
    return (req, res, next) => next();
};

export const sentryTracingHandler = () => {
    return (req, res, next) => next();
};

export const sentryErrorHandler = () => {
    if (process.env.SENTRY_DSN) {
        return Sentry.expressErrorHandler();
    }
    return (req, res, next) => next();
};

export const captureException = (error, context = {}) => {
    if (process.env.SENTRY_DSN) {
        Sentry.captureException(error, {
            extra: context
        });
    } else {
        console.error('Error:', error, 'Context:', context);
    }
};

export const captureMessage = (message, level = 'info') => {
    if (process.env.SENTRY_DSN) {
        Sentry.captureMessage(message, level);
    } else {
        console.log(`[${level.toUpperCase()}]`, message);
    }
};

export default Sentry;
