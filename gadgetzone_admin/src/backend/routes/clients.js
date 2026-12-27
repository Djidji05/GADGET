import express from 'express';
import { Op } from 'sequelize';
import { sequelize, User, Order } from '../models/index.js';
import bcrypt from 'bcrypt';
import { authenticateToken, requireAdmin, invalidateUserCache, revokeUserTokens } from '../middleware/auth.js';

const router = express.Router();
const SAFE_USER_EXCLUDE = ['password', 'resetPasswordToken', 'resetPasswordExpires', 'two_factor_code', 'two_factor_expires'];

// Restreindre toutes les routes de gestion des clients aux administrateurs
router.use(authenticateToken, requireAdmin);

/**
 * GET /api/clients
 * Récupère tous les clients
 */
router.get('/', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 1000);
    const search = req.query.search;
    const offset = (page - 1) * limit;

    const whereClause = {
      role: { [Op.in]: ['customer', 'user', 'seller'] } // Clients et vendeurs
    };

    // Filtrer par recherche (insensible à la casse sous PostgreSQL)
    if (search) {
      whereClause[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { email: { [Op.iLike]: `%${search}%` } }
      ];
    }

    const users = await User.findAndCountAll({
      where: whereClause,
      attributes: {
        exclude: SAFE_USER_EXCLUDE,
        include: [
          [sequelize.literal('(SELECT COUNT(*) FROM orders WHERE orders.user_id = "User".id)'), 'orders_count']
        ]
      },
      limit,
      offset,
      order: [['created_at', 'DESC']]
    });

    const clients = users.rows.map(user => {
      const json = user.toJSON();
      return {
        ...json,
        orders_count: parseInt(json.orders_count || 0, 10)
      };
    });

    res.json({
      clients,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: users.count,
        totalPages: Math.ceil(users.count / limit)
      }
    });
  } catch (error) {
    console.error('Erreur clients:', error);
    res.status(500).json({ error: 'Erreur lors de la récupération des clients' });
  }
});

/**
 * GET /api/clients/:id
 * Récupère un client spécifique
 */
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const user = await User.findOne({
      where: {
        id,
        role: { [Op.in]: ['customer', 'user', 'seller'] }
      },
      include: [
        {
          model: Order,
          as: 'orders',
          attributes: ['id', 'total_amount', 'status', 'created_at']
        }
      ],
      attributes: { exclude: SAFE_USER_EXCLUDE }
    });

    if (!user) {
      return res.status(404).json({ error: 'Utilisateur non trouvé' });
    }

    res.json({
      ...user.toJSON(),
      orders_count: user.orders ? user.orders.length : 0
    });
  } catch (error) {
    console.error('Erreur client:', error);
    res.status(500).json({ error: 'Erreur lors de la récupération du client' });
  }
});

/**
 * POST /api/clients
 * Crée un nouveau client
 */
router.post('/', async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Le nom, email et mot de passe sont obligatoires' });
    }

    // Vérifier si l'email existe déjà
    const existingUser = await User.findOne({ where: { email } });
    if (existingUser) {
      return res.status(400).json({ error: 'Cet email est déjà utilisé' });
    }

    // Hasher le mot de passe
    const hashedPassword = await bcrypt.hash(password, 12);

    const newUser = await User.create({
      name,
      email,
      password: hashedPassword,
      role: 'customer',
      phone
    });

    // Retourner l'utilisateur sans les champs sensibles
    const userResponse = await User.findByPk(newUser.id, {
      attributes: { exclude: SAFE_USER_EXCLUDE }
    });

    res.status(201).json(userResponse);
  } catch (error) {
    console.error('Erreur création client:', error);
    res.status(500).json({ error: 'Erreur lors de la création du client' });
  }
});

/**
 * PUT /api/clients/:id
 * Met à jour un client
 */
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, password, phone } = req.body;

    const user = await User.findByPk(id);

    if (!user || !['customer', 'user', 'seller'].includes(user.role)) {
      return res.status(404).json({ error: 'Client non trouvé' });
    }

    // Si email modifié, vérifier qu'il n'existe pas déjà
    if (email && email !== user.email) {
      const existingUser = await User.findOne({ where: { email } });
      if (existingUser) {
        return res.status(400).json({ error: 'Cet email est déjà utilisé' });
      }
    }

    const updateData = {
      name: name || user.name,
      email: email || user.email,
      phone: phone !== undefined ? phone : user.phone
    };

    // Si mot de passe fourni, le hasher
    if (password) {
      updateData.password = await bcrypt.hash(password, 12);
    }

    await user.update(updateData);
    if (password) {
      revokeUserTokens(user.id);
    } else {
      invalidateUserCache(user.id);
    }

    // Retourner l'utilisateur mis à jour sans les champs sensibles
    const updatedUser = await User.findByPk(id, {
      attributes: { exclude: SAFE_USER_EXCLUDE }
    });

    res.json(updatedUser);
  } catch (error) {
    console.error('Erreur mise à jour client:', error);
    res.status(500).json({ error: 'Erreur lors de la mise à jour du client' });
  }
});

/**
 * DELETE /api/clients/:id
 * Supprime un client
 */
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const user = await User.findByPk(id);

    if (!user || !['customer', 'user', 'seller'].includes(user.role)) {
      return res.status(404).json({ error: 'Client non trouvé' });
    }

    await user.destroy();
    invalidateUserCache(user.id);

    res.json({ message: 'Client supprimé avec succès' });
  } catch (error) {
    console.error('Erreur suppression client:', error);
    res.status(500).json({ error: 'Erreur lors de la suppression du client' });
  }
});

export default router;
