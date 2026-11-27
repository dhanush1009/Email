import EmailLog from '../models/EmailLog.js';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import User from '../models/User.js';
import { replyMonitorService } from '../services/replyMonitorService.js';
import { followUpService } from '../services/followUpService.js';
import { emailService } from '../services/emailService.js';

export const getReplyStats = async (req, res) => {
  try {
    const userId = req.user._id;

    const [
      totalSent,
      repliedCount,
      waitingCount,
      noReplyCount,
      followUpScheduled,
      followUpSent
    ] = await Promise.all([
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
    return res.status(500).json({ message: err.message });
  }
};

export const getReplyRecipients = async (req, res) => {
  try {
    const userId = req.user._id;
    const { status, search, campaignId, page = 1, limit = 50 } = req.query;

    const query = { userId };

    if (campaignId && campaignId !== 'all') {
      query.campaignId = campaignId;
    }

    if (status && status !== 'All') {
      if (status === 'Waiting for Reply') {
        query.replyStatus = { $in: ['Waiting for Reply', 'Follow-up Scheduled'] };
      } else {
        query.replyStatus = status;
      }
    }

    if (search) {
      query.$or = [
        { recipientEmail: { $regex: search, $options: 'i' } },
        { recipientName: { $regex: search, $options: 'i' } },
        { companyName: { $regex: search, $options: 'i' } }
      ];
    }

    const recipients = await EmailLog.find(query)
      .populate('campaignId', 'name subject senderEmail senderName')
      .sort({ updatedAt: -1 })
      .skip((Number(page) - 1) * Number(limit))
      .limit(Number(limit));

    const total = await EmailLog.countDocuments(query);

    return res.json({ recipients, total });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const getConversation = async (req, res) => {
  try {
    const log = await EmailLog.findOne({ _id: req.params.logId, userId: req.user._id })
      .populate('campaignId', 'name subject senderEmail senderName body followUpConfig');

    if (!log) return res.status(404).json({ message: 'Conversation record not found' });

    return res.json({
      log,
      recipient: {
        name: log.recipientName,
        email: log.recipientEmail,
        company: log.companyName,
        status: log.replyStatus,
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
    return res.status(500).json({ message: err.message });
  }
};

export const syncMailbox = async (req, res) => {
  try {
    const result = await replyMonitorService.checkUserMailbox(req.user._id);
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
    const replyText = req.body.replyText || req.body.bodyText || req.body.body || 'Thank you for reaching out!';
    const isAutoReply = Boolean(req.body.isAutoReply);
    const subject = req.body.subject || 'Re: Follow-up response';
    const result = await replyMonitorService.simulateReply({ logId, replyText, isAutoReply, subject });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const cancelFollowUp = async (req, res) => {
  try {
    const updated = await replyMonitorService.cancelFollowUpForRecipient(req.params.logId);
    return res.json({ message: 'Follow-ups cancelled for this recipient.', log: updated });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const triggerFollowUpRun = async (req, res) => {
  try {
    const result = await followUpService.processDueFollowUps();
    return res.json({ message: 'Follow-up check completed.', result });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const sendManualReply = async (req, res) => {
  try {
    const { logId, replySubject, replyBody } = req.body;
    const log = await EmailLog.findOne({ _id: logId, userId: req.user._id });
    if (!log) return res.status(404).json({ message: 'Log not found' });

    const campaign = await Campaign.findById(log.campaignId);
    const user = await User.findById(req.user._id);

    const fromAddress = `"${campaign?.senderName || user.name}" <${campaign?.senderEmail || user.smtpSettings?.fromEmail || user.email}>`;
    const headers = {};
    if (log.smtpMessageId) {
      headers['In-Reply-To'] = log.smtpMessageId;
      headers['References'] = log.smtpMessageId;
    }

    const sendRes = await emailService.sendEmail({
      from: fromAddress,
      to: log.recipientEmail,
      subject: replySubject,
      html: `<div style="font-family:sans-serif;font-size:15px;color:#1e293b;line-height:1.6;">${replyBody.replace(/\n/g, '<br/>')}</div>`,
      headers,
      smtpSettings: user.smtpSettings || {}
    });

    if (!log.conversationHistory) log.conversationHistory = [];
    log.conversationHistory.push({
      type: 'manual_reply',
      sender: fromAddress,
      recipient: log.recipientEmail,
      subject: replySubject,
      body: replyBody,
      timestamp: new Date(),
      messageId: sendRes.messageId
    });

    await log.save();
    return res.json({ message: 'Manual reply dispatched successfully!', result: sendRes });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
