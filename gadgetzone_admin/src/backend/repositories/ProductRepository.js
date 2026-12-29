import BaseRepository from './BaseRepository.js';
import { Product, Category, Brand, Review, Store, Offer, FlashSale, Boost } from '../models/index.js';
import { Op, Sequelize } from 'sequelize';
import { getCache, setCache } from '../config/redis.js';

export default class ProductRepository extends BaseRepository {
    constructor() {
        super(Product);
    }

    async findWithDetails(id) {
        return await this.model.findByPk(id, {
            include: [
                { model: Category, as: 'category' },
                { model: Brand, as: 'brand' },
                { model: Store, as: 'store' },
                {
                    model: Review,
                    as: 'reviews',
                    where: { status: 'approved' },
                    separate: true,
                    order: [['created_at', 'DESC']],
                    limit: 20
                },
                {
                    model: FlashSale,
                    as: 'flashSales',
                    where: { status: 'active', end_at: { [Op.gt]: new Date() } },
                    required: false
                },
                {
                    model: Boost,
                    as: 'boosts',
                    where: { status: 'active' },
                    required: false
                }
            ]
        });
    }

    async findBySlug(slug) {
        return await this.model.findOne({
            where: { slug },
            include: [
                { model: Category, as: 'category' },
                { model: Brand, as: 'brand' },
                { model: Store, as: 'store' },
                {
                    model: Review,
                    as: 'reviews',
                    where: { status: 'approved' },
                    separate: true,
                    order: [['created_at', 'DESC']],
                    limit: 20
                },
                {
                    model: FlashSale,
                    as: 'flashSales',
                    where: { status: 'active', end_at: { [Op.gt]: new Date() } },
                    required: false
                },
                {
                    model: Boost,
                    as: 'boosts',
                    where: { status: 'active' },
                    required: false
                }
            ]
        });
    }

