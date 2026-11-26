import cron from 'node-cron';
import Campaign from '../models/Campaign.js';
import ScheduledJob from '../models/ScheduledJob.js';
import { dispatchCampaign } from './emailQueue.js';

/**
 * MailFlow Persistent Email Scheduler
 * Checks every 30 seconds for scheduled campaigns that reached their scheduled time.
 * Persists scheduled jobs across server restarts.
 */
export const initScheduler = () => {
  console.log('[Scheduler] Initializing automated email campaign scheduler watchdog...');

  // 1. Immediately check for any past due jobs missed during server restart
  checkAndExecuteScheduledJobs();

  // 2. Run recurring cron check every 30 seconds
  cron.schedule('*/30 * * * * *', async () => {
    await checkAndExecuteScheduledJobs();
  });
};

const checkAndExecuteScheduledJobs = async () => {
  const now = new Date();

  try {
    // Find all campaigns that are scheduled and due
    const dueCampaigns = await Campaign.find({
      status: 'scheduled',
      scheduledAt: { $lte: now }
    });

    for (const campaign of dueCampaigns) {
      console.log(`[Scheduler] Executing scheduled campaign: "${campaign.name}" (${campaign._id})`);

      try {
        await dispatchCampaign(campaign._id);

        // Update corresponding scheduled job record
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
