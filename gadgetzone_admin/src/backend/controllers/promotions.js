import { Promotion, Store, Product } from '../models/index.js';
import { logError } from '../middleware/logging.js';

export const promotionsController = {
    // Obtenir les promotions d'un vendeur
    getMyPromotions: async (req, res) => {
        try {
            const store = req.store || await Store.findOne({ where: { userId: req.user.id } });
            if (!store) {
                return res.status(404).json({ error: 'Boutique non trouvée' });
            }

            const promotions = await Promotion.findAll({
                where: { storeId: store.id },
                order: [['createdAt', 'DESC']]
            });

            res.json(promotions);
        } catch (error) {
            logError(error, req, { type: 'Get My Promotions Error' });
            res.status(500).json({ error: 'Erreur lors de la récupération des promotions' });
        }
    },

    // Créer une promotion
    createPromotion: async (req, res) => {
        try {
            const store = req.store || await Store.findOne({ where: { userId: req.user.id } });
            if (!store) {
                return res.status(404).json({ error: 'Boutique non trouvée' });
            }

            const { title, description, code, discount, discountType, minAmount, startDate, endDate, applicableProducts, usageLimit } = req.body;

            const numericDiscount = Number(discount);
            if (!Number.isFinite(numericDiscount) || numericDiscount <= 0) {
                return res.status(400).json({ error: 'La remise doit être strictement positive.' });
            }
            if (discountType === 'percentage' && numericDiscount > 100) {
                return res.status(400).json({ error: 'Une remise en pourcentage ne peut pas dépasser 100%.' });
            }

            let validatedProducts = null;
            if (Array.isArray(applicableProducts) && applicableProducts.length > 0) {
                const productIds = applicableProducts.map((pid) => Number(pid)).filter(Number.isInteger);
                const ownedProducts = await Product.findAll({
                    where: { id: productIds, storeId: store.id },
                    attributes: ['id'],
                    raw: true
                });
                if (ownedProducts.length !== productIds.length) {
                    return res.status(403).json({ error: 'Certains produits sélectionnés n\'appartiennent pas à votre boutique.' });
                }
                validatedProducts = productIds;
            }

            const promotion = await Promotion.create({
                storeId: store.id,
                title,
                description,
                code: code ? String(code).trim().toUpperCase() : null,
                discount: numericDiscount,
                discountType: discountType === 'fixed' ? 'fixed' : 'percentage',
                minAmount: minAmount !== undefined && minAmount !== null ? Number(minAmount) : null,
                startDate,
                endDate,
                applicableProducts: validatedProducts,
                usageLimit: usageLimit !== undefined && usageLimit !== null ? Number(usageLimit) : null
            });

            res.status(201).json(promotion);
        } catch (error) {
            logError(error, req, { type: 'Create Promotion Error' });
            res.status(500).json({ error: 'Erreur lors de la création de la promotion' });
        }
    },

    // Mettre à jour une promotion
    updatePromotion: async (req, res) => {
        try {
            const { id } = req.params;
            const store = req.store || await Store.findOne({ where: { userId: req.user.id } });
            if (!store) {
                return res.status(404).json({ error: 'Boutique non trouvée' });
            }

            const promotion = await Promotion.findOne({ where: { id, storeId: store.id } });
            if (!promotion) {
                return res.status(404).json({ error: 'Promotion non trouvée' });
            }

            const { title, description, code, discount, discountType, minAmount, startDate, endDate, applicableProducts, usageLimit, isActive } = req.body;
            const updates = {};

            if (title !== undefined) updates.title = title;
            if (description !== undefined) updates.description = description;
            if (code !== undefined) updates.code = code ? String(code).trim().toUpperCase() : null;
            if (discountType !== undefined) updates.discountType = discountType === 'fixed' ? 'fixed' : 'percentage';

            const effectiveType = updates.discountType || promotion.discountType;
            if (discount !== undefined) {
                const numericDiscount = Number(discount);
                if (!Number.isFinite(numericDiscount) || numericDiscount <= 0) {
                    return res.status(400).json({ error: 'La remise doit être strictement positive.' });
                }
                if (effectiveType === 'percentage' && numericDiscount > 100) {
                    return res.status(400).json({ error: 'Une remise en pourcentage ne peut pas dépasser 100%.' });
                }
                updates.discount = numericDiscount;
            }

            if (minAmount !== undefined) updates.minAmount = minAmount !== null ? Number(minAmount) : null;
            if (startDate !== undefined) updates.startDate = startDate;
            if (endDate !== undefined) updates.endDate = endDate;
            if (usageLimit !== undefined) updates.usageLimit = usageLimit !== null ? Number(usageLimit) : null;
            if (isActive !== undefined) updates.isActive = Boolean(isActive);

            if (applicableProducts !== undefined) {
                if (Array.isArray(applicableProducts) && applicableProducts.length > 0) {
                    const productIds = applicableProducts.map((pid) => Number(pid)).filter(Number.isInteger);
                    const ownedProducts = await Product.findAll({
                        where: { id: productIds, storeId: store.id },
                        attributes: ['id'],
                        raw: true
                    });
                    if (ownedProducts.length !== productIds.length) {
                        return res.status(403).json({ error: 'Certains produits sélectionnés n\'appartiennent pas à votre boutique.' });
                    }
                    updates.applicableProducts = productIds;
                } else {
                    updates.applicableProducts = null;
                }
            }

            await promotion.update(updates);
            res.json(promotion);
        } catch (error) {
            logError(error, req, { type: 'Update Promotion Error' });
            res.status(500).json({ error: 'Erreur lors de la mise à jour de la promotion' });
        }
    },

    // Supprimer une promotion
    deletePromotion: async (req, res) => {
        try {
            const { id } = req.params;
            const store = req.store || await Store.findOne({ where: { userId: req.user.id } });
            if (!store) {
                return res.status(404).json({ error: 'Boutique non trouvée' });
            }

            const promotion = await Promotion.findOne({ where: { id, storeId: store.id } });
            if (!promotion) {
                return res.status(404).json({ error: 'Promotion non trouvée' });
            }

            await promotion.destroy();

            res.json({ message: 'Promotion supprimée avec succès' });
        } catch (error) {
            logError(error, req, { type: 'Delete Promotion Error' });
            res.status(500).json({ error: 'Erreur lors de la suppression de la promotion' });
        }
    }
};
