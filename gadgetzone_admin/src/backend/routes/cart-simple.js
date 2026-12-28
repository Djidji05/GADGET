import express from 'express';
import crypto from 'node:crypto';
import { Product, Promotion } from '../models/index.js';
import { optionalAuth } from '../middleware/auth.js';

const router = express.Router();

// Stockage temporaire en mémoire borné (clé par user_id si connecté, sinon cookie de session aléatoire)
const tempCarts = new Map();
const MAX_TEMP_CARTS = 5000;

const sanitizeSelectedOptions = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const color = typeof raw.color === 'string' ? raw.color.trim().slice(0, 60) : '';
  const size = typeof raw.size === 'string' ? raw.size.trim().slice(0, 60) : '';
  if (!color && !size) return null;
  const result = {};
  if (color) result.color = color;
  if (size) result.size = size;
  return result;
};

const optionsKey = (opts) => {
  if (!opts || typeof opts !== 'object') return '';
  return `${String(opts.color || '').toLowerCase()}|${String(opts.size || '').toLowerCase()}`;
};

const getCartIdentifier = (req, res) => {
  if (req.user?.id) {
    const userKey = `user_${req.user.id}`;
    // Fusionner automatiquement le panier invité dans le panier utilisateur dès qu'il est connecté
    const sid = req.cookies?.cart_sid;
    if (sid && /^[a-f0-9-]{16,64}$/i.test(sid)) {
      const guestKey = `guest_${sid}`;
      const guestCart = tempCarts.get(guestKey);
      if (guestCart && guestCart.items.length > 0) {
        const userCart = getOrCreateCart(userKey);
        for (const gItem of guestCart.items) {
          const existing = userCart.items.find(
            (i) =>
              Number(i.productId) === Number(gItem.productId) &&
              (i.offerId || null) === (gItem.offerId || null) &&
              optionsKey(i.selectedOptions) === optionsKey(gItem.selectedOptions)
          );
          if (existing) {
            existing.quantity += gItem.quantity;
            existing.subtotal = existing.quantity * Number(existing.unitPrice);
          } else {
            userCart.items.push(gItem);
          }
        }
        if (!userCart.promoCode && guestCart.promoCode) {
          userCart.promoCode = guestCart.promoCode;
          userCart.promoInfo = guestCart.promoInfo;
        }
        recalculateCartTotals(userCart);
      }
      tempCarts.delete(guestKey);
      if (res) {
        res.clearCookie('cart_sid', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' });
      }
    }
    return userKey;
  }
  let sid = req.cookies?.cart_sid;
  if (!sid || !/^[a-f0-9-]{16,64}$/i.test(sid)) {
    sid = crypto.randomUUID();
    if (res) {
      res.cookie('cart_sid', sid, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
      });
    }
  }
  return `guest_${sid}`;
};

const getOrCreateCart = (identifier) => {
  let cart = tempCarts.get(identifier);
  if (!cart) {
    if (tempCarts.size >= MAX_TEMP_CARTS) {
      const oldestKey = tempCarts.keys().next().value;
      if (oldestKey !== undefined) tempCarts.delete(oldestKey);
    }
    cart = {
      id: Date.now(),
      customerId: identifier,
      items: [],
      totalAmount: 0,
      discount: 0,
      promoCode: null,
      promoInfo: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    tempCarts.set(identifier, cart);
  }
  return cart;
};

const recalculateCartTotals = (cart) => {
  const subtotal = cart.items.reduce((total, item) => total + Number(item.subtotal || 0), 0);
  let discountAmount = 0;
  if (cart.promoInfo) {
    if (cart.promoInfo.discountType === 'percentage') {
      discountAmount = subtotal * (Math.min(Math.max(Number(cart.promoInfo.discount) || 0, 0), 100) / 100);
    } else {
      discountAmount = Math.max(0, Number(cart.promoInfo.discount) || 0);
    }
    cart.promoInfo.discountAmount = discountAmount;
  }
  cart.discount = discountAmount;
  cart.totalAmount = Math.max(0, subtotal - discountAmount);
  cart.updatedAt = new Date().toISOString();
};

// Obtenir le panier (publique ou authentifié)
router.get('/', optionalAuth, async (req, res) => {
  try {
    const cart = getOrCreateCart(getCartIdentifier(req, res));
    res.json(cart);
  } catch (error) {
    console.error('Get cart error:', error);
    res.status(500).json({ message: 'Erreur lors de la récupération du panier' });
  }
});

// Retirer le code promo du panier
router.delete('/promo', optionalAuth, async (req, res) => {
  try {
    const cart = getOrCreateCart(getCartIdentifier(req, res));
    cart.promoCode = null;
    cart.promoInfo = null;
    recalculateCartTotals(cart);
    res.json(cart);
  } catch (error) {
    console.error('Remove promo error:', error);
    res.status(500).json({ message: 'Erreur lors de la suppression du code promo' });
  }
});

// Ajouter un produit au panier
router.post('/add', optionalAuth, async (req, res) => {
  try {
    const { productId: rawProductId, quantity: rawQty = 1, offerId = null, selectedOptions: rawOptions = null } = req.body;
    const productId = Number(rawProductId);
    const quantity = Number(rawQty);

    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ message: 'Identifiant produit invalide' });
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      return res.status(400).json({ message: 'La quantité doit être un entier positif' });
    }

    const product = await Product.findByPk(productId);
    if (!product) {
      return res.status(404).json({ message: 'Produit non trouvé' });
    }

    const cart = getOrCreateCart(getCartIdentifier(req, res));
    const normalizedOfferId = offerId ? Number(offerId) : null;
    const selectedOptions = sanitizeSelectedOptions(rawOptions);
    const incomingOptKey = optionsKey(selectedOptions);

    let cartItem = cart.items.find(
      (item) =>
        Number(item.productId) === productId &&
        (item.offerId || null) === normalizedOfferId &&
        optionsKey(item.selectedOptions) === incomingOptKey
    );

    if (cartItem) {
      const newQuantity = cartItem.quantity + quantity;
      cartItem.quantity = newQuantity;
      cartItem.subtotal = Number(newQuantity) * Number(product.price);
    } else {
      cartItem = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        productId,
        offerId: normalizedOfferId,
        selectedOptions,
        quantity,
        unitPrice: Number(product.price),
        subtotal: quantity * Number(product.price),
        product: {
          id: product.id,
          name: product.name,
          description: product.description,
          price: Number(product.price),
          image: product.image_url || (product.images && product.images.length > 0 ? product.images[0] : null)
        }
      };
      cart.items.push(cartItem);
    }

    recalculateCartTotals(cart);
    res.json(cart);
  } catch (error) {
    console.error('Add to cart error:', error);
    res.status(500).json({ message: 'Erreur lors de l\'ajout au panier' });
  }
});

