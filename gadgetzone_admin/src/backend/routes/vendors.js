import express from 'express';
import db, { Store, User, Product, Order, OrderItem, Payout, OrderLog, Deposit, Review, Message, Conversation, Category, Boost, ForumPost, ForumComment, ForumLike, StoreFollower } from '../models/index.js';
import { slugify } from '../utils/slugify.js';
import PaymentService from '../services/PaymentService.js';
import OrderService from '../services/OrderService.js';
import { authenticateToken, requireAdmin, isSeller, checkStoreActive, optionalAuth } from '../middleware/auth.js';
import { cacheMiddleware } from '../middleware/cacheMiddleware.js';

import { Op } from 'sequelize';
import { notifyNewVendorApplication, notifyOrderStatusChange } from '../utils/notificationHelper.js';
import { getOrCreateOfficialStore } from '../utils/officialStoreHelper.js';

const router = express.Router();

/**
 * GET /api/vendors
 * Get all active vendors (public)
 */
router.get('/', cacheMiddleware(5, { allowAuthenticated: true, prefix: 'pub' }), async (req, res) => {
    try {
        const vendors = await Store.findAll({
            where: { status: 'active' },
            attributes: ['id', 'name', 'description', 'logoUrl', 'bannerUrl'],
            order: [['name', 'ASC']],
            limit: 50, // ⚡ Sécurité: ne pas charger tous les vendeurs en une fois
            raw: true
        });
        res.json(vendors);
    } catch (error) {
        console.error('Fetch active vendors error:', error);
        res.status(500).json({ error: 'Server error', message: 'Erreur lors de la récupération des vendeurs.' });
    }
});



/**
 * POST /api/vendors/apply
 * Apply to become a vendor
 */
router.post('/apply', authenticateToken, async (req, res) => {
    try {
        const {
            storeName,
            storeDescription,
            businessType,
            taxId,
            address,
            whatsapp,
            productStyle,
            identityData
        } = req.body;
        const userId = req.user.id;

        if (!storeName) return res.status(400).json({ message: 'Le nom de la boutique est requis.' });
        if (!address || !whatsapp) return res.status(400).json({ message: 'Adresse et WhatsApp sont requis.' });

        const existingStore = await Store.findOne({ where: { userId } });
        if (existingStore) {
            if (existingStore.status === 'pending') {
                return res.status(400).json({
                    error: 'Application pending',
                    message: 'Vous avez déjà une candidature en cours d\'examen. Vous ne pouvez pas soumettre une nouvelle candidature tant qu\'elle n\'a pas été annulée.'
                });
            }
            if (existingStore.status === 'active') {
                return res.status(400).json({
                    error: 'Store active',
                    message: 'Votre compte vendeur est déjà actif.'
                });
            }
            if (existingStore.status === 'suspended') {
                return res.status(403).json({
                    error: 'Store suspended',
                    message: 'Votre boutique est suspendue. Contactez le support pour toute réactivation.'
                });
            }

            // Si la précédente candidature était annulée ou refusée, on la met à jour et relance en statut pending
            let slug = slugify(storeName);
            let uniqueSlug = slug;
            let counter = 1;
            while (await Store.findOne({ where: { slug: uniqueSlug, id: { [Op.ne]: existingStore.id } } })) {
                uniqueSlug = `${slug}-${counter}`;
                counter++;
            }

            await existingStore.update({
                name: storeName,
                slug: uniqueSlug,
                description: storeDescription,
                status: 'pending',
                settings: {
                    businessType,
                    taxId,
                    address,
                    whatsapp,
                    productStyle,
                    identityData: identityData || existingStore.settings?.identityData
                }
            });

            await notifyNewVendorApplication(existingStore, req.user);

            return res.status(200).json({
                message: 'Nouvelle candidature envoyée avec succès ! En attente de validation.',
                store: existingStore
            });
        }

        const existingName = await Store.findOne({ where: { name: storeName } });
        if (existingName) {
            return res.status(409).json({
                error: 'Name taken',
                message: 'Ce nom de boutique est déjà pris.'
            });
        }

        let slug = slugify(storeName);
        let uniqueSlug = slug;
        let counter = 1;
        while (await Store.findOne({ where: { slug: uniqueSlug } })) {
            uniqueSlug = `${slug}-${counter}`;
            counter++;
        }

        const newStore = await Store.create({
            name: storeName,
            slug: uniqueSlug,
            description: storeDescription,
            userId,
            status: 'pending',
            settings: {
                businessType,
                taxId,
                address,
                whatsapp,
                productStyle,
                identityData: identityData
            }
        });

        await notifyNewVendorApplication(newStore, req.user);

        res.status(201).json({
            message: 'Candidature envoyée avec succès ! Votre boutique est en attente de validation.',
            store: newStore
        });

    } catch (error) {
        console.error('Vendor application error:', error);
        res.status(500).json({ error: 'Server error', message: 'Erreur lors de la création de la boutique.' });
    }
});

/**
 * POST /api/vendors/cancel-application
 * Cancel a pending vendor application
 */
router.post('/cancel-application', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const store = await Store.findOne({ where: { userId } });

        if (!store) {
            return res.status(404).json({ message: 'Aucune candidature trouvée.' });
        }

        if (store.status !== 'pending') {
            return res.status(400).json({ message: 'Seules les candidatures en attente de validation peuvent être annulées.' });
        }

        store.status = 'cancelled';
        await store.save();

        res.json({
            message: 'Votre candidature a été annulée avec succès. Vous pouvez maintenant soumettre une nouvelle candidature.',
            store
        });

    } catch (error) {
        console.error('Cancel application error:', error);
        res.status(500).json({ error: 'Server error', message: 'Erreur lors de l\'annulation de la candidature.' });
    }
});

/**
 * PUT /api/vendors/apply
 * Update existing vendor application
 */
router.put('/apply', authenticateToken, async (req, res) => {
    try {
        const {
            storeName,
            storeDescription,
            businessType,
            taxId,
            address,
            whatsapp,
            productStyle,
            identityData
        } = req.body;
        const userId = req.user.id;

        const store = await Store.findOne({ where: { userId } });
        if (!store) {
            return res.status(404).json({ message: 'Aucune candidature trouvée à mettre à jour.' });
        }

        if (store.status === 'suspended' || store.status === 'active') {
            return res.status(403).json({
                error: 'Forbidden',
                message: 'Impossible de modifier une candidature pour une boutique active ou suspendue.'
            });
        }

        store.name = storeName || store.name;
        store.description = storeDescription || store.description;

        const newSettings = {
            ...store.settings,
            businessType: businessType || store.settings?.businessType,
            taxId: taxId || store.settings?.taxId,
            address: address || store.settings?.address,
            whatsapp: whatsapp || store.settings?.whatsapp,
            productStyle: productStyle || store.settings?.productStyle,
        };

        if (identityData) {
            newSettings.identityData = identityData;
        }

        store.settings = newSettings;
        store.status = 'pending';

        await store.save();

        res.json({
            message: 'Candidature mise à jour avec succès.',
            store
        });

    } catch (error) {
        console.error('Vendor update error:', error);
        res.status(500).json({ error: 'Server error', message: 'Erreur lors de la mise à jour.' });
    }
});

