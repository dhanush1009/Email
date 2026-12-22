import EmailLog from '../models/EmailLog.js';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import User from '../models/User.js';
import SuppressionEntry from '../models/SuppressionEntry.js';
import { emailService, classifySmtpError } from './emailService.js';
import { personalizeContent, personalizeSubject, buildUnsubscribeUrl } from '../utils/personalize.js';
import { escapeHtml } from '../utils/sanitizeHtml.js';
import { generateSecureToken } from '../utils/crypto.js';

/**
 * Automated Email Follow-Up Service
 * - Atomic log claiming to avoid overlapping runs sending duplicate follow-ups
 * - Rechecks contact unsubscribe, global suppression, hard bounce, blocked, campaign paused/cancelled, and genuine reply status
 * - Prevents paused/failing rows from starving healthy campaigns
 */
export const followUpService = {
  processDueFollowUps: async ({ userId = null } = {}) => {
    const now = new Date();
    const query = {
      replyStatus: { $in: ['Waiting for Reply', 'Follow-up Scheduled'] },
      nextFollowUpDate: { $lte: now }
    };
    if (userId) {
      query.userId = userId;
    }

    const dueIds = await EmailLog.find(query)
      .sort({ nextFollowUpDate: 1 })
      .select('_id')
      .limit(50)
      .lean();

    if (dueIds.length === 0) return { processed: 0, sent: 0, skipped: 0 };

    let sentCount = 0;
    let skippedCount = 0;

    for (const item of dueIds) {
      // Atomically bump nextFollowUpDate +15m as a temporary lease so concurrent workers skip this log
      const leaseUntil = new Date(Date.now() + 15 * 60 * 1000);
      const log = await EmailLog.findOneAndUpdate(
        {
          _id: item._id,
          replyStatus: { $in: ['Waiting for Reply', 'Follow-up Scheduled'] },
          nextFollowUpDate: { $lte: now }
        },
        { $set: { nextFollowUpDate: leaseUntil } },
        { new: true }
      );

      if (!log) continue;

      try {
        const [campaign, contact] = await Promise.all([
          Campaign.findById(log.campaignId),
          log.contactId ? Contact.findById(log.contactId) : null
        ]);

        if (!campaign || campaign.status === 'cancelled') {
          log.nextFollowUpDate = null;
          await log.save();
          skippedCount++;
          continue;
        }

        // If campaign or follow-up config paused, defer follow-up cleanly (don't starve active queue)
        if (
          campaign.status === 'paused' ||
          !campaign.followUpConfig?.enabled ||
          campaign.followUpConfig?.isPaused
        ) {
          log.nextFollowUpDate = new Date(Date.now() + 30 * 60 * 1000);
          await log.save();
          skippedCount++;
          continue;
        }

        // Never follow up if genuine reply arrived
        if (log.replyStatus === 'Replied' || log.repliedAt) {
          log.nextFollowUpDate = null;
          await log.save();
          skippedCount++;
          continue;
        }

        // Recheck contact suppression & global suppression
        const cleanEmail = String(log.recipientEmail || '').toLowerCase().trim();
        const suppressionHit = await SuppressionEntry.findOne({
          email: cleanEmail,
          $or: [{ scope: 'global' }, { scope: 'user', userId: campaign.userId }]
        }).lean();

        if (contact?.isUnsubscribed || suppressionHit?.reason === 'unsubscribe' || suppressionHit?.reason === 'spam_complaint') {
          log.replyStatus = 'Unsubscribed';
          log.nextFollowUpDate = null;
          await log.save();
          skippedCount++;
          continue;
        }

        if (contact?.isBounced || contact?.isBlocked || contact?.globalSuppressed || suppressionHit) {
          log.replyStatus = 'Bounced';
          log.nextFollowUpDate = null;
          await log.save();
          skippedCount++;
          continue;
        }

        const maxFollowUps = Number(campaign.followUpConfig?.maxFollowUps) || 2;
        const currentCount = log.followUpCount || 0;

        if (currentCount >= maxFollowUps) {
          log.replyStatus = 'No Reply';
          log.nextFollowUpDate = null;
          await log.save();
          skippedCount++;
          continue;
        }

        // Prevent duplicate step dispatch
        const nextStepNumber = currentCount + 1;
        if (log.followUps?.some((f) => f.stepNumber === nextStepNumber && f.status === 'sent')) {
          log.followUpCount = nextStepNumber;
          await log.save();
          skippedCount++;
          continue;
        }

        const sequenceStep = campaign.followUpConfig?.sequences?.find(
          (s) => s.stepNumber === nextStepNumber
        ) || {
          stepNumber: nextStepNumber,
          delayHours: 48,
          subject: 'Following Up – {{originalSubject}}',
          body: 'Hi {{firstName}},\n\nI wanted to follow up on my previous email regarding {{companyName}}.\n\nI would appreciate hearing your thoughts whenever you have a chance.\n\nBest Regards,\n{{senderName}}'
        };

        const user = await User.findById(campaign.userId).select('+smtpSettings.pass +brevoApiKey');
        const smtpSettings = user ? user.getDecryptedSmtpSettings() : {};
        const brevoApiKey = user ? user.getDecryptedBrevoApiKey() : '';

        if (contact && !contact.unsubscribeToken) {
          contact.unsubscribeToken = generateSecureToken(24);
          await contact.save().catch(() => {});
        }

        const contactObj = contact
          ? contact.toObject()
          : {
              _id: log.contactId,
              email: cleanEmail,
              firstName: log.recipientName.split(' ')[0] || 'there',
              lastName: log.recipientName.split(' ').slice(1).join(' ') || '',
              companyName: log.companyName || 'your organization'
            };

        const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
        const unsubscribeUrl = contact ? buildUnsubscribeUrl({ baseUrl, contact, campaign }) : '';

        const rawSubjectTemplate = String(sequenceStep.subject || '').replace(/\{\{\s*originalSubject\s*\}\}/g, () => campaign.subject);
        const followUpSubject = personalizeSubject({ subject: rawSubjectTemplate, contact: contactObj });

        let rawBodyTemplate = String(sequenceStep.body || '')
          .replace(/\{\{\s*originalSubject\s*\}\}/g, () => campaign.subject)
          .replace(/\{\{\s*senderName\s*\}\}/g, () => campaign.senderName);

        const isHtmlBody = /<\/?(?:p|div|span|br|a|table|ul|ol|li|html|body)\b[^>]*>/i.test(rawBodyTemplate);
        if (!isHtmlBody) {
          rawBodyTemplate = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; color: #1e293b; line-height: 1.6;">
            ${rawBodyTemplate
              .split('\n\n')
              .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
              .join('')}
          </div>`;
        }

        const personalizedHtml = personalizeContent({
          template: rawBodyTemplate,
          contact: contactObj,
          campaign,
          logId: log._id.toString(),
          trackingToken: log.trackingToken || '',
          baseUrl
        });

        const headers = {};
        if (log.smtpMessageId) {
          headers['In-Reply-To'] = log.smtpMessageId;
          headers['References'] = log.smtpMessageId;
        }

        const resolvedSenderEmail =
          campaign.senderEmail || smtpSettings.fromEmail || smtpSettings.user || user?.email || '';
        const resolvedSenderName =
          campaign.senderName || smtpSettings.fromName || user?.name || 'MailFlow';
        const fromAddress = `"${resolvedSenderName}" <${resolvedSenderEmail}>`;

        const sendResult = await emailService.sendEmail({
          from: fromAddress,
          to: cleanEmail,
          subject: followUpSubject,
          html: personalizedHtml,
          replyTo: campaign.replyTo || undefined,
          unsubscribeUrl,
          headers,
          smtpSettings,
          brevoApiKey
        });

        // Verify recipient did not reply while SMTP send was in flight before scheduling next step
        const latestLog = await EmailLog.findById(log._id).select('replyStatus repliedAt');
        const repliedMidFlight = latestLog?.replyStatus === 'Replied' || Boolean(latestLog?.repliedAt);

        let nextStatus = 'Follow-up Sent';
        let nextDate = null;
        if (!repliedMidFlight && nextStepNumber < maxFollowUps) {
          const subsequentStep = campaign.followUpConfig?.sequences?.find(
            (s) => s.stepNumber === nextStepNumber + 1
          );
          const nextDelayHours = Number(subsequentStep?.delayHours) || Number(campaign.followUpConfig?.waitHours) || 48;
          nextDate = new Date(Date.now() + nextDelayHours * 3600 * 1000);
          nextStatus = 'Waiting for Reply';
        }

        const updatePayload = {
          $set: {
            followUpCount: nextStepNumber,
            nextFollowUpDate: nextDate
          },
          $push: {
            followUps: {
              stepNumber: nextStepNumber,
              subject: followUpSubject,
              body: personalizedHtml,
              sentAt: new Date(),
              smtpMessageId: sendResult.messageId,
              status: 'sent'
            },
            conversationHistory: {
              type: 'outbound_followup',
              sender: campaign.senderEmail,
              recipient: cleanEmail,
              subject: followUpSubject,
              body: personalizedHtml,
              timestamp: new Date(),
              messageId: sendResult.messageId
            }
          }
        };

        if (!repliedMidFlight) {
          updatePayload.$set.replyStatus = nextStatus;
        }

        await EmailLog.updateOne({ _id: log._id }, updatePayload);

        await Campaign.findByIdAndUpdate(campaign._id, {
          $inc: { followUpSentCount: 1 }
        });

        sentCount++;
      } catch (itemErr) {
        const classified = classifySmtpError(itemErr);
        console.error(`[FollowUpService Error] Failed follow-up for log ${log._id}:`, itemErr.message);

        if (!classified.retryable) {
          await EmailLog.updateOne(
            { _id: log._id },
            {
              $set: {
                nextFollowUpDate: null,
                replyStatus: classified.isRecipientBlocked ? 'Bounced' : 'No Reply',
                errorMessage: itemErr.message
              }
            }
          );
        } else {
          // Back off transient errors 30m so healthy campaigns aren't starved
          await EmailLog.updateOne(
            { _id: log._id },
            { $set: { nextFollowUpDate: new Date(Date.now() + 30 * 60 * 1000) } }
          );
        }
        skippedCount++;
      }
    }

    return { processed: dueIds.length, sent: sentCount, skipped: skippedCount };
  }
};
