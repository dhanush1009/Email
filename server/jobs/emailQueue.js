import 'dotenv/config';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import EmailLog from '../models/EmailLog.js';
import User from '../models/User.js';
import SuppressionEntry from '../models/SuppressionEntry.js';
import DeadLetterJob from '../models/DeadLetterJob.js';
import { emailService, classifySmtpError, detectProviderProfile } from '../services/emailService.js';
import { notificationService } from '../services/notificationService.js';
import { personalizeContent, personalizeSubject, getRawTextContent, buildUnsubscribeUrl } from '../utils/personalize.js';
import { generateSecureToken } from '../utils/crypto.js';
import { escapeRegex } from '../utils/validators.js';

export const normalizeRedisUrl = (raw) => {
  let val = String(raw || '').trim().replace(/^["']|["']$/g, '');
  if (!val) return 'redis://127.0.0.1:6379';
  const hasTlsFlag = /--tls\b/i.test(val);
  const urlMatch = val.match(/rediss?:\/\/[^\s"']+/i);
  if (urlMatch) {
    val = urlMatch[0];
  }
  if (/^redis:\/\//i.test(val) && (hasTlsFlag || /\.upstash\.io\b/i.test(val))) {
    val = val.replace(/^redis:\/\//i, 'rediss://');
  }
  return val;
};

const redisUrl = normalizeRedisUrl(process.env.REDIS_URL);
let isRedisAvailable = false;
let redisClient = null;
let emailQueue = null;
let queueWorker = null;
let lastRedisError = '';

const checkCampaignCompletion = async (campaignId) => {
  try {
    const remaining = await EmailLog.countDocuments({
      campaignId,
      status: { $in: ['queued', 'sending'] }
    });
    if (remaining === 0) {
      await Campaign.findOneAndUpdate(
        { _id: campaignId, status: 'processing' },
        { status: 'completed', completedAt: new Date() }
      );
      console.log(`[Campaign Engine] Campaign ${campaignId} marked completed (0 remaining).`);
    }
  } catch (err) {
    console.warn('[Campaign Engine] Completion check warning:', err.message);
  }
};

export const getQueueHealthStatus = () => {
  const inMemoryFallbackEnabled =
    process.env.NODE_ENV !== 'production' || process.env.ALLOW_IN_MEMORY_QUEUE_FALLBACK === 'true';

  const mode = isRedisAvailable
    ? 'bullmq-redis'
    : process.env.NODE_ENV !== 'production'
    ? 'dev-in-memory'
    : process.env.ALLOW_IN_MEMORY_QUEUE_FALLBACK === 'true'
    ? 'in-memory-fallback'
    : 'degraded-paused';

  return {
    redisConnected: isRedisAvailable,
    queueInitialized: Boolean(emailQueue),
    workerRunning: Boolean(queueWorker),
    fallbackEnabled: inMemoryFallbackEnabled,
    mode,
    lastError: lastRedisError || null
  };
};

let quotaExceeded = false;
let isShuttingDown = false;

export const getRedisClient = () => (isRedisAvailable ? redisClient : null);

export const closeQueueConnections = async () => {
  isShuttingDown = true;
  quotaExceeded = true;
  try { await queueWorker?.close(true); } catch (_) {}
  try { await emailQueue?.close(); } catch (_) {}
  try { redisClient?.disconnect(false); } catch (_) {}
};

/**
 * Recover unfinished jobs when Redis reconnects after downtime or backend restart
 */
export const recoverUnfinishedQueueJobs = async () => {
  if (!isRedisAvailable || !emailQueue) return { recovered: 0 };
  try {
    // Release stale 'sending' claims older than 10 minutes as ambiguous/queued reconciliation
    const tenMinsAgo = new Date(Date.now() - 10 * 60 * 1000);
    const staleSending = await EmailLog.find({
      status: 'sending',
      updatedAt: { $lte: tenMinsAgo }
    }).limit(200);

    for (const stale of staleSending) {
      stale.ambiguousDelivery = true;
      stale.status = 'failed';
      stale.errorClassification = 'transient';
      stale.errorMessage = 'Worker terminated mid-send; marked for manual reconciliation to prevent duplicate email.';
      await stale.save();

      await DeadLetterJob.create({
        campaignId: stale.campaignId,
        userId: stale.userId,
        contactId: stale.contactId,
        logId: stale._id,
        recipientEmail: stale.recipientEmail,
        errorType: 'ambiguous',
        errorMessage: stale.errorMessage
      }).catch(() => {});
    }

    const processingCampaigns = await Campaign.find({ status: 'processing' }).select('_id');
    let recovered = 0;
    for (const camp of processingCampaigns) {
      const queuedLogs = await EmailLog.find({ campaignId: camp._id, status: 'queued' }).limit(500);
      for (const log of queuedLogs) {
        if (!log.contactId) continue;
        await emailQueue.add(
          'send-email',
          {
            campaignId: camp._id.toString(),
            contactId: log.contactId.toString(),
            logId: log._id.toString()
          },
          {
            jobId: `camp_${camp._id}_rec_${log.contactId}_log_${log._id}`,
            attempts: 4,
            backoff: { type: 'exponential', delay: 5000 },
            removeOnComplete: 500,
            removeOnFail: 500
          }
        );
        recovered++;
      }
      if (queuedLogs.length === 0) {
        await checkCampaignCompletion(camp._id);
      }
    }

    if (recovered > 0) {
      console.log(`[BullMQ Recovery] Re-enqueued ${recovered} queued email job(s) after Redis reconnect.`);
    }
    return { recovered, staleAmbiguous: staleSending.length };
  } catch (err) {
    console.warn('[BullMQ Recovery Warning]:', err.message);
    return { recovered: 0 };
  }
};

// Initialize Redis & BullMQ Worker safely (only spin up Worker after Redis ping passes)
try {
  const connection = new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    connectTimeout: 10000,
    ...(redisUrl.startsWith('rediss://') ? { tls: {} } : {}),
    retryStrategy: (times) => (quotaExceeded || isShuttingDown ? null : Math.min(times * 1500, 15000))
  });
  redisClient = connection;

  let lastRedisLogAt = 0;
  var markRedisUnavailable = (source, err) => {
    const msg = err?.message || String(err || '');
    isRedisAvailable = false;
    lastRedisError = msg;

    const now = Date.now();
    if (now - lastRedisLogAt > 60000) {
      lastRedisLogAt = now;
      console.warn(`[BullMQ ${source} Warning]: ${msg}`);
    }

    if (/max requests limit exceeded|READONLY|NOPERM/i.test(msg)) {
      quotaExceeded = true;
      if (queueWorker) {
        const workerRef = queueWorker;
        queueWorker = null;
        workerRef.close(true).catch(() => {});
      }
      if (emailQueue) {
        const queueRef = emailQueue;
        emailQueue = null;
        queueRef.close().catch(() => {});
      }
      if (redisClient) {
        try { redisClient.disconnect(false); } catch (_) {}
      }
    }
  };
  const handleRedisQuotaOrConnError = markRedisUnavailable;

  connection.on('error', (err) => handleRedisQuotaOrConnError('Redis', err));

  connection.on('close', () => {
    isRedisAvailable = false;
    if (!isShuttingDown && !lastRedisError) {
      lastRedisError = 'Redis connection closed';
    }
  });

  connection.on('ready', async () => {
    if (isShuttingDown || quotaExceeded) return;
    try {
      await connection.ping();
    } catch (pingErr) {
      handleRedisQuotaOrConnError('Ping', pingErr);
      return;
    }

    if (isShuttingDown || quotaExceeded) return;

    const safeDisplay = redisUrl.replace(/:[^:@]+@/, ':****@');
    console.log(`[BullMQ] Connected to Redis at ${safeDisplay}`);
    isRedisAvailable = true;
    lastRedisError = '';

    if (!emailQueue) {
      emailQueue = new Queue('mailflow-bulk-email-queue', { connection });
      emailQueue.on('error', (err) => handleRedisQuotaOrConnError('Queue', err));
    }

    if (!queueWorker) {
      queueWorker = new Worker(
        'mailflow-bulk-email-queue',
        async (job) => {
          const { campaignId, contactId, logId } = job.data;
          const attempt = (job.attemptsMade || 0) + 1;
          const maxAttempts = job.opts?.attempts || 4;
          await processSingleEmail(campaignId, contactId, logId, { attempt, maxAttempts, isBullMq: true });
        },
        {
          connection,
          concurrency: 3,
          drainDelay: 120, // Low idle polling overhead (~1 per 2 min) to preserve Upstash free-tier quota
          stalledInterval: 300000, // Check stalled jobs every 5 minutes to stay well under 500k req/month
          limiter: {
            max: 5, // Conservative global limiter per second (provider profile further enforces per-account quotas)
            duration: 1000
          }
        }
      );

      queueWorker.on('error', (err) => handleRedisQuotaOrConnError('Worker', err));

      queueWorker.on('failed', (job, err) => {
        console.error(`[BullMQ Worker Job Failed] ${job?.id}:`, err.message);
      });
    }

    setTimeout(() => {
      if (!isShuttingDown && !quotaExceeded && isRedisAvailable) {
        recoverUnfinishedQueueJobs().catch(() => {});
      }
    }, 1500);
  });
} catch (err) {
  lastRedisError = err.message;
  console.warn('[BullMQ] Redis initialization failed:', err.message);
}

/**
 * Process a single email send with atomic claiming, global/user suppression check,
 * rate-limit handling, and permanent vs transient failure handling.
 */
export const processSingleEmail = async (
  campaignId,
  contactId,
  logId,
  { attempt = 1, maxAttempts = 4, isBullMq = false } = {}
) => {
  const campaign = await Campaign.findById(campaignId);
  if (!campaign) return;

  if (campaign.status === 'paused' || campaign.status === 'cancelled') {
    return;
  }

  // Atomic recipient-level claim: prevents concurrent workers from sending duplicates
  const claimedLog = await EmailLog.findOneAndUpdate(
    {
      _id: logId,
      campaignId,
      status: 'queued',
      ambiguousDelivery: { $ne: true }
    },
    {
      $set: {
        status: 'sending',
        idempotencyKey: `${campaignId}:${contactId}`
      }
    },
    { new: true }
  );

  if (!claimedLog) {
    // Already sending, delivered, opened, clicked, or permanently failed
    return;
  }

  const contact = await Contact.findById(contactId);
  if (!contact) {
    claimedLog.status = 'failed';
    claimedLog.errorClassification = 'permanent';
    claimedLog.errorMessage = 'Recipient contact record missing.';
    await claimedLog.save();
    await checkCampaignCompletion(campaignId);
    return;
  }

  // Ensure contact has secure random unsubscribeToken
  if (!contact.unsubscribeToken) {
    contact.unsubscribeToken = generateSecureToken(24);
    await contact.save().catch(() => {});
  }

  const markSuppressedOrBlocked = async ({ status, replyStatus, reason, incrementBlocked = false }) => {
    claimedLog.status = status;
    claimedLog.replyStatus = replyStatus;
    claimedLog.errorClassification = 'permanent';
    claimedLog.errorMessage = reason;
    if (incrementBlocked) {
      claimedLog.isBlocked = true;
      claimedLog.blockedReason = reason;
    }
    await claimedLog.save();
    const incFields = incrementBlocked ? { failedCount: 1, blockedCount: 1 } : { failedCount: 1 };
    await Campaign.findByIdAndUpdate(campaignId, { $inc: incFields });
    await checkCampaignCompletion(campaignId);
  };

  // Suppression checks: Contact flags + SuppressionEntry (user & global)
  const cleanEmail = String(contact.email || '').toLowerCase().trim();
  const suppressionHit = await SuppressionEntry.findOne({
    email: cleanEmail,
    $or: [
      { scope: 'global' },
      { scope: 'user', userId: campaign.userId }
    ]
  }).lean();

  if (contact.isUnsubscribed || suppressionHit?.reason === 'unsubscribe' || suppressionHit?.reason === 'spam_complaint') {
    await markSuppressedOrBlocked({
      status: 'failed',
      replyStatus: 'Unsubscribed',
      reason: 'Recipient is on suppression list (unsubscribed).'
    });
    return;
  }

  if (contact.globalSuppressed || suppressionHit) {
    await markSuppressedOrBlocked({
      status: 'failed',
      replyStatus: 'Bounced',
      reason: `Suppressed email (${suppressionHit?.reason || contact.suppressionSource || 'global suppression'}).`
    });
    return;
  }

  if (contact.isBlocked) {
    await markSuppressedOrBlocked({
      status: 'blocked',
      replyStatus: 'Bounced',
      reason: contact.blockedReason || 'Recipient address previously rejected by mail server.',
      incrementBlocked: true
    });
    return;
  }

  if (contact.isBounced) {
    await markSuppressedOrBlocked({
      status: 'bounced',
      replyStatus: 'Bounced',
      reason: `Recipient previously bounced (${contact.bounceReason || 'Hard bounce'}).`
    });
    return;
  }

  if (contact.verificationStatus === 'Invalid' || contact.verificationStatus === 'Risky') {
    await markSuppressedOrBlocked({
      status: 'failed',
      replyStatus: 'Email Sent',
      reason: `Excluded by verification guard (${contact.verificationStatus}: ${contact.verificationReason || 'Not deliverable'}).`
    });
    return;
  }

  // Load sender user WITH decrypted SMTP & Brevo API credentials
  const user = await User.findById(campaign.userId).select('+smtpSettings.pass +brevoApiKey');
  const smtpSettings = user ? user.getDecryptedSmtpSettings() : {};
  const brevoApiKey = user ? user.getDecryptedBrevoApiKey() : '';
  const baseUrl = process.env.BASE_URL || 'http://localhost:5000';

  const resolvedSenderEmail =
    campaign.senderEmail || smtpSettings.fromEmail || smtpSettings.user || user?.email || '';
  const resolvedSenderName =
    campaign.senderName || smtpSettings.fromName || user?.name || 'MailFlow';

  if (!resolvedSenderEmail) {
    await markSuppressedOrBlocked({
      status: 'failed',
      replyStatus: 'Email Sent',
      reason: 'Missing sender From Email in campaign and SMTP settings.'
    });
    return;
  }

  const unsubscribeUrl = buildUnsubscribeUrl({ baseUrl, contact, campaign });
  const personalizedSubject = personalizeSubject({ subject: campaign.subject, contact });
  const personalizedBody = personalizeContent({
    template: campaign.body,
    contact,
    campaign,
    logId: claimedLog._id.toString(),
    trackingToken: claimedLog.trackingToken || '',
    baseUrl
  });
  const rawText = getRawTextContent({
    template: campaign.body,
    contact,
    campaign,
    baseUrl
  });

  try {
    const fromAddress = `"${resolvedSenderName}" <${resolvedSenderEmail}>`;

    const result = await emailService.sendEmail({
      from: fromAddress,
      to: cleanEmail,
      subject: personalizedSubject,
      html: personalizedBody,
      text: rawText,
      replyTo: campaign.replyTo || undefined,
      unsubscribeUrl,
      smtpSettings,
      brevoApiKey
    });

    claimedLog.status = 'delivered';
    claimedLog.replyStatus = 'Waiting for Reply';
    claimedLog.deliveredAt = new Date();
    claimedLog.sentAt = new Date();
    claimedLog.smtpMessageId = result.messageId;
    claimedLog.companyName = contact.companyName || contact.company || '';
    claimedLog.errorClassification = 'none';
    claimedLog.errorMessage = '';

    if (campaign.followUpConfig?.enabled !== false) {
      const waitHours = Number(campaign.followUpConfig?.waitHours) || 48;
      claimedLog.nextFollowUpDate = new Date(Date.now() + waitHours * 3600 * 1000);
    }

    if (!claimedLog.conversationHistory) claimedLog.conversationHistory = [];
    claimedLog.conversationHistory.push({
      type: 'outbound_initial',
      sender: campaign.senderEmail,
      recipient: cleanEmail,
      subject: personalizedSubject,
      body: personalizedBody,
      timestamp: new Date(),
      messageId: result.messageId
    });

    await claimedLog.save();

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
    const classified = classifySmtpError(err);

    // Handle Quota / Temporary Rate-Limit or Transient SMTP error with retry if attempts remain
    if (classified.retryable && isBullMq && attempt < maxAttempts) {
      claimedLog.status = 'queued';
      claimedLog.errorClassification = 'transient';
      claimedLog.errorMessage = `Retry ${attempt}/${maxAttempts}: ${err.message}`;
      claimedLog.retryCount = (claimedLog.retryCount || 0) + 1;
      await claimedLog.save();
      // Re-throw so BullMQ retries with exponential backoff
      throw err;
    }

    if (classified.isRecipientBlocked) {
      const blockReason = err.message || err.response || 'Recipient rejected by remote mail server (SMTP 550)';
      claimedLog.status = 'blocked';
      claimedLog.isBlocked = true;
      claimedLog.blockedReason = blockReason;
      claimedLog.blockedAt = new Date();
      claimedLog.errorMessage = blockReason;
      claimedLog.errorClassification = 'permanent';
      claimedLog.replyStatus = 'Bounced';
      await claimedLog.save();

      contact.isBlocked = true;
      contact.isBounced = true;
      contact.bounceReason = blockReason;
      await contact.save().catch(() => {});

      await SuppressionEntry.findOneAndUpdate(
        { email: cleanEmail, scope: 'user', userId: campaign.userId },
        {
          email: cleanEmail,
          scope: 'user',
          userId: campaign.userId,
          reason: 'hard_bounce',
          sourceCampaignId: campaign._id,
          sourceContactId: contact._id,
          sourceMethod: 'smtp_bounce',
          details: blockReason
        },
        { upsert: true }
      ).catch(() => {});

      await DeadLetterJob.create({
        campaignId: campaign._id,
        userId: campaign.userId,
        contactId: contact._id,
        logId: claimedLog._id,
        recipientEmail: cleanEmail,
        errorType: 'permanent',
        errorCode: String(err.responseCode || err.code || '550'),
        errorMessage: blockReason,
        attempts: attempt
      }).catch(() => {});

      await Campaign.findByIdAndUpdate(campaignId, {
        $inc: { failedCount: 1, blockedCount: 1 }
      });

      notificationService
        .notifyEmailBlocked({
          userId: campaign.userId,
          campaignId: campaign._id,
          campaignName: campaign.name,
          recipientEmail: cleanEmail,
          reason: blockReason
        })
        .catch(() => {});
    } else {
      claimedLog.status = 'failed';
      claimedLog.errorClassification = classified.classification;
      claimedLog.errorMessage = err.message || 'SMTP transmission failed';
      claimedLog.retryCount = (claimedLog.retryCount || 0) + 1;
      await claimedLog.save();

      await DeadLetterJob.create({
        campaignId: campaign._id,
        userId: campaign.userId,
        contactId: contact._id,
        logId: claimedLog._id,
        recipientEmail: cleanEmail,
        errorType: classified.retryable ? 'transient_exhausted' : 'permanent',
        errorCode: String(err.responseCode || err.code || ''),
        errorMessage: claimedLog.errorMessage,
        attempts: attempt
      }).catch(() => {});

      await Campaign.findByIdAndUpdate(campaignId, {
        $inc: { failedCount: 1 }
      });

      // Auto-pause campaign on fatal authentication error or sender daily sending limit so valid leads can be retried cleanly
      if (classified.isAuthError || classified.isSenderLimit) {
        await Campaign.findByIdAndUpdate(campaignId, { status: 'paused' });
        console.error(
          `[Campaign Auto-Paused] ${classified.isSenderLimit ? 'Sender daily limit reached' : 'SMTP authentication error'} in campaign ${campaignId}: ${err.message}`
        );
      }
    }

    await checkCampaignCompletion(campaignId);
  }
};

/**
 * Local development in-memory batch processor ONLY when Redis is unavailable and NODE_ENV !== 'production'
 */
const runInMemoryBatchQueue = async (campaignId, recipientList) => {
  console.log(`[Dev In-Memory Queue] Processing ${recipientList.length} recipients locally...`);
  const batchSize = 5;
  const delayBetweenBatches = 1000;

  for (let i = 0; i < recipientList.length; i += batchSize) {
    const currentCamp = await Campaign.findById(campaignId).select('status');
    if (!currentCamp || currentCamp.status === 'paused' || currentCamp.status === 'cancelled') {
      return;
    }

    const batch = recipientList.slice(i, i + batchSize);
    await Promise.all(
      batch.map((item) =>
        processSingleEmail(campaignId, item.contactId, item.logId, {
          attempt: 1,
          maxAttempts: 1,
          isBullMq: false
        }).catch((err) => {
          console.error(`[Dev Queue Error] ${item.contactId}:`, err.message);
        })
      )
    );

    if (i + batchSize < recipientList.length) {
      await new Promise((resolve) => setTimeout(resolve, delayBetweenBatches));
    }
  }

  await checkCampaignCompletion(campaignId);
};

/**
 * Atomically dispatch a campaign to BullMQ + Upstash Redis (or dev/explicit in-memory fallback)
 */
export const dispatchCampaign = async (
  campaignId,
  { allowedFromStatuses = ['draft', 'scheduled', 'paused', 'failed', 'completed'], onlyQueuedLogs = false } = {}
) => {
  const allowInMemoryFallback =
    process.env.NODE_ENV !== 'production' || process.env.ALLOW_IN_MEMORY_QUEUE_FALLBACK === 'true';

  // In production, refuse to run ephemeral in-memory queue when Redis is down unless explicitly opted in
  if (!allowInMemoryFallback && (!isRedisAvailable || !emailQueue)) {
    const err = new Error('Redis queue is currently unavailable. Dispatch paused safely; no emails were sent.');
    err.statusCode = 503;
    throw err;
  }

  const prevCampaignDoc = await Campaign.findById(campaignId).select('status sentCount').lean();
  const rollbackStatus = prevCampaignDoc?.sentCount > 0 ? 'paused' : (prevCampaignDoc?.status === 'scheduled' ? 'scheduled' : 'draft');

  const dispatchLockId = generateSecureToken(12);

  // Atomic campaign state claim prevents duplicate concurrent dispatches
  const campaign = await Campaign.findOneAndUpdate(
    {
      _id: campaignId,
      status: { $in: allowedFromStatuses }
    },
    {
      $set: {
        status: 'processing',
        dispatchLockId,
        lastDispatchAt: new Date(),
        sentAt: new Date()
      }
    },
    { new: true }
  );

  if (!campaign) {
    const existing = await Campaign.findById(campaignId).select('status');
    if (!existing) {
      const notFoundErr = new Error('Campaign not found');
      notFoundErr.statusCode = 404;
      throw notFoundErr;
    }
    const conflictErr = new Error(`Campaign cannot be dispatched while status is "${existing.status}".`);
    conflictErr.statusCode = 409;
    throw conflictErr;
  }

  const user = await User.findById(campaign.userId).select('+smtpSettings.pass');
  const providerProfile = detectProviderProfile(user ? user.getDecryptedSmtpSettings() : {});

  const queuePayloads = [];

  if (onlyQueuedLogs) {
    const queuedLogs = await EmailLog.find({ campaignId: campaign._id, status: 'queued' });
    for (const log of queuedLogs) {
      if (!log.contactId) continue;
      queuePayloads.push({
        campaignId: campaign._id.toString(),
        contactId: log.contactId.toString(),
        logId: log._id.toString()
      });
    }
  } else {
    const contactQuery = {
      userId: campaign.userId,
      isUnsubscribed: false,
      isBounced: false,
      isBlocked: { $ne: true },
      globalSuppressed: { $ne: true },
      verificationStatus: { $nin: ['Invalid', 'Risky'] }
    };

    if (campaign.recipientType === 'group' && String(campaign.group || '').trim()) {
      contactQuery.group = { $regex: new RegExp(`^${escapeRegex(String(campaign.group).trim())}$`, 'i') };
    } else if (campaign.recipientType === 'category' && String(campaign.category || '').trim()) {
      contactQuery.category = { $regex: new RegExp(`^${escapeRegex(String(campaign.category).trim())}$`, 'i') };
    }

    const contacts = await Contact.find(contactQuery);

    if (contacts.length === 0) {
      await Campaign.findOneAndUpdate(
        { _id: campaign._id, dispatchLockId },
        { $set: { status: rollbackStatus } }
      );
      const targetLabel =
        campaign.recipientType === 'group' && campaign.group
          ? `group "${campaign.group}"`
          : campaign.recipientType === 'category' && campaign.category
          ? `category "${campaign.category}"`
          : 'your audience';
      const noContactsErr = new Error(`No eligible contacts found in ${targetLabel}. Add or assign contacts first.`);
      noContactsErr.statusCode = 400;
      throw noContactsErr;
    }

    // Check global + per-user suppression list once in bulk
    const cleanEmails = contacts.map((c) => String(c.email || '').toLowerCase().trim()).filter(Boolean);
    const suppressedDocs = await SuppressionEntry.find({
      email: { $in: cleanEmails },
      $or: [{ scope: 'global' }, { scope: 'user', userId: campaign.userId }]
    })
      .select('email')
      .lean();
    const suppressedSet = new Set(suppressedDocs.map((s) => s.email));

    const eligibleContacts = contacts.filter((c) => !suppressedSet.has(String(c.email || '').toLowerCase().trim()));
    campaign.totalRecipients = eligibleContacts.length;
    await campaign.save();

    if (eligibleContacts.length === 0) {
      await Campaign.findOneAndUpdate(
        { _id: campaign._id, dispatchLockId },
        { $set: { status: rollbackStatus } }
      );
      const suppressedErr = new Error('All matching contacts in the selected audience are on the suppression list.');
      suppressedErr.statusCode = 400;
      throw suppressedErr;
    }

    const seenEmails = new Set();

    for (const contact of eligibleContacts) {
      const cleanEmail = String(contact.email || '').toLowerCase().trim();
      if (!cleanEmail || seenEmails.has(cleanEmail)) continue;
      seenEmails.add(cleanEmail);

      if (!contact.unsubscribeToken) {
        contact.unsubscribeToken = generateSecureToken(24);
        await contact.save().catch(() => {});
      }

      let log = await EmailLog.findOne({ campaignId: campaign._id, recipientEmail: cleanEmail });

      if (!log) {
        log = await EmailLog.create({
          campaignId: campaign._id,
          userId: campaign.userId,
          contactId: contact._id,
          recipientEmail: cleanEmail,
          recipientName: [contact.firstName, contact.lastName].filter(Boolean).join(' ') || cleanEmail,
          status: 'queued',
          idempotencyKey: `${campaign._id}:${contact._id}`,
          trackingToken: generateSecureToken(16)
        });
      }

      if (log.status === 'queued') {
        queuePayloads.push({
          campaignId: campaign._id.toString(),
          contactId: contact._id.toString(),
          logId: log._id.toString()
        });
      }
    }
  }

  if (queuePayloads.length === 0) {
    await checkCampaignCompletion(campaign._id);
    return { dispatched: 0, queuedMode: 'none', message: 'All eligible recipients were already processed.' };
  }

  if (isRedisAvailable && emailQueue) {
    try {
      const intervalMs = Math.max(250, Math.floor(1000 / Math.max(1, providerProfile.maxPerSecond)));
      for (let idx = 0; idx < queuePayloads.length; idx++) {
        const item = queuePayloads[idx];
        await emailQueue.add('send-email', item, {
          jobId: `camp_${item.campaignId}_rec_${item.contactId}_log_${item.logId}`,
          delay: idx * intervalMs,
          attempts: 4,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: 500,
          removeOnFail: 500
        });
      }
      console.log(`[BullMQ] Enqueued ${queuePayloads.length} jobs for campaign ${campaignId} (${providerProfile.name} spacing: ${intervalMs}ms)`);
      return { dispatched: queuePayloads.length, queuedMode: 'bullmq-redis' };
    } catch (enqueueErr) {
      if (typeof markRedisUnavailable === 'function') {
        markRedisUnavailable('Enqueue', enqueueErr);
      }

      if (!allowInMemoryFallback) {
        await Campaign.findOneAndUpdate(
          { _id: campaign._id, status: 'processing', dispatchLockId },
          { $set: { status: rollbackStatus } }
        ).catch(() => {});

        const queueErr = new Error(
          `Redis queue unavailable while enqueueing (${enqueueErr.message}). Campaign paused safely without stuck lock.`
        );
        queueErr.statusCode = 503;
        throw queueErr;
      }

      console.warn(`[BullMQ Enqueue Fallback] Enqueue failed (${enqueueErr.message}); switching to in-memory queue.`);
    }
  }

  // Fallback queue (local dev, or when ALLOW_IN_MEMORY_QUEUE_FALLBACK=true)
  setImmediate(() => {
    runInMemoryBatchQueue(campaignId, queuePayloads);
  });
  return {
    dispatched: queuePayloads.length,
    queuedMode: 'in-memory-fallback',
    message: 'Dispatched via in-memory queue (Redis offline).'
  };
};
