import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import EmailLog from '../models/EmailLog.js';
import User from '../models/User.js';
import { emailService } from '../services/emailService.js';
import { personalizeContent, personalizeSubject } from '../utils/personalize.js';

const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
let isRedisAvailable = false;
let emailQueue = null;
let queueWorker = null;

// Initialize Redis connection
try {
  const connection = new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
    connectTimeout: 2000,
    retryStrategy: (times) => {
      if (times > 2) {
        return null; // Stop retrying if not found
      }
      return 1000;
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
      await processSingleEmail(campaignId, contactId, logId);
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

  // 3. Suppression List Check (Unsubscribed or Bounced)
  if (contact.isUnsubscribed) {
    emailLog.status = 'failed';
    emailLog.errorMessage = 'Recipient is in suppression list (unsubscribed).';
    await emailLog.save();
    await Campaign.findByIdAndUpdate(campaignId, { $inc: { failedCount: 1 } });
    return;
  }

  if (contact.isBounced) {
    emailLog.status = 'bounced';
    emailLog.errorMessage = `Recipient previously bounced (${contact.bounceReason || 'Hard bounce'}).`;
    await emailLog.save();
    await Campaign.findByIdAndUpdate(campaignId, { $inc: { failedCount: 1 } });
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

  try {
    const fromAddress = `"${campaign.senderName}" <${campaign.senderEmail}>`;

    const result = await emailService.sendEmail({
      from: fromAddress,
      to: contact.email,
      subject: personalizedSubject,
      html: personalizedBody,
      replyTo: campaign.replyTo || undefined,
      smtpSettings
    });

    // Mark as delivered
    emailLog.status = 'delivered';
    emailLog.deliveredAt = new Date();
    emailLog.sentAt = new Date();
    emailLog.smtpMessageId = result.messageId;
    await emailLog.save();

    await Campaign.findByIdAndUpdate(campaignId, {
      $inc: { deliveredCount: 1, sentCount: 1 }
    });

    // Check if all logs for this campaign are delivered/failed, and if so mark campaign completed
    const remainingQueued = await EmailLog.countDocuments({
      campaignId,
      status: 'queued'
    });
    if (remainingQueued === 0) {
      await Campaign.findByIdAndUpdate(campaignId, {
        status: 'completed',
        completedAt: new Date()
      });
    }
  } catch (err) {
    console.error(`[Delivery Error] Failed sending to ${contact.email}:`, err.message);

    emailLog.status = 'failed';
    emailLog.errorMessage = err.message || 'SMTP transmission error';
    emailLog.retryCount = (emailLog.retryCount || 0) + 1;
    await emailLog.save();

    await Campaign.findByIdAndUpdate(campaignId, {
      $inc: { failedCount: 1 }
    });
  }
};

/**
 * Resilient In-Memory Queue processor for when Redis is not running
 */
const runInMemoryBatchQueue = async (campaignId, recipientList) => {
  console.log(`[Batch Processor] Processing ${recipientList.length} recipients in controlled batches...`);
  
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

    await Promise.all(
      batch.map(item => processSingleEmail(campaignId, item.contactId, item.logId))
    );

    if (i + batchSize < recipientList.length) {
      await new Promise(resolve => setTimeout(resolve, delayBetweenBatches));
    }
  }

  // Mark campaign completed
  await Campaign.findByIdAndUpdate(campaignId, {
    status: 'completed',
    completedAt: new Date()
  });
  console.log(`[Batch Processor] Campaign ${campaignId} completed!`);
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

  // Find recipients based on campaign settings
  let contactQuery = { userId: campaign.userId };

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

  for (const contact of contacts) {
    let log = await EmailLog.findOne({ campaignId: campaign._id, recipientEmail: contact.email });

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
