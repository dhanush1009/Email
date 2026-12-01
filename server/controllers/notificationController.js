import { notificationService } from '../services/notificationService.js';
import { createSseTicket } from '../routes/notificationRoutes.js';
import { clampPagination, isValidObjectId } from '../utils/validators.js';
import { safeErrorMessage } from '../utils/crypto.js';

export const issueSseTicket = async (req, res) => {
  try {
    const ticket = createSseTicket(req.user._id);
    return res.json({ ticket, expiresInSeconds: 60 });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to create notification stream ticket.') });
  }
};

export const getNotifications = async (req, res) => {
  try {
    const userId = req.user._id;
    const { page, limit, skip } = clampPagination(req.query.page || 1, req.query.limit || 30, 100);
    const [notifications, unreadCount, total] = await Promise.all([
      notificationService.getNotifications(userId, limit, skip),
      notificationService.getUnreadCount(userId),
      notificationService.getTotalCount(userId)
    ]);

    return res.json({
      notifications,
      unreadCount,
      total,
      page,
      limit
    });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch notifications.') });
  }
};

export const getUnreadCount = async (req, res) => {
  try {
    const unreadCount = await notificationService.getUnreadCount(req.user._id);
    return res.json({ unreadCount });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch unread count.') });
  }
};

export const streamNotifications = async (req, res) => {
  const userId = req.user._id;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  notificationService.addSseClient(userId, res);
};

export const markAsRead = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid notification ID.' });
    }
    const updated = await notificationService.markAsRead(id, req.user._id);
    if (!updated) {
      return res.status(404).json({ message: 'Notification not found.' });
    }
    return res.json({ success: true, notification: updated });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to update notification.') });
  }
};

export const markAllAsRead = async (req, res) => {
  try {
    await notificationService.markAllAsRead(req.user._id);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to mark notifications as read.') });
  }
};

export const deleteNotification = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid notification ID.' });
    }
    const deleted = await notificationService.deleteNotification(id, req.user._id);
    if (!deleted) {
      return res.status(404).json({ message: 'Notification not found.' });
    }
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to delete notification.') });
  }
};

export const testBlockedNotification = async (req, res) => {
  try {
    const userId = req.user._id;
    const {
      recipientEmail = 'sample-blocked-user@spamdomain.com',
      campaignName = 'Cold Outreach Pitch',
      reason = '550 5.7.1 Service unavailable; Client host blocked using Spamhaus ZEN'
    } = req.body || {};

    const notification = await notificationService.notifyEmailBlocked({
      userId,
      campaignName: String(campaignName).slice(0, 120),
      recipientEmail: String(recipientEmail).slice(0, 254),
      reason: String(reason).slice(0, 300),
      details: 'Test simulation of instant blocked email notification',
      sendAdminEmail: false // Avoid spamming real inbox during test simulation
    });

    return res.json({
      success: true,
      message: 'Blocked notification simulation dispatched successfully.',
      notification
    });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to simulate notification.') });
  }
};
