import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { emailService } from './emailService.js';

// Map of userId string -> Set of SSE response streams
const sseClients = new Map();

export const notificationService = {
  /**
   * Register a new Server-Sent Events client for real-time push
   */
  addSseClient: (userId, res) => {
    const key = String(userId || 'anonymous');
    if (!sseClients.has(key)) {
      sseClients.set(key, new Set());
    }
    sseClients.get(key).add(res);

    // Initial ping to establish stream
    res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date() })}\n\n`);

    res.on('close', () => {
      const set = sseClients.get(key);
      if (set) {
        set.delete(res);
        if (set.size === 0) sseClients.delete(key);
      }
    });
  },

  /**
   * Broadcast an event to connected SSE browser sessions for a user
   */
  broadcastToUser: (userId, data) => {
    const payload = `data: ${JSON.stringify(data)}\n\n`;

    // Send to specific user
    const key = String(userId);
    if (sseClients.has(key)) {
      for (const client of sseClients.get(key)) {
        try {
          client.write(payload);
        } catch (err) {
          console.warn('[SSE] Failed writing to client:', err.message);
        }
      }
    }

    // Also send to anonymous / admin clients
    if (sseClients.has('anonymous')) {
      for (const client of sseClients.get('anonymous')) {
        try {
          client.write(payload);
        } catch (err) {
          // ignore
        }
      }
    }
  },

  /**
   * Create and suddenly dispatch an "Email Blocked" notification
   */
  notifyEmailBlocked: async ({
    userId,
    campaignId,
    campaignName = 'Bulk Campaign',
    recipientEmail,
    reason = 'Mail server rejected message (SMTP 550 Blocked)',
    details = ''
  }) => {
    try {
      console.log(`[Notification Engine] 🚨 Email blocked alert for ${recipientEmail}: ${reason}`);

      const title = `🚨 Email Blocked: ${recipientEmail}`;
      const message = `Delivery to ${recipientEmail} was blocked in "${campaignName}". Reason: ${reason}. Continuous delivery is active: remaining emails are sending smoothly.`;

      const notification = await Notification.create({
        userId,
        campaignId,
        campaignName,
        recipientEmail,
        type: 'email_blocked',
        title,
        message,
        severity: 'error',
        metadata: {
          recipientEmail,
          campaignId,
          campaignName,
          reason,
          details,
          timestamp: new Date()
        }
      });

      // 1. Instantly push via Server-Sent Events to active browser UI
      notificationService.broadcastToUser(userId, {
        type: 'email_blocked',
        notification: {
          _id: notification._id,
          title: notification.title,
          message: notification.message,
          recipientEmail,
          campaignName,
          reason,
          severity: 'error',
          createdAt: notification.createdAt
        }
      });

      // 2. Dispatch immediate email notification alert to account administrator / sender
      try {
        const user = await User.findById(userId);
        const alertRecipient = user?.email || process.env.SMTP_USER;
        
        if (alertRecipient && alertRecipient !== recipientEmail) {
          const alertSubject = `🚨 [MailFlow Alert] Recipient Blocked: ${recipientEmail}`;
          const alertBody = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #fee2e2; border-radius: 12px; background: #fff;">
  <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 16px;">
    <span style="background: #ef4444; color: white; padding: 4px 8px; border-radius: 6px; font-weight: bold; font-size: 12px;">SECURITY ALERT</span>
    <h2 style="margin: 0; color: #111827; font-size: 18px;">Email Delivery Block Detected</h2>
  </div>

  <p style="color: #374151; font-size: 14px; line-height: 1.6;">
    An email in campaign <strong>"${campaignName}"</strong> was blocked or rejected by the remote mail server.
  </p>

  <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px; margin: 16px 0;">
    <p style="margin: 0 0 6px 0; font-size: 13px; color: #991b1b;"><strong>Blocked Recipient:</strong> ${recipientEmail}</p>
    <p style="margin: 0 0 6px 0; font-size: 13px; color: #991b1b;"><strong>Campaign:</strong> ${campaignName}</p>
    <p style="margin: 0; font-size: 13px; color: #991b1b;"><strong>Block Reason:</strong> ${reason}</p>
  </div>

  <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 12px; margin-bottom: 16px;">
    <p style="margin: 0; font-size: 13px; color: #166534; font-weight: 500;">
      ✅ <strong>Continuous Delivery Active:</strong> This blocked address has been flagged and isolated. All remaining recipients in your campaign are continuing to send without interruption.
    </p>
  </div>

  <p style="color: #6b7280; font-size: 12px; margin-top: 20px; border-top: 1px solid #f3f4f6; padding-top: 12px;">
    Automated notification from MailFlow Email Automation Platform.
  </p>
</div>
`;
          // Send alert asynchronously without waiting or blocking
          emailService.sendEmail({
            to: alertRecipient,
            subject: alertSubject,
            html: alertBody,
            text: `MailFlow Alert: Delivery to ${recipientEmail} was blocked in campaign "${campaignName}". Reason: ${reason}. All other emails in the campaign are continuously sending without interruption.`
          }).catch(mailErr => {
            console.warn('[Notification Engine] Alert email could not be delivered to admin:', mailErr.message);
          });
        }
      } catch (adminMailErr) {
        console.warn('[Notification Engine] Admin lookup error for alert email:', adminMailErr.message);
      }

      return notification;
    } catch (err) {
      console.error('[Notification Engine] Failed to record notification:', err.message);
      return null;
    }
  },

  /**
   * Retrieve list of notifications
   */
  getNotifications: async (userId, limit = 30) => {
    return Notification.find({ userId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
  },

  /**
   * Count unread notifications
   */
  getUnreadCount: async (userId) => {
    return Notification.countDocuments({ userId, isRead: false });
  },

  /**
   * Mark a notification as read
   */
  markAsRead: async (notificationId, userId) => {
    return Notification.findOneAndUpdate(
      { _id: notificationId, userId },
      { isRead: true },
      { new: true }
    );
  },

  /**
   * Mark all notifications as read
   */
  markAllAsRead: async (userId) => {
    return Notification.updateMany({ userId, isRead: false }, { isRead: true });
  },

  /**
   * Delete a notification
   */
  deleteNotification: async (notificationId, userId) => {
    return Notification.findOneAndDelete({ _id: notificationId, userId });
  }
};
