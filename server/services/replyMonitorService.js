import imaps from 'imap-simple';
import { simpleParser } from 'mailparser';
import EmailLog from '../models/EmailLog.js';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import User from '../models/User.js';

/**
 * Mailbox Reply Monitoring Service
 * Inspects incoming messages via IMAP, matches against campaign email logs,
 * detects Out-Of-Office / Auto-replies, updates recipient reply status,
 * and automatically cancels pending follow-ups when genuine replies are received.
 */

// Helper to clean and normalize message IDs (stripping < and >)
const cleanMessageId = (id = '') => {
  if (!id) return '';
  return id.replace(/[<>]/g, '').trim();
};

// Check if incoming email is an automated out-of-office response
export const isAutoResponderEmail = (parsed) => {
  const headers = parsed.headers || new Map();
  const subject = (parsed.subject || '').toLowerCase().trim();

  // 1. Standard auto-reply headers
  const autoSubmitted = (headers.get('auto-submitted') || '').toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return true;

  const xAutoreply = (headers.get('x-autoreply') || '').toLowerCase();
  if (xAutoreply === 'yes') return true;

  const precedence = (headers.get('precedence') || '').toLowerCase();
  if (precedence === 'auto_reply' || precedence === 'bulk') return true;

  if (headers.has('x-autorespond')) return true;

  // 2. Subject pattern matching
  if (
    subject.startsWith('automatic reply:') ||
    subject.startsWith('out of office:') ||
    subject.startsWith('auto-reply:') ||
    subject.startsWith('autoreply:') ||
    subject.startsWith('vacation:') ||
    subject.includes('out of the office') ||
    subject.includes('away from office') ||
    subject.includes('auto response')
  ) {
    return true;
  }

  return false;
};

