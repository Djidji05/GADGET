import express from 'express';
import BlogPost from '../models/BlogPost.js';
import { authenticateToken, requireAdmin, optionalAuth } from '../middleware/auth.js';

const router = express.Router();

// Get all blog posts with stats
router.get('/', optionalAuth, async (req, res) => {
    try {
        const isAdmin = req.user && ['admin', 'gestionnaire'].includes(req.user.role);
        const posts = await BlogPost.findAll({
            where: isAdmin ? {} : { status: 'published' },
            order: [['createdAt', 'DESC']]
        });

        const stats = {
            publishedPosts: posts.filter(p => p.status === 'published').length,
            drafts: posts.filter(p => p.status === 'draft').length,
            totalViews: posts.reduce((sum, p) => sum + p.views, 0),
            totalPosts: posts.length
        };

        res.json({ posts, stats });
    } catch (error) {
        console.error('Get blog posts error:', error);
        res.status(500).json({ message: 'Erreur lors de la récupération des articles' });
    }
});

// Get single post
router.get('/:id', optionalAuth, async (req, res) => {
    try {
        const isAdmin = req.user && ['admin', 'gestionnaire'].includes(req.user.role);
        const post = await BlogPost.findByPk(req.params.id);

        if (!post || (!isAdmin && post.status !== 'published')) {
            return res.status(404).json({ message: 'Article non trouvé' });
        }

        res.json(post);
    } catch (error) {
        console.error('Get blog post error:', error);
        res.status(500).json({ message: 'Erreur lors de la récupération de l\'article' });
    }
});

// Increment view count
router.post('/:id/view', async (req, res) => {
    try {
        const post = await BlogPost.findByPk(req.params.id);
        if (!post) {
            return res.status(404).json({ message: 'Article non trouvé' });
        }

        await post.increment('views');
        res.json({ views: post.views + 1 });
    } catch (error) {
        console.error('Increment views error:', error);
        res.status(500).json({ message: 'Erreur lors de l\'incrémentation des vues' });
    }
});

const ALLOWED_BLOG_FIELDS = ['title', 'slug', 'excerpt', 'content', 'author', 'featuredImage', 'status', 'publishedAt'];
const pickBlogFields = (body) => {
    const out = {};
    for (const f of ALLOWED_BLOG_FIELDS) {
        if (body && body[f] !== undefined) out[f] = body[f];
    }
    return out;
};

// Create post (admin only)
router.post('/', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const post = await BlogPost.create(pickBlogFields(req.body));
        res.status(201).json(post);
    } catch (error) {
        console.error('Create blog post error:', error);
        res.status(500).json({
            message: 'Erreur lors de la création de l\'article',
            error: process.env.NODE_ENV === 'production' ? undefined : error.message,
            details: process.env.NODE_ENV === 'production' ? undefined : (error.errors ? error.errors.map(e => e.message) : undefined)
        });
    }
});

// Update post (admin only)
router.put('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const post = await BlogPost.findByPk(req.params.id);

        if (!post) {
            return res.status(404).json({ message: 'Article non trouvé' });
        }

        await post.update(pickBlogFields(req.body));
        res.json(post);
    } catch (error) {
        console.error('Update blog post error:', error);
        res.status(500).json({
            message: 'Erreur lors de la mise à jour de l\'article',
            error: process.env.NODE_ENV === 'production' ? undefined : error.message,
            details: process.env.NODE_ENV === 'production' ? undefined : (error.errors ? error.errors.map(e => e.message) : undefined)
        });
    }
});

// Delete post (admin only)
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const post = await BlogPost.findByPk(req.params.id);

        if (!post) {
            return res.status(404).json({ message: 'Article non trouvé' });
        }

        await post.destroy();
        res.json({ message: 'Article supprimé avec succès' });
    } catch (error) {
        console.error('Delete blog post error:', error);
        res.status(500).json({ message: 'Erreur lors de la suppression de l\'article' });
    }
});

export default router;
