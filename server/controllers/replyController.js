import EmailLog from '../models/EmailLog.js';
import Campaign from '../models/Campaign.js';
import User from '../models/User.js';
import { replyMonitorService } from '../services/replyMonitorService.js';
import { followUpService } from '../services/followUpService.js';
import { emailService } from '../services/emailService.js';
import { isValidObjectId, escapeRegex, clampPagination, sanitizeHeaderValue, hasCRLF } from '../utils/validators.js';
import { escapeHtml } from '../utils/sanitizeHtml.js';
import { safeErrorMessage } from '../utils/crypto.js';

export const getReplyStats = async (req, res) => {
  try {
    const userId = req.user._id;

    const [totalSent, repliedCount, waitingCount, noReplyCount, followUpScheduled, followUpSent] =
      await Promise.all([
        EmailLog.countDocuments({ userId, status: { $in: ['delivered', 'opened', 'clicked', 'sent'] } }),
        EmailLog.countDocuments({ userId, replyStatus: 'Replied' }),
        EmailLog.countDocuments({ userId, replyStatus: { $in: ['Waiting for Reply', 'Follow-up Scheduled'] } }),
        EmailLog.countDocuments({ userId, replyStatus: 'No Reply' }),
        EmailLog.countDocuments({ userId, nextFollowUpDate: { $ne: null } }),
        EmailLog.countDocuments({ userId, followUpCount: { $gt: 0 } })
      ]);

    const replyRate = totalSent > 0 ? (repliedCount / totalSent) * 100 : 0;

    return res.json({
      stats: {
        totalSent,
        repliesReceived: repliedCount,
        waitingForReplies: waitingCount,
        noReply: noReplyCount,
        followUpsScheduled: followUpScheduled,
        followUpsSent: followUpSent,
        replyRate
      }
    });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch reply statistics.') });
  }
};

export const getReplyRecipients = async (req, res) => {
  try {
    const userId = req.user._id;
    const { status, search, campaignId, page = 1, limit = 50 } = req.query;
    const { page: safePage, limit: safeLimit, skip } = clampPagination(page, limit, 200);

    const query = { userId };

    if (campaignId && campaignId !== 'all') {
      if (!isValidObjectId(campaignId)) {
        return res.status(400).json({ message: 'Invalid campaign ID.' });
      }
      query.campaignId = campaignId;
    }

    if (status && status !== 'All') {
      if (status === 'Waiting for Reply') {
        query.replyStatus = { $in: ['Waiting for Reply', 'Follow-up Scheduled'] };
      } else {
        query.replyStatus = String(status);
      }
    }

    if (search) {
      const safeSearch = escapeRegex(search);
      query.$or = [
        { recipientEmail: { $regex: safeSearch, $options: 'i' } },
        { recipientName: { $regex: safeSearch, $options: 'i' } },
        { companyName: { $regex: safeSearch, $options: 'i' } }
      ];
    }

    const [recipients, total] = await Promise.all([
      EmailLog.find(query)
        .populate('campaignId', 'name subject senderEmail senderName')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(safeLimit),
      EmailLog.countDocuments(query)
    ]);

    return res.json({ recipients, total, page: safePage, limit: safeLimit });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch reply recipients.') });
  }
};

export const getConversation = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.logId)) {
      return res.status(400).json({ message: 'Invalid conversation log ID.' });
    }
    const log = await EmailLog.findOne({ _id: req.params.logId, userId: req.user._id }).populate(
      'campaignId',
      'name subject senderEmail senderName body followUpConfig'
    );

    if (!log) return res.status(404).json({ message: 'Conversation record not found' });

    return res.json({
      log,
      recipient: {
        name: log.recipientName,
        email: log.recipientEmail,
        company: log.companyName,
        status: log.replyStatus,
        classification: log.replyClassification,
        followUpCount: log.followUpCount,
        nextFollowUpDate: log.nextFollowUpDate,
        repliedAt: log.repliedAt,
        replySnippet: log.replySnippet
      },
      campaign: log.campaignId,
      conversationHistory: log.conversationHistory || [],
      followUps: log.followUps || []
    });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch conversation.') });
  }
};

export const syncMailbox = async (req, res) => {
  try {
    const result = await replyMonitorService.checkUserMailbox(req.user._id);
    if (result.skippedLock) {
      return res.json({
        message: 'A mailbox sync is already in progress for your account.',
        result
      });
    }
    return res.json({
      message: `Mailbox scanned! Checked ${result.checked} messages, found ${result.repliesFound} new genuine replies and ${result.autoRepliesFound} auto-replies.`,
      result
    });
  } catch (err) {
    return res.status(500).json({ message: `Mailbox sync failed: ${err.message}` });
  }
};