export const replyMonitorService = {
  /**
   * Scan mailbox for incoming replies for a specific user
   */
  checkUserMailbox: async (userId) => {
    const user = await User.findById(userId);
    if (!user) throw new Error('User not found');

    const emailUser = user.smtpSettings?.user || process.env.SMTP_USER;
    const emailPass = user.smtpSettings?.pass || process.env.SMTP_PASS;
    let imapHost = user.smtpSettings?.host || process.env.SMTP_HOST || 'imap.gmail.com';

    // Normalize Gmail host for IMAP
    if (imapHost.includes('gmail') || emailUser?.includes('@gmail.com')) {
      imapHost = 'imap.gmail.com';
    } else if (imapHost.startsWith('smtp.')) {
      imapHost = imapHost.replace('smtp.', 'imap.');
    }

    if (!emailUser || !emailPass || emailUser === 'mailflow_demo_login' || emailUser.includes('demo')) {
      return { checked: 0, repliesFound: 0, autoRepliesFound: 0 };
    }

    const imapConfig = {
      imap: {
        user: emailUser.trim(),
        password: emailPass.trim().replace(/\s+/g, ''),
        host: imapHost,
        port: 993,
        tls: true,
        tlsOptions: { rejectUnauthorized: false },
        authTimeout: 10000
      }
    };

    let connection;
    let repliesFound = 0;
    let autoRepliesFound = 0;

    try {
      console.log(`[ReplyMonitor] Connecting to IMAP mailbox ${emailUser} at ${imapHost}...`);
      connection = await imaps.connect(imapConfig);
      await connection.openBox('INBOX');

      // Search for messages received in the last 7 days
      const searchDate = new Date();
      searchDate.setDate(searchDate.getDate() - 7);
      const searchCriteria = [['SINCE', searchDate]];
      const fetchOptions = {
        bodies: ['HEADER', 'TEXT', ''],
        markSeen: false
      };

      const messages = await connection.search(searchCriteria, fetchOptions);
      console.log(`[ReplyMonitor] Found ${messages.length} recent messages in INBOX for inspection.`);

      for (const msg of messages) {
        const rawPart = msg.parts.find((p) => p.which === '');
        if (!rawPart) continue;

        const parsed = await simpleParser(rawPart.body);
        const senderEmail = parsed.from?.value?.[0]?.address?.toLowerCase().trim();
        if (!senderEmail || senderEmail === emailUser.toLowerCase()) {
          // Ignore emails sent by the mailbox owner
          continue;
        }

        const subject = parsed.subject || '';
        const inReplyTo = cleanMessageId(parsed.inReplyTo);
        const references = (Array.isArray(parsed.references) ? parsed.references : [parsed.references])
          .filter(Boolean)
          .map(cleanMessageId);

        // Find candidate EmailLog by in-reply-to, references, or sender email
        let matchedLog = null;

        const escapeRegex = (str) => str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

        // 1. Try matching by SMTP Message-ID in inReplyTo or references
        if (inReplyTo) {
          matchedLog = await EmailLog.findOne({
            userId,
            smtpMessageId: { $regex: escapeRegex(inReplyTo), $options: 'i' }
          });
        }

        if (!matchedLog && references.length > 0) {
          matchedLog = await EmailLog.findOne({
            userId,
            smtpMessageId: { $in: references.map((r) => new RegExp(escapeRegex(r), 'i')) }
          });
        }

        // 2. Fallback: match by recipient email and pending reply status
        if (!matchedLog) {
          matchedLog = await EmailLog.findOne({
            userId,
            recipientEmail: { $regex: `^${escapeRegex(senderEmail)}$`, $options: 'i' },
            replyStatus: { $in: ['Waiting for Reply', 'Follow-up Scheduled', 'Follow-up Sent', 'Email Sent'] }
          }).sort({ sentAt: -1 });
        }

        if (matchedLog) {
          const bodySnippet = (parsed.text || '').substring(0, 500).trim();
          const isAutoReply = isAutoResponderEmail(parsed);

          // Avoid processing duplicate identical inbound entries
          const alreadyLogged = matchedLog.conversationHistory?.some(
            (c) => c.messageId && c.messageId === cleanMessageId(parsed.messageId)
          );

          if (alreadyLogged) continue;

          if (isAutoReply) {
            // Auto-responder / Out-of-Office detected
            console.log(`[ReplyMonitor] Out-of-Office auto-reply from ${senderEmail} for campaign ${matchedLog.campaignId}`);
            matchedLog.isAutoReply = true;
            matchedLog.autoReplyMessage = bodySnippet;

            if (!matchedLog.conversationHistory) matchedLog.conversationHistory = [];
            matchedLog.conversationHistory.push({
              type: 'inbound_autoreply',
              sender: senderEmail,
              recipient: emailUser,
              subject,
              body: bodySnippet,
              timestamp: parsed.date || new Date(),
              messageId: cleanMessageId(parsed.messageId)
            });

            await matchedLog.save();
            autoRepliesFound++;
          } else {
            // Genuine human reply detected!
            console.log(`[ReplyMonitor] Genuine human reply from ${senderEmail} for campaign ${matchedLog.campaignId}!`);

            matchedLog.replyStatus = 'Replied';
            matchedLog.repliedAt = parsed.date || new Date();
            matchedLog.replySnippet = bodySnippet;
            matchedLog.nextFollowUpDate = null; // CANCEL all pending follow-ups!

            // Cancel any scheduled follow-up steps
            if (matchedLog.followUps && matchedLog.followUps.length > 0) {
              matchedLog.followUps.forEach((f) => {
                if (f.status === 'scheduled') f.status = 'cancelled';
              });
            }

            if (!matchedLog.conversationHistory) matchedLog.conversationHistory = [];
            matchedLog.conversationHistory.push({
              type: 'inbound_reply',
              sender: senderEmail,
              recipient: emailUser,
              subject,
              body: bodySnippet,
              timestamp: parsed.date || new Date(),
              messageId: cleanMessageId(parsed.messageId)
            });

            await matchedLog.save();

            // Update Campaign metrics
            await Campaign.findByIdAndUpdate(matchedLog.campaignId, {
              $inc: { replyCount: 1, waitingReplyCount: -1 }
            });

            // Update Contact aggregate status
            await Contact.findByIdAndUpdate(matchedLog.contactId, {
              latestReplyStatus: 'Replied',
              lastRepliedAt: new Date()
            });

            repliesFound++;
          }
        }
      }

      await connection.end();
      return {
        checked: messages.length,
        repliesFound,
        autoRepliesFound
      };
    } catch (err) {
      if (connection) {
        try {
          await connection.end();
        } catch {}
      }
      console.error(`[ReplyMonitor Error] Checking mailbox for ${emailUser}:`, err.message);
      throw err;
    }
  },

  /**
   * Simulate an incoming reply (useful for test verification & development)
   */
  simulateReply: async ({ logId, replyText = 'Thanks for reaching out! Let us schedule a discussion next Tuesday.', isAutoReply = false, subject = 'Re: Campaign Opportunity' }) => {
    const log = await EmailLog.findById(logId);
    if (!log) throw new Error('Email log not found');

    const campaign = await Campaign.findById(log.campaignId);
    const mockMessageId = `mock-reply-${Date.now()}@mailflow.app`;

    if (!log.conversationHistory) log.conversationHistory = [];

    if (isAutoReply) {
      log.isAutoReply = true;
      log.autoReplyMessage = replyText;
      log.conversationHistory.push({
        type: 'inbound_autoreply',
        sender: log.recipientEmail,
        recipient: campaign?.senderEmail || 'sender@mailflow.app',
        subject: `Automatic reply: ${subject}`,
        body: replyText,
        timestamp: new Date(),
        messageId: mockMessageId
      });
      await log.save();
      return { status: log.replyStatus, isAutoReply: true, message: 'Automated out-of-office recorded. Follow-up sequence maintained.' };
    }

    // Genuine human reply
    log.replyStatus = 'Replied';
    log.repliedAt = new Date();
    log.replySnippet = replyText;
    log.nextFollowUpDate = null; // Automatically stop all future follow-ups!

    // Mark pending follow-up steps cancelled
    if (log.followUps && log.followUps.length > 0) {
      log.followUps.forEach((f) => {
        if (f.status === 'scheduled') f.status = 'cancelled';
      });
    }

    log.conversationHistory.push({
      type: 'inbound_reply',
      sender: log.recipientEmail,
      recipient: campaign?.senderEmail || 'sender@mailflow.app',
      subject: subject.startsWith('Re:') ? subject : `Re: ${subject}`,
      body: replyText,
      timestamp: new Date(),
      messageId: mockMessageId
    });

    await log.save();

    // Update Campaign metrics
    if (campaign) {
      campaign.replyCount = (campaign.replyCount || 0) + 1;
      campaign.waitingReplyCount = Math.max(0, (campaign.waitingReplyCount || 0) - 1);
      await campaign.save();
    }

    // Update Contact
    if (log.contactId) {
      await Contact.findByIdAndUpdate(log.contactId, {
        latestReplyStatus: 'Replied',
        lastRepliedAt: new Date()
      });
    }

    return {
      status: 'Replied',
      repliedAt: log.repliedAt,
      message: 'Genuine reply recorded! All pending follow-ups for this recipient have been stopped.'
    };
  },

  /**
   * Cancel pending follow-ups for an individual recipient manually
   */
  cancelFollowUpForRecipient: async (logId) => {
    const log = await EmailLog.findById(logId);
    if (!log) throw new Error('Email log not found');

    log.nextFollowUpDate = null;
    if (log.replyStatus === 'Follow-up Scheduled' || log.replyStatus === 'Waiting for Reply') {
      log.replyStatus = 'No Reply';
    }

    if (log.followUps && log.followUps.length > 0) {
      log.followUps.forEach((f) => {
        if (f.status === 'scheduled') f.status = 'cancelled';
      });
    }

    await log.save();
    return log;
  }
};
