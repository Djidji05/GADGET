import express from 'express';
import { Store, User, OrderLog, Product, DisputeMessage, Order } from '../models/index.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { createNotification } from '../utils/notificationHelper.js';
import { sendEmail, emailTemplates } from '../services/emailService.js';
import { Op } from 'sequelize';

const router = express.Router();

/**
 * GET /api/admin/vendors/applications
 * Get all vendor applications with optional status filter
 * Access: Admin only
 */
router.get('/applications', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { status, limit = 50, offset = 0 } = req.query;

        const whereClause = {};
        if (status && status !== 'all') {
            whereClause.status = status;
        }

        // Get stores with their owners in one query
        const safeLimit = Math.min(Math.max(parseInt(limit) || 20, 1), 100);
        const safeOffset = Math.max(parseInt(offset) || 0, 0);

        const [stores, count, pendingCount, activeCount, suspendedCount, closedCount] = await Promise.all([
            Store.findAll({
                where: whereClause,
                include: [
                    {
                        model: User,
                        as: 'owner',
                        attributes: ['id', 'name', 'email', 'phone', 'role', 'created_at']
                    }
                ],
                order: [['created_at', 'DESC']],
                limit: safeLimit,
                offset: safeOffset
            }),
            Store.count({ where: whereClause }),
            Store.count({ where: { status: 'pending' } }),
            Store.count({ where: { status: 'active' } }),
            Store.count({ where: { status: 'suspended' } }),
            Store.count({ where: { status: 'closed' } })
        ]);

        // Map results for consumer consistency
        const applications = stores.map(store => store.get({ plain: true }));

        const counts = {
            pending: pendingCount,
            active: activeCount,
            suspended: suspendedCount,
            closed: closedCount
        };

        res.json({
            applications,
            total: count,
            counts,
            pagination: {
                limit: safeLimit,
                offset: safeOffset,
                total: count
            }
        });
    } catch (error) {
        console.error('Get vendor applications error:', error);
        res.status(500).json({
            error: 'Server error',
            message: error.message || 'Erreur lors de la récupération des candidatures'
        });
    }
});

/**
 * GET /api/admin/vendors/applications/:id
 * Get a single vendor application detail
 * Access: Admin only
 */
router.get('/applications/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;

        const store = await Store.findByPk(id);
        if (!store) {
            return res.status(404).json({ error: 'Candidature non trouvée' });
        }

        const storeData = store.get({ plain: true });
        const userId = storeData.userId || storeData.user_id;

        let owner = null;
        if (userId) {
            owner = await User.findByPk(userId, {
                attributes: ['id', 'name', 'email', 'phone', 'role', 'created_at']
            });
        }

        res.json({
            application: {
                ...storeData,
                owner: owner ? owner.get({ plain: true }) : null
            }
        });
    } catch (error) {
        console.error('Get vendor application detail error:', error);
        res.status(500).json({
            error: 'Server error',
            message: error.message || 'Erreur lors de la récupération des détails de la candidature'
        });
    }
});

/**
 * PUT /api/admin/vendors/applications/:id/approve
 * Approve a vendor application
 * Access: Admin only
 */
router.put('/applications/:id/approve', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;

        const store = await Store.findByPk(id);
        if (!store) {
            return res.status(404).json({ error: 'Store not found' });
        }

        // Fix: handle both snake_case (DB) and camelCase (Model)
        const userId = store.userId || store.user_id;
        const user = await User.findByPk(userId);
        if (!user) {
            return res.status(404).json({ error: `User not found (ID: ${userId})` });
        }

        // Update store status and clear reason
        store.status = 'active';
        const settings = store.settings || {};
        if (settings.statusReason) {
            const { statusReason, ...rest } = settings;
            store.settings = rest;
        }
        await store.save();

        // Update user role to seller (do not downgrade existing admins or gestionnaires)
        if (!['admin', 'gestionnaire'].includes(user.role)) {
            user.role = 'seller';
            await user.save();
            const { invalidateUserCache } = await import('../middleware/auth.js');
            invalidateUserCache(user.id);
        }

        // Notify vendor
        await createNotification(
            user.id,
            'success',
            '🎉 Candidature approuvée !',
            `Félicitations ! Votre boutique "${store.name}" a été approuvée. Vous pouvez maintenant commencer à vendre vos produits.`,
            {
                relatedId: store.id,
                relatedType: 'store'
            }
        );

        if (user.email) {
            try {
                const template = emailTemplates.vendorApplicationApproved(user.name || 'Vendeur', store.name);
                await sendEmail(user.email, template);
            } catch (mailErr) {
                console.error('Error sending application approved email:', mailErr);
            }
        }

        res.json({
            message: 'Application approved successfully',
            store: store.get({ plain: true })
        });
    } catch (error) {
        console.error('Approve application error:', error);
        res.status(500).json({
            error: 'Server error',
            message: error.message || 'Erreur lors de l\'approbation'
        });
    }
});

/**
 * PUT /api/admin/vendors/applications/:id/reject
 * Reject a vendor application
 * Access: Admin only
 */
