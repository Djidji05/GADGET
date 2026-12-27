import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import axios from 'axios';
import sharp from 'sharp';
import { Op } from 'sequelize';
import { Product, Store } from '../models/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOADS_ROOT = path.resolve(__dirname, '../../../public/uploads');

const router = express.Router();

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const parseImages = (rawImages) => {
  if (!rawImages) return [];
  if (Array.isArray(rawImages)) return rawImages;
  if (typeof rawImages === 'string') {
    try {
      const parsed = JSON.parse(rawImages);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

const extractImageUrl = (raw) => {
  if (!raw) return null;
  if (typeof raw === 'string') return raw.trim() || null;
  if (typeof raw === 'object') return String(raw.url || raw.fallback || '').trim() || null;
  return null;
};

const findProductByIdentifier = async (rawParam) => {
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

  return Product.findOne({
    where: whereClause,
    attributes: ['id', 'slug', 'name', 'price', 'description', 'image_url', 'images'],
    include: [{ model: Store, as: 'store', attributes: ['name'] }]
  });
};

const findStoreByIdentifier = async (rawParam) => {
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

  return Store.findOne({
    where: whereClause,
    attributes: ['id', 'slug', 'name', 'description', 'logoUrl', 'bannerUrl']
  });
};

const loadImageBuffer = async (rawImageUrl) => {
  const extracted = extractImageUrl(rawImageUrl);
  if (!extracted) return null;

  // 1. Local /uploads/... path on disk
  const uploadsMatch = extracted.match(/\/uploads\/(.+)$/);
  if (uploadsMatch && !uploadsMatch[1].includes('..')) {
    const candidate = path.resolve(UPLOADS_ROOT, uploadsMatch[1]);
    if (candidate.startsWith(UPLOADS_ROOT) && fs.existsSync(candidate)) {
      return fs.promises.readFile(candidate);
    }
  }

  // 2. Remote HTTPS image (e.g. Cloudinary)
  if (/^https:\/\//i.test(extracted)) {
    try {
      const parsed = new URL(extracted);
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) return null;
      const resp = await axios.get(extracted, { responseType: 'arraybuffer', timeout: 5000, maxContentLength: 8 * 1024 * 1024 });
      return Buffer.from(resp.data);
    } catch {
      return null;
    }
  }
  return null;
};

const sendJpegOgImage = async (res, rawImageUrl) => {
  const buf = await loadImageBuffer(rawImageUrl);
  if (!buf) {
    return res.redirect(302, '/images/logo-panyem.png');
  }
  const jpeg = await sharp(buf)
    .resize(800, 800, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .jpeg({ quality: 80, progressive: true })
    .toBuffer();

  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(jpeg);
};

const renderOgHtml = ({ title, description, image, url, price }) => `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Panyem" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:image" content="${escapeHtml(image)}" />
  <meta property="og:image:secure_url" content="${escapeHtml(image)}" />
  <meta property="og:image:type" content="image/jpeg" />
  <meta property="og:image:width" content="800" />
  <meta property="og:image:height" content="800" />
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

router.get('/image/product/:identifier', async (req, res) => {
  try {
    const rawParam = String(req.params.identifier || '').trim();
    if (!rawParam || rawParam.length > 200) return res.status(404).end();
    const product = await findProductByIdentifier(rawParam);
    if (!product) return res.status(404).end();
    const images = parseImages(product.images);
    const firstImg = product.image_url || images[0] || null;
    await sendJpegOgImage(res, firstImg);
  } catch (error) {
    console.error('OG Product Image Error:', error);
    res.status(404).end();
  }
});

router.get('/image/store/:identifier', async (req, res) => {
  try {
    const rawParam = String(req.params.identifier || '').trim();
    if (!rawParam || rawParam.length > 200) return res.status(404).end();
    const store = await findStoreByIdentifier(rawParam);
    if (!store) return res.status(404).end();
    await sendJpegOgImage(res, store.bannerUrl || store.logoUrl);
  } catch (error) {
    console.error('OG Store Image Error:', error);
    res.status(404).end();
  }
});

router.get('/product/:identifier', async (req, res) => {
  const siteUrl = (process.env.FRONTEND_URL || 'https://panyem.com').replace(/\/+$/, '');
  const rawParam = String(req.params.identifier || '').trim();
  if (!rawParam || rawParam.length > 200) {
    return res.status(404).send('Not found');
  }
  try {
    const product = await findProductByIdentifier(rawParam);
    if (!product) {
      return res.status(404).send('Not found');
    }

    const priceFormatted = `${Math.round(Number(product.price || 0)).toLocaleString('fr-FR')} G`;
    const storeName = product.store?.name ? ` · ${product.store.name}` : '';
    const title = `${product.name} — ${priceFormatted} | Panyem`;
    const rawDesc = String(product.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const description = rawDesc
      ? rawDesc.slice(0, 155)
      : `Achetez ${product.name} au prix de ${priceFormatted} sur Panyem${storeName}.`;
    const canonicalSlug = encodeURIComponent(String(product.slug || product.id));

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(renderOgHtml({
      title,
      description,
      image: `${siteUrl}/api/og/image/product/${canonicalSlug}`,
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
    const store = await findStoreByIdentifier(rawParam);
    if (!store) {
      return res.status(404).send('Not found');
    }
    const title = `${store.name} — Boutique officielle | Panyem`;
    const description = store.description
      ? String(store.description).replace(/\s+/g, ' ').trim().slice(0, 155)
      : `Découvrez les produits de la boutique ${store.name} sur Panyem.`;
    const canonicalSlug = encodeURIComponent(String(store.slug || store.id));

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(renderOgHtml({
      title,
      description,
      image: `${siteUrl}/api/og/image/store/${canonicalSlug}`,
      url: `${siteUrl}/store/${canonicalSlug}`
    }));
  } catch (error) {
    console.error('OG Store Error:', error);
    res.status(500).send('Error');
  }
});

export default router;
