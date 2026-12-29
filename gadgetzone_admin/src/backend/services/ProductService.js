import BaseService from './BaseService.js';
import ProductRepository from '../repositories/ProductRepository.js';
import { applyPromotionsToProducts, applyPromotionsToProduct } from '../utils/promotionHelper.js';
import { diversifyByCategory, getRotationSeed } from '../utils/productDiversifier.js';
import { getCache, setCache, delCache, delCacheByPattern } from '../config/redis.js';
import { clearCache } from '../middleware/cacheMiddleware.js';
import searchService from './SearchService.js';
import OfferRepository from '../repositories/OfferRepository.js';
import { Product, Offer, Store, User, Category } from '../models/index.js';
import LocalFileService from './LocalFileService.js';
import { slugify } from '../utils/slugify.js';


export default class ProductService extends BaseService {
    constructor() {
        const repository = new ProductRepository();
        super(repository);
        this.offerRepository = new OfferRepository();
    }

    async getProductWithDetails(id, isAdmin = false) {
        const cacheKey = `product:${id}:${isAdmin ? 'admin' : 'public'}`;

        if (!isAdmin) {
            const cached = await getCache(cacheKey);
            if (cached) return cached;
        }

        const isNumeric = /^\d+$/.test(id);
        const product = isNumeric
            ? await this.repository.findWithDetails(id)
            : await this.repository.findBySlug(id);

        if (!product) return null;

        // If not admin and product/store is not active, return null
        if (!isAdmin && (
            product.status !== 'active' ||
            product.moderation_status !== 'approved' ||
            (product.store && product.store.status !== 'active')
        )) {
            return null;
        }

        const [processed, offers] = await Promise.all([
            applyPromotionsToProduct(product),
            this.offerRepository.findByProduct(product.id)
        ]);
        const availableOffers = offers.filter(o => o.stock > 0 && o.is_active);

        const buyBoxWinner = availableOffers.length > 0 ? availableOffers[0] : null;

        const result = {
            ...processed.toJSON ? processed.toJSON() : processed,
            offers: availableOffers,
            buyBox: buyBoxWinner,
            // Override main price and stock with Buy Box winner if available
            price: buyBoxWinner ? buyBoxWinner.price : processed.price,
            stock: buyBoxWinner ? buyBoxWinner.stock : processed.stock
        };

        if (!isAdmin) {
            await setCache(cacheKey, result, 3600); // Cache for 1 hour
        }

        return result;
    }

