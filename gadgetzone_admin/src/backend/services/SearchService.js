import client from '../config/meilisearch.js';

class SearchService {
    constructor() {
        this.client = client;
        this.indexName = 'products';
    }

    _toDocument(product) {
        const categoryId = product.category_id ?? product.category?.id ?? null;
        const storeId = product.storeId ?? product.store?.id ?? null;
        return {
            id: product.id,
            name: product.name,
            description: product.description,
            price: parseFloat(product.price),
            category: product.category?.name,
            category_id: categoryId !== null ? Number(categoryId) : null,
            brand: product.brand?.name,
            store: product.store?.name,
            store_id: storeId !== null ? Number(storeId) : null,
            status: product.status,
            moderation_status: product.moderation_status,
            image_url: product.image_url,
            is_sponsored: product.is_sponsored || false,
            average_rating: parseFloat(product.average_rating || 0),
            sales_count: parseInt(product.sales_count || 0),
            created_at: product.created_at,
            _geo: product.store?.latitude && product.store?.longitude ? {
                lat: parseFloat(product.store.latitude),
                lng: parseFloat(product.store.longitude)
            } : null
        };
    }

    /**
     * Index a product in Meilisearch
     */
    async indexProduct(product) {
        if (!this.client) return;
        try {
            const index = this.client.index(this.indexName);
            await index.addDocuments([this._toDocument(product)]);
        } catch (error) {
            console.error(`❌ Search Indexing Error [id:${product.id}]:`, error.message);
        }
    }

    /**
     * Remove a product from index
     */
    async deleteProduct(productId) {
        if (!this.client) return;
        try {
            await this.client.index(this.indexName).deleteDocument(productId);
        } catch (error) {
            console.error(`❌ Search Deletion Error [id:${productId}]:`, error.message);
        }
    }

    /**
     * Search products with typo tolerance and speed
     */
    async search(query, filters = {}, options = {}) {
        if (!this.client) return null;
        try {
            const limit = Math.min(Math.max(parseInt(options.limit) || 12, 1), 100);
            const page = Math.max(parseInt(options.page) || 1, 1);
            const searchOptions = {
                filter: filters,
                limit,
                offset: (page - 1) * limit
            };

            const parsedLat = options?.lat !== undefined ? Number(options.lat) : NaN;
            const parsedLng = options?.lng !== undefined ? Number(options.lng) : NaN;
            if (
                Number.isFinite(parsedLat) &&
                Number.isFinite(parsedLng) &&
                parsedLat >= -90 &&
                parsedLat <= 90 &&
                parsedLng >= -180 &&
                parsedLng <= 180
            ) {
                // Meilisearch geo-sort: prioritize distance
                searchOptions.sort = [`_geoPoint(${parsedLat}, ${parsedLng}):asc`];
            }

            const results = await this.client.index(this.indexName).search(query, searchOptions);
            return results;
        } catch (error) {
            console.error('❌ Meilisearch Query Error:', error.message);
            return null;
        }
    }

    /**
     * Full synchronization (Initial seed)
     */
    async syncAll(products) {
        if (!this.client) return;
        try {
            const documents = products.map(p => this._toDocument(p));
            await this.client.index(this.indexName).addDocuments(documents);
            console.log(`✅ Indexed ${documents.length} products in Meilisearch`);
        } catch (error) {
            console.error('❌ Meilisearch Sync Error:', error.message);
        }
    }

    /**
     * Configure index settings (Filterable, Sortable, etc.)
     */
    async setupIndex() {
        if (!this.client) return;
        try {
            const index = this.client.index(this.indexName);
            await index.updateSettings({
                filterableAttributes: ['status', 'moderation_status', 'category', 'category_id', 'brand', 'store', 'store_id', 'is_sponsored'],
                sortableAttributes: ['price', 'created_at', 'average_rating', 'sales_count', '_geo']
            });
            console.log('✅ Meilisearch Index Settings Updated (Geo-Sorting & Category/Store Filters Enabled)');
        } catch (error) {
            console.error('❌ Meilisearch Setup Error:', error.message);
        }
    }
}

export default new SearchService();