    async search(filters = {}, options = {}) {
        const {
            q,
            category,
            brand,
            is_new,
            is_featured,
            promotions,
            storeId,
            isAdmin,
            ids,
            exclude_ids,
            minPrice,
            maxPrice,
            lat,
            lng,
            sortBy = 'relevance',
            rotationSeed,
            limit = 10,
            page,
            offset
        } = filters;

        const parsedLat = lat !== undefined && lat !== '' ? Number(lat) : NaN;
        const parsedLng = lng !== undefined && lng !== '' ? Number(lng) : NaN;
        const hasValidGeo =
            Number.isFinite(parsedLat) &&
            Number.isFinite(parsedLng) &&
            parsedLat >= -90 &&
            parsedLat <= 90 &&
            parsedLng >= -180 &&
            parsedLng <= 180;

        const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
        const safePage = Math.max(parseInt(page, 10) || 1, 1);
        const safeOffset = offset !== undefined && offset !== '' && !isNaN(Number(offset))
            ? Math.max(parseInt(offset, 10), 0)
            : (safePage - 1) * safeLimit;

        const conditions = [];

        if (is_featured === 'true' || is_featured === true) {
            conditions.push({ is_featured: true });
        }

        if (q) {
            // Sanitize query to avoid SQL LIKE crashes with backslashes
            const cleanQ = q.replace(/\\/g, '');
            // Typo-tolerant heuristic for SQLite/Postgres fallback:
            // "iphone 15" -> "%iphone%15%" or "%15%iphone%"
            const words = cleanQ.split(' ').filter(word => word.trim().length > 1);
            const fuzzyQ = words.join('%');
            
            const orConditions = [
                { name: { [Op.iLike]: `%${cleanQ}%` } },
                { description: { [Op.iLike]: `%${cleanQ}%` } }
            ];
            
            if (fuzzyQ.length > 2) {
                orConditions.push({ name: { [Op.iLike]: `%${fuzzyQ}%` } });
                orConditions.push({ description: { [Op.iLike]: `%${fuzzyQ}%` } });
                
                // Reverse order %mot2%mot1%
                if (words.length > 1) {
                    const reverseFuzzyQ = [...words].reverse().join('%');
                    orConditions.push({ name: { [Op.iLike]: `%${reverseFuzzyQ}%` } });
                }
            }

            conditions.push({
                [Op.or]: orConditions
            });
        }

        if (category) {
            const categoryId = parseInt(category);
            if (!isNaN(categoryId)) {
                // Optimisé: Récupère et met en cache l'arbre des catégories (TTL 5 min)
                let allCategories = await getCache('categories:tree:ids');
                if (!allCategories) {
                    allCategories = await Category.findAll({
                        attributes: ['id', 'parentId'],
                        raw: true
                    });
                    await setCache('categories:tree:ids', allCategories, 300);
                }

                const getDescendants = (parentId, list) => {
                    const children = list.filter(c => c.parentId === parentId);
                    let ids = children.map(c => c.id);
                    for (const id of ids) {
                        ids = ids.concat(getDescendants(id, list));
                    }
                    return ids;
                };

                const allCategoryIds = [categoryId, ...getDescendants(categoryId, allCategories)];
                conditions.push({ category_id: { [Op.in]: allCategoryIds } });
            }
        }

        if (brand) conditions.push({ brand_id: brand });

        let storeNameCondition = null;
        if (storeId && storeId !== 'undefined') {
            if (storeId === 'null') {
                conditions.push({ storeId: null });
            } else {
                const sid = parseInt(storeId);
                if (!isNaN(sid)) {
                    conditions.push({ storeId: sid });
                } else {
                    storeNameCondition = storeId;
                }
            }
        }

        if (is_new === 'true') conditions.push({ is_new: true });

        if (minPrice !== undefined && minPrice !== '' && !isNaN(Number(minPrice))) {
            const minP = Number(minPrice);
            conditions.push(Sequelize.where(Sequelize.fn('COALESCE', Sequelize.col('Product.buy_box_price'), Sequelize.col('Product.price')), { [Op.gte]: minP }));
        }

        if (maxPrice !== undefined && maxPrice !== '' && !isNaN(Number(maxPrice))) {
            const maxP = Number(maxPrice);
            conditions.push(Sequelize.where(Sequelize.fn('COALESCE', Sequelize.col('Product.buy_box_price'), Sequelize.col('Product.price')), { [Op.lte]: maxP }));
        }

        if (ids) {
            const idArray = String(ids).split(',').map(id => parseInt(id, 10)).filter(id => !isNaN(id));
            if (idArray.length > 0) conditions.push({ id: { [Op.in]: idArray } });
        }

        if (exclude_ids) {
            const excludeArray = String(exclude_ids).split(',').map(id => parseInt(id, 10)).filter(id => !isNaN(id));
            if (excludeArray.length > 0) conditions.push({ id: { [Op.notIn]: excludeArray } });
        }

        if (!isAdmin) {
            conditions.push({ status: 'active' });
            conditions.push({ moderation_status: 'approved' });
            // The store status check would normally be done via a join/literal or in-memory
        }

        const whereClause = conditions.length > 0 ? { [Op.and]: conditions } : {};

        // 🚀 ARCHITECTURE TWO-STEP SEARCH (Performance Extrême - V2)
        // Étape 1.1 : Récupérer uniquement le count (Ultra-rapide)
        const totalCount = await this.model.count({
            where: whereClause,
            include: storeNameCondition ? [{
                model: Store,
                as: 'store',
                attributes: [],
                where: {
                    [Op.or]: [
                        { slug: storeNameCondition },
                        { name: storeNameCondition }
                    ]
                },
                required: true
            }] : [],
            distinct: true
        });

        if (totalCount === 0) {
            return { count: 0, rows: [] };
        }

        // Étape 1.2 : Récupérer uniquement les IDs (Ultra-rapide grâce à l'index super-sort)
        const productsIds = await this.model.findAll({
            where: whereClause,
            attributes: [
                'id',
                ...(hasValidGeo ? [
                    [
                        Sequelize.literal(`
                        6371 * acos(
                            LEAST(1, GREATEST(-1,
                                cos(radians(${parsedLat})) * cos(radians("store".latitude)) * 
                                cos(radians("store".longitude) - radians(${parsedLng})) + 
                                sin(radians(${parsedLat})) * sin(radians("store".latitude))
                            ))
                        )
                        `),
                        'distance'
                    ]
                ] : [])
            ],
            include: [
                ...(storeNameCondition || hasValidGeo ? [{
                    model: Store,
                    as: 'store',
                    attributes: [],
                    where: storeNameCondition ? {
                        [Op.or]: [
                            { slug: storeNameCondition },
                            { name: storeNameCondition }
                        ]
                    } : {},
                    required: storeNameCondition ? true : false
                }] : [])
            ],
            limit: safeLimit,
            offset: safeOffset,
            order: this._getOrderClause(sortBy, hasValidGeo, rotationSeed),
            raw: true,
            subQuery: false
        });

        const idsToFetch = productsIds.map(p => p.id);

        // Étape 2 : Récupérer les détails complets UNIQUEMENT pour les IDs de la page actuelle
        const rows = await this.model.findAll({
            where: { id: { [Op.in]: idsToFetch } },
            include: [
                { model: Category, as: 'category', attributes: ['id', 'name'] },
                { model: Brand, as: 'brand', attributes: ['id', 'name', 'logo_url'] },
                {
                    model: Store,
                    as: 'store',
                    attributes: ['id', 'name', 'status']
                },
                {
                    model: Offer,
                    as: 'offers',
                    attributes: ['id', 'price', 'stock', 'condition', 'sales_count'],
                    where: { is_active: true, stock: { [Op.gt]: 0 } },
                    required: false,
                    separate: true,
                    limit: 1,
                    order: [['sales_count', 'DESC'], ['price', 'ASC']]
                },
                {
                    model: FlashSale,
                    as: 'flashSales',
                    where: { status: 'active', end_at: { [Op.gt]: new Date() } },
                    required: false,
                    separate: true
                },
                {
                    model: Boost,
                    as: 'boosts',
                    where: { status: 'active' },
                    required: false,
                    separate: true
                }
            ],
            attributes: {
                exclude: ['description', 'specifications', 'features', 'images', 'variants', 'admin_note']
            },
            order: this._getOrderClause(sortBy, false, rotationSeed)
        });

        // Préserver l'ordre exact déterminé à l'étape 1.2 (notamment en cas de tri par distance géographique)
        const orderIndex = new Map(idsToFetch.map((id, idx) => [id, idx]));
        rows.sort((a, b) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0));

