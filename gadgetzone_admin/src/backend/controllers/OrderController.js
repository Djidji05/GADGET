import OrderService from '../services/OrderService.js';
import { User, Order, sequelize } from '../models/index.js';
import { Op } from 'sequelize';

class OrderController {
    constructor() {
        this.orderService = new OrderService();
    }

    getMyOrders = async (req, res) => {
        try {
            const pageNum = Math.max(parseInt(req.query.page) || 1, 1);
            const limitNum = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 100);
            const orders = await this.orderService.getMyOrders(req.user.id, {
                limit: limitNum,
                offset: (pageNum - 1) * limitNum
            });
            res.json(orders.rows);
        } catch (error) {
            console.error('❌ Controller Error [getMyOrders]:', error);
            res.status(500).json({ error: 'Failed to fetch your orders' });
        }
    };

    getAllOrders = async (req, res) => {
        try {
            // 🔒 DÉFENSE EN PROFONDEUR : Vérifier le rôle même si le middleware est présent
            if (req.user.role !== 'admin' && req.user.role !== 'gestionnaire') {
                return res.status(403).json({ error: 'Accès réservé aux administrateurs.' });
            }

            const pageNum = Math.max(parseInt(req.query.page) || 1, 1);
            const limitNum = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 1000);
            const { status, search } = req.query;
            const whereClause = status ? { status } : { status: { [Op.ne]: 'payment_pending' } };
            if (search && String(search).trim()) {
                const q = String(search).trim();
                const searchOr = [
                    { '$user.name$': { [Op.iLike]: `%${q}%` } },
                    { '$user.email$': { [Op.iLike]: `%${q}%` } }
                ];
                if (/^\d+$/.test(q)) {
                    searchOr.push({ id: parseInt(q, 10) });
                }
                whereClause[Op.or] = searchOr;
            }
            const options = {
                page: pageNum,
                limit: limitNum,
                include: [
                    { model: User, as: 'user', attributes: ['id', 'name', 'email'] }
                ],
                order: [['created_at', 'DESC']],
                where: whereClause,
                subQuery: false
            };

            const result = await this.orderService.getAllPaginated(options);
            res.json({
                orders: result.rows,
                pagination: {
                    page: pageNum,
                    limit: limitNum,
                    total: result.count,
                    totalPages: Math.ceil(result.count / limitNum)
                }
            });
        } catch (error) {
            console.error('❌ Controller Error [getAllOrders]:', error);
            res.status(500).json({
                error: 'Failed to fetch orders',
                ...(process.env.NODE_ENV !== 'production' && { message: error.message })
            });
        }
    };

    getOrderById = async (req, res) => {
        try {
            const order = await this.orderService.getOrderDetails(req.params.id);
            if (!order) return res.status(404).json({ error: 'Order not found' });

            // 🔒 PROTECTION IDOR : Vérifier la propriété ou le rôle admin
            if (order.user_id !== req.user.id && req.user.role !== 'admin') {
                return res.status(403).json({ error: 'Access denied: You do not have permission to view this order.' });
            }

            res.json(order);
        } catch (error) {
            console.error('❌ Controller Error [getOrderById]:', error);
            res.status(500).json({ error: 'Failed to fetch order' });
        }
    };

    createOrder = async (req, res) => {
        try {
            // 🛡️ SÉCURISATION : Forcer l'ID utilisateur à celui de la session pour éviter l'usurpation
            const orderData = {
                ...req.body,
                user_id: req.user.id
            };

            const order = await this.orderService.createOrder(orderData);
            res.status(201).json(order);
        } catch (error) {
            console.error('❌ Controller Error [createOrder]:', error);
            res.status(400).json({ error: error.message });
        }

    };

    updateOrder = async (req, res) => {
        try {
            const { status } = req.body;
            const updated = await this.orderService.updateStatus(req.params.id, status, req.user.id);
            res.json(updated);
        } catch (error) {
            console.error('❌ Controller Error [updateOrder]:', error);
            res.status(400).json({ error: error.message });
        }
    };

    cancelOrder = async (req, res) => {
        try {
            const updated = await this.orderService.cancelOrder(req.params.id, req.user.id, req.user.role);
            res.json(updated);
        } catch (error) {
            console.error('❌ Controller Error [cancelOrder]:', error);
            res.status(400).json({ error: error.message });
        }
    };

    deleteOrder = async (req, res) => {
        try {
            // 🔒 DÉFENSE EN PROFONDEUR
            if (req.user.role !== 'admin') {
                return res.status(403).json({ error: 'Action réservée aux administrateurs.' });
            }

            await this.orderService.delete(req.params.id);
            res.status(204).send();
        } catch (error) {
            console.error('❌ Controller Error [deleteOrder]:', error);
            res.status(500).json({ error: 'Failed to delete order' });
        }
    };

    trackOrderByNumber = async (req, res) => {
        try {
            const { orderNumber } = req.params;
            if (!orderNumber) return res.status(400).json({ error: 'Order number is required' });

            const cleaned = String(orderNumber).trim().replace(/^#/, '').replace(/^ORD-/i, '');
            const isNumeric = /^\d+$/.test(cleaned);

            const whereClause = isNumeric
                ? { [Op.or]: [{ id: parseInt(cleaned, 10) }, { tracking_number: orderNumber }, { transaction_id: orderNumber }] }
                : { [Op.or]: [{ tracking_number: orderNumber }, { transaction_id: orderNumber }] };

            const order = await Order.findOne({
                where: whereClause,
                attributes: ['id', 'status', 'tracking_number', 'carrier_name', 'created_at', 'delivered_at', 'shipped_at']
            });

            if (!order) return res.status(404).json({ error: 'Commande introuvable' });

            res.json(order);
        } catch (error) {
            console.error('❌ Controller Error [trackOrderByNumber]:', error);
            res.status(500).json({ error: 'Failed to track order' });
        }
    };

    calculateShipping = async (req, res) => {
        try {
            const { items, shippingAddress } = req.body;
            const result = await this.orderService.calculateShippingFee(items, shippingAddress);
            res.json(result);
        } catch (error) {
            console.error('❌ Controller Error [calculateShipping]:', error);
            res.status(400).json({ error: error.message });
        }
    };
}

export default new OrderController();
