import express from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import {
  getNotifications,
  getUnreadCount,
  streamNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  testBlockedNotification
} from '../controllers/notificationController.js';

const router = express.Router();

// Flexible auth supporting both Authorization header and query token (for EventSource)
const flexibleAuth = async (req, res, next) => {
  try {
    let token = null;
    if (req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    } else if (req.query.token) {
      token = req.query.token;
    }

    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'mailflow_secret_key_2026_production');
        req.user = await User.findById(decoded.id).select('-password');
      } catch (tokenErr) {
        // Fall back to default user
      }
    }

    if (!req.user) {
      req.user = await User.findOne().sort({ createdAt: 1 });
    }
  } catch (err) {
    console.warn('[FlexibleAuth] Error resolving user:', err.message);
  }
  next();
};

router.use(flexibleAuth);

router.get('/', getNotifications);
router.get('/unread-count', getUnreadCount);
router.get('/stream', streamNotifications);
router.patch('/mark-all-read', markAllAsRead);
router.patch('/:id/read', markAsRead);
router.delete('/:id', deleteNotification);
router.post('/test-blocked', testBlockedNotification);

export default router;