// Mettre à jour la quantité d'un article
router.put('/items/:itemId', optionalAuth, async (req, res) => {
  try {
    const { itemId } = req.params;
    const quantity = Number(req.body.quantity);

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      return res.status(400).json({ message: 'La quantité doit être supérieure à 0' });
    }

    const cart = getOrCreateCart(getCartIdentifier(req, res));
    const cartItem = cart.items.find((item) => item.id === parseInt(itemId, 10));
    if (!cartItem) {
      return res.status(404).json({ message: 'Article non trouvé dans le panier' });
    }

    const product = await Product.findByPk(cartItem.productId);
    if (!product) {
      return res.status(404).json({ message: 'Produit non trouvé' });
    }

    cartItem.quantity = quantity;
    cartItem.subtotal = quantity * Number(product.price);
    recalculateCartTotals(cart);

    res.json(cart);
  } catch (error) {
    console.error('Update quantity error:', error);
    res.status(500).json({ message: 'Erreur lors de la mise à jour de la quantité' });
  }
});

// Supprimer un article du panier
router.delete('/items/:itemId', optionalAuth, async (req, res) => {
  try {
    const { itemId } = req.params;
    const cart = getOrCreateCart(getCartIdentifier(req, res));

    const itemIndex = cart.items.findIndex((item) => item.id === parseInt(itemId, 10));
    if (itemIndex === -1) {
      return res.status(404).json({ message: 'Article non trouvé dans le panier' });
    }

    cart.items.splice(itemIndex, 1);
    recalculateCartTotals(cart);

    res.json(cart);
  } catch (error) {
    console.error('Remove from cart error:', error);
    res.status(500).json({ message: 'Erreur lors de la suppression de l\'article' });
  }
});

// Vider le panier
router.delete('/clear', optionalAuth, async (req, res) => {
  try {
    tempCarts.delete(getCartIdentifier(req, res));
    res.json({ message: 'Panier vidé avec succès' });
  } catch (error) {
    console.error('Clear cart error:', error);
    res.status(500).json({ message: 'Erreur lors du vidage du panier' });
  }
});

// Appliquer un code promo
router.post('/promo', optionalAuth, async (req, res) => {
  try {
    const { code } = req.body;
    const cart = getOrCreateCart(getCartIdentifier(req, res));

    if (!code) {
      cart.discount = 0;
      cart.promoCode = null;
      cart.promoInfo = null;
      recalculateCartTotals(cart);
      return res.json(cart);
    }

    const normalizedCode = String(code).trim().toUpperCase();
    const promotion = await Promotion.findOne({
      where: { code: normalizedCode, isActive: true }
    });

    if (!promotion) {
      return res.status(404).json({ message: 'Code promo invalide ou expiré' });
    }

    const currentDate = new Date();
    if (promotion.startDate && new Date(promotion.startDate) > currentDate) {
      return res.status(400).json({ message: 'Ce code promo n\'est pas encore actif' });
    }
    if (promotion.endDate && new Date(promotion.endDate) < currentDate) {
      return res.status(400).json({ message: 'Ce code promo est expiré' });
    }
    if (promotion.usageLimit && promotion.usageCount >= promotion.usageLimit) {
      return res.status(400).json({ message: 'Limite d\'utilisation atteinte pour ce code promo' });
    }

    const subtotal = cart.items.reduce((total, item) => total + Number(item.subtotal || 0), 0);
    if (promotion.minAmount && subtotal < Number(promotion.minAmount)) {
      return res.status(400).json({ message: `Le montant minimum pour utiliser ce code est de ${promotion.minAmount} HTG` });
    }

    cart.promoCode = normalizedCode;
    cart.promoInfo = {
      code: normalizedCode,
      discount: Number(promotion.discount),
      discountType: promotion.discountType,
      discountAmount: 0
    };
    recalculateCartTotals(cart);

    res.json(cart);
  } catch (error) {
    console.error('Apply promo error:', error);
    res.status(500).json({ message: 'Erreur lors de l\'application du code promo' });
  }
});

export default router;
