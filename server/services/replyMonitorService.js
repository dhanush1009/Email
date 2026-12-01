import imaps from 'imap-simple';
import { simpleParser } from 'mailparser';
import EmailLog from '../models/EmailLog.js';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import User from '../models/User.js';
import SuppressionEntry from '../models/SuppressionEntry.js';
import { escapeRegex } from '../utils/validators.js';
import { sanitizeEmailHtml } from '../utils/sanitizeHtml.js';

// In-process per-user scan lock to prevent overlapping IMAP sync runs
const activeUserSyncs = new Set();

const cleanMessageId = (id = '') => {
  if (!id) return '';
  return String(id).replace(/[<>]/g, '').trim();
};

const normalizeSubject = (subject = '') => {
  return String(subject || '')
    .replace(/^(\s*(re|fwd?|fw)\s*:\s*)+/gi, '')
    .replace(/\[.*?\]/g, '')
    .trim()
    .toLowerCase();
};

/**
 * Classify incoming email message accurately into:
 * 'Interested' | 'Not Interested' | 'Out of Office' | 'Unsubscribe Request' | 'Automatic Reply' | 'Bounce' | 'Unknown'
 */
export const classifyInboundMessage = (parsed) => {
  const headers = parsed.headers || new Map();
  const subject = String(parsed.subject || '').toLowerCase().trim();
  const sender = String(parsed.from?.value?.[0]?.address || '').toLowerCase().trim();
  const textBody = String(parsed.text || '').toLowerCase().trim();

  // 1. Bounce / DSN detection
  const contentType = String(headers.get('content-type') || '').toLowerCase();
  if (
    sender.startsWith('mailer-daemon@') ||
    sender.startsWith('postmaster@') ||
    contentType.includes('delivery-status') ||
    subject.includes('delivery status notification') ||
    subject.includes('undeliverable') ||
    subject.includes('mail delivery failed') ||
    subject.includes('returned mail') ||
    textBody.includes('550 5.1.1') ||
    textBody.includes('address not found')
  ) {
    return { classification: 'Bounce', isAutoReply: true, isBounce: true, isUnsubscribeRequest: false };
  }

  // 2. Out-of-Office / Auto-responder headers & subjects
  const autoSubmitted = String(headers.get('auto-submitted') || '').toLowerCase();
  const xAutoreply = String(headers.get('x-autoreply') || '').toLowerCase();
  const precedence = String(headers.get('precedence') || '').toLowerCase();

  if (
    subject.startsWith('out of office') ||
    subject.includes('out of the office') ||
    subject.includes('away from office') ||
    subject.startsWith('vacation')
  ) {
    return { classification: 'Out of Office', isAutoReply: true, isBounce: false, isUnsubscribeRequest: false };
  }

  if (
    (autoSubmitted && autoSubmitted !== 'no') ||
    xAutoreply === 'yes' ||
    precedence === 'auto_reply' ||
    precedence === 'bulk' ||
    headers.has('x-autorespond') ||
    subject.startsWith('automatic reply:') ||
    subject.startsWith('auto-reply:') ||
    subject.startsWith('autoreply:') ||
    subject.includes('auto response')
  ) {
    return { classification: 'Automatic Reply', isAutoReply: true, isBounce: false, isUnsubscribeRequest: false };
  }

  // 3. Explicit Unsubscribe / Opt-Out Request
  if (
    /\b(unsubscribe|opt[\s-]?out|remove me|stop emailing|take me off your list)\b/i.test(textBody) ||
    /\bunsubscribe\b/i.test(subject)
  ) {
    return { classification: 'Unsubscribe Request', isAutoReply: false, isBounce: false, isUnsubscribeRequest: true };
  }

  // 4. Not Interested
  if (
    /\b(not interested|no thanks|no thank you|pass for now|don'?t contact|do not contact|we are all set)\b/i.test(textBody)
  ) {
    return { classification: 'Not Interested', isAutoReply: false, isBounce: false, isUnsubscribeRequest: false };
  }

  // 5. Explicit Positive Intent (only when explicit signals exist)
  if (
    /\b(interested|let'?s chat|let'?s talk|schedule a call|book a time|send more info|sounds good|available on|works for me|would love to connect)\b/i.test(
      textBody
    )
  ) {
    return { classification: 'Interested', isAutoReply: false, isBounce: false, isUnsubscribeRequest: false };
  }

  // Conservative default: human reply whose intent is ambiguous
  return { classification: 'Unknown', isAutoReply: false, isBounce: false, isUnsubscribeRequest: false };
};

export const isAutoResponderEmail = (parsed) => {
  return classifyInboundMessage(parsed).isAutoReply;
};

export const replyMonitorService = {
  checkUserMailbox: async (userId) => {
    const syncKey = String(userId);
    if (activeUserSyncs.has(syncKey)) {
      return { checked: 0, repliesFound: 0, autoRepliesFound: 0, skippedLock: true };
    }

    activeUserSyncs.add(syncKey);

    try {
      const user = await User.findById(userId).select('+smtpSettings.pass +imapSettings.pass');
      if (!user) throw new Error('User not found');

      const imapCfg = user.getDecryptedImapSettings();
      const emailUser = imapCfg.user || process.env.SMTP_USER || '';
      const emailPass = imapCfg.pass || process.env.SMTP_PASS || '';
      let imapHost = imapCfg.host || process.env.SMTP_HOST || 'imap.gmail.com';

      if (imapHost.includes('gmail') || emailUser.toLowerCase().includes('@gmail.com')) {
        imapHost = 'imap.gmail.com';
      } else if (imapHost.startsWith('smtp.')) {
        imapHost = imapHost.replace('smtp.', 'imap.');
      }

      if (!emailUser || !emailPass || emailUser === 'mailflow_demo_login') {
        return { checked: 0, repliesFound: 0, autoRepliesFound: 0 };
      }

      const allowInsecureImap = process.env.IMAP_ALLOW_SELF_SIGNED === 'true';
      const imapConfig = {
        imap: {
          user: emailUser.trim(),
          password: emailPass.trim().replace(/\s+/g, ''),
          host: imapHost,
          port: Number(imapCfg.port) || 993,
          tls: imapCfg.tls !== false,
          tlsOptions: { rejectUnauthorized: !allowInsecureImap },
          authTimeout: 10000
        }
      };

      let connection;
      let repliesFound = 0;
      let autoRepliesFound = 0;
      let bouncesFound = 0;

      try {
        connection = await imaps.connect(imapConfig);
        // Guard against unhandled EventEmitter 'error' events on async socket drops (e.g. ECONNRESET)
        connection.on('error', (imapErr) => {
          console.warn(`[ReplyMonitor IMAP Stream Warning for ${emailUser}]:`, imapErr?.message || imapErr);
        });
        if (connection.imap && typeof connection.imap.on === 'function') {
          connection.imap.on('error', (imapErr) => {
            console.warn(`[ReplyMonitor IMAP Socket Warning for ${emailUser}]:`, imapErr?.message || imapErr);
          });
        }
        await connection.openBox('INBOX');

        // Incremental checkpoint: sync from lastSyncedAt minus 15m buffer (or 7 days initially)
        const lastSynced = user.imapSettings?.lastSyncedAt
          ? new Date(new Date(user.imapSettings.lastSyncedAt).getTime() - 15 * 60 * 1000)
          : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

        const messages = await connection.search([['SINCE', lastSynced]], {
          bodies: ['HEADER', ''],
          markSeen: false
        });

        const recentSlice = messages.slice(-150); // Bound per-sync batch size

        for (const msg of recentSlice) {
          try {
            const rawPart = msg.parts.find((p) => p.which === '');
            if (!rawPart) continue;

            const parsed = await simpleParser(rawPart.body);
            const senderEmail = parsed.from?.value?.[0]?.address?.toLowerCase().trim();
            if (!senderEmail || senderEmail === emailUser.toLowerCase().trim()) {
              continue;
            }

            const inboundMsgId = cleanMessageId(parsed.messageId);
            const subject = parsed.subject || '';
            const inReplyTo = cleanMessageId(parsed.inReplyTo);
            const references = (Array.isArray(parsed.references) ? parsed.references : [parsed.references])
              .filter(Boolean)
              .map(cleanMessageId);

            const classificationInfo = classifyInboundMessage(parsed);
            let matchedLog = null;

            // 1. Thread match by In-Reply-To
            if (inReplyTo) {
              matchedLog = await EmailLog.findOne({
                userId,
                smtpMessageId: { $regex: escapeRegex(inReplyTo), $options: 'i' }
              });
            }

            // 2. Thread match by References header
            if (!matchedLog && references.length > 0) {
              matchedLog = await EmailLog.findOne({
                userId,
                smtpMessageId: { $in: references.map((r) => new RegExp(escapeRegex(r), 'i')) }
              });
            }

            // 3. Fallback match by sender email (or bounced recipient inside DSN text) + normalized subject
            if (!matchedLog) {
              const candidateQuery = {
                userId,
                recipientEmail: { $regex: `^${escapeRegex(senderEmail)}$`, $options: 'i' },
                replyStatus: { $in: ['Waiting for Reply', 'Follow-up Scheduled', 'Follow-up Sent', 'Email Sent', 'Replied'] }
              };
              const candidates = await EmailLog.find(candidateQuery).sort({ sentAt: -1 }).limit(5).populate('campaignId', 'subject');
              const normInSubj = normalizeSubject(subject);
              matchedLog =
                candidates.find((c) => c.campaignId?.subject && normalizeSubject(c.campaignId.subject) === normInSubj) ||
                candidates[0] ||
                null;
            }

            if (!matchedLog) continue;

            // Deduplicate identical IMAP messages across retries/overlaps
            const alreadyProcessed =
              (inboundMsgId && matchedLog.processedInboundMessageIds?.includes(inboundMsgId)) ||
              (inboundMsgId && matchedLog.conversationHistory?.some((c) => c.messageId === inboundMsgId));
            if (alreadyProcessed) continue;

            const rawSnippet = (parsed.text || '').substring(0, 600).trim();
            const safeSnippet = sanitizeEmailHtml(rawSnippet);

            if (!Array.isArray(matchedLog.processedInboundMessageIds)) {
              matchedLog.processedInboundMessageIds = [];
            }
            if (inboundMsgId) {
              matchedLog.processedInboundMessageIds = [...matchedLog.processedInboundMessageIds.slice(-49), inboundMsgId];
            }

            if (classificationInfo.isBounce) {
              matchedLog.replyClassification = 'Bounce';
              matchedLog.replyStatus = 'Bounced';
              matchedLog.nextFollowUpDate = null;
              matchedLog.isBlocked = true;
              matchedLog.blockedReason = 'Bounce DSN received via IMAP';
              if (!matchedLog.conversationHistory) matchedLog.conversationHistory = [];
              matchedLog.conversationHistory.push({
                type: 'inbound_autoreply',
                sender: senderEmail,
                recipient: emailUser,
                subject,
                body: safeSnippet,
                timestamp: parsed.date || new Date(),
                messageId: inboundMsgId
              });
              await matchedLog.save();

              if (matchedLog.contactId) {
                await Contact.findByIdAndUpdate(matchedLog.contactId, {
                  isBounced: true,
                  bounceReason: 'Bounce DSN received via IMAP',
                  latestReplyStatus: 'Bounced'
                });
              }
              bouncesFound++;
              continue;
            }

            if (classificationInfo.isAutoReply) {
              matchedLog.isAutoReply = true;
              matchedLog.autoReplyMessage = safeSnippet;
              matchedLog.replyClassification = classificationInfo.classification;
              if (!matchedLog.conversationHistory) matchedLog.conversationHistory = [];
              matchedLog.conversationHistory.push({
                type: 'inbound_autoreply',
                sender: senderEmail,
                recipient: emailUser,
                subject,
                body: safeSnippet,
                timestamp: parsed.date || new Date(),
                messageId: inboundMsgId
              });
              await matchedLog.save();
              autoRepliesFound++;
              continue;
            }

            // Genuine human reply (Interested / Not Interested / Unsubscribe Request / Unknown)
            const wasAlreadyReplied = matchedLog.replyStatus === 'Replied';
            matchedLog.replyStatus = 'Replied';
            matchedLog.replyClassification = classificationInfo.classification;
            matchedLog.repliedAt = matchedLog.repliedAt || parsed.date || new Date();
            matchedLog.replySnippet = safeSnippet;
            matchedLog.nextFollowUpDate = null;

            if (Array.isArray(matchedLog.followUps)) {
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
              body: safeSnippet,
              timestamp: parsed.date || new Date(),
              messageId: inboundMsgId
            });

            await matchedLog.save();

            // Increment campaign reply count strictly ONCE per recipient log (prevents double counting & negative waitingReplyCount)
            if (!wasAlreadyReplied) {
              await Campaign.findByIdAndUpdate(matchedLog.campaignId, {
                $inc: { replyCount: 1, waitingReplyCount: -1 }
              });
              await Campaign.updateOne(
                { _id: matchedLog.campaignId, waitingReplyCount: { $lt: 0 } },
                { $set: { waitingReplyCount: 0 } }
              );
            }

            if (matchedLog.contactId) {
              const contactUpdate = {
                latestReplyStatus: 'Replied',
                lastRepliedAt: new Date()
              };
              if (classificationInfo.isUnsubscribeRequest) {
                contactUpdate.isUnsubscribed = true;
                contactUpdate.unsubscribedAt = new Date();
                contactUpdate.suppressionSource = 'inbound_reply_unsubscribe';
                await SuppressionEntry.findOneAndUpdate(
                  { email: matchedLog.recipientEmail.toLowerCase(), scope: 'user', userId },
                  {
                    email: matchedLog.recipientEmail.toLowerCase(),
                    scope: 'user',
                    userId,
                    reason: 'unsubscribe',
                    sourceCampaignId: matchedLog.campaignId,
                    sourceContactId: matchedLog.contactId,
                    sourceMethod: 'inbound_reply_keyword'
                  },
                  { upsert: true }
                ).catch(() => {});
              }
              await Contact.findByIdAndUpdate(matchedLog.contactId, contactUpdate);
            }

            repliesFound++;
          } catch (msgErr) {
            console.warn('[ReplyMonitor] Skipped unreadable IMAP message:', msgErr.message);
          }
        }

        // Persist sync checkpoint only after successful scan
        await User.updateOne(
          { _id: userId },
          { $set: { 'imapSettings.lastSyncedAt': new Date() } }
        );

        await connection.end();
        return {
          checked: recentSlice.length,
          repliesFound,
          autoRepliesFound,
          bouncesFound
        };
      } catch (err) {
        if (connection) {
          try {
            await connection.end();
          } catch {}
        }
        throw err;
      }
    } finally {
      activeUserSyncs.delete(syncKey);
    }
  },

  simulateReply: async ({
    userId,
    logId,
    replyText = 'Thanks for reaching out! Let us schedule a discussion next Tuesday.',
    isAutoReply = false,
    subject = 'Re: Campaign Opportunity'
  }) => {
    const query = userId ? { _id: logId, userId } : { _id: logId };
    const log = await EmailLog.findOne(query);
    if (!log) throw new Error('Email log not found');

    const campaign = await Campaign.findById(log.campaignId);
    const mockMessageId = `mock-reply-${Date.now()}@mailflow.app`;
    const safeReply = sanitizeEmailHtml(String(replyText || ''));

    if (!log.conversationHistory) log.conversationHistory = [];

    if (isAutoReply) {
      log.isAutoReply = true;
      log.autoReplyMessage = safeReply;
      log.replyClassification = 'Out of Office';
      log.conversationHistory.push({
        type: 'inbound_autoreply',
        sender: log.recipientEmail,
        recipient: campaign?.senderEmail || 'sender@mailflow.app',
        subject: `Automatic reply: ${subject}`,
        body: safeReply,
        timestamp: new Date(),
        messageId: mockMessageId
      });
      await log.save();
      return {
        status: log.replyStatus,
        isAutoReply: true,
        classification: 'Out of Office',
        message: 'Automated out-of-office recorded. Follow-up sequence maintained.'
      };
    }

    const simulatedParsed = {
      headers: new Map(),
      subject,
      from: { value: [{ address: log.recipientEmail }] },
      text: replyText
    };
    const { classification } = classifyInboundMessage(simulatedParsed);
    const wasAlreadyReplied = log.replyStatus === 'Replied';

    log.replyStatus = 'Replied';
    log.replyClassification = classification;
    log.repliedAt = log.repliedAt || new Date();
    log.replySnippet = safeReply;
    log.nextFollowUpDate = null;

    if (Array.isArray(log.followUps)) {
      log.followUps.forEach((f) => {
        if (f.status === 'scheduled') f.status = 'cancelled';
      });
    }

    log.conversationHistory.push({
      type: 'inbound_reply',
      sender: log.recipientEmail,
      recipient: campaign?.senderEmail || 'sender@mailflow.app',
      subject: subject.startsWith('Re:') ? subject : `Re: ${subject}`,
      body: safeReply,
      timestamp: new Date(),
      messageId: mockMessageId
    });

    await log.save();

    if (campaign && !wasAlreadyReplied) {
      campaign.replyCount = (campaign.replyCount || 0) + 1;
      campaign.waitingReplyCount = Math.max(0, (campaign.waitingReplyCount || 0) - 1);
      await campaign.save();
    }

    if (log.contactId) {
      await Contact.findByIdAndUpdate(log.contactId, {
        latestReplyStatus: 'Replied',
        lastRepliedAt: new Date()
      });
    }

    return {
      status: 'Replied',
      classification,
      repliedAt: log.repliedAt,
      message: 'Genuine reply recorded! All pending follow-ups for this recipient have been stopped.'
    };
  },

  cancelFollowUpForRecipient: async (logId, userId = null) => {
    const query = userId ? { _id: logId, userId } : { _id: logId };
    const log = await EmailLog.findOne(query);
    if (!log) throw new Error('Email log not found');

    log.nextFollowUpDate = null;
    if (log.replyStatus === 'Follow-up Scheduled' || log.replyStatus === 'Waiting for Reply') {
      log.replyStatus = 'No Reply';
    }

    if (Array.isArray(log.followUps)) {
      log.followUps.forEach((f) => {
        if (f.status === 'scheduled') f.status = 'cancelled';
      });
    }

    await log.save();
    return log;
  }
};
