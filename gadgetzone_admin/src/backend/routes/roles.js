import express from 'express';
import { fn, col } from 'sequelize';
import Role from '../models/Role.js';
import { User } from '../models/index.js';
import { authenticateToken, hasPermission, clearUserCache } from '../middleware/auth.js';

const router = express.Router();

// All roles routes require authentication and manage_roles permission
router.use(authenticateToken);
router.use(hasPermission('manage_roles'));

// Get all roles with user counts
router.get('/', async (req, res) => {
    try {
        const roles = await Role.findAll({
            order: [['name', 'ASC']]
        });

        // Single GROUP BY query instead of N+1 User.count queries
        const countRows = await User.findAll({
            attributes: [
                [fn('LOWER', col('role')), 'roleName'],
                [fn('COUNT', col('id')), 'cnt']
            ],
            group: [fn('LOWER', col('role'))],
            raw: true
        });
        const countByRole = new Map(countRows.map((r) => [String(r.roleName || '').toLowerCase(), Number(r.cnt || 0)]));

        const rolesWithCounts = roles.map((role) => ({
            id: role.id,
            name: role.name,
            description: role.description,
            permissions: role.permissions,
            isSystem: role.isSystem,
            usersCount: countByRole.get(role.name.toLowerCase()) || 0,
            createdAt: role.createdAt,
            updatedAt: role.updatedAt
        }));

        res.json({ roles: rolesWithCounts });
    } catch (error) {
        console.error('Get roles error:', error);
        res.status(500).json({ message: 'Erreur lors de la récupération des rôles' });
    }
});

// Get single role
router.get('/:id', async (req, res) => {
    try {
        const role = await Role.findByPk(req.params.id);

        if (!role) {
            return res.status(404).json({ message: 'Rôle non trouvé' });
        }

        res.json(role);
    } catch (error) {
        console.error('Get role error:', error);
        res.status(500).json({ message: 'Erreur lors de la récupération du rôle' });
    }
});

// Create role
router.post('/', async (req, res) => {
    try {
        const { name, description, permissions } = req.body;
        if (!name || typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ message: 'Le nom du rôle est requis' });
        }
        const role = await Role.create({
            name: name.trim(),
            description: description || '',
            permissions: Array.isArray(permissions) ? permissions : [],
            isSystem: false
        });
        res.status(201).json(role);
    } catch (error) {
        console.error('Create role error:', error);
        res.status(500).json({ message: 'Erreur lors de la création du rôle' });
    }
});

// Update role
router.put('/:id', async (req, res) => {
    try {
        const role = await Role.findByPk(req.params.id);

        if (!role) {
            return res.status(404).json({ message: 'Rôle non trouvé' });
        }

        // Prevent any modification of system roles (except Super Admin updating permissions only)
        if (role.isSystem) {
            return res.status(403).json({ message: 'Les rôles système ne peuvent pas être modifiés' });
        }

        const updates = {};
        if (req.body.name !== undefined && typeof req.body.name === 'string' && req.body.name.trim()) {
            updates.name = req.body.name.trim();
        }
        if (req.body.description !== undefined) updates.description = req.body.description;
        if (Array.isArray(req.body.permissions)) updates.permissions = req.body.permissions;

        await role.update(updates);
        clearUserCache();
        res.json(role);
    } catch (error) {
        console.error('Update role error:', error);
        res.status(500).json({ message: 'Erreur lors de la mise à jour du rôle' });
    }
});

// Delete role
router.delete('/:id', async (req, res) => {
    try {
        const role = await Role.findByPk(req.params.id);

        if (!role) {
            return res.status(404).json({ message: 'Rôle non trouvé' });
        }

        // Prevent deletion of system roles
        if (role.isSystem) {
            return res.status(403).json({ message: 'Les rôles système ne peuvent pas être supprimés' });
        }

        // Check if role is in use
        const userCount = await User.count({
            where: { role: role.name.toLowerCase() }
        });

        if (userCount > 0) {
            return res.status(400).json({
                message: `Ce rôle est utilisé par ${userCount} utilisateur(s) et ne peut pas être supprimé`
            });
        }

        await role.destroy();
        clearUserCache();
        res.json({ message: 'Rôle supprimé avec succès' });
    } catch (error) {
        console.error('Delete role error:', error);
        res.status(500).json({ message: 'Erreur lors de la suppression du rôle' });
    }
});

export default router;
