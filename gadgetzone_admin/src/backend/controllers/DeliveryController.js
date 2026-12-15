import OrderService from '../services/OrderService.js';
import { Order } from '../models/index.js';

/**
 * DeliveryController (Phase 13)
 * Gère les interactions liées à la logistique et au Scan-to-Confirm.
 */
class DeliveryController {
    constructor() {
        this.orderService = new OrderService();
    }

    /**
     * Valide la livraison d'une commande via le jeton client (Scan)
     */
    verifyScan = async (req, res) => {
        try {
            let { orderId, deliveryToken, token } = req.body;
            const finalToken = (deliveryToken || token || '').toString().trim();
            
            if (!finalToken) {
                return res.status(400).json({ error: 'Delivery Token is required.' });
            }

            if (!orderId) {
                const matchedOrder = await Order.findOne({
                    where: { delivery_token: finalToken.toUpperCase() }
                });
                if (!matchedOrder) {
                    return res.status(404).json({ error: 'Aucune commande trouvée pour ce code de livraison.' });
                }
                orderId = matchedOrder.id;
            }

            const result = await this.orderService.verifyDeliveryScan(
                orderId, 
                finalToken, 
                req.user.id
            );

            res.json(result);
        } catch (error) {
            console.error('❌ Controller Error [verifyScan]:', error.message);
            res.status(400).json({ error: error.message });
        }
    };
}

export default new DeliveryController();