router.put('/applications/:id/reject', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { reason } = req.body;

        const store = await Store.findByPk(id);
        if (!store) {
            return res.status(404).json({ error: 'Store not found' });
        }

        // Fix: handle both snake_case (DB) and camelCase (Model)
        const userId = store.userId || store.user_id;
        const user = await User.findByPk(userId);
        if (!user) {
            return res.status(404).json({ error: `User not found (ID: ${userId})` });
        }

        // Update store status and save reason
        store.status = 'closed';
        const settings = store.settings || {};
        store.settings = { ...settings, statusReason: reason };
        await store.save();

        // Notify vendor
        const message = reason
            ? `Votre candidature pour la boutique "${store.name}" a été rejetée. Raison: ${reason}`
            : `Votre candidature pour la boutique "${store.name}" a été rejetée.`;

        await createNotification(
            user.id,
            'error',
            '❌ Candidature rejetée',
            message,
            {
                relatedId: store.id,
                relatedType: 'store',
                metadata: { reason }
            }
        );

        if (user.email) {
            try {
                const template = emailTemplates.vendorApplicationRejected(user.name || 'Candidat', store.name, reason);
                await sendEmail(user.email, template);
            } catch (mailErr) {
                console.error('Error sending application rejected email:', mailErr);
            }
        }

        res.json({
            message: 'Application rejected',
            store: store.get({ plain: true })
        });
    } catch (error) {
        console.error('Reject application error:', error);
        res.status(500).json({
            error: 'Server error',
            message: error.message || 'Erreur lors du rejet'
        });
    }
});

/**
 * PUT /api/admin/vendors/applications/:id/suspend
 * Suspend a vendor
 * Access: Admin only
 */
router.put('/applications/:id/suspend', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { reason } = req.body;

        const store = await Store.findByPk(id);
        if (!store) {
            return res.status(404).json({ error: 'Store not found' });
        }

        // Fix: handle both snake_case (DB) and camelCase (Model)
        const userId = store.userId || store.user_id;
        const user = await User.findByPk(userId);
        if (!user) {
            return res.status(404).json({ error: `User not found (ID: ${userId})` });
        }

        // Update store status and save reason
        store.status = 'suspended';
        const settings = store.settings || {};
        store.settings = { ...settings, statusReason: reason };
        await store.save();

        // Notify vendor
        const message = reason
            ? `Votre boutique "${store.name}" a été suspendue. Raison: ${reason}`
            : `Votre boutique "${store.name}" a été suspendue.`;

        await createNotification(
            user.id,
            'warning',
            '⚠️ Boutique suspendue',
            message,
            {
                relatedId: store.id,
                relatedType: 'store',
                metadata: { reason }
            }
        );

        if (user.email) {
            try {
                const template = emailTemplates.vendorStatusUpdate(user.name || 'Vendeur', store.name, 'SUSPENDED', reason);
                await sendEmail(user.email, template);
            } catch (mailErr) {
                console.error('Error sending vendor suspend email:', mailErr);
            }
        }

        res.json({
            message: 'Vendor suspended',
            store: store.get({ plain: true })
        });
    } catch (error) {
        console.error('Suspend vendor error:', error);
        res.status(500).json({
            error: 'Server error',
            message: error.message || 'Erreur lors de la suspension'
        });
    }
});

/**
 * PUT /api/admin/vendors/applications/:id/reactivate
 * Reactivate a suspended vendor
 * Access: Admin only
 */
router.put('/applications/:id/reactivate', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;

        const store = await Store.findByPk(id);
        if (!store) {
            return res.status(404).json({ error: 'Store not found' });
        }

        // Fix: handle both snake_case (DB) and camelCase (Model)
        const userId = store.userId || store.user_id;
        const user = await User.findByPk(userId);
        if (!user) {
            return res.status(404).json({ error: `User not found (ID: ${userId})` });
        }

        // Update store status and clear reason
        store.status = 'active';
        const settings = store.settings || {};
        if (settings.statusReason) {
            const { statusReason, ...rest } = settings;
            store.settings = rest;
        }
        await store.save();

        // Notify vendor
        await createNotification(
            user.id,
            'success',
            '✅ Boutique réactivée',
            `Votre boutique "${store.name}" a été réactivée. Vous pouvez à nouveau vendre vos produits.`,
            {
                relatedId: store.id,
                relatedType: 'store'
            }
        );

        if (user.email) {
            try {
                const template = emailTemplates.vendorStatusUpdate(user.name || 'Vendeur', store.name, 'ACTIVE');
                await sendEmail(user.email, template);
            } catch (mailErr) {
                console.error('Error sending vendor reactivate email:', mailErr);
            }
        }

        res.json({
            message: 'Vendor reactivated',
            store: store.get({ plain: true })
        });
    } catch (error) {
        console.error('Reactivate vendor error:', error);
        res.status(500).json({
            error: 'Server error',
            message: error.message || 'Erreur lors de la réactivation'
        });
    }
});

/**
 * PUT /api/admin/vendors/:id/commission
 * Update a store's custom commission rate
 * Access: Admin only
 */
