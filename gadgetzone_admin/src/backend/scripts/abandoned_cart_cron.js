import cron from 'node-cron';
import { Op } from 'sequelize';
import db from '../models/index.js';
import { sendEmail } from '../utils/mailer.js';
import { getCache, setCache } from '../config/redis.js';

const remindedPendingOrders = new Set();

const escapeHtml = (str = '') => String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Tâche automatisée de relance de panier abandonné
 */
const startAbandonedCartCron = () => {
    // S'exécute chaque heure ('0 * * * *')
    cron.schedule('0 * * * *', async () => {
        console.log('🔄 [CRON] Vérification des paniers abandonnés en cours...');
        
        try {
            // Calculer l'heure qu'il était il y a 4 heures
            const fourHoursAgo = new Date();
            fourHoursAgo.setHours(fourHoursAgo.getHours() - 4);

            // Rechercher les paniers 'active' qui n'ont pas été modifiés depuis plus de 4 heures
            // et à qui on n'a pas encore envoyé d'email
            const abandonedCarts = await db.Cart.findAll({
                where: {
                    status: 'active',
                    updatedAt: {
                        [Op.lt]: fourHoursAgo // Moins que (avant) il y a 4h
                    },
                    recovery_email_sent: false
                },
                include: [
                    { 
                        model: db.User, 
                        as: 'customer', 
                        attributes: ['id', 'name', 'email'] 
                    },
                    {
                        model: db.CartItem,
                        include: [{ model: db.Product, as: 'product', attributes: ['name', 'price', 'image_url'] }]
                    }
                ]
            });

            if (abandonedCarts.length === 0) {
                console.log('✅ [CRON] Aucun panier abandonné récent trouvé.');
            } else {
                console.log(`🛒 [CRON] ${abandonedCarts.length} panier(s) abandonné(s) détecté(s). Envoi des emails...`);
            }

            for (const cart of abandonedCarts) {
                const user = cart.customer;
                const cartItems = cart.CartItems || cart.items || [];
                if (!user || !user.email || cartItems.length === 0) continue;

                const safeUserName = escapeHtml(user.name || 'Client');

                // Construction de l'objet Email
                let itemsHtml = '<ul style="list-style-type: none; padding: 0;">';
                for (const item of cartItems) {
                    if (!item.product) continue;
                    const safeImg = escapeHtml(item.product.image_url || '');
                    const safeProductName = escapeHtml(item.product.name || 'Produit');
                    itemsHtml += `
                        <li style="margin-bottom: 10px; display: flex; align-items: center; border-bottom: 1px solid #eee; padding-bottom: 10px;">
                            ${safeImg ? `<img src="${safeImg}" alt="produit" style="width: 50px; height: 50px; object-fit: cover; border-radius: 8px; margin-right: 15px;" />` : ''}
                            <div>
                                <strong>${safeProductName}</strong><br/>
                                <span style="color: #666;">Quantité : ${Number(item.quantity) || 1}</span>
                            </div>
                        </li>
                    `;
                }
                itemsHtml += '</ul>';

                const subject = `Vous avez oublié quelque chose sur Panyem, ${user.name || 'Client'} ? 😱`;
                const html = `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                        <h2 style="color: #2563eb;">Oups... Un oubli !</h2>
                        <p>Bonjour ${safeUserName},</p>
                        <p>Nous avons remarqué que vous avez laissé des articles formidables dans votre panier. Ils sont toujours là, bien au chaud ! 🔥</p>
                        ${itemsHtml}
                        <p style="margin-top: 20px;">Pour vous remercier de votre intérêt, voici un code promo exclusif de <strong>5% de réduction</strong> valable 48 heures :</p>
                        <div style="background-color: #fef08a; padding: 10px; border-radius: 8px; text-align: center; margin: 20px 0;">
                            <h3 style="margin: 0; color: #854d0e;">RETOUR5</h3>
                        </div>
                        <a href="https://panyem.com/cart" style="display: block; width: 100%; text-align: center; background-color: #2563eb; color: white; padding: 12px; border-radius: 8px; text-decoration: none; font-weight: bold;">
                            Finaliser ma commande 🚀
                        </a>
                        <p style="font-size: 11px; color: #888; margin-top: 30px;">Si vous avez besoin d'aide avec votre commande, n'hésitez pas à nous contacter.</p>
                    </div>
                `;

                // Tenter d'envoyer l'email
                const sent = await sendEmail({ to: user.email, subject, html });

                // Marquer le panier comme "relancé" pour ne pas spammer
                if (sent) {
                    await cart.update({ 
                        status: 'abandoned',
                        recovery_email_sent: true 
                    });
                }
            }

            console.log('✅ [CRON] Cycle de relance terminé avec succès.');

            // 2. Relance des commandes en attente non payées (2h à 24h)
            try {
                const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
                const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
                const siteUrl = (process.env.FRONTEND_URL || 'https://panyem.com').replace(/\/+$/, '');

                const unpaidOrders = await db.Order.findAll({
                    where: {
                        status: { [Op.in]: ['pending', 'payment_pending'] },
                        total_paid: { [Op.lte]: 0 },
                        created_at: { [Op.between]: [twentyFourHoursAgo, twoHoursAgo] }
                    },
                    include: [
                        { model: db.User, as: 'user', attributes: ['id', 'name', 'email'] }
                    ],
                    limit: 50
                });

                if (remindedPendingOrders.size > 5000) {
                    remindedPendingOrders.clear();
                }

                for (const order of unpaidOrders) {
                    const cacheKey = `reminder:pending_order:${order.id}`;
                    if (remindedPendingOrders.has(order.id)) continue;
                    const alreadyReminded = await getCache(cacheKey).catch(() => null);
                    if (alreadyReminded) {
                        remindedPendingOrders.add(order.id);
                        continue;
                    }

                    const buyer = order.user;
                    if (!buyer || !buyer.email) continue;

                    const safeName = escapeHtml(buyer.name || 'Client');
                    const amountText = `${Math.round(Number(order.total_amount || 0)).toLocaleString('fr-FR')} G`;
                    const orderUrl = `${siteUrl}/orders/${order.id}`;

                    const sentOrder = await sendEmail({
                        to: buyer.email,
                        subject: `Votre commande #${order.id} vous attend sur Panyem`,
                        html: `
                            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                                <h2 style="color: #2563eb;">Finalisez votre commande #${order.id}</h2>
                                <p>Bonjour ${safeName},</p>
                                <p>Votre commande d'un montant de <strong>${escapeHtml(amountText)}</strong> est toujours en attente de paiement sur Panyem.</p>
                                <a href="${escapeHtml(orderUrl)}" style="display: inline-block; background-color: #2563eb; color: #ffffff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: bold; margin: 16px 0;">
                                    Finaliser mon paiement
                                </a>
                                <p style="font-size: 12px; color: #666;">Si vous avez déjà réglé cette commande, vous pouvez ignorer cet email.</p>
                            </div>
                        `
                    });

                    if (sentOrder) {
                        remindedPendingOrders.add(order.id);
                        await setCache(cacheKey, { sentAt: Date.now() }, 48 * 60 * 60).catch(() => {});
                    }
                }
            } catch (pendingErr) {
                console.warn('⚠️ [CRON] Erreur relance commandes en attente:', pendingErr.message);
            }

        } catch (error) {
            console.error('❌ [CRON] Erreur dans le script des paniers abandonnés:', error);
        }
    });

    console.log('🕒 [Node-Cron] Tâche "Relance Panier Abandonné" planifiée (scan 1x/heure).');
};

export default startAbandonedCartCron;