    async searchProducts(filters = {}) {
        const isPublicSearch = !filters.isAdmin;
        const sortMode = filters.sortBy || 'relevance';
        const useRotation = isPublicSearch && !filters.q && ['relevance', 'bestsellers'].includes(sortMode);
        const rotationSeed = useRotation ? getRotationSeed(6) : null;

        const normalizedFilters = { ...filters };
        if (rotationSeed) normalizedFilters.rotationSeed = rotationSeed;
        if (normalizedFilters.lat !== undefined && normalizedFilters.lat !== null && normalizedFilters.lat !== '') {
            const latNum = Number(normalizedFilters.lat);
            if (Number.isFinite(latNum)) normalizedFilters.lat = latNum.toFixed(2);
        }
        if (normalizedFilters.lng !== undefined && normalizedFilters.lng !== null && normalizedFilters.lng !== '') {
            const lngNum = Number(normalizedFilters.lng);
            if (Number.isFinite(lngNum)) normalizedFilters.lng = lngNum.toFixed(2);
        }
        const cacheKey = `products:search:${JSON.stringify(normalizedFilters)}`;

        if (isPublicSearch) {
            const cached = await getCache(cacheKey);
            if (cached) {
                return cached;
            }
        }

        // Instant search with Meilisearch if 'q' is provided (supports category & numeric storeId filters)
        const canUseMeiliStore = !filters.storeId || filters.storeId === 'undefined' || !isNaN(parseInt(filters.storeId));
        const canUseMeiliCat = !filters.category || !isNaN(parseInt(filters.category));
        const hasCustomSqlSort = filters.sortBy && filters.sortBy !== 'relevance';
        const hasPriceOrExclude = filters.minPrice !== undefined || filters.maxPrice !== undefined || filters.exclude_ids;
        if (filters.q && !filters.isAdmin && !filters.brand && !filters.ids && !hasCustomSqlSort && !hasPriceOrExclude && filters.promotions !== 'true' && canUseMeiliStore && canUseMeiliCat) {
            const filterParts = ["status = 'active'", "moderation_status = 'approved'"];

            if (filters.category && !isNaN(parseInt(filters.category))) {
                const categoryId = parseInt(filters.category);
                let allCategories = await getCache('categories:tree:ids');
                if (!allCategories) {
                    allCategories = await Category.findAll({ attributes: ['id', 'parentId'], raw: true });
                    await setCache('categories:tree:ids', allCategories, 300);
                }
                const getDescendants = (pid, list) => {
                    const children = list.filter(c => c.parentId === pid);
                    let ids = children.map(c => c.id);
                    for (const cid of ids) ids = ids.concat(getDescendants(cid, list));
                    return ids;
                };
                const allCategoryIds = [categoryId, ...getDescendants(categoryId, allCategories)];
                filterParts.push(`category_id IN [${allCategoryIds.join(', ')}]`);
            }

            if (filters.storeId && filters.storeId !== 'undefined' && !isNaN(parseInt(filters.storeId))) {
                filterParts.push(`store_id = ${parseInt(filters.storeId)}`);
            }

            const limit = Math.min(Math.max(parseInt(filters.limit) || 12, 1), 100);
            const page = Math.max(parseInt(filters.page) || 1, 1);
            const searchResults = await searchService.search(filters.q,
                filterParts.join(' AND '),
                {
                    lat: filters.lat,
                    lng: filters.lng,
                    limit,
                    page
                }
            );

            if (searchResults && searchResults.hits) {
                const total = searchResults.estimatedTotalHits ?? searchResults.nbHits ?? searchResults.hits.length;
                const responseList = {
                    products: searchResults.hits,
                    pagination: {
                        total,
                        page,
                        limit,
                        totalPages: Math.max(1, Math.ceil(total / limit))
                    }
                };

                if (isPublicSearch) {
                    await setCache(cacheKey, responseList, 600);
                }

                return responseList;
            }
        }

        // Fallback to traditional DB search for advanced filters
        console.log('🏛️ Falling back to SQL search');
        const result = await this.repository.search({ ...filters, rotationSeed });

        // Convertir en objets simples immédiatement (Performance Rocket)
        const productsList = result.rows.map(p => p.toJSON ? p.toJSON() : p);

        // Appliquer les promotions en mémoire (Cache CPU ultra-rapide)
        const products = await applyPromotionsToProducts(productsList);

        // Les champs dénormalisés sont déjà présents
        let processedProducts = products.map(p => ({
            ...p,
            price: Number(p.buy_box_price || p.price || 0),
            totalSales: parseInt(p.sales_count || 0)
        }));

        // Mélanger par catégorie (round-robin) pour éviter les paquets de produits identiques
        // Uniquement en navigation catalogue publique (sans filtre de catégorie spécifique ni tri strict prix/nom/note)
        const shouldDiversify =
            !filters.isAdmin &&
            !filters.category &&
            !filters.q &&
            ['relevance', 'bestsellers', 'newest'].includes(sortMode);
        if (shouldDiversify) {
            processedProducts = diversifyByCategory(processedProducts, sortMode === 'newest' ? null : rotationSeed);
        }

        const responseList = {
            products: processedProducts,
            pagination: {
                total: result.count,
                page: parseInt(filters.page || 1),
                limit: parseInt(filters.limit || 10),
                totalPages: Math.ceil(result.count / (filters.limit || 10))
            }
        };

        if (isPublicSearch) {
            await setCache(cacheKey, responseList, 600);
        }

        return responseList;
    }

    async getFeaturedProducts() {
        const rotationSeed = getRotationSeed(6);
        const cacheKey = `products:featured:${rotationSeed}`;
        const cached = await getCache(cacheKey);
        if (cached) return cached;

        let result = await this.repository.search({
            is_featured: 'true',
            sortBy: 'relevance',
            rotationSeed,
            limit: 16
        });

        // Fallback si aucun produit n'est encore marqué "vedette" en admin
        if (!result.rows || result.rows.length === 0) {
            result = await this.repository.search({
                sortBy: 'relevance',
                rotationSeed,
                limit: 12
            });
        }

        const plainRows = result.rows.map(p => (p.toJSON ? p.toJSON() : p));
        const withPromos = await applyPromotionsToProducts(plainRows);
        const processed = diversifyByCategory(
            withPromos.map(p => ({
                ...p,
                price: Number(p.buy_box_price || p.price || 0),
                totalSales: parseInt(p.sales_count || 0)
            })),
            rotationSeed
        );

        await setCache(cacheKey, processed, 1800);
        return processed;
    }

