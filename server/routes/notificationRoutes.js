import express from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { authenticateJWT } from '../middleware/auth.js';
import { getJwtSecret, generateSecureToken } from '../utils/crypto.js';
import {
  getNotifications,
  getUnreadCount,
  issueSseTicket,
  streamNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  testBlockedNotification
} from '../controllers/notificationController.js';

const router = express.Router();

// In-memory short-lived single-use SSE ticket store (ticket -> { userId, expiresAt })
export const sseTicketStore = new Map();

export const createSseTicket = (userId) => {
  // Prune expired tickets periodically
  const now = Date.now();
  for (const [k, v] of sseTicketStore.entries()) {
    if (v.expiresAt <= now) sseTicketStore.delete(k);
  }
  const ticket = generateSecureToken(24);
  sseTicketStore.set(ticket, { userId: String(userId), expiresAt: now + 60 * 1000 });
  return ticket;
};

// Strict SSE authentication via single-use ticket or Bearer header (NO anonymous fallback)
const authenticateSse = async (req, res, next) => {
  try {
    const ticket = req.query.ticket;
    if (typeof ticket === 'string' && ticket.trim()) {
      const record = sseTicketStore.get(ticket.trim());
      if (record && record.expiresAt > Date.now()) {
        sseTicketStore.delete(ticket.trim());
        const user = await User.findById(record.userId);
        if (user) {
          req.user = user;
          return next();
        }
      }
      return res.status(401).json({ message: 'Invalid or expired SSE ticket.' });
    }

    let token = null;
    if (req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    } else if (typeof req.query.token === 'string' && req.query.token.trim()) {
      token = req.query.token.trim();
    }

    if (!token) {
      return res.status(401).json({ message: 'Authentication required for notification stream.' });
    }

    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ message: 'Authenticated user not found.' });
    }

    req.user = user;
    return next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired notification stream credentials.' });
  }
};

router.post('/sse-ticket', authenticateJWT, issueSseTicket);
router.get('/stream', authenticateSse, streamNotifications);

router.use(authenticateJWT);

router.get('/', getNotifications);
router.get('/unread-count', getUnreadCount);
router.put('/:id/read', markAsRead);
router.patch('/:id/read', markAsRead);
router.put('/read-all', markAllAsRead);
router.patch('/mark-all-read', markAllAsRead);
router.delete('/:id', deleteNotification);
router.post('/test-blocked', testBlockedNotification);

export default router;
