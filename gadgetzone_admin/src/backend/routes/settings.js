import express from 'express';
import Setting from '../models/Setting.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// Default settings per category
const DEFAULTS = {
    general: {
        site_name: 'Panyem Admin',
        site_logo: '',
        contact_email: 'info@panyem.com',
        site_description: 'La meilleure marketplace de gadgets en Haïti',
        site_url: 'https://panyem.com',
        currency: 'HTG',
        timezone: 'America/Port-au-Prince',
        language: 'fr',
        maintenance_mode: 'false',
        whatsapp_vip_link: 'https://chat.whatsapp.com/votre_code_ici',
        usd_exchange_rate: '135.00'
    },
    security: {
        two_factor_enabled: 'false',
        session_timeout: '60',
        min_password_length: '8',
        require_uppercase: 'true',
        require_numbers: 'true',
        require_special_chars: 'false',
        max_login_attempts: '5'
    },
    email: {
        smtp_host: '',
        smtp_port: '587',
        smtp_user: '',
        smtp_password: '',
        smtp_secure: 'false',
        from_name: 'Panyem',
        from_email: 'noreply@panyem.com',
        welcome_email_enabled: 'true',
        order_confirmation_enabled: 'true',
        shipping_notification_enabled: 'true'
    },
    payment: {
        moncash_client_id: '',
        moncash_client_secret: '',
        moncash_sandbox: 'true',
        natcash_enabled: 'false',
        bank_transfer_enabled: 'false',
        cod_enabled: 'true',
        stripe_enabled: 'false',
        stripe_publishable_key: '',
        stripe_secret_key: '',
        stripe_webhook_secret: ''
    }
};

/**
 * GET /api/settings/general (public - for website logo/name)
 */
router.get('/general', async (req, res) => {
    try {
        const rows = await Setting.findAll({ where: { category: 'general' } });
        const result = { ...DEFAULTS.general };
        rows.forEach(row => { result[row.key] = row.value; });
        res.json(result);
    } catch (error) {
        console.error('[Settings] Error fetching general settings:', error);
        res.status(500).json({ error: 'Erreur serveur' });
    }
});

const SECRET_KEYS = new Set([
    'smtp_password',
    'moncash_client_secret',
    'stripe_secret_key',
    'stripe_webhook_secret'
]);

const SENSITIVE_CATEGORIES = new Set(['payment', 'email', 'security']);
const MASKED_VALUE = '********';

/**
 * GET /api/settings/:category
 * Récupère tous les paramètres d'une catégorie (admin only)
 */
router.get('/:category', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { category } = req.params;

        if (!DEFAULTS[category]) {
            return res.status(400).json({ error: `Catégorie invalide: ${category}` });
        }

        if (SENSITIVE_CATEGORIES.has(category) && req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Accès réservé au super administrateur.' });
        }

        const rows = await Setting.findAll({ where: { category } });

        // Merge defaults with saved values, masking secret keys
        const result = { ...DEFAULTS[category] };
        for (const row of rows) {
            if (SECRET_KEYS.has(row.key)) {
                result[row.key] = row.value ? MASKED_VALUE : '';
            } else {
                result[row.key] = row.value;
            }
        }

        res.json(result);
    } catch (error) {
        console.error('Erreur récupération paramètres:', error);
        res.status(500).json({ error: 'Erreur lors de la récupération des paramètres' });
    }
});

/**
 * PUT /api/settings/:category
 * Sauvegarde les paramètres d'une catégorie (upsert)
 */
router.put('/:category', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { category } = req.params;
        const data = req.body;

        if (!DEFAULTS[category]) {
            return res.status(400).json({ error: `Catégorie invalide: ${category}` });
        }

        if (SENSITIVE_CATEGORIES.has(category) && req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Accès réservé au super administrateur.' });
        }

        const allowedKeys = new Set(Object.keys(DEFAULTS[category]));

        // Upsert each valid key (skip masked placeholder so existing secrets are preserved)
        const upserts = Object.entries(data)
            .filter(([key, value]) => allowedKeys.has(key) && !(SECRET_KEYS.has(key) && value === MASKED_VALUE))
            .map(([key, value]) =>
                Setting.upsert({
                    category,
                    key,
                    value: String(value ?? ''),
                    updated_at: new Date()
                })
            );

        await Promise.all(upserts);

        res.json({ message: 'Paramètres enregistrés avec succès' });
    } catch (error) {
        console.error('Erreur sauvegarde paramètres:', error);
        res.status(500).json({ error: 'Erreur lors de la sauvegarde des paramètres' });
    }
});

export default router;
