import express from 'express';
import { Product, Store } from '../models/index.js';

const router = express.Router();

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const toAbsoluteImageUrl = (rawUrl, siteUrl) => {
  if (!rawUrl) return `${siteUrl}/images/logo-panyem.png`;
  const trimmed = String(rawUrl).trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${siteUrl}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
};

const renderOgHtml = ({ title, description, image, url, price }) => `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta property="og:type" content="product" />
  <meta property="og:site_name" content="Panyem" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:image" content="${escapeHtml(image)}" />
  <meta property="og:url" content="${escapeHtml(url)}" />
  ${price ? `<meta property="product:price:amount" content="${escapeHtml(price)}" /><meta property="product:price:currency" content="HTG" />` : ''}
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(image)}" />
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(description)}</p>
</body>
</html>`;

router.get('/product/:id', async (req, res) => {
  const siteUrl = (process.env.FRONTEND_URL || 'https://panyem.com').replace(/\/+$/, '');
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(404).send('Not found');
  }
  try {
    const product = await Product.findByPk(id, {
      attributes: ['id', 'name', 'price', 'description', 'image_url', 'images'],
      include: [{ model: Store, as: 'store', attributes: ['name'] }]
    });
    if (!product) {
      return res.status(404).send('Not found');
    }
    const priceFormatted = `${Math.round(Number(product.price || 0)).toLocaleString('fr-FR')} G`;
    const firstImg = product.image_url || (Array.isArray(product.images) ? product.images[0] : null);
    const storeName = product.store?.name ? ` · ${product.store.name}` : '';
    const title = `${product.name} — ${priceFormatted} | Panyem`;
    const rawDesc = String(product.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const description = (rawDesc ? rawDesc.slice(0, 155) : `Achetez ${product.name} au prix de ${priceFormatted} sur Panyem${storeName}.`);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(renderOgHtml({
      title,
      description,
      image: toAbsoluteImageUrl(firstImg, siteUrl),
      url: `${siteUrl}/products/${product.id}`,
      price: String(Math.round(Number(product.price || 0)))
    }));
  } catch (error) {
    console.error('OG Product Error:', error);
    res.status(500).send('Error');
  }
});

router.get('/store/:id', async (req, res) => {
  const siteUrl = (process.env.FRONTEND_URL || 'https://panyem.com').replace(/\/+$/, '');
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(404).send('Not found');
  }
  try {
    const store = await Store.findByPk(id, {
      attributes: ['id', 'name', 'description', 'logoUrl', 'bannerUrl']
    });
    if (!store) {
      return res.status(404).send('Not found');
    }
    const title = `${store.name} — Boutique officielle | Panyem`;
    const description = store.description
      ? String(store.description).replace(/\s+/g, ' ').trim().slice(0, 155)
      : `Découvrez les produits de la boutique ${store.name} sur Panyem.`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(renderOgHtml({
      title,
      description,
      image: toAbsoluteImageUrl(store.bannerUrl || store.logoUrl, siteUrl),
      url: `${siteUrl}/store/${store.id}`
    }));
  } catch (error) {
    console.error('OG Store Error:', error);
    res.status(500).send('Error');
  }
});

export default router;
