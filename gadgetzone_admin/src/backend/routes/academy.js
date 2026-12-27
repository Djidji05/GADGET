import express from 'express';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import AcademyCourse from '../models/AcademyCourse.js';

const ALLOWED_COURSE_FIELDS = ['title', 'description', 'type', 'category', 'url', 'content', 'thumbnail', 'duration', 'readTime', 'status'];
const pickAllowed = (body, fields) => {
    const out = {};
    for (const f of fields) {
        if (body && body[f] !== undefined) out[f] = body[f];
    }
    return out;
};
const safeDetails = (err) => (process.env.NODE_ENV === 'production' ? undefined : err.message);

const router = express.Router();

// GET /api/academy - List all academy courses (Public for vendors)
router.get('/', authenticateToken, async (req, res) => {
    try {
        const { category, type } = req.query;
        let whereClause = { status: 'published' };

        if (category && category !== 'Toutes') {
            whereClause.category = category;
        }
        if (type) {
            whereClause.type = type;
        }

        const courses = await AcademyCourse.findAll({
            where: whereClause,
            order: [['created_at', 'DESC']]
        });

        res.json(courses);
    } catch (error) {
        console.error('Erreur listing academy:', error);
        res.status(500).json({ error: 'Erreur serveur', details: safeDetails(error) });
    }
});

// GET /api/academy/all - List all for Admin (includes draft)
router.get('/all', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const courses = await AcademyCourse.findAll({
            order: [['created_at', 'DESC']]
        });
        res.json(courses);
    } catch (error) {
        console.error('Erreur listing admin academy:', error);
        res.status(500).json({ error: 'Erreur serveur', details: safeDetails(error) });
    }
});

// POST /api/academy - Admin create course
router.post('/', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const newCourse = await AcademyCourse.create(pickAllowed(req.body, ALLOWED_COURSE_FIELDS));
        res.status(201).json(newCourse);
    } catch (error) {
        console.error('Erreur création cours:', error);
        res.status(500).json({ error: 'Erreur création', details: safeDetails(error) });
    }
});

// PUT /api/academy/:id - Admin update course
router.put('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const course = await AcademyCourse.findByPk(req.params.id);
        if (!course) {
            return res.status(404).json({ error: 'Cours non trouvé' });
        }
        await course.update(pickAllowed(req.body, ALLOWED_COURSE_FIELDS));
        res.json(course);
    } catch (error) {
        console.error('Erreur modif cours:', error);
        res.status(500).json({ error: 'Erreur modification', details: safeDetails(error) });
    }
});

// DELETE /api/academy/:id - Admin delete course
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const course = await AcademyCourse.findByPk(req.params.id);
        if (!course) {
            return res.status(404).json({ error: 'Cours non trouvé' });
        }
        await course.destroy();
        res.json({ message: 'Cours supprimé' });
    } catch (error) {
        console.error('Erreur suppr cours:', error);
        res.status(500).json({ error: 'Erreur suppression', details: safeDetails(error) });
    }
});

export default router;
