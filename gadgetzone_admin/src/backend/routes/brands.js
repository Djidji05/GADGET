import express from 'express';
import Brand from '../models/Brand.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import sharp from 'sharp';
import { clearCache } from '../middleware/cacheMiddleware.js';

const isSafeBrandUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    return trimmed.startsWith('/uploads/') || /^https?:\/\//i.test(trimmed);
};

const reencodeBrandLogo = async (file) => {
    const meta = await sharp(file.path, { limitInputPixels: 25_000_000 }).metadata();
    if (!['jpeg', 'png', 'webp', 'gif'].includes(meta.format || '')) {
        try { if (fs.existsSync(file.path)) fs.unlinkSync(file.path); } catch {}
        throw new Error('Format logo non autorisé');
    }
    const outputName = `${path.parse(file.filename).name}-opt.webp`;
    const outputPath = path.join(path.dirname(file.path), outputName);
    await sharp(file.path, { limitInputPixels: 25_000_000 })
        .resize(600, 600, { withoutEnlargement: true, fit: 'inside' })
        .webp({ quality: 85 })
        .toFile(outputPath);
    if (outputPath !== file.path && fs.existsSync(file.path)) {
        fs.unlinkSync(file.path);
    }
    return `/uploads/brands/${outputName}`;
};

const router = express.Router();

// Configuration multer pour les logos de marques avec création automatique du dossier
const ALLOWED_BRAND_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const ALLOWED_BRAND_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadDir = 'public/uploads/brands/';
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + (ALLOWED_BRAND_EXTS.has(ext) ? ext : ''));
    }
});
const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (ALLOWED_BRAND_MIMES.has(file.mimetype) && ALLOWED_BRAND_EXTS.has(ext)) {
            cb(null, true);
        } else {
            cb(new Error('Format de logo invalide (JPG, PNG, WebP, GIF uniquement).'), false);
        }
    }
});

// GET /api/brands - Récupérer toutes les marques
router.get('/', async (req, res) => {
    try {
        const brands = await Brand.findAll({
            order: [['name', 'ASC']]
        });
        res.json(brands);
    } catch (error) {
        console.error('Error fetching brands:', error);
        res.status(500).json({ error: 'Erreur lors de la récupération des marques' });
    }
});

// POST /api/brands - Créer une marque (Admin)
router.post('/', authenticateToken, requireAdmin, (req, res, next) => {
    upload.single('logo')(req, res, (err) => {
        if (err) {
            console.error('[Brands Route] Multer upload error:', err);
            return res.status(400).json({ error: 'Erreur lors du téléversement du logo: ' + err.message });
        }
        next();
    });
}, async (req, res) => {
    try {
        const { name, description } = req.body;
        if (!name || !name.trim()) {
            return res.status(400).json({ error: 'Le nom de la marque est requis.' });
        }

        let logo_url = null;
        if (req.file) {
            logo_url = await reencodeBrandLogo(req.file);
        } else if (req.body.logo_url || req.body.logo) {
            const candidate = req.body.logo_url || req.body.logo;
            if (!isSafeBrandUrl(candidate)) {
                return res.status(400).json({ error: 'URL de logo invalide.' });
            }
            logo_url = candidate.trim();
        }

        const brand = await Brand.create({
            name: name.trim(),
            description: description ? description.trim() : null,
            logo_url
        });

        clearCache('/brands');
        res.status(201).json(brand);
    } catch (error) {
        console.error('Error creating brand:', error);
        if (error.name === 'SequelizeUniqueConstraintError') {
            return res.status(400).json({ error: 'Une marque portant ce nom existe déjà.' });
        }
        res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erreur lors de la création de la marque' : (error.message || 'Erreur lors de la création de la marque') });
    }
});

// PUT /api/brands/:id - Modifier une marque (Admin)
router.put('/:id', authenticateToken, requireAdmin, (req, res, next) => {
    upload.single('logo')(req, res, (err) => {
        if (err) {
            console.error('[Brands Route] Multer upload error:', err);
            return res.status(400).json({ error: 'Erreur lors du téléversement du logo: ' + err.message });
        }
        next();
    });
}, async (req, res) => {
    try {
        const brand = await Brand.findByPk(req.params.id);
        if (!brand) return res.status(404).json({ error: 'Marque non trouvée' });

        const { name, description } = req.body;
        if (name && name.trim()) brand.name = name.trim();
        if (description !== undefined) brand.description = description ? description.trim() : null;
        if (req.file) {
            brand.logo_url = await reencodeBrandLogo(req.file);
        } else if (req.body.logo_url !== undefined) {
            if (req.body.logo_url && !isSafeBrandUrl(req.body.logo_url)) {
                return res.status(400).json({ error: 'URL de logo invalide.' });
            }
            brand.logo_url = req.body.logo_url ? req.body.logo_url.trim() : null;
        }

        await brand.save();
        clearCache('/brands');
        res.json(brand);
    } catch (error) {
        console.error('Error updating brand:', error);
        if (error.name === 'SequelizeUniqueConstraintError') {
            return res.status(400).json({ error: 'Une marque portant ce nom existe déjà.' });
        }
        res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erreur lors de la mise à jour' : (error.message || 'Erreur lors de la mise à jour') });
    }
});

// DELETE /api/brands/:id - Supprimer une marque (Admin)
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const brand = await Brand.findByPk(req.params.id);
        if (!brand) return res.status(404).json({ error: 'Marque non trouvée' });

        await brand.destroy();
        clearCache('/brands');
        res.json({ message: 'Marque supprimée' });
    } catch (error) {
        console.error('Error deleting brand:', error);
        res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erreur lors de la suppression' : (error.message || 'Erreur lors de la suppression') });
    }
});

export default router;
