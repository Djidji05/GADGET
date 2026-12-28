import express from 'express';
import { getSEOSettings, updateSEOSettings, getSystemHealth, runMaintenance } from '../controllers/SEOController.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { Product, Store, Category } from '../models/index.js';

const router = express.Router();

const escapeXml = (str) =>
    String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

let sitemapCache = { xml: null, expiresAt: 0 };

/**
 * GET /api/seo/sitemap.xml (Public)
 * Génère dynamiquement le sitemap XML (pages statiques, catégories, boutiques, produits actifs)
 */
router.get('/sitemap.xml', async (req, res) => {
    try {
        if (sitemapCache.xml && Date.now() < sitemapCache.expiresAt) {
            res.setHeader('Content-Type', 'application/xml; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=1800');
            return res.send(sitemapCache.xml);
        }

        const baseUrl = (process.env.FRONTEND_URL || 'https://panyem.com').replace(/\/+$/, '');
        const today = new Date().toISOString().split('T')[0];

        const [products, stores, categories] = await Promise.all([
            Product.findAll({
                where: { status: 'active', moderation_status: 'approved' },
                attributes: ['id', 'slug', 'updated_at'],
                limit: 5000,
                order: [['updated_at', 'DESC']]
            }).catch(() => []),
            Store.findAll({
                where: { status: 'active' },
                attributes: ['id', 'slug', 'updated_at'],
                limit: 1000
            }).catch(() => []),
            Category.findAll({
                attributes: ['id', 'name'],
                limit: 200
            }).catch(() => [])
        ]);

        const urls = [
            { loc: `${baseUrl}/`, changefreq: 'daily', priority: '1.0', lastmod: today },
            { loc: `${baseUrl}/products`, changefreq: 'daily', priority: '0.9', lastmod: today },
            { loc: `${baseUrl}/promotions`, changefreq: 'daily', priority: '0.8', lastmod: today },
            { loc: `${baseUrl}/about`, changefreq: 'monthly', priority: '0.5', lastmod: today },
            { loc: `${baseUrl}/faq`, changefreq: 'monthly', priority: '0.5', lastmod: today },
            { loc: `${baseUrl}/contact`, changefreq: 'monthly', priority: '0.5', lastmod: today }
        ];

        for (const cat of categories) {
            urls.push({
                loc: `${baseUrl}/products?category=${encodeURIComponent(cat.id)}`,
                changefreq: 'weekly',
                priority: '0.7',
                lastmod: today
            });
        }

        for (const store of stores) {
            const slug = encodeURIComponent(String(store.slug || store.id));
            const lastmod = store.updated_at ? new Date(store.updated_at).toISOString().split('T')[0] : today;
            urls.push({
                loc: `${baseUrl}/store/${slug}`,
                changefreq: 'weekly',
                priority: '0.8',
                lastmod
            });
        }

        for (const product of products) {
            const slug = encodeURIComponent(String(product.slug || product.id));
            const lastmod = product.updated_at ? new Date(product.updated_at).toISOString().split('T')[0] : today;
            urls.push({
                loc: `${baseUrl}/products/${slug}`,
                changefreq: 'weekly',
                priority: '0.8',
                lastmod
            });
        }

        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n` +
            `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
            urls.map((u) =>
                `  <url>\n` +
                `    <loc>${escapeXml(u.loc)}</loc>\n` +
                `    <lastmod>${u.lastmod}</lastmod>\n` +
                `    <changefreq>${u.changefreq}</changefreq>\n` +
                `    <priority>${u.priority}</priority>\n` +
                `  </url>`
            ).join('\n') +
            `\n</urlset>`;

        sitemapCache = { xml, expiresAt: Date.now() + 30 * 60 * 1000 };
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=1800');
        res.send(xml);
    } catch (error) {
        console.error('❌ Sitemap generation error:', error);
        res.status(500).send('Error generating sitemap');
    }
});

// Toutes les autres routes SEO/Health sont réservées aux admins
router.use(authenticateToken, requireAdmin);

router.get('/settings', getSEOSettings);
router.post('/settings', updateSEOSettings);
router.get('/health-stats', getSystemHealth);
router.post('/maintenance', runMaintenance);

export default router;
