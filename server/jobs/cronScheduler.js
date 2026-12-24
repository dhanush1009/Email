import cron from 'node-cron';
import Campaign from '../models/Campaign.js';
import EmailLog from '../models/EmailLog.js';
import ScheduledJob from '../models/ScheduledJob.js';
import User from '../models/User.js';
import { dispatchCampaign, getRedisClient } from './emailQueue.js';
import { followUpService } from '../services/followUpService.js';
import { replyMonitorService } from '../services/replyMonitorService.js';
import { generateSecureToken } from '../utils/crypto.js';

const INSTANCE_ID = `worker-${process.pid}-${generateSecureToken(4)}`;
let isSchedulerRunning = false;
let isMailboxSyncRunning = false;
let lastSchedulerTickAt = null;
let overdueCountCached = 0;

export const getSchedulerHealthStatus = () => ({
  instanceId: INSTANCE_ID,
  schedulerTickRunning: isSchedulerRunning,
  mailboxSyncRunning: isMailboxSyncRunning,
  lastSchedulerTickAt,
  overdueScheduledCount: overdueCountCached
});

/**
 * Acquire an optional Redis distributed lock to prevent multi-instance cron races
 */
const withDistributedLock = async (lockKey, ttlMs, fn) => {
  const redis = getRedisClient();
  const lockValue = INSTANCE_ID;
  let acquiredRedisLock = false;

  if (redis) {
    try {
      const res = await redis.set(lockKey, lockValue, 'PX', ttlMs, 'NX');
      if (res !== 'OK') {
        return null; // Another Render/worker instance currently holds the lock
      }
      acquiredRedisLock = true;
    } catch {
      // Proceed cleanly using MongoDB atomic document locks if Redis command failed transiently
    }
  }

  try {
    return await fn();
  } finally {
    if (acquiredRedisLock && redis) {
      try {
        await redis.eval(
          "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
          1,
          lockKey,
          lockValue
        );
      } catch {}
    }
  }
};

export const initScheduler = () => {
  console.log(`[Scheduler:${INSTANCE_ID}] Initializing distributed scheduler, follow-up engine, and IMAP watchdog...`);

  // Startup overdue recovery & sync
  checkAndExecuteScheduledJobs();
  followUpService.processDueFollowUps().catch((e) => console.error('[FollowUp Init Error]:', e.message));

  (async () => {
    try {
      const users = await User.find({}).select('name email smtpSettings imapSettings +smtpSettings.pass +imapSettings.pass');
      for (const u of users) {
        const imap = u.getDecryptedImapSettings();
        const hasCreds = (imap.user && imap.pass && imap.user !== 'mailflow_demo_login') ||
                         (process.env.SMTP_USER && process.env.SMTP_PASS);
        if (hasCreds) {
          await replyMonitorService.checkUserMailbox(u._id);
        }
      }
    } catch (e) {
      console.warn('[Mailbox Startup Check Warning]:', e.message);
    }
  })();

  // Every 30 seconds: scheduled campaigns & due follow-ups (only acquires Redis lock when follow-ups are actually due)
  cron.schedule('*/30 * * * * *', async () => {
    if (isSchedulerRunning) return;
    isSchedulerRunning = true;
    try {
      await checkAndExecuteScheduledJobs();
      const hasDueFollowUp = await EmailLog.exists({
        replyStatus: { $in: ['Waiting for Reply', 'Follow-up Scheduled'] },
        nextFollowUpDate: { $lte: new Date() }
      });
      if (hasDueFollowUp) {
        await withDistributedLock('mailflow:lock:followups', 25000, async () => {
          await followUpService.processDueFollowUps();
        });
      }
    } catch (e) {
      console.error('[Scheduler Cron Error]:', e.message);
    } finally {
      lastSchedulerTickAt = new Date().toISOString();
      isSchedulerRunning = false;
    }
  });

  // Every 2 minutes: IMAP reply monitoring across active accounts (low Redis overhead)
  cron.schedule('*/2 * * * *', async () => {
    if (isMailboxSyncRunning) return;
    isMailboxSyncRunning = true;
    try {
      const users = await User.find({}).select('email smtpSettings imapSettings +smtpSettings.pass +imapSettings.pass');
      const imapUsers = users.filter((u) => {
        const imap = u.getDecryptedImapSettings();
        return (
          (imap.user && imap.pass && imap.user !== 'mailflow_demo_login') ||
          (process.env.SMTP_USER && process.env.SMTP_PASS)
        );
      });
      if (imapUsers.length > 0) {
        await withDistributedLock('mailflow:lock:imap_sync', 110000, async () => {
          for (const u of imapUsers) {
            try {
              await replyMonitorService.checkUserMailbox(u._id);
            } catch (mailErr) {
              console.warn(`[Mailbox Monitor Cron Warning for ${u.email}]:`, mailErr.message);
            }
          }
        });
      }
    } catch (err) {
      console.error('[Mailbox Monitor Cron Error]:', err.message);
    } finally {
      isMailboxSyncRunning = false;
    }
  });
};

export const checkAndExecuteScheduledJobs = async () => {
  const now = new Date();

  try {
    // Count overdue scheduled campaigns (more than 2 minutes past schedule)
    const twoMinutesAgo = new Date(now.getTime() - 2 * 60 * 1000);
    overdueCountCached = await Campaign.countDocuments({
      status: 'scheduled',
      scheduledAt: { $lte: twoMinutesAgo }
    });

    const dueIds = await Campaign.find({
      status: 'scheduled',
      scheduledAt: { $lte: now }
    })
      .select('_id')
      .limit(20)
      .lean();

    for (const item of dueIds) {
      const executionId = generateSecureToken(10);

      // Atomically claim ScheduledJob first
      await ScheduledJob.findOneAndUpdate(
        { campaignId: item._id, status: 'pending' },
        {
          $set: {
            status: 'processing',
            executionId,
            lockedAt: new Date(),
            lockedBy: INSTANCE_ID
          }
        }
      );

      try {
        // dispatchCampaign performs atomic Campaign claim (status: 'scheduled' -> 'processing')
        const dispatchRes = await dispatchCampaign(item._id, {
          allowedFromStatuses: ['scheduled']
        });

        await ScheduledJob.findOneAndUpdate(
          { campaignId: item._id, executionId },
          {
            $set: {
              status: 'completed',
              executedAt: new Date(),
              errorMessage: ''
            }
          }
        );
        console.log(`[Scheduler:${INSTANCE_ID}] Executed scheduled campaign ${item._id} (${dispatchRes.dispatched} queued).`);
      } catch (err) {
        // 409 means another instance already claimed it cleanly; ignore without marking failed
        if (err.statusCode === 409) {
          continue;
        }
        console.error(`[Scheduler Error] Failed executing campaign ${item._id}:`, err.message);

        // If Redis degraded (503), keep campaign scheduled/recoverable instead of permanently failing
        if (err.statusCode !== 503) {
          await Campaign.findOneAndUpdate(
            { _id: item._id, status: { $in: ['scheduled', 'processing'] } },
            { $set: { status: 'failed' } }
          );
        }

        await ScheduledJob.findOneAndUpdate(
          { campaignId: item._id, executionId },
          { $set: { status: err.statusCode === 503 ? 'pending' : 'failed', errorMessage: err.message } }
        );
      }
    }
  } catch (err) {
    console.error('[Scheduler Error] Error checking scheduled campaigns:', err.message);
  }
};
