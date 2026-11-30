import 'dotenv/config';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import EmailLog from '../models/EmailLog.js';
import User from '../models/User.js';
import { emailService, isEmailBlockedError } from '../services/emailService.js';
import { notificationService } from '../services/notificationService.js';
import { personalizeContent, personalizeSubject, getRawTextContent } from '../utils/personalize.js';

const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
let isRedisAvailable = false;
let emailQueue = null;
let queueWorker = null;

// Initialize Redis connection
try {
  const connection = new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
    connectTimeout: 10000,
    retryStrategy: (times) => {
      if (times > 5) {
        return null;
      }
      return Math.min(times * 1000, 3000);
    }
  });

  connection.on('connect', () => {
    console.log(`[BullMQ] Connected to Redis at ${redisUrl}`);
    isRedisAvailable = true;
  });

  connection.on('error', (err) => {
    isRedisAvailable = false;
  });

  emailQueue = new Queue('mailflow-bulk-email-queue', { connection });

  // Initialize BullMQ Worker
  queueWorker = new Worker(
    'mailflow-bulk-email-queue',
    async (job) => {
      const { campaignId, contactId, logId } = job.data;
      try {
        await processSingleEmail(campaignId, contactId, logId);
      } catch (err) {
        console.error(`[BullMQ Worker Job Error] Failed processing recipient ${contactId} in job ${job.id}:`, err.message);
        // Do not rethrow unhandled errors so subsequent queue jobs continue smoothly without halting
      }
    },
    {
      connection,
      concurrency: 5,
      limiter: {
        max: 20, // 20 emails per second maximum to respect provider rate limits
        duration: 1000
      }
    }
  );

  queueWorker.on('failed', (job, err) => {
    console.error(`[BullMQ Worker Job Failed] ${job.id}:`, err.message);
  });
} catch (err) {
  console.warn('[BullMQ] Redis initialization skipped. Using in-memory resilient fallback queue.');
}

/**
 * Process a single email send with duplicate prevention, suppression check & tracking
 */
