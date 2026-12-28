import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure upload directory exists
const uploadDir = path.join(__dirname, '../../../public/uploads/products');
console.log('[Upload Middleware] Upload directory:', uploadDir);

try {
    if (!fs.existsSync(uploadDir)) {
        console.log('[Upload Middleware] Creating directory...');
        fs.mkdirSync(uploadDir, { recursive: true });
        console.log('[Upload Middleware] Directory created.');
    }
} catch (err) {
    console.error('[Upload Middleware] Error creating directory:', err);
}

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov']);
const VIDEO_MIME_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

const ALLOWED_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS]);

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '';
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + safeExt);
    }
});

const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (file.fieldname === 'video') {
        if (VIDEO_MIME_TYPES.has(file.mimetype) && VIDEO_EXTENSIONS.has(ext)) {
            return cb(null, true);
        }
        return cb(new Error('Format vidéo non autorisé (MP4, WebM, MOV uniquement).'), false);
    }
    if (IMAGE_MIME_TYPES.has(file.mimetype) && IMAGE_EXTENSIONS.has(ext)) {
        return cb(null, true);
    }
    cb(new Error('Format d\'image non autorisé. Seuls JPG, PNG, WebP et GIF sont acceptés.'), false);
};

const upload = multer({
    storage: storage,
    fileFilter: fileFilter,
    limits: {
        fileSize: 50 * 1024 * 1024 // 50MB limit
    }
});

export default upload;
