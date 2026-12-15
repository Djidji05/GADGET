import OfferService from '../services/OfferService.js';

class OfferController {
    constructor() {
        this.offerService = new OfferService();
    }

    createOffer = async (req, res) => {
        try {
            if (!req.store) {
                return res.status(400).json({ error: 'Aucune boutique associée à ce compte.' });
            }
            const { productId, price, stock, condition, description, shipping_cost, delivery_time } = req.body;
            const parsedPrice = Number(price);
            const parsedStock = Number(stock);
            if (!productId || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
                return res.status(400).json({ error: 'Produit et prix positif requis.' });
            }
            if (!Number.isInteger(parsedStock) || parsedStock < 0) {
                return res.status(400).json({ error: 'Stock entier non négatif requis.' });
            }
            const data = {
                productId,
                price: parsedPrice,
                stock: parsedStock,
                condition: condition || 'new',
                description: description || null,
                shipping_cost: shipping_cost !== undefined ? Math.max(0, Number(shipping_cost) || 0) : 0,
                delivery_time: delivery_time || null,
                storeId: req.store.id // Ensure it's the seller's store
            };

            const offer = await this.offerService.create(data);
            res.status(201).json(offer);
        } catch (error) {
            console.error('❌ Controller Error [createOffer]:', error);
            res.status(400).json({ error: 'Failed to create offer', message: error.message });
        }
    };

    getOffersByProduct = async (req, res) => {
        try {
            const { productId } = req.params;
            const offers = await this.offerService.getOffersByProduct(productId);
            res.json(offers);
        } catch (error) {
            console.error('❌ Controller Error [getOffersByProduct]:', error);
            res.status(500).json({ error: 'Failed to fetch offers' });
        }
    };
}

export default new OfferController();
