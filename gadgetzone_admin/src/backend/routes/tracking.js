import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { Order, OrderTracking, Store, User } from '../models/index.js';
import { sendToUser } from '../utils/sseManager.js';

const router = express.Router();

/**
 * GET /api/tracking/:orderId
 * Obtenir l'historique complet de suivi (timeline) et coordonnées de livraison
 */
router.get('/:orderId', authenticateToken, async (req, res) => {
    try {
        const { orderId } = req.params;
        const order = await Order.findByPk(orderId, {
            include: [{ model: Store, as: 'store' }]
        });

        if (!order) {
            return res.status(404).json({ error: 'Commande non trouvée' });
        }

        // Vérification des droits d'accès
        const isAdmin = req.user.role === 'admin';
        const isCustomer = order.user_id === req.user.id;
        const isSeller = order.store && order.store.userId === req.user.id;

        if (!isAdmin && !isCustomer && !isSeller) {
            return res.status(403).json({ error: 'Accès non autorisé à cette commande' });
        }

        const trackings = await OrderTracking.findAll({
            where: { order_id: orderId },
            order: [['created_at', 'ASC']]
        });

        res.json({
            order: {
                id: order.id,
                status: order.status,
                carrier_name: order.carrier_name,
                tracking_number: order.tracking_number,
                shipping_coordinates: order.shipping_coordinates
            },
            trackings
        });
    } catch (error) {
        console.error('❌ GET /tracking/:orderId:', error.message);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * POST /api/tracking/:orderId/update
 * Ajouter une étape de livraison (vendeur / admin)
 */
router.post('/:orderId/update', authenticateToken, async (req, res) => {
    try {
        const { orderId } = req.params;
        const { status, description, location, carrier_name, carrier_phone, tracking_number } = req.body;

        if (!status) {
            return res.status(400).json({ error: 'Le statut est obligatoire' });
        }

        const order = await Order.findByPk(orderId, {
            include: [{ model: Store, as: 'store' }]
        });

        if (!order) {
            return res.status(404).json({ error: 'Commande non trouvée' });
        }

        // Vérification des droits
        const isAdmin = req.user.role === 'admin';
        const isSeller = order.store && order.store.userId === req.user.id;

        if (!isAdmin && !isSeller) {
            return res.status(403).json({ error: 'Accès interdit. Seul le vendeur ou l\'administrateur peut modifier le suivi.' });
        }

        const terminalStatuses = ['delivered', 'cancelled', 'refunded', 'cancelled_refund_pending'];
        if (terminalStatuses.includes(order.status)) {
            return res.status(400).json({
                error: 'Statut final',
                message: `Impossible de modifier le suivi d'une commande au statut '${order.status}'.`
            });
        }

        if (status === 'delivered') {
            return res.status(400).json({
                error: 'Scan-to-Confirm requis',
                message: 'La transition vers "Livré" nécessite obligatoirement la validation par scan du QR code client.'
            });
        }

        if (status === 'confirmed' && (!isAdmin || !order.transaction_id)) {
            return res.status(400).json({
                error: 'Paiement requis',
                message: 'La confirmation d\'une commande nécessite une validation de paiement.'
            });
        }

        if (['processing', 'shipped'].includes(status)) {
            const unpaidStatus = ['payment_pending', 'pending', 'partially_paid'].includes(order.status);
            const unpaidAmount = Number(order.total_amount || 0) > 0 && (!order.transaction_id || Number(order.total_paid || 0) < Number(order.total_amount) - 0.01);
            if (unpaidStatus || unpaidAmount) {
                return res.status(400).json({
                    error: 'Paiement requis',
                    message: 'Impossible de préparer ou d\'expédier une commande dont le paiement n\'est pas intégralement confirmé.'
                });
            }
        }

        // Créer l'étape de suivi
        const tracking = await OrderTracking.create({
            order_id: orderId,
            status,
            description,
            location
        });

        // Synchroniser le statut de la commande si valide
        const validStatuses = ['processing', 'shipped', 'cancelled'];
        if (status === 'cancelled') {
            const { default: OrderService } = await import('../services/OrderService.js');
            const orderService = new OrderService();
            await orderService.cancelOrder(order.id, req.user.id, req.user.role === 'admin' ? 'admin' : 'seller');
        } else {
            if (validStatuses.includes(status)) {
                order.status = status;
                if (status === 'shipped') {
                    order.shipped_at = new Date();
                }
            }
            if (carrier_name !== undefined) order.carrier_name = String(carrier_name).trim().slice(0, 120) || null;
            if (carrier_phone !== undefined) order.carrier_phone = String(carrier_phone).trim().slice(0, 40) || null;
            if (tracking_number !== undefined) order.tracking_number = String(tracking_number).trim().slice(0, 100) || null;
            await order.save();
        }

        // Envoyer la notification temps réel via SSE
        sendToUser(order.user_id, 'tracking_event', {
            order_id: orderId,
            status,
            description,
            location,
            created_at: tracking.created_at
        });

        res.json({ message: 'Suivi de commande mis à jour', tracking });
    } catch (error) {
        console.error('❌ POST /tracking/:orderId/update:', error.message);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

/**
 * POST /api/tracking/:orderId/location
 * Mettre à jour les coordonnées GPS du livreur en temps réel
 */
router.post('/:orderId/location', authenticateToken, async (req, res) => {
    try {
        const { orderId } = req.params;
        const { latitude, longitude, carrier_phone } = req.body;

        if (latitude === undefined || longitude === undefined) {
            return res.status(400).json({ error: 'Les coordonnées GPS (latitude, longitude) sont obligatoires' });
        }

        const order = await Order.findByPk(orderId, {
            include: [{ model: Store, as: 'store' }]
        });

        if (!order) {
            return res.status(404).json({ error: 'Commande non trouvée' });
        }

        // Vérification des droits (Admin ou vendeur propriétaire de la commande)
        const isAdmin = req.user.role === 'admin';
        const isSeller = order.store && order.store.userId === req.user.id;

        if (!isAdmin && !isSeller) {
            return res.status(403).json({ error: 'Non autorisé à mettre à jour la localisation GPS' });
        }

        // Trouver la dernière étape de suivi pour y ajouter la position actuelle
        let tracking = await OrderTracking.findOne({
            where: { order_id: orderId },
            order: [['created_at', 'DESC']]
        });

        if (tracking) {
            tracking.latitude = parseFloat(latitude);
            tracking.longitude = parseFloat(longitude);
            if (carrier_phone) {
                tracking.carrier_phone = carrier_phone;
            }
            await tracking.save();
        } else {
            tracking = await OrderTracking.create({
                order_id: orderId,
                status: 'in_transit',
                description: 'Dernière localisation connue du livreur',
                latitude: parseFloat(latitude),
                longitude: parseFloat(longitude),
                carrier_phone
            });
        }

        // Pousser la position en direct au client via SSE
        sendToUser(order.user_id, 'tracking_location', {
            order_id: orderId,
            latitude: parseFloat(latitude),
            longitude: parseFloat(longitude),
            carrier_phone: carrier_phone || tracking.carrier_phone,
            updated_at: new Date().toISOString()
        });

        res.json({ message: 'Position GPS mise à jour avec succès', tracking });
    } catch (error) {
        console.error('❌ POST /tracking/:orderId/location:', error.message);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

export default router;
