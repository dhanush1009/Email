import { notificationService } from '../services/notificationService.js';
import User from '../models/User.js';

// Resolve fallback user for unauthenticated requests during development/demo
const resolveUserId = async (req) => {
  if (req.user?._id) return req.user._id;
  const user = await User.findOne().sort({ createdAt: 1 });
  return user?._id || 'anonymous';
};

export const getNotifications = async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    const limit = parseInt(req.query.limit, 10) || 30;
    const [notifications, unreadCount] = await Promise.all([
      notificationService.getNotifications(userId, limit),
      notificationService.getUnreadCount(userId)
    ]);

    return res.json({
      notifications,
      unreadCount
    });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const getUnreadCount = async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    const unreadCount = await notificationService.getUnreadCount(userId);
    return res.json({ unreadCount });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const streamNotifications = async (req, res) => {
  const userId = await resolveUserId(req);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  notificationService.addSseClient(userId, res);
};

export const markAsRead = async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    const { id } = req.params;
    const updated = await notificationService.markAsRead(id, userId);
    return res.json({ success: true, notification: updated });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const markAllAsRead = async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    await notificationService.markAllAsRead(userId);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const deleteNotification = async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    const { id } = req.params;
    await notificationService.deleteNotification(id, userId);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const testBlockedNotification = async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    const {
      recipientEmail = 'sample-blocked-user@spamdomain.com',
      campaignName = 'Cold Outreach Pitch',
      reason = '550 5.7.1 Service unavailable; Client host blocked using Spamhaus ZEN'
    } = req.body || {};

    const notification = await notificationService.notifyEmailBlocked({
      userId,
      campaignName,
      recipientEmail,
      reason,
      details: 'Test simulation of instant blocked email notification'
    });

    return res.json({
      success: true,
      message: 'Sudden blocked notification dispatched successfully.',
      notification
    });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
