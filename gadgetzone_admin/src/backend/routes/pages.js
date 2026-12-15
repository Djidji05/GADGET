import express from 'express';
import Page from '../models/Page.js';
import { authenticateToken, requireAdmin, optionalAuth } from '../middleware/auth.js';

const router = express.Router();

// Get all pages (public sees published only; admin/gestionnaire sees all)
router.get('/', optionalAuth, async (req, res) => {
    try {
        const isAdmin = req.user && ['admin', 'gestionnaire'].includes(req.user.role);
        const pages = await Page.findAll({
            where: isAdmin ? {} : { isPublished: true },
            order: [['createdAt', 'DESC']]
        });

        res.json({ pages });
    } catch (error) {
        console.error('Get pages error:', error);
        res.status(500).json({ message: 'Erreur lors de la récupération des pages' });
    }
});

// Get single page by slug
router.get('/:slug', optionalAuth, async (req, res) => {
    try {
        const isAdmin = req.user && ['admin', 'gestionnaire'].includes(req.user.role);
        const where = { slug: req.params.slug };
        if (!isAdmin) where.isPublished = true;

        const page = await Page.findOne({ where });

        if (!page) {
            return res.status(404).json({ message: 'Page non trouvée' });
        }

        res.json(page);
    } catch (error) {
        console.error('Get page error:', error);
        res.status(500).json({ message: 'Erreur lors de la récupération de la page' });
    }
});

// Create page
router.post('/', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { title, slug, content, isPublished, metaTitle, metaDescription } = req.body;
        const page = await Page.create({ title, slug, content, isPublished, metaTitle, metaDescription });
        res.status(201).json(page);
    } catch (error) {
        console.error('Create page error:', error);
        res.status(500).json({ message: 'Erreur lors de la création de la page' });
    }
});

// Update page
router.put('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const page = await Page.findOne({ where: { slug: req.params.id } });

        if (!page) {
            return res.status(404).json({ message: 'Page non trouvée' });
        }

        const updates = {};
        ['title', 'slug', 'content', 'isPublished', 'metaTitle', 'metaDescription'].forEach((f) => {
            if (req.body[f] !== undefined) updates[f] = req.body[f];
        });
        await page.update(updates);
        res.json(page);
    } catch (error) {
        console.error('Update page error:', error);
        res.status(500).json({ message: 'Erreur lors de la mise à jour de la page' });
    }
});

// Delete page
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const page = await Page.findOne({ where: { slug: req.params.id } });

        if (!page) {
            return res.status(404).json({ message: 'Page non trouvée' });
        }

        await page.destroy();
        res.json({ message: 'Page supprimée avec succès' });
    } catch (error) {
        console.error('Delete page error:', error);
        res.status(500).json({ message: 'Erreur lors de la suppression de la page' });
    }
});

export default router;
