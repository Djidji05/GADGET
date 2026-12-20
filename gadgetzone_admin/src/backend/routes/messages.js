import express from 'express';
import { Conversation, Message, User, Store } from '../models/index.js';
import { authenticateToken } from '../middleware/auth.js';
import { Op } from 'sequelize';
import { sendToUser } from '../utils/sseManager.js';
import webPushService from '../services/webPushService.js';

const router = express.Router();

/**
 * GET /api/messages/conversations
 * Get all conversations for the current user
 */
router.get('/conversations', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id;

        const conversations = await Conversation.findAll({
            where: {
                [Op.or]: [
                    { participant1Id: userId },
                    { participant2Id: userId }
                ]
            },
            include: [
                {
                    model: User,
                    as: 'participant1',
                    attributes: ['id', 'name', 'email', 'role'],
                    include: [{ model: Store, as: 'store', attributes: ['name', 'logoUrl'] }]
                },
                {
                    model: User,
                    as: 'participant2',
                    attributes: ['id', 'name', 'email', 'role'],
                    include: [{ model: Store, as: 'store', attributes: ['name', 'logoUrl'] }]
                }
            ],
            order: [['lastMessageAt', 'DESC']]
        });

        // Format for frontend (guard against deleted participant)
        const formattedConversations = conversations
            .map(conv => {
                const otherParticipant = conv.participant1Id === userId ? conv.participant2 : conv.participant1;
                if (!otherParticipant) return null;
                return {
                    id: conv.id,
                    otherParticipant: {
                        id: otherParticipant.id,
                        name: otherParticipant.store?.name || otherParticipant.name,
                        role: otherParticipant.role,
                        logoUrl: otherParticipant.store?.logoUrl
                    },
                    lastMessage: conv.lastMessage,
                    lastMessageAt: conv.lastMessageAt
                };
            })
            .filter(Boolean);

        res.json(formattedConversations);
    } catch (error) {
        console.error('Get conversations error:', error);
        res.status(500).json({ error: 'Server error', ...(process.env.NODE_ENV !== 'production' && { message: error.message }) });
    }
});

/**
 * GET /api/messages/conversations/:id/messages
 * Get message history for a conversation
 */
router.get('/conversations/:id/messages', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;

        // Verify participant
        const conversation = await Conversation.findByPk(id);
        if (!conversation || (conversation.participant1Id !== userId && conversation.participant2Id !== userId)) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const { limit = 50, offset = 0 } = req.query;
        
        const messages = await Message.findAll({
            where: { conversationId: id },
            order: [['createdAt', 'DESC']], // Charger les plus récents en premier
            limit: parseInt(limit),
            offset: parseInt(offset)
        });

        // Remettre dans l'ordre chronologique pour le frontend
        messages.reverse();

        // Mark as read
        await Message.update(
            { isRead: true },
            {
                where: {
                    conversationId: id,
                    senderId: { [Op.ne]: userId },
                    isRead: false
                }
            }
        );

        res.json(messages);
    } catch (error) {
        console.error('Get messages error:', error);
        res.status(500).json({ error: 'Server error', ...(process.env.NODE_ENV !== 'production' && { message: error.message }) });
    }
});

/**
 * POST /api/messages/send
 * Send a message (creates conversation if not exists)
 * ✨ Envoie en temps réel via SSE + Push Notification
 */
router.post('/send', authenticateToken, async (req, res) => {
    try {
        const { receiverId, content } = req.body;
        const senderId = req.user.id;

        const parsedReceiverId = parseInt(receiverId, 10);
        if (!Number.isFinite(parsedReceiverId) || typeof content !== 'string' || !content.trim()) {
            return res.status(400).json({ error: 'Receiver and content are required' });
        }
        if (parsedReceiverId === senderId) {
            return res.status(400).json({ error: 'Cannot send message to yourself' });
        }
        const trimmedContent = content.trim();
        if (trimmedContent.length > 5000) {
            return res.status(400).json({ error: 'Message trop long (max 5000 caractères)' });
        }

        const receiver = await User.findByPk(parsedReceiverId, { attributes: ['id', 'status'] });
        if (!receiver) {
            return res.status(404).json({ error: 'Destinataire introuvable' });
        }

        // Find or create conversation
        let conversation = await Conversation.findOne({
            where: {
                [Op.or]: [
                    { [Op.and]: [{ participant1Id: senderId }, { participant2Id: parsedReceiverId }] },
                    { [Op.and]: [{ participant1Id: parsedReceiverId }, { participant2Id: senderId }] }
                ]
            }
        });

        if (!conversation) {
            conversation = await Conversation.create({
                participant1Id: senderId,
                participant2Id: parsedReceiverId,
                lastMessage: trimmedContent.slice(0, 500),
                lastMessageAt: new Date()
            });
        } else {
            conversation.lastMessage = trimmedContent.slice(0, 500);
            conversation.lastMessageAt = new Date();
            await conversation.save();
        }

        const message = await Message.create({
            conversationId: conversation.id,
            senderId,
            content: trimmedContent
        });

        // 📡 Envoyer en temps réel via SSE au destinataire
        sendToUser(parsedReceiverId, 'new_message', {
            id: message.id,
            conversationId: conversation.id,
            senderId,
            content: trimmedContent,
            createdAt: message.createdAt
        });

        // 📱 Push notification au destinataire (en arrière-plan, non bloquant)
        const sender = await User.findByPk(senderId, {
            attributes: ['name'],
            include: [{ model: Store, as: 'store', attributes: ['name'] }]
        });
        const senderName = sender?.store?.name || sender?.name || 'Quelqu\'un';
        webPushService.notifyNewMessage(parsedReceiverId, senderName).catch(() => {});

        res.status(201).json(message);
    } catch (error) {
        console.error('Send message error:', error);
        res.status(500).json({ error: 'Server error', ...(process.env.NODE_ENV !== 'production' && { message: error.message }) });
    }
});

export default router;