/**
 * GET /api/vendors/me
 * Get current user's store
 */
router.get('/me', authenticateToken, async (req, res) => {
    try {
        let store = await Store.findOne({ where: { userId: req.user.id } });
        if (!store && ['admin', 'gestionnaire'].includes(req.user.role)) {
            store = await getOrCreateOfficialStore(req.user.id);
        }
        if (!store) {
            return res.status(200).json(null);
        }
        res.json(store);
    } catch (error) {
        console.error('Get my store error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

/**
 * GET /api/vendors/:id
 * Get a specific vendor profile (public)
 */
router.get('/:id', optionalAuth, async (req, res) => {
    try {
        const { id } = req.params;

        if (!id || id === 'undefined') {
            return res.status(400).json({ error: 'Invalid ID', message: 'Identifiant de boutique invalide.' });
        }

        let vendor;
        if (!isNaN(parseInt(id))) {
            vendor = await Store.findByPk(id, {
                attributes: ['id', 'name', 'description', 'logoUrl', 'bannerUrl', 'status', 'follower_count', 'trust_score']
            });
        } else {
            // Recherche par slug
            vendor = await Store.findOne({
                where: { slug: id },
                attributes: ['id', 'name', 'description', 'logoUrl', 'bannerUrl', 'status', 'follower_count', 'trust_score']
            });

            // Fallback: search by name if slug not found (for backward compatibility during migration)
            if (!vendor) {
                vendor = await Store.findOne({
                    where: { name: id },
                    attributes: ['id', 'name', 'description', 'logoUrl', 'bannerUrl', 'status', 'follower_count', 'trust_score']
                });
            }
        }

        if (!vendor || vendor.status !== 'active') {
            return res.status(404).json({ error: 'Vendor not found', message: 'Boutique introuvable ou inactive.' });
        }

        const storeIdNum = vendor.id;

        // Calculate Average Rating
        const reviews = await Review.findAll({
            include: [{
                model: Product,
                as: 'product',
                where: { storeId: storeIdNum },
                attributes: []
            }],
            attributes: [
                [db.sequelize.fn('AVG', db.sequelize.col('Review.rating')), 'averageRating'],
                [db.sequelize.fn('COUNT', db.sequelize.col('Review.id')), 'reviewCount']
            ],
            raw: true
        });

        // Calculate Shipping Speed (Heuristic/Simulated for now)
        const shippingSpeed = 95 + (parseInt(id) % 5);

        const vendorData = vendor.toJSON();
        vendorData.averageRating = parseFloat(reviews[0]?.averageRating || 4.8).toFixed(1);
        vendorData.reviewCount = parseInt(reviews[0]?.reviewCount || 0);
        vendorData.shippingSpeed = shippingSpeed;

        // Is following check (if user logged in)
        let isFollowing = false;
        if (req.user) {
            const follow = await StoreFollower.findOne({
                where: { storeId: storeIdNum, userId: req.user.id }
            });
            isFollowing = !!follow;
        }

        vendorData.isFollowing = isFollowing;

        res.json(vendorData);
    } catch (error) {
        console.error('Fetch vendor detail error:', error);
        res.status(500).json({ error: 'Server error', message: error.message });
    }
});

/**
 * POST /api/vendors/:id/follow
 * Follow a store
 */
router.post('/:id/follow', authenticateToken, async (req, res) => {
    try {
        const storeId = req.params.id;
        const userId = req.user.id;

        const store = await Store.findByPk(storeId);
        if (!store) return res.status(404).json({ message: 'Boutique introuvable.' });

        const [follow, created] = await StoreFollower.findOrCreate({
            where: { storeId, userId }
        });

        if (created) {
            await store.increment('follower_count');
        }

        res.json({ 
            message: 'Vous suivez maintenant cette boutique.', 
            isFollowing: true,
            follower_count: store.follower_count + (created ? 1 : 0)
        });
    } catch (error) {
        console.error('Follow store error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

/**
 * DELETE /api/vendors/:id/follow
 * Unfollow a store
 */
router.delete('/:id/follow', authenticateToken, async (req, res) => {
    try {
        const storeId = req.params.id;
        const userId = req.user.id;

        const store = await Store.findByPk(storeId);
        if (!store) return res.status(404).json({ message: 'Boutique introuvable.' });

        const deleted = await StoreFollower.destroy({
            where: { storeId, userId }
        });

        if (deleted > 0) {
            await store.decrement('follower_count');
        }

        res.json({ 
            message: 'Vous ne suivez plus cette boutique.', 
            isFollowing: false,
            follower_count: Math.max(0, store.follower_count - (deleted > 0 ? 1 : 0))
        });
    } catch (error) {
        console.error('Unfollow store error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});


/**
 * PUT /api/vendors/me
 * Update store settings (name, description, logo)
 */
router.put('/me', authenticateToken, isSeller, async (req, res) => {
    try {
        let store = await Store.findOne({ where: { userId: req.user.id } });
        if (!store && ['admin', 'gestionnaire'].includes(req.user.role)) {
            store = await getOrCreateOfficialStore(req.user.id);
        }
        
        if (!store) {
            return res.status(404).json({ message: 'Boutique non trouvée' });
        }
        
        // Bloquer les modifications critiques si suspendue
        if (store.status === 'suspended') {
            return res.status(403).json({ message: 'Votre boutique est suspendue' });
        }

        const { 
            name, description, logoUrl, bannerUrl,
            phone, address, facebook, instagram,
            moncashNumber, natcashNumber, settings 
        } = req.body;

        // Fusionner prudemment settings pour préserver KYC (identityData, statusReason, payoutPhone) et borner les frais >= 0
        let mergedSettings = store.settings;
        if (settings !== undefined && settings && typeof settings === 'object') {
            const existing = (store.settings && typeof store.settings === 'object') ? store.settings : {};
            const sanitizedIncoming = { ...settings };
            delete sanitizedIncoming.identityData;
            delete sanitizedIncoming.statusReason;
            if (sanitizedIncoming.shipping?.enabledZones && Array.isArray(sanitizedIncoming.shipping.enabledZones)) {
                sanitizedIncoming.shipping = {
                    ...sanitizedIncoming.shipping,
                    enabledZones: sanitizedIncoming.shipping.enabledZones.map((z) => ({
                        ...z,
                        baseFee: Math.min(Math.max(0, Number(z.baseFee) || 0), 50000),
                        perItemFee: Math.min(Math.max(0, Number(z.perItemFee) || 0), 50000)
                    }))
                };
            }
            mergedSettings = { ...existing, ...sanitizedIncoming };
        }

        const updateFields = {
            description: description !== undefined ? description : store.description,
            logoUrl: logoUrl !== undefined ? logoUrl : store.logoUrl,
            bannerUrl: bannerUrl !== undefined ? bannerUrl : store.bannerUrl,
            phone: phone !== undefined ? phone : store.phone,
            address: address !== undefined ? address : store.address,
            facebook: facebook !== undefined ? facebook : store.facebook,
            instagram: instagram !== undefined ? instagram : store.instagram,
            moncashNumber: moncashNumber !== undefined ? moncashNumber : store.moncashNumber,
            natcashNumber: natcashNumber !== undefined ? natcashNumber : store.natcashNumber,
            latitude: req.body.latitude !== undefined ? req.body.latitude : store.latitude,
            longitude: req.body.longitude !== undefined ? req.body.longitude : store.longitude,
            settings: mergedSettings
        };

        if (name !== undefined && name !== store.name) {
            updateFields.name = name;
            let slug = slugify(name);
            let uniqueSlug = slug;
            let counter = 1;
            while (await Store.findOne({ where: { slug: uniqueSlug, id: { [Op.ne]: store.id } } })) {
                uniqueSlug = `${slug}-${counter}`;
                counter++;
            }
            updateFields.slug = uniqueSlug;
        }

        await store.update(updateFields);

        res.json({ message: 'Boutique mise à jour', store });

    } catch (error) {
        console.error('Erreur mise à jour boutique:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

router.get('/me/products', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const { search, page = 1, limit = 10 } = req.query;
        const offset = (page - 1) * limit;

        const where = { storeId };
        if (search) {
            where.name = { [Op.like]: `%${search}%` };
        }

        console.log(`[DEBUG] Fetching products for store ${storeId} (Page: ${page}, Limit: ${limit})...`);
        const startTime = Date.now();

        const { count, rows } = await Product.findAndCountAll({
            where,
            order: [['created_at', 'DESC']],
            limit: parseInt(limit),
            offset: parseInt(offset)
        });

        const duration = Date.now() - startTime;
        console.log(`[DEBUG] Products fetched in ${duration}ms. Found: ${rows.length}, Total: ${count}`);

        res.json({
            products: rows,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: count,
                totalPages: Math.ceil(count / limit)
            }
        });

    } catch (error) {
        console.error('Get merchant products error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

/**
 * GET /api/vendors/me/summary
 * Get quick stats for notifications (pending orders, unread messages)
 */
router.get('/me/summary', authenticateToken, isSeller, checkStoreActive, cacheMiddleware(1, { allowAuthenticated: true, scopeByUser: true, prefix: 'vendor' }), async (req, res) => {
    try {
        const userId = req.user.id;
        const storeId = req.store.id;

        const [pendingOrdersCount, unreadMessagesCount] = await Promise.all([
            // 1. Pending Orders Count (where vendor has products)
            OrderItem.count({
                distinct: true,
                col: 'order_id',
                include: [
                    {
                        model: Product,
                        as: 'product',
                        where: { storeId },
                        required: true,
                        attributes: []
                    },
                    {
                        model: Order,
                        where: { status: { [Op.notIn]: ['payment_pending', 'cancelled'] } },
                        required: true,
                        attributes: []
                    }
                ]
            }),
            // 2. Unread Messages Count
            Message.count({
                where: {
                    isRead: false,
                    senderId: { [Op.ne]: userId }
                },
                include: [{
                    model: Conversation,
                    required: true,
                    where: {
                        [Op.or]: [
                            { participant1Id: userId },
                            { participant2Id: userId }
                        ]
                    }
                }]
            })
        ]);

        res.json({
            pendingOrdersCount,
            unreadMessagesCount
        });
    } catch (error) {
        console.error('Get vendor summary error:', error);
        res.status(500).json({ error: 'Server error', message: error.message });
    }
});

/**
 * GET /api/vendors/me/orders
 * Get orders containing products from this vendor
 */
router.get('/me/orders', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const { page = 1, limit = 10, search, status } = req.query;
        const offset = (page - 1) * limit;

        // 1. Utilisation directe de store_id sur la table Order (Phase 13)
        const baseWhere = {
            store_id: storeId
        };

        if (search) {
            const isNumeric = !isNaN(search);
            if (isNumeric) {
                baseWhere.id = parseInt(search);
            } else {
                baseWhere['$user.name$'] = { [Op.like]: `%${search}%` };
            }
        }
        if (status && status !== 'all') {
            if (status === 'pending' || status === 'payment_pending') {
                return res.json({
                    orders: [],
                    pagination: {
                        total: 0,
                        page: parseInt(page),
                        limit: parseInt(limit),
                        totalPages: 0
                    }
                });
            }
            baseWhere.status = status;
        } else {
            baseWhere.status = { [Op.notIn]: ['pending', 'payment_pending'] }; // 🔒 Cacher les brouillons et commandes en attente
        }

        // 2. COUNT QUERY
        const totalCount = await Order.count({
            distinct: true,
            include: (search && isNaN(search)) ? [{ model: User, as: 'user', attributes: [] }] : [],
            where: baseWhere
        });

        // 3. FETCH DATA (Standard query now)
        const orders = await Order.findAll({
            where: baseWhere,
            include: [
                {
                    model: OrderItem,
                    as: 'items',
                    required: true,
                    include: [{
                        model: Product,
                        as: 'product',
                        required: true,
                        attributes: ['id', 'name', 'price', 'image_url'],
                        include: [{
                            model: Category,
                            as: 'category',
                            attributes: ['id', 'name', 'commission_rate']
                        }]
                    }]
                },
                {
                    model: User,
                    as: 'user',
                    attributes: ['id', 'name', 'email'],
                    required: (search && isNaN(search)) ? true : false
                }
            ],
            order: [['id', 'DESC']],
            limit: parseInt(limit),
            offset: parseInt(offset),
            subQuery: false
        });

        res.json({
            orders,
            pagination: {
                total: totalCount,
                page: parseInt(page),
                limit: parseInt(limit),
                totalPages: Math.ceil(totalCount / limit)
            }
        });

    } catch (error) {
        console.error('Erreur récupération commandes vendeur:', error);
        if (error.parent) console.error('SQL Error:', error.parent);
        res.status(500).json({ error: 'Erreur serveur', details: error.message });
    }
});

/**
 * GET /api/vendors/me/orders/:id
 * Get single order details for this vendor
 */
router.get('/me/orders/:id', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const orderId = req.params.id;

        const order = await Order.findOne({
            where: { id: orderId },
            include: [
                {
                    model: OrderItem,
                    as: 'items',
                    required: true,
                    include: [
                        {
                            model: Product,
                            as: 'product',
                            where: { storeId: storeId },
                            required: true,
                            attributes: ['id', 'name', 'price', 'image_url'],
                            include: [{
                                model: Category,
                                as: 'category',
                                attributes: ['id', 'name', 'commission_rate']
                            }]
                        }
                    ]
                },
                {
                    model: User,
                    as: 'user',
                    attributes: ['id', 'name', 'email', 'phone']
                },
                {
                    model: OrderLog,
                    as: 'logs',
                    include: [
                        {
                            model: User,
                            as: 'actor',
                            attributes: ['id', 'name', 'email']
                        }
                    ]
                }
            ],
            order: [
                [{ model: OrderLog, as: 'logs' }, 'created_at', 'ASC']
            ]
        });

        if (!order) {
            return res.status(404).json({ message: 'Commande non trouvée' });
        }

        res.json(order);

    } catch (error) {
        console.error('Get single order error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * PATCH /api/vendors/me/orders/:id
 * Update order status (and all items)
 */
router.patch('/me/orders/:id', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const orderId = req.params.id;
        const { status } = req.body;

        // Fetch order with items to check ownership
        const order = await Order.findOne({
            where: { id: orderId },
            include: [{
                model: OrderItem,
                as: 'items',
                include: [{
                    model: Product,
                    as: 'product',
                    attributes: ['storeId']
                }]
            }]
        });

        if (!order) {
            return res.status(404).json({ message: 'Commande non trouvée' });
        }

        // SECURITY CHECK: Verify if this vendor owns the products in this order
        // With the new splitting logic, all items should belong to the same vendor.
        // We check if at least one item belongs to this vendor (and ideally all).
        const hasItemsFromStore = order.items.some(item => item.product.storeId === storeId);

        if (!hasItemsFromStore) {
            return res.status(403).json({
                error: 'Unauthorized',
                message: 'Vous ne pouvez pas modifier le statut de cette commande car elle ne contient pas vos produits.'
            });
        }

        const allowedStatuses = ['processing', 'shipped', 'cancelled'];
        if (!status || !allowedStatuses.includes(status)) {
            return res.status(400).json({
                error: 'Statut invalide',
                message: status === 'delivered'
                    ? 'La validation de livraison nécessite obligatoirement le scan du QR code client.'
                    : `Statut non autorisé pour un vendeur (${allowedStatuses.join(', ')}).`
            });
        }

        const terminalStatuses = ['delivered', 'cancelled', 'refunded', 'cancelled_refund_pending'];
        if (terminalStatuses.includes(order.status)) {
            return res.status(400).json({
                error: 'Statut final',
                message: `Impossible de modifier une commande déjà au statut '${order.status}'.`
            });
        }

        // Prevent shipping an unpaid order
        if ((status === 'processing' || status === 'shipped') && (order.status === 'payment_pending' || order.status === 'pending')) {
            return res.status(400).json({
                error: 'Paiement requis',
                message: 'Impossible de traiter ou expédier une commande non confirmée par un paiement.'
            });
        }

        const oldStatus = order.status;

        if (status === 'cancelled') {
            const orderService = new OrderService();
            await orderService.cancelOrder(order.id, req.user.id, req.user.role === 'admin' ? 'admin' : 'seller');
            await OrderItem.update({ status: 'cancelled' }, { where: { order_id: orderId } });
            const updatedLogs = await OrderLog.findAll({
                where: { order_id: orderId },
                include: [{ model: User, as: 'actor', attributes: ['id', 'name'] }],
                order: [['created_at', 'ASC']]
            });
            return res.json({ message: 'Commande annulée et stocks/points restitués', status: 'cancelled', logs: updatedLogs });
        }

        // Update Order Status
        const updateData = {
            status,
            updated_at: new Date()
        };

        const now = new Date();
        if (status === 'shipped' && !order.shipped_at) updateData.shipped_at = now;
        if (status === 'cancelled' && !order.cancelled_at) updateData.cancelled_at = now;

        await order.update(updateData);

        // CREATE ORDER LOG
        if (status !== oldStatus) {
            await OrderLog.create({
                order_id: order.id,
                user_id: req.user.id, // Authenticated Vendor
                action: 'status_change',
                old_status: oldStatus,
                new_status: status,
                details: `Statut mis à jour par le vendeur ${req.store ? req.store.name : ''}`
            });

            // Notify customer
            await notifyOrderStatusChange(order, oldStatus, status);
        }

        // Update All Items (Legacy support / Consistency)
        // Since we verified ownership, we can safely update all items for this order 
        // as they should all belong to this vendor now.
        await OrderItem.update(
            { status },
            { where: { order_id: orderId } }
        );

        // Fetch logs to return
        const updatedLogs = await OrderLog.findAll({
            where: { order_id: orderId },
            include: [{ model: User, as: 'actor', attributes: ['id', 'name'] }],
            order: [['created_at', 'ASC']]
        });

        res.json({ message: 'Statut mis à jour', status, logs: updatedLogs });

    } catch (error) {
        console.error('Update order error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * GET /api/vendors/me/stats
 * Get detailed stats for the dashboard
 */
router.get('/me/stats', authenticateToken, isSeller, checkStoreActive, cacheMiddleware(2, { allowAuthenticated: true, scopeByUser: true, prefix: 'vendor' }), async (req, res) => {
    try {
        const userId = req.user.id;
        const storeId = req.store.id;
        const { period = '30d' } = req.query;
        const defaultCommissionRate = parseFloat(req.store.commission_rate || 3);
        let interval = '30 days';
        let truncation = 'day';

        if (period === '7d') {
            interval = '7 days';
        } else if (period === '12m') {
            interval = '12 months';
            truncation = 'month';
        }

        const results = await Promise.all([
            // 1. Total Products
            Product.count({ where: { storeId } }),

            // 2. Gross Sales & Total Orders (Filtered by period)
            OrderItem.findOne({
                include: [{
                    model: Order,
                    where: { store_id: storeId, status: { [Op.ne]: 'pending' } },
                    attributes: [],
                    required: true
                }],
                where: {
                    created_at: { [Op.gte]: db.sequelize.literal(`NOW() - INTERVAL '${interval}'`) }
                },
                attributes: [
                    [db.sequelize.fn('SUM', db.sequelize.literal('"OrderItem"."price" * "OrderItem"."quantity"')), 'totalGross'],
                    [db.sequelize.fn('COUNT', db.sequelize.fn('DISTINCT', db.sequelize.col('OrderItem.order_id'))), 'totalOrders']
                ],
                raw: true
            }),

            // 3. Optimized Net Sales (Filtered by period)
            db.sequelize.query(`
                SELECT COALESCE(SUM(o.seller_net_amount), 0) as total
                FROM orders o
                WHERE o.store_id = :storeId AND o.status = 'delivered'
                AND o.created_at >= NOW() - INTERVAL '${interval}'
            `, { 
                replacements: { storeId }, 
                type: 'SELECT' 
            }),

            // 4. Optimized Pending Net Sales
            db.sequelize.query(`
                SELECT COALESCE(SUM(o.seller_net_amount), 0) as total
                FROM orders o
                WHERE o.store_id = :storeId 
                AND o.status IN ('pending', 'shipped', 'confirmed', 'processing')
            `, { 
                replacements: { storeId }, 
                type: 'SELECT' 
            }),

            // 5. Sales by date for chart (Dynamic interval & grouping)
            db.sequelize.query(`
                SELECT 
                    (DATE_TRUNC('${truncation}', o.created_at))::TEXT as date,
                    COALESCE(SUM(o.seller_net_amount), 0) as amount
                FROM orders o
                WHERE o.store_id = :storeId 
                AND o.status != 'pending'
                AND o.created_at >= NOW() - INTERVAL '${interval}'
                GROUP BY DATE_TRUNC('${truncation}', o.created_at)
                ORDER BY DATE_TRUNC('${truncation}', o.created_at) ASC
            `, { 
                replacements: { storeId }, 
                type: 'SELECT' 
            }),

            // 6. Sales List (Filtered by period)
            OrderItem.findAll({
                include: [
                    {
                        model: Order,
                        where: { store_id: storeId, status: { [Op.ne]: 'pending' } },
                        required: true,
                        attributes: ['seller_commission_rate'],
                        include: [{ model: User, as: 'user', attributes: ['name'], required: false }]
                    },
                    {
                        model: Product,
                        as: 'product',
                        required: true,
                        attributes: ['id', 'name', 'image_url']
                    }
                ],
                where: {
                    created_at: { [Op.gte]: db.sequelize.literal(`NOW() - INTERVAL '${interval}'`) }
                },
                order: [['created_at', 'DESC']],
                limit: 500
            }),

            // 7. Deposits (Admin Credits)
            Deposit.findOne({
                where: { storeId, status: 'completed' },
                attributes: [
                    [db.sequelize.fn('SUM', db.sequelize.col('amount')), 'totalDeposits']
                ],
                raw: true
            }),

            // 8. Order Success Ratio (Health) via SQL aggregation instead of full table scan
            db.sequelize.query(`
                SELECT
                    COUNT(*) FILTER (WHERE status = 'delivered') AS delivered_count,
                    COUNT(*) AS total_count
                FROM orders
                WHERE store_id = :storeId AND status IN ('delivered', 'cancelled')
            `, { replacements: { storeId }, type: 'SELECT' }),

            // 9. Unread Messages for Vendor
            Message.count({
                include: [{
                    model: Conversation,
                    where: {
                        [Op.or]: [
                            { participant1Id: userId },
                            { participant2Id: userId }
                        ]
                    },
                    required: true
                }],
                where: {
                    senderId: { [Op.ne]: userId },
                    isRead: false
                }
            }),

            // 10. Lifetime Net Sales
            db.sequelize.query(`
                SELECT COALESCE(SUM(o.seller_net_amount), 0) as total
                FROM orders o
                WHERE o.store_id = :storeId AND o.status = 'delivered'
            `, { replacements: { storeId }, type: 'SELECT' }),

            // 11. Lifetime Pending Net Sales
            db.sequelize.query(`
                SELECT COALESCE(SUM(o.seller_net_amount), 0) as total
                FROM orders o
                WHERE o.store_id = :storeId 
                AND o.status IN ('shipped', 'confirmed', 'processing')
            `, { replacements: { storeId }, type: 'SELECT' }),

            // 12. Today Orders & Gross Sales
            db.sequelize.query(`
                SELECT
                    COUNT(*) AS today_orders,
                    COALESCE(SUM(o.total_amount), 0) AS today_sales
                FROM orders o
                WHERE o.store_id = :storeId
                  AND o.status NOT IN ('pending', 'cancelled', 'payment_pending')
                  AND o.created_at >= CURRENT_DATE
            `, { replacements: { storeId }, type: 'SELECT' }),

            // 13. Lifetime QR Sales (paid)
            db.sequelize.query(`
                SELECT COALESCE(SUM(amount), 0) as total
                FROM qr_payments
                WHERE store_id = :storeId AND status = 'paid'
            `, { replacements: { storeId }, type: 'SELECT' }).catch(() => [{ total: 0 }])
        ]);

        const productsCount = results[0];
        const totalStats = results[1];
        const netStatsResult = results[2];
        const pendingStatsResult = results[3];
        const salesByDateResults = results[4];
        const recentItems = results[5];
        const depositStats = results[6];
        const healthOrders = results[7];
        const unreadMessagesCount = results[8];
        const lifetimeNetResult = results[9];
        const lifetimePendingResult = results[10];
        const todayStatsRow = Array.isArray(results[11]) ? results[11][0] : results[11];
        const qrSalesResult = Array.isArray(results[12]) ? results[12][0] : results[12];

        const totalGross = parseFloat(totalStats?.totalGross || 0);
        const totalNet = parseFloat(netStatsResult[0]?.total || 0);
        const totalPendingNet = parseFloat(pendingStatsResult[0]?.total || 0);
        const totalDeposits = parseFloat(depositStats?.totalDeposits || 0);
        const totalOrdersCount = parseInt(totalStats?.totalOrders || 0);

        const lifetimeNetSales = parseFloat(lifetimeNetResult[0]?.total || 0);
        const lifetimePendingSales = parseFloat(lifetimePendingResult[0]?.total || 0);
        const todayOrders = parseInt(todayStatsRow?.today_orders || 0);
        const todaySales = parseFloat(todayStatsRow?.today_sales || 0);
        const totalQrSales = parseFloat(qrSalesResult?.total || 0);

        // Calculate Health Score
        let healthScoreValue = 100;
        const healthRow = Array.isArray(healthOrders) ? healthOrders[0] : healthOrders;
        const healthTotal = parseInt(healthRow?.total_count || 0);
        if (healthTotal > 0) {
            const delivered = parseInt(healthRow?.delivered_count || 0);
            healthScoreValue = Math.round((delivered / healthTotal) * 100);
        }

        // Conversion Rate (Ratio of customers to products or orders to views)
        // Since we don't track views, we'll use a dynamic estimate relative to order volume
        const conversionRateValue = totalOrdersCount > 0 ? Math.min(Math.round((totalOrdersCount / (productsCount || 1)) * 5), 100) : 0;

        res.json({
            products: productsCount,
            sales: totalGross,
            netSales: totalNet,
            pendingNetSales: totalPendingNet,
            lifetimeNetSales,
            lifetimePendingSales,
            totalDeposits,
            totalQrSales,
            todayOrders,
            todaySales,
            orders: totalOrdersCount,
            healthScore: healthScoreValue,
            unreadMessagesCount,
            conversionRate: conversionRateValue,
            chartData: salesByDateResults,
            recentSales: recentItems.map(item => {
                const effectiveRate = item.Order && item.Order.seller_commission_rate !== undefined 
                    ? parseFloat(item.Order.seller_commission_rate) 
                    : defaultCommissionRate;
                const qty = Number(item.quantity || 1);
                const grossPrice = parseFloat(item.price) * qty;
                const netPrice = grossPrice * (1 - effectiveRate / 100);

                return {
                    id: item.id,
                    productName: item.product?.name || 'Produit',
                    sku: item.product?.id ? `PRD-${item.product.id}` : null,
                    customerName: item.Order?.user?.name || 'Client',
                    image: item.product?.image_url || null,
                    grossPrice: grossPrice,
                    netPrice: netPrice,
                    commissionRate: effectiveRate,
                    quantity: qty,
                    date: item.created_at
                };
            })
        });

    } catch (error) {
        console.error('Get merchant stats error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

/**
 * PATCH /api/vendors/me/orders/:orderId/items/:itemId
 * Update status of a specific Line Item
 */
router.patch('/me/orders/:orderId/items/:itemId', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        if (!req.store) {
            return res.status(400).json({ error: 'Aucune boutique associée à ce compte.' });
        }
        const { orderId, itemId } = req.params;
        const { status } = req.body; // e.g., 'shipped', 'processing'
        const allowedItemStatuses = ['processing', 'shipped'];
        if (!status || !allowedItemStatuses.includes(status)) {
            return res.status(400).json({ error: `Statut article invalide (${allowedItemStatuses.join(', ')} uniquement).` });
        }
        const storeId = req.store.id;

        const parentOrder = await Order.findByPk(orderId);
        if (!parentOrder || ['pending', 'payment_pending', 'cancelled', 'refunded', 'delivered'].includes(parentOrder.status)) {
            return res.status(400).json({ error: 'Impossible de modifier cet article pour le statut actuel de la commande.' });
        }

        const orderItem = await OrderItem.findOne({
            where: { id: itemId, order_id: orderId },
            include: [{
                model: Product,
                as: 'product',
                where: { storeId }
            }]
        });

        if (!orderItem) {
            return res.status(404).json({ error: 'Article de commande non trouvé ou non autorisé.' });
        }

        // Update the status
        await orderItem.update({ status });

        res.json({ message: 'Statut mis à jour avec succès', item: orderItem });

    } catch (error) {
        console.error('Update item status error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.get('/me/payouts', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const { search, page = 1, limit = 10 } = req.query;
        const offset = (page - 1) * limit;

        const where = { storeId };
        if (search) {
            where.reference = { [Op.like]: `%${search}%` };
        }

        const { count, rows } = await Payout.findAndCountAll({
            where,
            order: [['created_at', 'DESC']],
            limit: parseInt(limit),
            offset: parseInt(offset)
        });

        // Calculate totals via optimized SQL aggregations (⚡ Don't load ALL payout objects)
        const [summaryResult] = await Promise.all([
            Payout.findOne({
                where: { storeId },
                attributes: [
                    [db.sequelize.fn('SUM', db.sequelize.literal('CASE WHEN status = \'completed\' THEN amount ELSE 0 END')), 'totalPaid'],
                    [db.sequelize.fn('SUM', db.sequelize.literal('CASE WHEN status = \'pending\' THEN amount ELSE 0 END')), 'pendingValue']
                ],
                raw: true
            })
        ]);

        res.json({
            payouts: rows,
            summary: {
                totalPaid: parseFloat(summaryResult?.totalPaid || 0),
                pendingValue: parseFloat(summaryResult?.pendingValue || 0)
            },
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: count,
                totalPages: Math.ceil(count / limit)
            }
        });
    } catch (error) {
        console.error('Get payouts error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * GET /api/vendors/me/deposits
 * Get all deposits (admin payments) for this vendor
 */
router.get('/me/deposits', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const { search, page = 1, limit = 10, month, year } = req.query;
        const offset = (page - 1) * limit;

        const where = { storeId };
        if (search) {
            where.reference = { [Op.like]: `%${search}%` };
        }

        if (year) {
            const y = parseInt(year);
            if (month) {
                const m = parseInt(month);
                const startDate = new Date(y, m - 1, 1);
                const endDate = new Date(y, m, 1);
                where.date = {
                    [Op.gte]: startDate,
                    [Op.lt]: endDate
                };
            } else {
                const startDate = new Date(y, 0, 1);
                const endDate = new Date(y + 1, 0, 1);
                where.date = {
                    [Op.gte]: startDate,
                    [Op.lt]: endDate
                };
            }
        }

        const { count, rows } = await Deposit.findAndCountAll({
            where,
            order: [['date', 'DESC']],
            limit: parseInt(limit),
            offset: parseInt(offset)
        });

        // Calculate total deposits via SQL aggregation (⚡ Memory efficient)
        const totals = await Deposit.findOne({
            where: { ...where, status: 'completed' },
            attributes: [[db.sequelize.fn('SUM', db.sequelize.col('amount')), 'total']],
            raw: true
        });
        const totalAmount = parseFloat(totals?.total || 0);

        res.json({
            deposits: rows,
            totalAmount,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: count,
                totalPages: Math.ceil(count / limit)
            }
        });
    } catch (error) {
        console.error('Get deposits error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * POST /api/vendors/me/payouts
 * Request a withdrawal
 */
router.post('/me/payouts', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        if (!req.store) {
            return res.status(400).json({ message: 'Aucune boutique associée à ce compte.' });
        }
        const storeId = req.store.id;
        const { amount, method, phone, accountName } = req.body;
        const parsedAmount = Number(amount);

        console.log(`[Payout] New request from Store #${storeId}:`, { amount: parsedAmount, method, phone, accountName });

        const ALLOWED_PAYOUT_METHODS = new Set(['moncash', 'natcash', 'bank_transfer', 'virement bancaire', 'virement']);
        if (!Number.isFinite(parsedAmount) || parsedAmount < 100) {
            return res.status(400).json({ message: 'Le montant minimum de retrait est de 100 HTG.' });
        }
        if (method && !ALLOWED_PAYOUT_METHODS.has(String(method).trim().toLowerCase())) {
            return res.status(400).json({ message: 'Méthode de retrait non supportée.' });
        }
        if (!phone) {
            return res.status(400).json({ message: 'Le numéro de retrait est requis.' });
        }
        if (!accountName) {
            return res.status(400).json({ message: 'Le nom du compte est requis.' });
        }

        // Save as default if none exists
        const storeRecord = await Store.findByPk(storeId);
        if (!storeRecord) {
            return res.status(404).json({ message: 'Boutique non trouvée.' });
        }

        let settings = storeRecord.settings || {};
        if (!settings.payoutPhone) {
            settings.payoutPhone = phone;
            settings.payoutName = accountName;
            storeRecord.settings = settings;
            storeRecord.changed('settings', true);
            await storeRecord.save();
        }

        // ✅ Transaction atomique et verrouillage de ligne pour éviter les race conditions (double-retrait)
        const createdPayout = await db.sequelize.transaction(async (t) => {
            // Verrouiller la boutique pour sérialiser les requêtes concurrentes de ce vendeur
            await Store.findByPk(storeId, { transaction: t, lock: t.LOCK.UPDATE });

            // 1. Optimized Balance Calculation (Direct SQL using Order snapshots)
            const [netSalesResult, qrSalesResult, depositStats, payoutStats] = await Promise.all([
              // Net Sales from delivered orders based on snapshot seller_net_amount
              db.sequelize.query(`
                  SELECT COALESCE(SUM(o.seller_net_amount), 0) as total
                  FROM orders o
                  WHERE o.store_id = :storeId AND o.status = 'delivered'
              `, { replacements: { storeId }, type: db.sequelize.QueryTypes.SELECT, transaction: t }),

              // Credits from paid QR Payments
              db.sequelize.query(`
                  SELECT COALESCE(SUM(amount), 0) as total
                  FROM qr_payments
                  WHERE store_id = :storeId AND status = 'paid'
              `, { replacements: { storeId }, type: db.sequelize.QueryTypes.SELECT, transaction: t }).catch(() => [{ total: 0 }]),

              // Credits from logic deposits
              Deposit.findOne({
                  where: { storeId, status: 'completed' },
                  attributes: [[db.sequelize.fn('SUM', db.sequelize.col('amount')), 'total']],
                  raw: true,
                  transaction: t
              }),

              // Debits from Payouts (Paid + Currently Pending)
              Payout.findOne({
                  where: { storeId, status: { [Op.in]: ['completed', 'pending'] } },
                  attributes: [[db.sequelize.fn('SUM', db.sequelize.col('amount')), 'total']],
                  raw: true,
                  transaction: t
              })
            ]);

            const totalNetSales = parseFloat(netSalesResult[0]?.total || 0);
            const totalQrSales = parseFloat(qrSalesResult[0]?.total || 0);
            const totalDeposits = parseFloat(depositStats?.total || 0);
            const totalDebits = parseFloat(payoutStats?.total || 0);
            
            const totalCredits = totalNetSales + totalQrSales + totalDeposits;
            const availableBalance = Math.round((totalCredits - totalDebits) * 100) / 100;

            console.log(`[Payout] Store #${storeId} - Credits: ${totalCredits}, Debits: ${totalDebits}, Available: ${availableBalance}, Requested: ${parsedAmount}`);

            if (parsedAmount > availableBalance) {
                const err = new Error(`Solde insuffisant. Votre solde disponible est de ${availableBalance} G.`);
                err.status = 400;
                err.available = availableBalance;
                throw err;
            }

            return await Payout.create({
                storeId,
                amount: Math.round(parsedAmount * 100) / 100,
                method,
                status: 'pending', // Require Admin Approval
                adminNote: `En attente d'approbation. ${method} envoyé au ${phone} (${accountName})`
            }, { transaction: t });
        });

        res.status(201).json({
            message: 'Demande de retrait envoyée avec succès.',
            payout: createdPayout
        });

    } catch (error) {
        if (error.status === 400) {
            return res.status(400).json({
                message: error.message,
                available: error.available
            });
        }
        console.error('Create payout error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * GET /api/vendors/me/transactions
 * Get detailed sale transactions with tax calculations
 */
/**
 * GET /api/vendors/me/transactions
 * Get detailed sale transactions with tax calculations
 */
router.get('/me/transactions', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const { page = 1, limit = 20 } = req.query;
        const [orderItems, payouts, deposits] = await Promise.all([
            // 1. Fetch Sales (Order Items)
            OrderItem.findAll({
                include: [
                    {
                        model: Product,
                        as: 'product',
                        where: { storeId },
                        attributes: ['id', 'name', 'image_url']
                    },
                    { 
                        model: Order, 
                        where: { status: { [Op.notIn]: ['payment_pending', 'cancelled', 'cancelled_refund_pending'] } },
                        required: true,
                        attributes: ['id', 'status', 'created_at', 'seller_commission_rate', 'seller_net_amount', 'total_amount'], 
                        include: [{ model: User, as: 'user', attributes: ['name'] }] 
                    }
                ],
                attributes: ['id', 'price', 'quantity', 'created_at', 'order_id'],
                order: [['created_at', 'DESC']],
                limit: parseInt(limit) * 2, // Suffisant pour le merge paginé
                raw: true,
                nest: true
            }),
            // 2. Fetch Payouts (Withdrawals)
            Payout.findAll({
                where: { storeId },
                attributes: ['id', 'amount', 'method', 'status', 'created_at'],
                order: [['created_at', 'DESC']],
                limit: parseInt(limit) * 2,
                raw: true
            }),
            // 3. Fetch Deposits
            Deposit.findAll({
                where: { storeId },
                attributes: ['id', 'amount', 'note', 'status', 'date', 'reference'],
                order: [['date', 'DESC']],
                limit: parseInt(limit) * 2,
                raw: true
            })
        ]);

        // 4. Normalize and Merge
        const orderSubtotals = {};
        orderItems.forEach(item => {
            const orderId = item.order_id;
            const gross = Number(item.price) * item.quantity;
            orderSubtotals[orderId] = (orderSubtotals[orderId] || 0) + gross;
        });

        const defaultCommissionRate = parseFloat(req.store.commission_rate || 3);
        const salesTransactions = orderItems.map(item => {
            const order = item.Order || item.order || {};
            const orderId = item.order_id;
            const effectiveRate = order.seller_commission_rate !== undefined ? parseFloat(order.seller_commission_rate) : defaultCommissionRate;

            const gross = Number(item.price) * item.quantity;
            
            // Calculer le net vendeur proportionnel basé sur le snapshot de la commande
            let net = gross * (1 - effectiveRate / 100);
            let fee = gross * (effectiveRate / 100);
            
            if (order.seller_net_amount !== undefined && order.seller_net_amount !== null && orderSubtotals[orderId] > 0) {
                const orderSubtotal = orderSubtotals[orderId];
                const ratio = gross / orderSubtotal;
                net = parseFloat(order.seller_net_amount) * ratio;
                const discountedGross = parseFloat(order.total_amount || 0) * ratio;
                fee = discountedGross - net;
            }

            return {
                id: `sale_${item.id}`,
                transaction_id: `ORD-${order.id}` || item.order_id,
                type: 'payment', // Front expects 'payment' for sales/orders
                description: `Vente - ${item.product.name} (x${item.quantity})`,
                amount: net, // Net amount credited to wallet
                gross_amount: gross,
                fee: fee,
                status: order.status === 'delivered' ? 'completed' : 'pending',
                created_at: order.created_at || item.created_at,
                partner_name: order.user?.name || 'Client',
                image: item.product.image_url,
                is_credit: true
            };
        });

        const payoutTransactions = payouts.map(p => ({
            id: `payout_${p.id}`,
            transaction_id: `PAYOUT-${p.id}`,
            type: 'cash_out',
            description: `Retrait vers ${p.method}`,
            amount: Number(p.amount),
            status: p.status,
            created_at: p.created_at,
            partner_name: 'Panyem',
            is_credit: false
        }));

        const depositTransactions = deposits.map(d => ({
            id: `deposit_${d.id}`,
            transaction_id: d.reference || `DEP-${d.id}`,
            type: 'deposit',
            description: d.note || 'Dépôt administrateur',
            amount: Number(d.amount),
            status: d.status,
            created_at: d.date,
            partner_name: 'Admin',
            is_credit: true
        }));

        // Merge all
        let allTransactions = [...salesTransactions, ...payoutTransactions, ...depositTransactions];

        // Sort by date DESC
        allTransactions.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

        const pageNum = Math.max(parseInt(page) || 1, 1);
        const limitNum = Math.min(Math.max(parseInt(limit) || 20, 1), 100);
        const offset = (pageNum - 1) * limitNum;
        const paginatedTransactions = allTransactions.slice(offset, offset + limitNum);

        res.json({
            transactions: paginatedTransactions,
            total: allTransactions.length // Approx
        });
    } catch (error) {
        console.error('Get transactions error:', error);
        res.status(500).json({ error: 'Server error', details: error.message });
    }
});

// Duplicate GET /me/products removed (defined at line 453)

/**
 * POST /api/vendors/me/boost
 * Proposer un Boost pour un produit via MonCash
 */
router.post('/me/boost', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const { productId, packageName, costModel = 'flat', budget, targetCategories } = req.body;
        const storeId = req.store.id;

        const product = await Product.findOne({ where: { id: productId, storeId } });
        if (!product) {
            return res.status(404).json({ error: 'Produit non trouvé.' });
        }

        const packages = {
            'Essentiel': { price: 250, duration: 3 },
            'Standard': { price: 500, duration: 7 },
            'Premium': { price: 1500, duration: 30 }
        };

        const pkg = packages[packageName];
        if (!pkg) return res.status(400).json({ error: 'Pack invalide.' });

        if (costModel && !['flat', 'cpc', 'cpm'].includes(costModel)) {
            return res.status(400).json({ error: 'Modèle de coût invalide.' });
        }

        const boost = await Boost.create({
            storeId,
            productId,
            package_name: packageName,
            amount: pkg.price,
            duration_days: pkg.duration,
            cost_model: costModel,
            budget: budget ? Number(budget) : null,
            target_categories: targetCategories || null,
            status: 'pending'
        });

        const paymentService = new PaymentService();
        const frontendUrl = (process.env.FRONTEND_URL || 'https://panyem.com').replace(/\/+$/, '');
        const returnUrl = `${frontendUrl}/seller/boost?success=true`;
        const redirectUrl = await paymentService.initiateMonCashPayment(`BOOST_${boost.id}`, pkg.price, req.user.id, returnUrl);


        res.json({ redirectUrl, boostId: boost.id });

    } catch (error) {
        console.error('Boost creation error:', error);
        res.status(500).json({ error: 'Erreur lors de la création du boost', message: error.message });
    }
});

/**
 * GET /api/vendors/me/boosts
 * Lister les boosts de la boutique
 */
router.get('/me/boosts', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const boosts = await Boost.findAll({
            where: { storeId },
            include: [{ model: Product, as: 'product', attributes: ['name', 'image_url'] }],
            order: [['created_at', 'DESC']]
        });
        res.json(boosts);
    } catch (error) {
        console.error('Get boosts error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

// --- COMMUNITY / FORUM ROUTES ---

/**
 * GET /api/vendors/me/community/stats
 * Statistiques de la communauté
 */
router.get('/me/community/stats', authenticateToken, isSeller, async (req, res) => {
    try {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const totalMembers = await Store.count({ where: { status: 'active' } });
        const activeAuthorRows = await ForumPost.findAll({
            where: { status: 'active', created_at: { [Op.gte]: thirtyDaysAgo } },
            attributes: [[db.sequelize.fn('DISTINCT', db.sequelize.col('store_id')), 'store_id']],
            raw: true
        });
        const expertRows = await Order.findAll({
            where: { status: 'delivered' },
            attributes: ['store_id'],
            group: ['store_id'],
            having: db.sequelize.literal('COUNT(id) >= 10'),
            raw: true
        });

        res.json({
            totalMembers: totalMembers > 1000 ? (totalMembers / 1000).toFixed(1) + 'k' : totalMembers,
            activeMembers: activeAuthorRows.length,
            experts: expertRows.length
        });
    } catch (error) {
        console.error('Community stats error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * GET /api/vendors/me/community/posts
 * Liste des discussions
 */
router.get('/me/community/posts', authenticateToken, isSeller, async (req, res) => {
    try {
        const { limit = 20, offset = 0 } = req.query;
        const posts = await ForumPost.findAll({
            where: { status: 'active' },
            include: [
                { model: Store, as: 'author', attributes: ['name', 'logoUrl'] }
            ],
            order: [['created_at', 'DESC']],
            limit: Math.min(100, Math.max(1, parseInt(limit) || 20)),
            offset: Math.max(0, parseInt(offset) || 0)
        });

        let likedPostIds = new Set();
        const myStore = await Store.findOne({ where: { userId: req.user.id }, attributes: ['id'] });
        if (myStore && posts.length > 0) {
            const likes = await ForumLike.findAll({
                where: { store_id: myStore.id, post_id: { [Op.in]: posts.map(p => p.id) } },
                attributes: ['post_id'],
                raw: true
            });
            likedPostIds = new Set(likes.map(l => l.post_id));
        }

        // Format for frontend
        const formatted = posts.map(p => ({
            id: p.id,
            author: p.author?.name || 'Vendeur Anonyme',
            avatar: p.author?.logoUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(p.author?.name || 'V')}&background=random`,
            time: p.created_at,
            title: p.title,
            content: p.content,
            comments: p.comments_count,
            likes: p.likes_count,
            hasLiked: likedPostIds.has(p.id)
        }));

        res.json(formatted);
    } catch (error) {
        console.error('Community posts error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * GET /api/vendors/me/community/posts/:id/comments
 * Détails d'un post et ses commentaires
 */
router.get('/me/community/posts/:id/comments', authenticateToken, isSeller, async (req, res) => {
    try {
        const post = await ForumPost.findOne({
            where: { id: req.params.id, status: 'active' },
            include: [{ model: Store, as: 'author', attributes: ['name', 'logoUrl'] }]
        });

        if (!post) return res.status(404).json({ error: 'Post introuvable' });

        const comments = await ForumComment.findAll({
            where: { postId: post.id },
            include: [{ model: Store, as: 'author', attributes: ['name', 'logoUrl'] }],
            order: [['created_at', 'ASC']]
        });

        res.json({
            post: {
                ...post.toJSON(),
                authorName: post.author?.name,
                authorAvatar: post.author?.logoUrl
            },
            comments: comments.map(c => ({
                id: c.id,
                content: c.content,
                author: c.author?.name || 'Vendeur',
                avatar: c.author?.logoUrl,
                time: c.created_at
            }))
        });
    } catch (error) {
        console.error('Post details error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * POST /api/vendors/me/community/posts
 * Créer un nouveau sujet
 */
router.post('/me/community/posts', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const { title, content } = req.body;

        if (!title || !content) return res.status(400).json({ error: 'Titre et contenu obligatoires' });

        const post = await ForumPost.create({
            storeId,
            title,
            content,
            status: 'active'
        });

        res.status(201).json(post);
    } catch (error) {
        console.error('Create post error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * POST /api/vendors/me/community/posts/:id/comments
 * Ajouter un commentaire
 */
router.post('/me/community/posts/:id/comments', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const postId = req.params.id;
        const { content } = req.body;

        if (!content) return res.status(400).json({ error: 'Contenu obligatoire' });

        const post = await ForumPost.findByPk(postId);
        if (!post || post.status !== 'active') return res.status(404).json({ error: 'Sujet introuvable' });

        const comment = await ForumComment.create({
            storeId,
            postId,
            content
        });

        await post.increment('comments_count');

        res.status(201).json(comment);
    } catch (error) {
        console.error('Create comment error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * POST /api/vendors/me/community/posts/:id/like
 * Liker / Unliker un post
 */
router.post('/me/community/posts/:id/like', authenticateToken, isSeller, checkStoreActive, async (req, res) => {
    try {
        const storeId = req.store.id;
        const postId = req.params.id;

        const post = await ForumPost.findByPk(postId);
        if (!post) return res.status(404).json({ error: 'Sujet introuvable' });

        const existingLike = await ForumLike.findOne({ where: { storeId, postId } });

        if (existingLike) {
            await existingLike.destroy();
            await post.decrement('likes_count');
            res.json({ liked: false, likes_count: post.likes_count - 1 });
        } else {
            await ForumLike.create({ storeId, postId });
            await post.increment('likes_count');
            res.json({ liked: true, likes_count: post.likes_count + 1 });
        }
    } catch (error) {
        console.error('Like post error:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

export default router;
