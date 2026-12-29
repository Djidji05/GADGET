import ProductService from '../services/ProductService.js';

class ProductController {
    constructor() {
        this.productService = new ProductService();
    }

    getAllProducts = async (req, res) => {
        try {
            const {
                page = 1,
                limit = 10,
                search,
                category,
                brand,
                is_new,
                is_featured,
                promotions,
                vendor,
                storeId,
                ids,
                exclude_ids,
                minPrice,
                maxPrice,
                sortBy,
                lat,
                lng
            } = req.query;

            const isAdmin = req.user?.role === 'admin' || req.user?.role === 'gestionnaire';

            const result = await this.productService.searchProducts({
                page,
                limit,
                q: search,
                category,
                brand,
                is_new,
                is_featured,
                promotions,
                storeId: vendor || storeId,
                ids,
                exclude_ids,
                minPrice,
                maxPrice,
                sortBy,
                lat,
                lng,
                isAdmin
            });

            if (!isAdmin) {
                res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
            }
            res.json(result);
        } catch (error) {
            console.error('❌ Controller Error [getAllProducts]:', error);
            res.status(500).json({
                error: 'Failed to fetch products',
                ...(process.env.NODE_ENV !== 'production' && { message: error.message })
            });
        }
    };

    searchProducts = async (req, res) => {
        try {
            const { q, page = 1, limit = 10, ...filters } = req.query;
            const isAdmin = req.user?.role === 'admin' || req.user?.role === 'gestionnaire';
            const result = await this.productService.searchProducts({
                ...filters,
                q,
                page,
                limit,
                lat: filters.lat,
                lng: filters.lng,
                isAdmin
            });

            // The frontend website expects a flat array for search results
            res.json(result.products || result);
        } catch (error) {
            console.error('❌ Controller Error [searchProducts]:', error);
            res.status(500).json({ error: 'Search failed', message: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };

    getNewProducts = async (req, res) => {
        try {
            const { limit = 12, exclude_ids } = req.query;
            const isAdmin = req.user?.role === 'admin' || req.user?.role === 'gestionnaire';

            const result = await this.productService.searchProducts({
                page: 1,
                limit,
                sortBy: 'newest',
                exclude_ids,
                isAdmin
            });

            if (!isAdmin) {
                res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
            }
            res.json(result.products || result);
        } catch (error) {
            console.error('❌ Controller Error [getNewProducts]:', error);
            res.status(500).json({ error: 'Failed to fetch new products', message: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };

    getFeaturedProducts = async (req, res) => {
        try {
            const products = await this.productService.getFeaturedProducts();
            res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=600');
            res.json(products);
        } catch (error) {
            console.error('❌ Controller Error [getFeaturedProducts]:', error);
            res.status(500).json({ error: 'Failed to fetch featured products', message: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };

    getProductById = async (req, res) => {
        try {
            const isAdmin = req.user?.role === 'admin' || req.user?.role === 'gestionnaire';
            const product = await this.productService.getProductWithDetails(req.params.id, isAdmin);

            if (!product) {
                return res.status(404).json({ error: 'Product not found or inactive' });
            }
            res.json(product);
        } catch (error) {
            console.error('❌ Controller Error [getProductById]:', error);
            res.status(500).json({ error: 'Failed to fetch product', message: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };

    createProduct = async (req, res) => {
        try {
            // 🛡️ SÉCURISATION MASS ASSIGNMENT : Filtrer et forcer les champs critiques
            let data = { ...req.body };
            if (req.user.role === 'seller') {
                if (!req.store) {
                    return res.status(403).json({ error: 'Boutique introuvable', message: 'Aucune boutique associée à ce compte vendeur.' });
                }
                const sellerCreateAllowlist = [
                    'name', 'description', 'price', 'original_price', 'stock', 'category_id',
                    'image_url', 'images', 'condition', 'specifications', 'tags',
                    'brand_id', 'video_url', 'sku', 'weight', 'dimensions'
                ];
                const filteredCreate = {};
                for (const field of sellerCreateAllowlist) {
                    if (req.body[field] !== undefined) {
                        filteredCreate[field] = req.body[field];
                    }
                }
                // Forcer la boutique de l'utilisateur et le statut 'pending'
                filteredCreate.storeId = req.store.id;
                filteredCreate.moderation_status = 'pending';
                filteredCreate.status = 'active';
                filteredCreate.is_sponsored = false;
                filteredCreate.is_featured = false;
                data = filteredCreate;
            } else if (req.user.role === 'admin' || req.user.role === 'gestionnaire') {
                data.moderation_status = 'approved';
                if (!data.storeId) {
                    const { getOrCreateOfficialStore } = await import('../utils/officialStoreHelper.js');
                    const officialStore = await getOrCreateOfficialStore(req.user.id);
                    if (officialStore) {
                        data.storeId = officialStore.id;
                    }
                }
            }
            const product = await this.productService.create(data);
            res.status(201).json(product);
        } catch (error) {
            console.error('❌ Controller Error [createProduct]:', error);
            const msg = error.errors ? error.errors.map(e => e.message).join(', ') : error.message;
            res.status(400).json({ error: 'Failed to create product', message: msg, details: msg });
        }
    };

    updateProduct = async (req, res) => {
        try {
            const product = await this.productService.getById(req.params.id);
            if (!product) return res.status(404).json({ error: 'Product not found' });

            // 🛡️ Par défaut : admin et gestionnaire peuvent tout modifier
            // La variable est déclarée ici pour être accessible dans tout le bloc try
            let updateData = req.body;

            // Check ownership if seller
            if (req.user.role === 'seller') {
                if (!req.store || product.storeId !== req.store.id) {
                    return res.status(403).json({ error: 'Access denied: this product does not belong to your store' });
                }

                // Empêcher un vendeur de réactiver un produit supprimé par un administrateur
                if (product.status === 'deleted') {
                    return res.status(403).json({ error: 'Ce produit a été supprimé par un administrateur et ne peut pas être modifié.' });
                }

                // 🛡️ SÉCURISATION MASS ASSIGNMENT : Filtrer les champs autorisés pour les vendeurs
                const allowedFields = [
                    'name', 'description', 'price', 'original_price', 'stock', 'category_id', 
                    'image_url', 'images', 'condition', 'specifications', 'tags',
                    'brand_id', 'status', 'video_url'
                ];
                const filteredData = {};
                allowedFields.forEach(field => {
                    if (req.body[field] !== undefined) {
                        if (field === 'status' && !['active', 'inactive', 'draft'].includes(req.body.status)) {
                            return;
                        }
                        filteredData[field] = req.body[field];
                    }
                });

                // Re-soumettre à modération si des champs sensibles ont été modifiés
                const sensitiveFields = ['name', 'description', 'price', 'image_url', 'images', 'video_url'];
                if (sensitiveFields.some((f) => filteredData[f] !== undefined)) {
                    filteredData.moderation_status = 'pending';
                }

                updateData = filteredData;
            }

            const updatedProduct = await this.productService.update(req.params.id, updateData);
            res.json(updatedProduct);
        } catch (error) {
            console.error('❌ Controller Error [updateProduct]:', error);
            res.status(400).json({ error: 'Failed to update product', message: error.message });
        }
    };

    deleteProduct = async (req, res) => {
        try {
            const product = await this.productService.getById(req.params.id);
            if (!product) return res.status(404).json({ error: 'Product not found' });

            // Check ownership if seller
            if (req.user.role === 'seller' && product.storeId !== req.store.id) {
                return res.status(403).json({ error: 'Access denied' });
            }

            // Logical delete if reason provided (admin only)
            if ((req.user.role === 'admin' || req.user.role === 'gestionnaire') && req.body.reason) {
                const updated = await this.productService.update(req.params.id, {
                    status: 'deleted',
                    admin_note: req.body.reason
                });
                return res.json({ message: 'Product marked as deleted', product: updated });
            }

            await this.productService.delete(req.params.id);
            res.status(204).send();
        } catch (error) {
            console.error('❌ Controller Error [deleteProduct]:', error);
            res.status(500).json({ error: 'Failed to delete product', message: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };

    searchByImage = async (req, res) => {
        try {
            const { image } = req.body;
            if (!image) {
                return res.status(400).json({ error: 'Image requise' });
            }

            // 1. Identification par IA
            const ImageRecognitionService = (await import('../services/ImageRecognitionService.js')).default;
            const keywords = await ImageRecognitionService.identify(image);
            console.log('🤖 AI identified keywords:', keywords);

            if (!keywords || keywords.length === 0) {
                return res.json([]);
            }

            // 2. Recherche par les mots-clés trouvés
            const query = keywords.join(' ');
            const result = await this.productService.searchProducts({
                q: query,
                limit: 12,
                isAdmin: false
            });

            const products = result.products || result || [];
            const ids = products.map(p => p.id);

            res.json({ ids });
        } catch (error) {
            console.error('❌ Controller Error [searchByImage]:', error);
            res.status(500).json({ error: 'Échec de la recherche par image', message: process.env.NODE_ENV === 'production' ? 'Erreur serveur interne' : error.message });
        }
    };
}

export default new ProductController();
