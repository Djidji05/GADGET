import express from 'express';
import { Banner, Category, HomepageConfig, Product, Store, Promotion } from '../models/index.js';
import sequelize from '../config/database.js';
import { Op } from 'sequelize';
import { applyPromotionsToProducts } from '../utils/promotionHelper.js';
import { diversifyByCategory, getRotationSeed } from '../utils/productDiversifier.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { cacheMiddleware, clearCache } from '../middleware/cacheMiddleware.js';

const router = express.Router();

const formatPrice = (price) => {
    return `${Math.round(price)} G`;
};

// --- Banners ---

// Get all banners (cached 5 min)
router.get('/banners', cacheMiddleware(5, { allowAuthenticated: true, prefix: 'pub' }), async (req, res) => {
    try {
        const banners = await Banner.findAll({
            order: [['order', 'ASC'], ['createdAt', 'DESC']]
        });
        res.json(banners);
    } catch (error) {
        console.error('Error fetching banners:', error);
        res.status(500).json({ error: 'Erreur lors de la récupération des bannières' });
    }
});

const ALLOWED_BANNER_FIELDS = ['title', 'subtitle', 'titleSize', 'titleWeight', 'titleColor', 'subtitleColor', 'image', 'textAlign', 'verticalAlign', 'buttonText', 'link', 'order', 'isActive', 'startDate', 'endDate'];
const pickBannerFields = (body) => {
    const out = {};
    for (const f of ALLOWED_BANNER_FIELDS) {
        if (body && body[f] !== undefined) out[f] = body[f];
    }
    return out;
};

// Create banner (admin only)
router.post('/banners', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const banner = await Banner.create(pickBannerFields(req.body));
        clearCache('/personalization');
        res.status(201).json(banner);
    } catch (error) {
        console.error('Error creating banner:', error);
        res.status(500).json({ error: 'Erreur lors de la création de la bannière' });
    }
});

// Update banner (admin only)
router.put('/banners/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const banner = await Banner.findByPk(req.params.id);
        if (!banner) {
            return res.status(404).json({ error: 'Bannière non trouvée' });
        }
        await banner.update(pickBannerFields(req.body));
        clearCache('/personalization');
        res.json(banner);
    } catch (error) {
        console.error('Error updating banner:', error);
        res.status(500).json({ error: 'Erreur lors de la mise à jour de la bannière' });
    }
});

// Delete banner (admin only)
router.delete('/banners/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const banner = await Banner.findByPk(req.params.id);
        if (!banner) {
            return res.status(404).json({ error: 'Bannière non trouvée' });
        }
        await banner.destroy();
        clearCache('/personalization');
        res.json({ message: 'Bannière supprimée' });
    } catch (error) {
        console.error('Error deleting banner:', error);
        res.status(500).json({ error: 'Erreur lors de la suppression de la bannière' });
    }
});

// --- Homepage Configurations (Sections) ---