export const processSingleEmail = async (campaignId, contactId, logId) => {
  const [campaign, contact, emailLog] = await Promise.all([
    Campaign.findById(campaignId),
    Contact.findById(contactId),
    EmailLog.findById(logId)
  ]);

  if (!campaign || !contact || !emailLog) return;

  // 1. Check if campaign paused or cancelled
  if (campaign.status === 'paused' || campaign.status === 'cancelled') {
    return;
  }

  // 2. Prevent duplicate sends (Requirement 8 & 15)
  if (emailLog.status === 'delivered' || emailLog.status === 'opened') {
    console.log(`[Duplicate Prevented] Skipping ${contact.email} already delivered.`);
    return;
  }

  // Helper to verify campaign completion
  const checkCampaignCompletion = async (cId) => {
    try {
      const remainingQueued = await EmailLog.countDocuments({
        campaignId: cId,
        status: 'queued'
      });
      if (remainingQueued === 0) {
        await Campaign.findByIdAndUpdate(cId, {
          status: 'completed',
          completedAt: new Date()
        });
        console.log(`[Campaign Engine] Campaign ${cId} marked completed (0 queued remaining).`);
      }
    } catch (cErr) {
      console.warn('[Campaign Engine] Completion check warning:', cErr.message);
    }
  };

  // 3. Suppression List & Block List Check (Unsubscribed, Bounced, or Blocked)
  if (contact.isUnsubscribed) {
    emailLog.status = 'failed';
    emailLog.replyStatus = 'Unsubscribed';
    emailLog.errorMessage = 'Recipient is in suppression list (unsubscribed).';
    await emailLog.save();
    await Campaign.findByIdAndUpdate(campaignId, { $inc: { failedCount: 1 } });
    await checkCampaignCompletion(campaignId);
    return;
  }

  if (contact.isBlocked) {
    emailLog.status = 'blocked';
    emailLog.isBlocked = true;
    emailLog.blockedReason = contact.blockedReason || 'Recipient address was previously blocked by mail server';
    emailLog.errorMessage = `Recipient previously blocked (${contact.blockedReason || 'Mailbox rejected'}).`;
    emailLog.replyStatus = 'Bounced';
    await emailLog.save();
    await Campaign.findByIdAndUpdate(campaignId, { $inc: { failedCount: 1, blockedCount: 1 } });
    await checkCampaignCompletion(campaignId);
    return;
  }

  if (contact.isBounced) {
    emailLog.status = 'bounced';
    emailLog.replyStatus = 'Bounced';
    emailLog.errorMessage = `Recipient previously bounced (${contact.bounceReason || 'Hard bounce'}).`;
    await emailLog.save();
    await Campaign.findByIdAndUpdate(campaignId, { $inc: { failedCount: 1 } });
    await checkCampaignCompletion(campaignId);
    return;
  }

  // 3b. Verification Deliverability Safety Guard (Exclude Invalid and Risky by default)
  if (contact.verificationStatus === 'Invalid') {
    emailLog.status = 'failed';
    emailLog.errorMessage = `Recipient excluded: Invalid email address (${contact.verificationReason || 'Failed verification checks'}).`;
    await emailLog.save();
    await Campaign.findByIdAndUpdate(campaignId, { $inc: { failedCount: 1 } });
    await checkCampaignCompletion(campaignId);
    return;
  }

  if (contact.verificationStatus === 'Risky') {
    emailLog.status = 'failed';
    emailLog.errorMessage = `Recipient excluded by default: High-risk/disposable address (${contact.verificationReason || 'Flagged as risky'}).`;
    await emailLog.save();
    await Campaign.findByIdAndUpdate(campaignId, { $inc: { failedCount: 1 } });
    await checkCampaignCompletion(campaignId);
    return;
  }

  // 4. Load sender user & SMTP credentials
  const user = await User.findById(campaign.userId);
  const smtpSettings = user?.smtpSettings || {};

  const baseUrl = process.env.BASE_URL || 'http://localhost:5000';

  // 5. Personalize Subject and Content with dynamic fallbacks
  const personalizedSubject = personalizeSubject({
    subject: campaign.subject,
    contact
  });

  const personalizedBody = personalizeContent({
    template: campaign.body,
    contact,
    campaign,
    logId: emailLog._id.toString(),
    baseUrl
  });

  const rawText = getRawTextContent({
    template: campaign.body,
    contact,
    campaign,
    baseUrl
  });

  try {
    const fromAddress = `"${campaign.senderName}" <${campaign.senderEmail}>`;

    const result = await emailService.sendEmail({
      from: fromAddress,
      to: contact.email,
      subject: personalizedSubject,
      html: personalizedBody,
      text: rawText,
      replyTo: campaign.replyTo || undefined,
      smtpSettings
    });

    // Mark as delivered and set reply/follow-up tracking
    emailLog.status = 'delivered';
    emailLog.replyStatus = 'Waiting for Reply';
    emailLog.deliveredAt = new Date();
    emailLog.sentAt = new Date();
    emailLog.smtpMessageId = result.messageId;
    emailLog.companyName = contact.companyName || contact.company || '';

    // Schedule automatic follow-up (default 48 hours = 2 days)
    if (campaign.followUpConfig?.enabled !== false) {
      const waitHours = Number(campaign.followUpConfig?.waitHours) || 48;
      emailLog.nextFollowUpDate = new Date(Date.now() + waitHours * 3600 * 1000);
    }

    // Record initial message in conversation history
    if (!emailLog.conversationHistory) emailLog.conversationHistory = [];
    emailLog.conversationHistory.push({
      type: 'outbound_initial',
      sender: campaign.senderEmail,
      recipient: contact.email,
      subject: personalizedSubject,
      body: personalizedBody,
      timestamp: new Date(),
      messageId: result.messageId
    });

    await emailLog.save();

    await Campaign.findByIdAndUpdate(campaignId, {
      $inc: {
        deliveredCount: 1,
        sentCount: 1,
        waitingReplyCount: 1,
        followUpScheduledCount: campaign.followUpConfig?.enabled !== false ? 1 : 0
      }
    });

    await checkCampaignCompletion(campaignId);
  } catch (err) {
    const isBlocked = isEmailBlockedError(err);

    if (isBlocked) {
      const blockReason = err.message || err.response || 'Recipient rejected/blocked by mail server (SMTP 550 Blocked)';
      console.error(`[Delivery BLOCKED] 🚨 Email to ${contact.email} was blocked:`, blockReason);

      emailLog.status = 'blocked';
      emailLog.isBlocked = true;
      emailLog.blockedReason = blockReason;
      emailLog.blockedAt = new Date();
      emailLog.errorMessage = blockReason;
      emailLog.replyStatus = 'Bounced';
      await emailLog.save();

      // Flag contact as blocked so future sends skip this address automatically
      contact.isBlocked = true;
      contact.isBounced = true;
      contact.bounceReason = blockReason;
      await contact.save().catch(() => {});

      await Campaign.findByIdAndUpdate(campaignId, {
        $inc: { failedCount: 1, blockedCount: 1 }
      });

      // SUDDEN NOTIFICATION: Real-time SSE browser push + DB record + Alert email
      notificationService.notifyEmailBlocked({
        userId: campaign.userId,
        campaignId: campaign._id,
        campaignName: campaign.name,
        recipientEmail: contact.email,
        reason: blockReason,
        details: err.stack || err.message
      }).catch(notifErr => {
        console.warn('[EmailQueue] Notification dispatch warning:', notifErr.message);
      });

      console.log(`[Continuous Delivery] Recipient ${contact.email} blocked. CONTINUING remaining campaign emails without interruption...`);
    } else {
      console.error(`[Delivery Error] Failed sending to ${contact.email}:`, err.message);

      emailLog.status = 'failed';
      emailLog.errorMessage = err.message || 'SMTP transmission error';
      emailLog.retryCount = (emailLog.retryCount || 0) + 1;
      await emailLog.save();

      await Campaign.findByIdAndUpdate(campaignId, {
        $inc: { failedCount: 1 }
      });
    }

    // Always check for completion so failed/blocked last emails don't leave campaign stuck
    await checkCampaignCompletion(campaignId);
  }
};

