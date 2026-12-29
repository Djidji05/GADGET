import { getCache, setCache, delCache, delCacheByPattern } from '../config/redis.js';

/**
 * Enhanced Cache Middleware for Express
 * Supports Redis with In-Memory fallback.
 */

const memoryCache = new Map();
const MAX_MEMORY_CACHE_ENTRIES = 500;

export const cacheMiddleware = (durationInMinutes = 5, options = {}) => {
    const { allowAuthenticated = false, prefix = '', scopeByUser = false } = options;
    return async (req, res, next) => {
        // Only cache GET requests
        if (req.method !== 'GET') {
            return next();
        }

        // Bypass cache for authenticated requests unless explicitly allowed (e.g. shared admin stats or public endpoints)
        if (!allowAuthenticated && (req.headers['authorization'] || req.cookies?.token)) {
            return next();
        }

        // Exclude specific routes if needed (e.g., health check)
        if (req.url.includes('/health') || req.url.includes('/api/notifications')) {
            return next();
        }

        const rawUrl = req.originalUrl || req.url;
        const userScope = scopeByUser && req.user?.id ? `:u${req.user.id}` : '';
        const key = `${prefix ? `${prefix}:` : ''}${rawUrl}${userScope}`;
        const isPublicCacheable = prefix === 'pub' && !scopeByUser;
        const applyCacheHeaders = () => {
            if (isPublicCacheable) {
                const maxAge = Math.min(Math.max(Math.round(durationInMinutes * 60), 30), 300);
                res.set('Cache-Control', `public, max-age=${maxAge}, stale-while-revalidate=${maxAge * 2}`);
            } else if (scopeByUser) {
                res.set('Cache-Control', 'private, max-age=30');
            }
        };

        try {
            // 1. Try Redis Cache first
            const redisData = await getCache(key);
            if (redisData) {
                applyCacheHeaders();
                res.set('X-Cache', 'HIT-REDIS');
                return res.json(redisData);
            }

            // 2. Try In-Memory Cache as fallback
            const cachedResponse = memoryCache.get(key);
            if (cachedResponse && cachedResponse.expiresAt > Date.now()) {
                applyCacheHeaders();
                res.set('X-Cache', 'HIT-MEM');
                return res.json(cachedResponse.data);
            }
        } catch (error) {
            console.error('[Cache] Read error:', error.message);
        }

        // Prevent multiple overrides
        if (res._isCachedWrapped) {
            return next();
        }
        res._isCachedWrapped = true;

        // Override res.json to capture the data
        const originalJson = res.json;
        res.json = function (data) {
            try {
                // Only cache successful responses (200 OK)
                if (res.statusCode === 200 && data) {
                    applyCacheHeaders();
                    res.set('X-Cache', 'MISS');
                    const expiresAt = Date.now() + durationInMinutes * 60 * 1000;

                    // Cap in-memory cache size to prevent unbounded memory growth
                    if (memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
                        const oldestKey = memoryCache.keys().next().value;
                        if (oldestKey !== undefined) memoryCache.delete(oldestKey);
                    }
                    // Save to In-Memory
                    memoryCache.set(key, {
                        data: data,
                        expiresAt: expiresAt
                    });

                    // Save to Redis (async)
                    setCache(key, data, durationInMinutes * 60).catch(err =>
                        console.error('[Cache] Redis save error:', err.message)
                    );
                }
            } catch (err) {
                console.error('[Cache] Strategy error:', err);
            }

            // Restore original before calling it
            res.json = originalJson;
            return originalJson.call(this, data);
        };

        next();
    };
};

/**
 * Helper to clear cache for a specific pattern or all
 */
export const clearCache = (pattern = null) => {
    if (!pattern) {
        memoryCache.clear();
        console.log('[Cache] Memory cleared');
    } else {
        const keys = Array.from(memoryCache.keys());
        keys.forEach(key => {
            if (key.includes(pattern)) {
                memoryCache.delete(key);
            }
        });
        console.log(`[Cache] Memory pattern cleared: ${pattern}`);
        delCacheByPattern(`*${pattern}*`).catch(err =>
            console.error(`[Cache] Redis clear pattern error [${pattern}]:`, err.message)
        );
    }
};

