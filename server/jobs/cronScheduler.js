import cron from 'node-cron';
import Campaign from '../models/Campaign.js';
import ScheduledJob from '../models/ScheduledJob.js';
import User from '../models/User.js';
import { dispatchCampaign } from './emailQueue.js';
import { followUpService } from '../services/followUpService.js';
import { replyMonitorService } from '../services/replyMonitorService.js';

/**
 * MailFlow Persistent Email Scheduler & Automation Watchdog
 * - Checks every 30 seconds for scheduled campaigns that reached their scheduled time.
 * - Checks every 30 seconds for recipients due for automated follow-ups.
 * - Polls user mailboxes for incoming replies every 2 minutes.
 * - Persists all scheduled jobs across server restarts.
 */
export const initScheduler = () => {
  console.log('[Scheduler] Initializing automated scheduler, follow-up engine, and mailbox monitor watchdog...');

  // 1. Immediately check for past due scheduled campaigns & follow-ups upon server startup
  checkAndExecuteScheduledJobs();
  followUpService.processDueFollowUps().catch((e) => console.error('[FollowUp Init Error]:', e.message));

  // Run initial mailbox reply check on startup
  (async () => {
    try {
      const users = await User.find({});
      for (const u of users) {
        const hasCreds = (u.smtpSettings?.user && u.smtpSettings?.pass && u.smtpSettings.user !== 'mailflow_demo_login') ||
                         (process.env.SMTP_USER && process.env.SMTP_PASS);
        if (hasCreds) {
          console.log(`[Scheduler] Initial startup mailbox reply check for ${u.email}...`);
          await replyMonitorService.checkUserMailbox(u._id);
        }
      }
    } catch (e) {
      console.warn('[Mailbox Startup Check Warning]:', e.message);
    }
  })();

  // 2. Run recurring checks every 30 seconds for scheduled campaigns & due follow-ups
  cron.schedule('*/30 * * * * *', async () => {
    await checkAndExecuteScheduledJobs();
    try {
      await followUpService.processDueFollowUps();
    } catch (e) {
      console.error('[FollowUp Cron Error]:', e.message);
    }
  });

  // 3. Poll mailboxes for incoming replies every 60 seconds (1 minute)
  cron.schedule('* * * * *', async () => {
    try {
      const users = await User.find({});

      for (const u of users) {
        try {
          const hasCreds = (u.smtpSettings?.user && u.smtpSettings?.pass && u.smtpSettings.user !== 'mailflow_demo_login') ||
                           (process.env.SMTP_USER && process.env.SMTP_PASS);
          if (hasCreds) {
            await replyMonitorService.checkUserMailbox(u._id);
          }
        } catch (mailErr) {
          // Log without crashing scheduler
          console.warn(`[Mailbox Monitor Cron Warning for ${u.email}]:`, mailErr.message);
        }
      }
    } catch (err) {
      console.error('[Mailbox Monitor Cron Error]:', err.message);
    }
  });
};

const checkAndExecuteScheduledJobs = async () => {
  const now = new Date();

  try {
    const dueCampaigns = await Campaign.find({
      status: 'scheduled',
      scheduledAt: { $lte: now }
    });

    for (const campaign of dueCampaigns) {
      console.log(`[Scheduler] Executing scheduled campaign: "${campaign.name}" (${campaign._id})`);

      try {
        await dispatchCampaign(campaign._id);

        await ScheduledJob.findOneAndUpdate(
          { campaignId: campaign._id, status: 'pending' },
          { status: 'completed', executedAt: new Date() }
        );
      } catch (err) {
        console.error(`[Scheduler Error] Failed executing campaign ${campaign._id}:`, err.message);
        campaign.status = 'failed';
        await campaign.save();

        await ScheduledJob.findOneAndUpdate(
          { campaignId: campaign._id, status: 'pending' },
          { status: 'failed', errorMessage: err.message }
        );
      }
    }
  } catch (err) {
    console.error('[Scheduler Error] Error checking scheduled campaigns:', err.message);
  }
};