/**
 * Resilient In-Memory Queue processor for when Redis is not running
 */
const runInMemoryBatchQueue = async (campaignId, recipientList) => {
  console.log(`[Batch Processor] Processing ${recipientList.length} recipients in controlled batches with continuous delivery...`);
  
  const batchSize = 10;
  const delayBetweenBatches = 800; // 800ms delay between batches

  for (let i = 0; i < recipientList.length; i += batchSize) {
    const batch = recipientList.slice(i, i + batchSize);

    // Check if campaign was paused during loop
    const currentCamp = await Campaign.findById(campaignId);
    if (currentCamp?.status === 'paused' || currentCamp?.status === 'cancelled') {
      console.log(`[Batch Processor] Campaign ${campaignId} paused/cancelled during batch execution.`);
      return;
    }

    // Process batch concurrently, safely catching each item so ONE error NEVER stops the rest!
    await Promise.all(
      batch.map(async (item) => {
        try {
          await processSingleEmail(campaignId, item.contactId, item.logId);
        } catch (itemErr) {
          console.error(`[Batch Worker Exception] Recipient ${item.contactId} error:`, itemErr.message);
          // Catch error cleanly so the other emails in this batch and next batches keep sending!
        }
      })
    );

    if (i + batchSize < recipientList.length) {
      await new Promise(resolve => setTimeout(resolve, delayBetweenBatches));
    }
  }

  // Final check to mark campaign completed
  await Campaign.findByIdAndUpdate(campaignId, {
    status: 'completed',
    completedAt: new Date()
  });
  console.log(`[Batch Processor] Campaign ${campaignId} completed! All available recipients processed.`);
};

/**
 * Dispatch an entire campaign to the background queue worker
 */
export const dispatchCampaign = async (campaignId) => {
  const campaign = await Campaign.findById(campaignId);
  if (!campaign) throw new Error('Campaign not found');

  // Mark status as processing
  campaign.status = 'processing';
  campaign.sentAt = new Date();
  await campaign.save();

  // Find recipients based on campaign settings, excluding suppressed and invalid addresses by default
  let contactQuery = {
    userId: campaign.userId,
    isUnsubscribed: false,
    isBounced: false,
    isBlocked: { $ne: true },
    verificationStatus: { $nin: ['Invalid', 'Risky'] }
  };

  if (campaign.recipientType === 'group' && campaign.group) {
    contactQuery.group = campaign.group;
  }

  const contacts = await Contact.find(contactQuery);

  if (contacts.length === 0) {
    campaign.status = 'completed';
    campaign.completedAt = new Date();
    await campaign.save();
    return { dispatched: 0 };
  }

  campaign.totalRecipients = contacts.length;
  await campaign.save();

  // Create EmailLog entries with duplicate prevention
  const queuePayloads = [];
  const seenEmails = new Set();

  for (const contact of contacts) {
    const cleanEmail = String(contact.email || '').toLowerCase().trim();
    if (!cleanEmail || seenEmails.has(cleanEmail)) continue;
    seenEmails.add(cleanEmail);

    let log = await EmailLog.findOne({ campaignId: campaign._id, recipientEmail: cleanEmail });

    if (!log) {
      log = await EmailLog.create({
        campaignId: campaign._id,
        userId: campaign.userId,
        contactId: contact._id,
        recipientEmail: contact.email,
        recipientName: [contact.firstName, contact.lastName].filter(Boolean).join(' ') || contact.email,
        status: 'queued',
        trackingToken: Math.random().toString(36).substring(2, 15)
      });
    }

    queuePayloads.push({
      campaignId: campaign._id.toString(),
      contactId: contact._id.toString(),
      logId: log._id.toString()
    });
  }

  // If BullMQ + Redis is connected, queue via BullMQ
  if (isRedisAvailable && emailQueue) {
    for (const item of queuePayloads) {
      await emailQueue.add('send-email', item, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 }
      });
    }
    console.log(`[BullMQ] Enqueued ${queuePayloads.length} jobs for campaign ${campaignId}`);
  } else {
    // Run resilient asynchronous batch worker
    setImmediate(() => {
      runInMemoryBatchQueue(campaignId, queuePayloads);
    });
  }

  return { dispatched: queuePayloads.length };
};