        return {
            count: totalCount,
            rows: rows
        };
    }

    _getOrderClause(sortBy, hasLocation = false, rotationSeed = null) {
        const order = [];
        // Seed alphanumérique sécurisé pour la rotation périodique (PostgreSQL md5 déterministe)
        const safeSeed = rotationSeed ? String(rotationSeed).replace(/[^a-zA-Z0-9_-]/g, '') : '';
        const rotationExpr = safeSeed
            ? [Sequelize.literal(`md5("Product"."id"::text || '-' || '${safeSeed}')`), 'ASC']
            : null;

        switch (sortBy) {
            case 'newest':
                // Strictement les derniers ajouts en premier
                order.push(['created_at', 'DESC']);
                order.push(['id', 'DESC']);
                return order;
            case 'bestsellers':
                // Meilleures ventes réelles, puis mieux notés, puis rotation périodique entre ex-aequo
                order.push(['sales_count', 'DESC']);
                order.push(['average_rating', 'DESC']);
                order.push(['review_count', 'DESC']);
                if (rotationExpr) {
                    order.push(rotationExpr);
                } else {
                    order.push(['is_featured', 'DESC']);
                    order.push(['id', 'ASC']);
                }
                return order;
            case 'rating':
                order.push(['average_rating', 'DESC']);
                order.push(['review_count', 'DESC']);
                order.push(['sales_count', 'DESC']);
                order.push(['created_at', 'DESC']);
                return order;
            case 'name':
            case 'name_asc':
                order.push(['name', 'ASC']);
                return order;
            case 'price_asc':
                order.push([Sequelize.literal('COALESCE("Product"."buy_box_price", "Product"."price")'), 'ASC']);
                return order;
            case 'price_desc':
                order.push([Sequelize.literal('COALESCE("Product"."buy_box_price", "Product"."price")'), 'DESC']);
                return order;
            case 'relevance':
            default:
                // Pertinence e-commerce : sponsorisés -> proximité -> vedettes -> ventes -> notes -> rotation périodique
                order.push(['is_sponsored', 'DESC']);
                if (hasLocation) {
                    order.push([Sequelize.literal('distance'), 'ASC']);
                }
                order.push(['is_featured', 'DESC']);
                order.push(['sales_count', 'DESC']);
                order.push(['average_rating', 'DESC']);
                order.push(['review_count', 'DESC']);
                if (rotationExpr) {
                    order.push(rotationExpr);
                } else {
                    order.push(['created_at', 'DESC']);
                }
                return order;
        }
    }
}
