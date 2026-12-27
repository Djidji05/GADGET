import { Op } from 'sequelize';
import { Store, User, Product, Order } from '../models/index.js';

/**
 * Récupère (ou crée si absente) la boutique officielle Panyem liée à l'administration.
 */
export async function getOrCreateOfficialStore(preferredUserId = null) {
  // 1. Priorité à la boutique officielle par slug ou nom "Panyem"
  let officialStore =
    (await Store.findOne({ where: { slug: 'panyem' } })) ||
    (await Store.findOne({ where: { name: { [Op.iLike]: 'panyem' } } })) ||
    (await Store.findOne({ where: { name: { [Op.iLike]: '%panyem%' } } }));

  // 2. Fallback sur la boutique de l'admin connecté si existante
  if (!officialStore && preferredUserId) {
    officialStore = await Store.findOne({ where: { userId: preferredUserId } });
  }

  // 3. Création automatique de la boutique officielle si inexistante
  if (!officialStore) {
    let ownerId = preferredUserId;
    if (!ownerId) {
      const adminUser =
        (await User.findOne({ where: { email: 'admin@panyem.com' } })) ||
        (await User.findOne({ where: { role: 'admin' }, order: [['id', 'ASC']] }));
      ownerId = adminUser?.id || null;
    }

    if (ownerId) {
      officialStore = await Store.create({
        name: 'Panyem',
        slug: 'panyem',
        description: 'Boutique officielle Panyem',
        userId: ownerId,
        status: 'active',
        logoUrl: '/images/logo-panyem.png'
      });
    }
  }

  return officialStore;
}

/**
 * Rattache automatiquement les produits et commandes orphelins (créés par l'admin sans storeId)
 * à la boutique officielle Panyem.
 */
export async function syncAdminEntitiesToOfficialStore(preferredUserId = null) {
  const officialStore = await getOrCreateOfficialStore(preferredUserId);
  if (!officialStore) return null;

  const [updatedProducts] = await Product.update(
    { storeId: officialStore.id },
    { where: { storeId: null } }
  );

  const [updatedOrders] = await Order.update(
    { store_id: officialStore.id },
    { where: { store_id: null } }
  );

  if (updatedProducts > 0 || updatedOrders > 0) {
    console.log(
      `🏪 [OfficialStoreSync] Boutique Panyem (#${officialStore.id}) synchronisée : ${updatedProducts} produit(s) et ${updatedOrders} commande(s) rattaché(s).`
    );
  }

  return officialStore;
}