    async create(data, options = {}) {
        // Garantir qu'un storeId valide et lié à Panyem est défini
        if (!data.storeId) {
            const { Op } = await import('sequelize');
            let officialStore = await Store.findOne({ where: { name: { [Op.like]: '%Panyem%' } } })
                             || await Store.findOne({ where: { name: { [Op.like]: '%panyem%' } } });
            if (!officialStore) {
                const adminUser = await User.findOne({ where: { role: 'admin' } }) || await User.findOne();
                if (adminUser) {
                    officialStore = await Store.create({
                        name: 'Panyem',
                        slug: 'panyem',
                        description: 'Boutique officielle Panyem',
                        userId: adminUser.id,
                        status: 'active'
                    });
                }
            }
            if (officialStore) {
                data.storeId = officialStore.id;
            } else {
                let defaultStore = await Store.findOne({ order: [['id', 'ASC']] });
                data.storeId = defaultStore ? defaultStore.id : 1;
            }
        }

        // Traiter les images Base64 avant création
        if (data.image_url) {
            data.image_url = await LocalFileService.saveBase64Image(data.image_url, 'products', 'prod_main');
        }
        if (Array.isArray(data.images)) {
            data.images = await Promise.all(
                data.images.map((img, i) => LocalFileService.saveBase64Image(img, 'products', `prod_gal_${i}`))
            );
        }

        if (!data.slug && data.name) {
            let slug = slugify(data.name);
            let uniqueSlug = slug;
            let counter = 1;
            while (await Product.findOne({ where: { slug: uniqueSlug } })) {
                uniqueSlug = `${slug}-${counter}`;
                counter++;
            }
            data.slug = uniqueSlug;
        }

        const product = await super.create(data, options);

        // Create the initial offer for this product
        await Offer.create({
            productId: product.id,
            storeId: data.storeId,
            price: data.price,
            stock: data.stock || 0,
            condition: data.condition || 'new',
            shipping_days_min: data.shipping_days_min || 3,
            shipping_days_max: data.shipping_days_max || 5
        });


        // Indexation Meilisearch en arrière-plan pour ne pas bloquer la réponse HTTP
        this.repository.findWithDetails(product.id)
            .then(detailedProduct => {
                if (detailedProduct) return searchService.indexProduct(detailedProduct);
            })
            .catch(err => console.error('[ProductService] Async index error:', err.message));
        await this.invalidateProductCache();
        return product;
    }

    async update(id, data, options = {}) {
        // Traiter les images Base64 avant mise à jour
        if (data.image_url) {
            data.image_url = await LocalFileService.saveBase64Image(data.image_url, 'products', `prod_${id}_main`);
        }
        if (Array.isArray(data.images)) {
            data.images = await Promise.all(
                data.images.map((img, i) => LocalFileService.saveBase64Image(img, 'products', `prod_${id}_gal_${i}`))
            );
        }

        const product = await super.update(id, data, options);
        // Indexation Meilisearch en arrière-plan
        this.repository.findWithDetails(id)
            .then(detailedProduct => {
                if (detailedProduct) return searchService.indexProduct(detailedProduct);
            })
            .catch(err => console.error('[ProductService] Async index error:', err.message));
        await this.invalidateProductCache(id);
        return product;
    }


    async delete(id, options = {}) {
        const deleted = await super.delete(id, options);
        if (deleted) {
            await searchService.deleteProduct(id);
            await this.invalidateProductCache(id);
        }
        return deleted;
    }

    async invalidateProductCache(id = null) {
        if (id) {
            await delCache(`product:${id}:public`);
            await delCache(`product:${id}:admin`);
        }
        await delCacheByPattern('products:search:*');
        await delCache('products:featured');
        clearCache('/products');
    }

    async updateStock(productId, quantityChange) {
        const product = await this.repository.findById(productId);
        if (!product) throw new Error('Product not found');

        const newStock = product.stock + quantityChange;
        if (newStock < 0) throw new Error('Insufficient stock');

        const updated = await this.repository.update(productId, { stock: newStock });

        // Re-index after stock change in background
        this.repository.findWithDetails(productId)
            .then(detailedProduct => {
                if (detailedProduct) return searchService.indexProduct(detailedProduct);
            })
            .catch(err => console.error('[ProductService] Async stock index error:', err.message));

        await this.invalidateProductCache(productId);
        return updated;
    }

    async syncAllToSearch() {
        const { rows: products } = await this.repository.search({ limit: 1000 });
        await searchService.syncAll(products);
        return products.length;
    }
}