export const simulateReply = async (req, res) => {
  try {
    const logId = req.body.logId || req.body.emailLogId;
    if (!isValidObjectId(logId)) {
      return res.status(400).json({ message: 'Valid logId is required.' });
    }
    const replyText = req.body.replyText || req.body.bodyText || req.body.body || 'Thank you for reaching out!';
    const isAutoReply = Boolean(req.body.isAutoReply);
    const subject = req.body.subject || 'Re: Follow-up response';

    const result = await replyMonitorService.simulateReply({
      userId: req.user._id,
      logId,
      replyText,
      isAutoReply,
      subject
    });
    return res.json(result);
  } catch (err) {
    const code = err.message === 'Email log not found' ? 404 : 500;
    return res.status(code).json({ message: err.message });
  }
};

export const cancelFollowUp = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.logId)) {
      return res.status(400).json({ message: 'Invalid log ID.' });
    }
    const updated = await replyMonitorService.cancelFollowUpForRecipient(req.params.logId, req.user._id);
    return res.json({ message: 'Follow-ups cancelled for this recipient.', log: updated });
  } catch (err) {
    const code = err.message === 'Email log not found' ? 404 : 500;
    return res.status(code).json({ message: err.message });
  }
};

export const triggerFollowUpRun = async (req, res) => {
  try {
    // Scoped strictly to authenticated user's due follow-ups
    const result = await followUpService.processDueFollowUps({ userId: req.user._id });
    return res.json({ message: 'Follow-up check completed.', result });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to process due follow-ups.') });
  }
};

export const sendManualReply = async (req, res) => {
  try {
    const { logId, replySubject, replyBody } = req.body || {};
    if (!isValidObjectId(logId)) {
      return res.status(400).json({ message: 'Valid conversation log ID is required.' });
    }
    if (!replyBody || typeof replyBody !== 'string' || !replyBody.trim()) {
      return res.status(400).json({ message: 'Reply message body is required.' });
    }
    if (hasCRLF(replySubject)) {
      return res.status(400).json({ message: 'Invalid characters in reply subject.' });
    }

    const log = await EmailLog.findOne({ _id: logId, userId: req.user._id });
    if (!log) return res.status(404).json({ message: 'Log not found' });

    const [campaign, user] = await Promise.all([
      Campaign.findOne({ _id: log.campaignId, userId: req.user._id }),
      User.findById(req.user._id).select('+smtpSettings.pass +brevoApiKey')
    ]);
    if (!user) return res.status(404).json({ message: 'User account not found' });

    const smtpSettings = user.getDecryptedSmtpSettings();
    const brevoApiKey = user.getDecryptedBrevoApiKey();
    const senderName = sanitizeHeaderValue(campaign?.senderName || user.name || 'MailFlow');
    const senderEmail = sanitizeHeaderValue(campaign?.senderEmail || smtpSettings.fromEmail || user.email);
    const fromAddress = `"${senderName}" <${senderEmail}>`;
    const safeSubject = sanitizeHeaderValue(replySubject || `Re: ${campaign?.subject || 'Outreach'}`);

    const headers = {};
    if (log.smtpMessageId) {
      headers['In-Reply-To'] = log.smtpMessageId;
      headers['References'] = log.smtpMessageId;
    }

    const htmlBody = `<div style="font-family:sans-serif;font-size:15px;color:#1e293b;line-height:1.6;">${escapeHtml(
      replyBody
    ).replace(/\n/g, '<br/>')}</div>`;

    const sendRes = await emailService.sendEmail({
      from: fromAddress,
      to: log.recipientEmail,
      subject: safeSubject,
      html: htmlBody,
      text: replyBody,
      headers,
      smtpSettings,
      brevoApiKey
    });

    if (!log.conversationHistory) log.conversationHistory = [];
    log.conversationHistory.push({
      type: 'manual_reply',
      sender: fromAddress,
      recipient: log.recipientEmail,
      subject: safeSubject,
      body: htmlBody,
      timestamp: new Date(),
      messageId: sendRes.messageId
    });

    await log.save();
    return res.json({ message: 'Manual reply dispatched successfully!', result: sendRes });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to dispatch manual reply.') });
  }
};
