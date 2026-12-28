import express from 'express';
import upload from '../middleware/upload.js';
import { authenticateToken } from '../middleware/auth.js';
import { uploadLimiter } from '../middleware/rateLimiter.js';
import s3Service from '../services/S3Service.js';
import cloudinaryService from '../services/CloudinaryService.js';
import fs from 'fs';

import sharp from 'sharp';
import path from 'path';

const router = express.Router();


/**
 * Helper to check if Cloudinary is properly configured
 */
const isCloudinaryConfigured = () => {
    return process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET;
};

/**
 * POST /api/upload
 * Upload multiple files (max 5)
 * Strategy: Cloudinary (if configured) > Supabase (if configured) > S3 (if configured) > Local
 */
router.post('/', authenticateToken, uploadLimiter, (req, res, next) => {
    // Handle both images (max 5) and video (max 1) fields
    upload.fields([
        { name: 'images', maxCount: 5 },
        { name: 'video', maxCount: 1 }
    ])(req, res, (err) => {
        if (err) {
            console.error('[Upload Route] Multer Error:', err);
            return res.status(400).json({ error: err.message });
        }
        next();
    });
}, async (req, res) => {
    const imageFiles = req.files && req.files['images'] ? req.files['images'] : [];
    const videoFiles = req.files && req.files['video'] ? req.files['video'] : [];
    const allUploadedFiles = [...imageFiles, ...videoFiles];

    const cleanupFiles = (files) => {
        for (const f of files) {
            if (f?.path && fs.existsSync(f.path)) {
                try { fs.unlinkSync(f.path); } catch {}
            }
        }
    };

    const isValidVideoMagicBytes = (filePath) => {
        try {
            const fd = fs.openSync(filePath, 'r');
            const buf = Buffer.alloc(16);
            const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
            fs.closeSync(fd);
            if (bytesRead < 8) return false;
            // MP4 / QuickTime MOV: ISO BMFF box "ftyp" at offset 4
            const isIsoBmff = buf.slice(4, 8).toString('ascii') === 'ftyp';
            // WebM / Matroska: EBML magic 0x1A 0x45 0xDF 0xA3
            const isWebm = buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
            return isIsoBmff || isWebm;
        } catch {
            return false;
        }
    };

    if (imageFiles.length === 0 && videoFiles.length === 0) {
        return res.status(400).json({ error: 'Aucun fichier fourni ou format invalide.' });
    }

    // Restreindre les uploads vidéo aux vendeurs et administrateurs (quel que soit le champ)
    const hasVideo = videoFiles.length > 0 || allUploadedFiles.some(f => f.mimetype?.startsWith('video/'));
    if (hasVideo && !['admin', 'gestionnaire', 'seller'].includes(req.user?.role)) {
        cleanupFiles(allUploadedFiles);
        return res.status(403).json({ error: 'Le téléversement de vidéos est réservé aux vendeurs et administrateurs.' });
    }

    const processedFiles = [];

    try {
        const useCloudinary = isCloudinaryConfigured();
        const backendUrl = process.env.BACKEND_URL || `http://localhost:${process.env.BACKEND_PORT || 3001}`;

        const uploadFileHelper = async (file, folder) => {
            // Valider les magic bytes des vidéos avant de les conserver/envoyer
            if (file.mimetype.startsWith('video/')) {
                if (!isValidVideoMagicBytes(file.path)) {
                    try { fs.unlinkSync(file.path); } catch {}
                    throw new Error('Fichier vidéo invalide ou format non reconnu');
                }
            }

            // Valider et compresser les images avec Sharp en WebP + générer une miniature 400px
            let localThumbPath = null;
            if (file.mimetype.startsWith('image/')) {
                try {
                    const meta = await sharp(file.path, { limitInputPixels: 25_000_000 }).metadata();
                    if (!['jpeg', 'png', 'webp', 'gif'].includes(meta.format || '')) {
                        throw new Error('Format image non autorisé');
                    }
                    const ext = path.extname(file.filename);
                    const nameWithoutExt = path.basename(file.filename, ext);
                    const webpFilename = `${nameWithoutExt}-opt.webp`;
                    const thumbFilename = `${nameWithoutExt}-thumb.webp`;
                    const webpPath = path.join(path.dirname(file.path), webpFilename);
                    const thumbPath = path.join(path.dirname(file.path), thumbFilename);

                    await sharp(file.path, { limitInputPixels: 25_000_000 })
                        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
                        .webp({ quality: 80 })
                        .toFile(webpPath);

                    // Miniature légère 400px pour les grilles mobiles (réseaux lents)
                    await sharp(webpPath)
                        .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
                        .webp({ quality: 75 })
                        .toFile(thumbPath);
                    localThumbPath = `/uploads/products/${thumbFilename}`;

                    if (fs.existsSync(webpPath) && webpPath !== file.path) {
                        try { fs.unlinkSync(file.path); } catch {}
                        file.filename = webpFilename;
                        file.path = webpPath;
                    }
                } catch (sharpErr) {
                    try { fs.unlinkSync(file.path); } catch {}
                    throw new Error('Fichier image invalide ou corrompu');
                }
            }

            processedFiles.push(file);

            let cloudinaryUrl = null;
            if (useCloudinary) {
                try {
                    cloudinaryUrl = await cloudinaryService.uploadFile(file.path, folder);
                    if (cloudinaryUrl) console.log(`✅ Hybrid: Uploaded file to Cloudinary: ${cloudinaryUrl}`);
                } catch (e) {
                    console.error('❌ Hybrid: Cloudinary failed:', e.message);
                }
            }
            const localPath = `/uploads/products/${file.filename}`;
            const localUrl = `${backendUrl}${localPath}`;
            console.log(`✅ Hybrid: Local fallback ready: ${localUrl}`);
            return {
                url: cloudinaryUrl || localPath,
                fallback: localPath,
                ...(localThumbPath ? { thumbnail: localThumbPath } : {})
            };
        };

        const imageResults = await Promise.all(
            imageFiles.map(file => uploadFileHelper(file, 'products'))
        );

        let videoResult = null;
        if (videoFiles.length > 0) {
            videoResult = await uploadFileHelper(videoFiles[0], 'products');
        }

        res.json({
            message: 'Fichiers téléversés avec succès (Stratégie Hybride Cloudinary + Local)',
            urls: imageResults.map(r => r.url),
            hybrid: imageResults,
            video: videoResult
        });
    } catch (error) {
        cleanupFiles(allUploadedFiles);
        cleanupFiles(processedFiles);
        console.error('[Upload Route] Hybrid Local Error:', error.message);
        const status = error.message?.includes('invalide') ? 400 : 500;
        res.status(status).json({ error: error.message || 'Erreur lors du traitement hybride local des fichiers.' });
    }
});

export default router;
