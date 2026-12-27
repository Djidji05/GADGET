import express from 'express';
import { Op } from 'sequelize';
import { Product, Store } from '../models/index.js';

const router = express.Router();

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const extractImageUrl = (raw) => {
  if (!raw) return null;
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'object') return raw.url || raw.fallback || null;
  return null;
};

const toAbsoluteImageUrl = (rawUrl, siteUrl) => {
  const extracted = extractImageUrl(rawUrl);
  if (!extracted) return `${siteUrl}/images/logo-panyem.png`;
  const trimmed = String(extracted).trim();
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
  <meta property="og:image:secure_url" content="${escapeHtml(image)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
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

router.get('/product/:identifier', async (req, res) => {
  const siteUrl = (process.env.FRONTEND_URL || 'https://panyem.com').replace(/\/+$/, '');
  const rawParam = String(req.params.identifier || '').trim();
  if (!rawParam || rawParam.length > 200) {
    return res.status(404).send('Not found');
  }
  try {
    const isNumeric = /^\d+$/.test(rawParam);
    const whereClause = isNumeric
      ? { id: parseInt(rawParam, 10) }
      : {
          [Op.or]: [
            { slug: rawParam },
            { slug: { [Op.iLike]: rawParam } },
            { name: { [Op.iLike]: rawParam.replace(/-/g, ' ') } }
          ]
        };

    const product = await Product.findOne({
      where: whereClause,
      attributes: ['id', 'slug', 'name', 'price', 'description', 'image_url', 'images'],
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
    const description = rawDesc
      ? rawDesc.slice(0, 155)
      : `Achetez ${product.name} au prix de ${priceFormatted} sur Panyem${storeName}.`;
    const canonicalSlug = product.slug || product.id;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(renderOgHtml({
      title,
      description,
      image: toAbsoluteImageUrl(firstImg, siteUrl),
      url: `${siteUrl}/products/${canonicalSlug}`,
      price: String(Math.round(Number(product.price || 0)))
    }));
  } catch (error) {
    console.error('OG Product Error:', error);
    res.status(500).send('Error');
  }
});

router.get('/store/:identifier', async (req, res) => {
  const siteUrl = (process.env.FRONTEND_URL || 'https://panyem.com').replace(/\/+$/, '');
  const rawParam = String(req.params.identifier || '').trim();
  if (!rawParam || rawParam.length > 200) {
    return res.status(404).send('Not found');
  }
  try {
    const isNumeric = /^\d+$/.test(rawParam);
    const whereClause = isNumeric
      ? { id: parseInt(rawParam, 10) }
      : {
          [Op.or]: [
            { slug: rawParam },
            { slug: { [Op.iLike]: rawParam } },
            { name: { [Op.iLike]: rawParam.replace(/-/g, ' ') } }
          ]
        };

    const store = await Store.findOne({
      where: whereClause,
      attributes: ['id', 'slug', 'name', 'description', 'logoUrl', 'bannerUrl']
    });
    if (!store) {
      return res.status(404).send('Not found');
    }
    const title = `${store.name} — Boutique officielle | Panyem`;
    const description = store.description
      ? String(store.description).replace(/\s+/g, ' ').trim().slice(0, 155)
      : `Découvrez les produits de la boutique ${store.name} sur Panyem.`;
    const canonicalSlug = store.slug || store.id;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(renderOgHtml({
      title,
      description,
      image: toAbsoluteImageUrl(store.bannerUrl || store.logoUrl, siteUrl),
      url: `${siteUrl}/store/${canonicalSlug}`
    }));
  } catch (error) {
    console.error('OG Store Error:', error);
    res.status(500).send('Error');
  }
});

export default router;