router.put('/:id/commission', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const rate = Number(req.body.commission_rate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
            return res.status(400).json({ error: 'Taux de commission invalide (0 - 100%)' });
        }

        const store = await Store.findByPk(id);
        if (!store) {
            return res.status(404).json({ error: 'Boutique non trouvée' });
        }

        await store.update({ commission_rate: rate, updated_at: new Date() });
        res.json({ message: 'Commission mise à jour avec succès', commission_rate: store.commission_rate });
    } catch (error) {
        console.error('Update vendor commission error:', error);
        res.status(500).json({ error: 'Erreur lors de la mise à jour de la commission' });
    }
});

/**
 * GET /api/admin/vendors/recent-actions
 * Get a unified timeline of recent vendor activities
 * Access: Admin only
 */
router.get('/recent-actions', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 15;
        let actions = [];

        // 24-hour limit: actions older than 24 hours should disappear automatically
        const dateLimit = new Date(Date.now() - 24 * 60 * 60 * 1000);

        // Get all sellers IDs to filter easily without doing complex alias joins
        const sellers = await User.findAll({
            where: { role: 'seller' },
            attributes: ['id', 'name']
        });

        const sellerIds = sellers.map(s => s.id);
        const sellerMap = {};
        sellers.forEach(s => sellerMap[s.id] = s);

        // 🚀 Optimisation : Récupérer toutes les activités en parallèle sur les dernières 24 heures
        const [orderLogs, disputeMsgs, newProducts] = await Promise.all([
            // 1. Get recent order status changes by sellers
            OrderLog.findAll({
                where: { 
                    user_id: { [Op.in]: sellerIds },
                    created_at: { [Op.gte]: dateLimit }
                },
                order: [['created_at', 'DESC']],
                limit: limit,
                raw: true
            }),
            // 2. Get recent dispute messages from sellers
            DisputeMessage.findAll({
                where: { 
                    sender_id: { [Op.in]: sellerIds },
                    created_at: { [Op.gte]: dateLimit }
                },
                order: [['created_at', 'DESC']],
                limit: limit,
                raw: true
            }),
            // 3. Get recent products added by sellers
            Product.findAll({
                where: { 
                    storeId: { [Op.ne]: null },
                    created_at: { [Op.gte]: dateLimit }
                },
                include: [
                    {
                        model: Store,
                        as: 'store',
                        required: true,
                        include: [{ model: User, as: 'owner', attributes: ['name'] }]
                    }
                ],
                order: [['created_at', 'DESC']],
                limit: limit,
                raw: true,
                nest: true
            })
        ]);

        // Map order status changes
        orderLogs.forEach(log => {
            const seller = sellerMap[log.user_id];
            const vendorName = seller ? seller.name : 'Vendeur';
            
            let description = `a mis à jour une commande`;
            let actionType = 'status';
            let color = 'gray';
            
            if (log.action === 'status_change') {
                description = `a changé le statut de la commande #${log.order_id} de "${log.old_status || ''}" à "${log.new_status || ''}"`;
                if (log.new_status === 'delivered') {
                    actionType = 'delivered';
                    color = 'green';
                } else if (log.new_status === 'cancelled') {
                    actionType = 'cancelled';
                    color = 'red';
                } else {
                    actionType = 'status';
                    color = 'blue';
                }
            } else {
                description = `a effectué l'action "${log.action}" sur la commande #${log.order_id}`;
            }
            
            actions.push({
                id: `log-${log.id}`,
                vendorName: vendorName,
                actionType: actionType,
                color: color,
                description: description,
                timestamp: log.created_at,
                link: `/commandes/${log.order_id}`
            });
        });

        // Map dispute messages
        disputeMsgs.forEach(msg => {
            const seller = sellerMap[msg.sender_id];
            const vendorName = seller ? seller.name : 'Vendeur';
            const shortMsg = msg.message && msg.message.length > 60 
                ? msg.message.substring(0, 60) + '...' 
                : (msg.message || '');
            
            actions.push({
                id: `dispute-${msg.id}`,
                vendorName: vendorName,
                actionType: 'dispute',
                color: 'orange',
                description: `a envoyé un message sur le litige #${msg.dispute_id} : "${shortMsg}"`,
                timestamp: msg.created_at,
                link: `/support/disputes/${msg.dispute_id}`
            });
        });

        // Map new products
        newProducts.forEach(prod => {
            const vendorName = prod.store && prod.store.owner ? prod.store.owner.name : (prod.store ? prod.store.name : 'Vendeur');
            actions.push({
                id: `prod-${prod.id}`,
                vendorName: vendorName,
                actionType: 'product',
                color: 'purple',
                description: `a ajouté un nouveau produit : ${prod.name}`,
                timestamp: prod.created_at,
                link: `/modifier-produit/${prod.id}`
            });
        });

        // Sort combined actions by timestamp descending
        actions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

        // Take only the requested limit overall
        const finalActions = actions.slice(0, limit);

        res.json({
            actions: finalActions
        });

    } catch (error) {
        console.error('Error fetching vendor recent actions:', error);
        res.status(500).json({ error: 'Failed to fetch vendor actions', details: error.message });
    }
});

export default router;
