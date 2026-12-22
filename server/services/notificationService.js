import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { emailService } from './emailService.js';
import { escapeHtml } from '../utils/sanitizeHtml.js';

// Map of userId string -> Set of SSE response streams
const sseClients = new Map();
const MAX_SSE_CLIENTS_PER_USER = 5;

export const notificationService = {
  /**
   * Register a new Server-Sent Events client for an authenticated user
   */
  addSseClient: (userId, res) => {
    if (!userId) return;
    const key = String(userId);
    if (!sseClients.has(key)) {
      sseClients.set(key, new Set());
    }
    const set = sseClients.get(key);

    // Cap concurrent open SSE tabs per user to avoid memory leaks
    if (set.size >= MAX_SSE_CLIENTS_PER_USER) {
      const oldest = set.values().next().value;
      if (oldest) {
        try {
          oldest.end();
        } catch {}
        set.delete(oldest);
      }
    }

    set.add(res);

    // Initial ping to establish stream
    res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date() })}\n\n`);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 30000);

    const cleanup = () => {
      clearInterval(heartbeat);
      const clientSet = sseClients.get(key);
      if (clientSet) {
        clientSet.delete(res);
        if (clientSet.size === 0) sseClients.delete(key);
      }
    };

    res.on('close', cleanup);
    res.on('error', cleanup);
  },

  /**
   * Broadcast an event strictly to authenticated SSE connections for userId
   */
  broadcastToUser: (userId, data) => {
    if (!userId) return;
    const payload = `data: ${JSON.stringify(data)}\n\n`;
    const key = String(userId);
    const clientSet = sseClients.get(key);
    if (!clientSet) return;

    for (const client of Array.from(clientSet)) {
      try {
        client.write(payload);
      } catch (err) {
        console.warn('[SSE] Pruning dead client stream:', err.message);
        clientSet.delete(client);
      }
    }
    if (clientSet.size === 0) {
      sseClients.delete(key);
    }
  },

  /**
   * Record and push an "Email Blocked" notification
   */
  notifyEmailBlocked: async ({
    userId,
    campaignId,
    campaignName = 'Bulk Campaign',
    recipientEmail,
    reason = 'Mail server rejected message (SMTP 550 Blocked)',
    details = '',
    sendAdminEmail = true
  }) => {
    try {
      if (!userId) return null;
      console.log(`[Notification Engine] Email blocked alert for ${recipientEmail}: ${reason}`);

      const title = `Email Blocked: ${recipientEmail}`;
      const message = `Delivery to ${recipientEmail} was blocked in "${campaignName}". Reason: ${reason}. Remaining emails continue sending.`;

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

      if (sendAdminEmail) {
        try {
          const user = await User.findById(userId).select('+smtpSettings.pass +brevoApiKey');
          const smtpSettings = user ? user.getDecryptedSmtpSettings() : {};
          const brevoApiKey = user ? user.getDecryptedBrevoApiKey() : '';
          const alertRecipient = user?.email || process.env.SMTP_USER;

          if (alertRecipient && alertRecipient !== recipientEmail && (smtpSettings.user || process.env.SMTP_USER || brevoApiKey)) {
            const safeCampaign = escapeHtml(campaignName);
            const safeEmail = escapeHtml(recipientEmail);
            const safeReason = escapeHtml(reason);

            const alertSubject = `[MailFlow Alert] Recipient Blocked: ${String(recipientEmail).replace(/[\r\n]+/g, ' ')}`;
            const alertBody = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #fee2e2; border-radius: 12px; background: #fff;">
  <h2 style="margin: 0 0 12px 0; color: #111827; font-size: 18px;">Email Delivery Block Detected</h2>
  <p style="color: #374151; font-size: 14px; line-height: 1.6;">
    An email in campaign <strong>"${safeCampaign}"</strong> was blocked or rejected by the remote mail server.
  </p>
  <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px; margin: 16px 0;">
    <p style="margin: 0 0 6px 0; font-size: 13px; color: #991b1b;"><strong>Blocked Recipient:</strong> ${safeEmail}</p>
    <p style="margin: 0 0 6px 0; font-size: 13px; color: #991b1b;"><strong>Campaign:</strong> ${safeCampaign}</p>
    <p style="margin: 0; font-size: 13px; color: #991b1b;"><strong>Block Reason:</strong> ${safeReason}</p>
  </div>
  <p style="color: #6b7280; font-size: 12px; margin-top: 20px; border-top: 1px solid #f3f4f6; padding-top: 12px;">
    Automated notification from MailFlow Email Automation Platform.
  </p>
</div>`;

            emailService
              .sendEmail({
                to: alertRecipient,
                subject: alertSubject,
                html: alertBody,
                text: `MailFlow Alert: Delivery to ${recipientEmail} was blocked in "${campaignName}". Reason: ${reason}.`,
                smtpSettings,
                brevoApiKey
              })
              .catch((mailErr) => {
                console.warn('[Notification Engine] Alert email failed:', mailErr.message);
              });
          }
        } catch (adminMailErr) {
          console.warn('[Notification Engine] Admin lookup warning:', adminMailErr.message);
        }
      }

      return notification;
    } catch (err) {
      console.error('[Notification Engine] Failed to record notification:', err.message);
      return null;
    }
  },

  getNotifications: async (userId, limit = 30, skip = 0) => {
    const safeLimit = Math.min(Math.max(1, Number(limit) || 30), 100);
    const safeSkip = Math.max(0, Number(skip) || 0);
    return Notification.find({ userId })
      .sort({ createdAt: -1 })
      .skip(safeSkip)
      .limit(safeLimit)
      .lean();
  },

  getTotalCount: async (userId) => {
    return Notification.countDocuments({ userId });
  },

  getUnreadCount: async (userId) => {
    return Notification.countDocuments({ userId, isRead: false });
  },

  markAsRead: async (notificationId, userId) => {
    return Notification.findOneAndUpdate(
      { _id: notificationId, userId },
      { isRead: true },
      { new: true }
    );
  },

  markAllAsRead: async (userId) => {
    return Notification.updateMany({ userId, isRead: false }, { isRead: true });
  },

  deleteNotification: async (notificationId, userId) => {
    return Notification.findOneAndDelete({ _id: notificationId, userId });
  }
};