// Get section config (cached 5 min)
router.get('/sections/:section', cacheMiddleware(5, { allowAuthenticated: true, prefix: 'pub' }), async (req, res) => {
    try {
        const { section } = req.params;
        const config = await HomepageConfig.findOne({ where: { section } });

        // Default structure if not found
        if (!config) {
            return res.json({
                section,
                content: { mode: 'manual', items: [], manualItems: [] },
                isActive: true
            });
        }

        // Logic for Top Discovery - Automatic Mode (auto category/catalog cards + manual cards)
        if (section === 'top_discovery' && config.content && config.content.mode === 'automatic') {
            try {
                const rotationSeed = getRotationSeed(6);
                const discoveryAttrs = ['id', 'name', 'image_url', 'price', 'original_price', 'category_id', 'is_featured', 'is_sponsored', 'sales_count', 'average_rating', 'created_at'];
                const activeProducts = await Product.findAll({
                    attributes: discoveryAttrs,
                    where: {
                        status: 'active',
                        moderation_status: 'approved'
                    },
                    include: [
                        { model: Category, as: 'category', attributes: ['id', 'name'] }
                    ],
                    limit: 80,
                    order: [
                        ['is_sponsored', 'DESC'],
                        ['is_featured', 'DESC'],
                        ['sales_count', 'DESC'],
                        ['average_rating', 'DESC'],
                        [sequelize.literal(`md5("Product"."id"::text || '-' || '${rotationSeed}')`), 'ASC']
                    ]
                });

                const autoCards = [];
                const mixedProducts = diversifyByCategory(activeProducts, rotationSeed);

                if (mixedProducts.length === 1) {
                    const p = mixedProducts[0];
                    autoCards.push({
                        id: `auto-discovery-promo-${p.id}`,
                        type: 'promo',
                        title: p.name,
                        subtitle: 'Découverte du moment',
                        image: p.image_url,
                        link: `/products/${p.id}`,
                        linkText: 'Découvrir',
                        promoText: formatPrice(p.price || 0),
                        promoTextColor: '#ffffff',
                        promoStyle: 'image'
                    });
                } else if (mixedProducts.length > 1) {
                    const cardPresets = [
                        { title: 'Sélection du moment', link: '/products', linkText: 'Voir plus' },
                        { title: 'Tendances à découvrir', link: '/products?sort=bestsellers', linkText: 'Voir plus' },
                        { title: 'Nouveautés variées', link: '/products?sort=newest', linkText: 'Voir plus' },
                        { title: 'Inspirations du jour', link: '/products?sort=rating', linkText: 'Voir plus' }
                    ];

                    // Créer jusqu'à 4 cartes de 4 produits mélangés par catégorie (fonctionne dès 1 carte)
                    for (let i = 0; i < cardPresets.length; i++) {
                        const chunk = mixedProducts.slice(i * 4, (i + 1) * 4);
                        if (chunk.length < 2 && autoCards.length > 0) break;
                        if (chunk.length === 0) break;

                        autoCards.push({
                            id: `auto-discovery-mix-${i}`,
                            type: 'grid',
                            title: cardPresets[i].title,
                            cols: 2,
                            items: chunk.map(p => ({
                                id: p.id,
                                name: p.name,
                                image: p.image_url,
                                link: `/products/${p.id}`
                            })),
                            link: cardPresets[i].link,
                            linkText: cardPresets[i].linkText
                        });
                    }
                }

                // Conserver et combiner les cartes manuelles configurées par l'admin
                const manualItems = Array.isArray(config.content.manualItems)
                    ? config.content.manualItems.filter(c => c && !String(c.id || '').startsWith('auto-discovery-'))
                    : [];

                const computedConfig = config.toJSON();
                computedConfig.content.items = [...autoCards, ...manualItems];
                return res.json(computedConfig);
            } catch (err) {
                console.error('Error generating auto top_discovery:', err);
                return res.json(config);
            }
        }

        // Logic for Deals to Discover - Automatic Mode
        if (section === 'deals_to_discover' && config.content && config.content.mode === 'automatic') {
            try {
                // 1. Fetch Active Direct Promotions (No Code)
                const activePromos = await Promotion.findAll({
                    where: {
                        code: null,
                        isActive: true,
                        startDate: { [Op.lte]: new Date() },
                        endDate: { [Op.gte]: new Date() }
                    }
                });

                // Extract all applicable product IDs
                let promoProductIds = [];
                activePromos.forEach(promo => {
                    if (Array.isArray(promo.applicableProducts)) {
                        promoProductIds = [...promoProductIds, ...promo.applicableProducts];
                    }
                });

                // 2. Fetch products with manual original_price > price OR from activePromos
                const dealAttrs = ['id', 'name', 'image_url', 'price', 'original_price', 'stock', 'storeId', 'category_id'];
                let products = await Product.findAll({
                    attributes: dealAttrs,
                    where: {
                        [Op.or]: [
                            { original_price: { [Op.gt]: sequelize.col('price') } },
                            { id: { [Op.in]: promoProductIds.length > 0 ? promoProductIds : [-1] } }
                        ],
                        status: 'active'
                    },
                    limit: 40,
                    order: [['updated_at', 'DESC']]
                });

                let sectionTitle = 'Réductions du moment';

                // 2. Fallback A: Top Rated (if no discounts)
                if (products.length === 0) {
                    products = await Product.findAll({
                        attributes: dealAttrs,
                        where: { status: 'active' },
                        limit: 12,
                        order: [['created_at', 'DESC']] // Or rating if available, using created_at for freshness
                    });

                    // Filter for "Community Favorites" (simulated by latest high-quality additions)
                    sectionTitle = 'Pépites de la communauté';
                }

                // 3. Fallback B: Low Stock (if still empty)
                if (products.length === 0) {
                    products = await Product.findAll({
                        attributes: dealAttrs,
                        where: {
                            status: 'active',
                            stock: { [Op.gt]: 0, [Op.lt]: 5 }
                        },
                        limit: 12,
                        order: [['stock', 'ASC']]
                    });
                    sectionTitle = 'Dernières opportunités';
                }

                // Generate Grid Cards based on count
                const autoCards = [];
                let currentItems = [];

                if (products.length === 1) {
                    // Rule: 1 product uses promo grid (large card)
                    const p = products[0];
                    const promo = activePromos.find(pr => Array.isArray(pr.applicableProducts) && pr.applicableProducts.includes(p.id));

                    let displayPrice = p.price;
                    let displayOriginalPrice = p.original_price;

                    if (promo) {
                        displayOriginalPrice = p.price;
                        if (promo.discountType === 'percentage') {
                            displayPrice = p.price * (1 - promo.discount / 100);
                        } else {
                            displayPrice = Math.max(0, p.price - promo.discount);
                        }
                    }

                    autoCards.push({
                        id: `auto-promo-${p.id}`,
                        type: 'promo',
                        title: p.name,
                        subtitle: sectionTitle,
                        image: p.image_url,
                        link: `/products/${p.id}`,
                        linkText: 'Profiter de l\'offre',
                        promoText: `${formatPrice(displayPrice || 0)}`,
                        promoTextColor: '#ffffff',
                        promoStyle: 'image'
                    });
                } else if (products.length > 1) {
                    // Use the helper to apply discounts
                    const productsWithPromos = await applyPromotionsToProducts(products);

                    productsWithPromos.forEach(p => {
                        currentItems.push({
                            id: p.id,
                            name: p.name,
                            image: p.image_url,
                            link: `/products/${p.id}`,
                            price: p.price,
                            originalPrice: p.original_price
                        });

                        if (currentItems.length === 4) {
                            autoCards.push({
                                id: `auto-deal-${autoCards.length}`,
                                type: 'grid',
                                title: sectionTitle,
                                cols: 2,
                                items: currentItems
                            });
                            currentItems = [];
                        }
                    });

                    // Remaining items (e.g. if we have 2, they will be in a grid of 2 spaces empty)
                    if (currentItems.length > 0) {
                        autoCards.push({
                            id: `auto-deal-${autoCards.length}`,
                            type: 'grid',
                            title: sectionTitle,
                            cols: 2,
                            items: currentItems
                        });
                    }
                }

                // Combine with manual items
                const manualItems = config.content.manualItems || [];

                const computedConfig = config.toJSON();
                computedConfig.content.items = [...autoCards, ...manualItems];

                return res.json(computedConfig);

            } catch (err) {
                console.error('Error generating auto deals:', err);
                // Fallback to simpler config on error
                return res.json(config);
            }
        }

        // Logic for Weather Picks - Automatic Mode
        if (section === 'weather_picks' && config.content && config.content.mode === 'automatic') {
            try {
                const now = new Date();
                const currentMonth = now.getMonth() + 1; // 1-12

                // Determine Active Tag
                let activeTag = config.content.weatherOverride || '';

                if (!activeTag) {
                    // Auto-detect based on date
                    if (currentMonth === 12) activeTag = 'noel';
                    else if (currentMonth >= 6 && currentMonth <= 8) activeTag = 'summer';
                    else if (currentMonth === 9) activeTag = 'school';
                    else if (currentMonth >= 11 || currentMonth <= 2) activeTag = 'winter';
                }

                const allItems = config.content.items || [];

                // Filter: Context-specific + Default
                let filteredItems = allItems.filter(item => item.tag === activeTag);

                // Titles Mapping
                const titles = {
                    'noel': { title: 'Sélection Spéciale Noël', subtitle: 'Célébrez les fêtes avec nos offres festives' },
                    'rain': { title: 'Sélection Temps de Pluie', subtitle: 'Restez au sec et profitez de l\'intérieur' },
                    'storm': { title: 'Indispensables Tempête', subtitle: 'Préparez-vous aux vents forts et intempéries' },
                    'summer': { title: 'Sélection Été & Chaleur', subtitle: 'Tout pour rester au frais sous le soleil' },
                    'school': { title: 'Spécial Rentrée Scolaire', subtitle: 'Prêt pour une nouvelle année de succès' },
                    'winter': { title: 'Confort d\'Hiver', subtitle: 'Chaleur et bien-être pour la saison froide' }
                };

                const contextMeta = titles[activeTag] || { title: 'Météo & Pratique', subtitle: 'Sélections adaptées à votre quotidien' };

                // If we don't have enough specific items, add default ones (tag empty)
                if (filteredItems.length < 3 && activeTag !== '') {
                    const defaultItems = allItems.filter(item => !item.tag);
                    filteredItems = [...filteredItems, ...defaultItems].slice(0, 6);
                }

                // If still nothing and no tag, just show all default
                if (filteredItems.length === 0) {
                    filteredItems = allItems.filter(item => !item.tag).slice(0, 6);
                }

                const computedConfig = config.toJSON();
                computedConfig.content.items = filteredItems;
                computedConfig.content.title = contextMeta.title;
                computedConfig.content.subtitle = contextMeta.subtitle;
                return res.json(computedConfig);

            } catch (err) {
                console.error('Error generating auto weather picks:', err);
                return res.json(config);
            }
        }


        res.json(config);

    } catch (error) {
        console.error(`Error fetching section ${req.params.section}:`, error);
        res.status(500).json({ 
            error: 'Erreur lors de la récupération de la configuration',
            details: error.message,
            stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
});

// Update section config (admin only)
router.post('/sections/:section', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { section } = req.params;
        const { content, isActive } = req.body;

        let config = await HomepageConfig.findOne({ where: { section } });

        if (config) {
            await config.update({ content, isActive });
        } else {
            config = await HomepageConfig.create({ section, content, isActive });
        }

        clearCache('/personalization');
        res.json(config);
    } catch (error) {
        console.error(`Error updating section ${req.params.section}:`, error);
        res.status(500).json({ error: 'Erreur lors de la mise à jour de la configuration' });
    }
});

export default router;
