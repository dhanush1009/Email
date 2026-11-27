import EmailLog from '../models/EmailLog.js';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import User from '../models/User.js';
import { emailService } from './emailService.js';
import { personalizeContent, personalizeSubject } from '../utils/personalize.js';

/**
 * Automated Email Follow-Up Service
 * Checks due follow-ups every 30-60 seconds, enforces business rules:
 * - Cancels if recipient replied
 * - Cancels if unsubscribed or bounced
 * - Personalizes follow-up content & subject
 * - Thread-linking via In-Reply-To and References
 * - Advances sequence up to max follow-up count
 */

export const followUpService = {
  /**
   * Process all due follow-ups across all active campaigns
   */
  processDueFollowUps: async () => {
    const now = new Date();

    // Query candidate logs due for follow-up
    const dueLogs = await EmailLog.find({
      replyStatus: { $in: ['Waiting for Reply', 'Follow-up Scheduled'] },
      nextFollowUpDate: { $lte: now }
    }).limit(50);

    if (dueLogs.length === 0) return { processed: 0, sent: 0, skipped: 0 };

    console.log(`[FollowUpService] Found ${dueLogs.length} recipients due for automated follow-up check.`);
    let sentCount = 0;
    let skippedCount = 0;

    for (const log of dueLogs) {
      try {
        const [campaign, contact] = await Promise.all([
          Campaign.findById(log.campaignId),
          Contact.findById(log.contactId)
        ]);

        if (!campaign) {
          log.nextFollowUpDate = null;
          await log.save();
          skippedCount++;
          continue;
        }

        // Rule 1: Check if campaign follow-ups disabled or paused
        if (!campaign.followUpConfig?.enabled || campaign.followUpConfig?.isPaused) {
          skippedCount++;
          continue;
        }

        // Rule 2: Never send follow-up if recipient already replied
        if (log.replyStatus === 'Replied' || log.repliedAt) {
          log.nextFollowUpDate = null;
          await log.save();
          skippedCount++;
          continue;
        }

        // Rule 3: Never send follow-up if contact is unsubscribed or bounced
        if (contact?.isUnsubscribed || contact?.isBounced) {
          log.replyStatus = contact.isUnsubscribed ? 'Unsubscribed' : 'Bounced';
          log.nextFollowUpDate = null;
          await log.save();
          skippedCount++;
          continue;
        }

        // Rule 4: Check max follow-up count
        const maxFollowUps = Number(campaign.followUpConfig?.maxFollowUps) || 2;
        const currentCount = log.followUpCount || 0;

        if (currentCount >= maxFollowUps) {
          log.replyStatus = 'No Reply';
          log.nextFollowUpDate = null;
          await log.save();
          skippedCount++;
          continue;
        }

        // Determine step configuration
        const nextStepNumber = currentCount + 1;
        const sequenceStep = campaign.followUpConfig?.sequences?.find(
          (s) => s.stepNumber === nextStepNumber
        ) || {
          stepNumber: nextStepNumber,
          delayHours: 48,
          subject: 'Following Up – {{originalSubject}}',
          body: 'Hi {{firstName}},\n\nI wanted to follow up on my previous email regarding {{companyName}}.\n\nI would appreciate hearing your thoughts whenever you have a chance.\n\nBest Regards,\n{{senderName}}'
        };

        // Prepare context for personalization
        const user = await User.findById(campaign.userId);
        const contactObj = contact ? contact.toObject() : {
          email: log.recipientEmail,
          firstName: log.recipientName.split(' ')[0] || 'there',
          lastName: log.recipientName.split(' ')[1] || '',
          companyName: log.companyName || 'your organization'
        };

        contactObj.originalSubject = campaign.subject;
        contactObj.senderName = campaign.senderName;

        const baseUrl = process.env.BASE_URL || 'http://localhost:5000';

        // Personalize Follow-up Subject & Body
        let followUpSubject = sequenceStep.subject.replace('{{originalSubject}}', campaign.subject);
        followUpSubject = personalizeSubject({ subject: followUpSubject, contact: contactObj });

        let followUpBody = sequenceStep.body
          .replace('{{originalSubject}}', campaign.subject)
          .replace('{{senderName}}', campaign.senderName);

        // Convert line breaks to paragraphs if plain text
        if (!followUpBody.includes('<p>') && !followUpBody.includes('<div>')) {
          followUpBody = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; color: #1e293b; line-height: 1.6;">
            ${followUpBody.split('\n\n').map(p => `<p>${p.replace(/\n/g, '<br/>')}</p>`).join('')}
          </div>`;
        }

        const personalizedHtml = personalizeContent({
          template: followUpBody,
          contact: contactObj,
          campaign,
          logId: log._id.toString(),
          baseUrl
        });

        // Thread headers: In-Reply-To and References to keep email thread grouped
        const headers = {};
        if (log.smtpMessageId) {
          headers['In-Reply-To'] = log.smtpMessageId;
          headers['References'] = log.smtpMessageId;
        }

        const fromAddress = `"${campaign.senderName}" <${campaign.senderEmail}>`;
        const smtpSettings = user?.smtpSettings || {};

        console.log(`[FollowUpService] Dispatching follow-up #${nextStepNumber} to ${log.recipientEmail}...`);

        const sendResult = await emailService.sendEmail({
          from: fromAddress,
          to: log.recipientEmail,
          subject: followUpSubject,
          html: personalizedHtml,
          replyTo: campaign.replyTo || undefined,
          headers,
          smtpSettings
        });

        // Update log state
        log.followUpCount = nextStepNumber;
        log.replyStatus = 'Follow-up Sent';

        if (!log.followUps) log.followUps = [];
        log.followUps.push({
          stepNumber: nextStepNumber,
          subject: followUpSubject,
          body: personalizedHtml,
          sentAt: new Date(),
          smtpMessageId: sendResult.messageId,
          status: 'sent'
        });

        if (!log.conversationHistory) log.conversationHistory = [];
        log.conversationHistory.push({
          type: 'outbound_followup',
          sender: campaign.senderEmail,
          recipient: log.recipientEmail,
          subject: followUpSubject,
          body: personalizedHtml,
          timestamp: new Date(),
          messageId: sendResult.messageId
        });

        // Schedule subsequent step if remaining
        if (nextStepNumber < maxFollowUps) {
          const subsequentStep = campaign.followUpConfig?.sequences?.find(
            (s) => s.stepNumber === nextStepNumber + 1
          );
          const nextDelayHours = Number(subsequentStep?.delayHours) || Number(campaign.followUpConfig?.waitHours) || 48;
          log.nextFollowUpDate = new Date(Date.now() + nextDelayHours * 3600 * 1000);
          log.replyStatus = 'Waiting for Reply';
        } else {
          // Reached final follow-up step
          log.nextFollowUpDate = null;
        }

        await log.save();

        // Update Campaign counts
        await Campaign.findByIdAndUpdate(campaign._id, {
          $inc: { followUpSentCount: 1 }
        });

        sentCount++;
      } catch (itemErr) {
        console.error(`[FollowUpService Error] Failed follow-up for log ${log._id}:`, itemErr.message);
        skippedCount++;
      }
    }

    return { processed: dueLogs.length, sent: sentCount, skipped: skippedCount };
  }
};
