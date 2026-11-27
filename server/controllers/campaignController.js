import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import EmailLog from '../models/EmailLog.js';
import ScheduledJob from '../models/ScheduledJob.js';
import { dispatchCampaign } from '../jobs/emailQueue.js';
import { emailService } from '../services/emailService.js';
import { personalizeContent, personalizeSubject } from '../utils/personalize.js';

export const getCampaigns = async (req, res) => {
  try {
    const { search, status } = req.query;
    const query = { userId: req.user._id };

    if (status && status !== 'all') {
      query.status = status;
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { subject: { $regex: search, $options: 'i' } }
      ];
    }

    const campaigns = await Campaign.find(query).sort({ createdAt: -1 });
    return res.json({ campaigns });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const getCampaign = async (req, res) => {
  try {
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });
    return res.json(campaign);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const createCampaign = async (req, res) => {
  try {
    const {
      name,
      description,
      senderName,
      senderEmail,
      replyTo,
      subject,
      body,
      recipientType,
      group,
      scheduledAt,
      timezone,
      status
    } = req.body;

    if (!name || !subject || !body || !senderEmail || !senderName) {
      return res.status(400).json({ message: 'Please complete all required campaign fields.' });
    }

    const campaign = await Campaign.create({
      userId: req.user._id,
      name,
      description: description || '',
      senderName,
      senderEmail,
      replyTo: replyTo || '',
      subject,
      body,
      recipientType: recipientType || 'all',
      group: group || '',
      scheduledAt: scheduledAt ? new Date(scheduledAt) : undefined,
      timezone: timezone || 'UTC',
      status: status || (scheduledAt ? 'scheduled' : 'draft'),
      followUpConfig: req.body.followUpConfig || undefined
    });

    if (scheduledAt) {
      await ScheduledJob.create({
        campaignId: campaign._id,
        userId: req.user._id,
        scheduledAt: new Date(scheduledAt),
        timezone: timezone || 'UTC',
        status: 'pending'
      });
    }

    return res.status(201).json(campaign);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const updateCampaign = async (req, res) => {
  try {
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    Object.assign(campaign, req.body);
    await campaign.save();

    return res.json(campaign);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const deleteCampaign = async (req, res) => {
  try {
    await Campaign.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    await ScheduledJob.deleteMany({ campaignId: req.params.id });
    await EmailLog.deleteMany({ campaignId: req.params.id });
    return res.json({ message: 'Campaign and associated logs removed' });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const getAudienceSummary = async (req, res) => {
  try {
    const { recipientType = 'all', group = '' } = req.query;
    const userId = req.user._id;

    const baseQuery = { userId };
    if (recipientType === 'group' && group) {
      baseQuery.group = group;
    }

    const [
      total,
      unsubscribed,
      bounced,
      invalid,
      risky,
      verifiedValid
    ] = await Promise.all([
      Contact.countDocuments(baseQuery),
      Contact.countDocuments({ ...baseQuery, isUnsubscribed: true }),
      Contact.countDocuments({ ...baseQuery, isBounced: true, isUnsubscribed: false }),
      Contact.countDocuments({ ...baseQuery, verificationStatus: 'Invalid', isUnsubscribed: false, isBounced: false }),
      Contact.countDocuments({ ...baseQuery, verificationStatus: 'Risky', isUnsubscribed: false, isBounced: false }),
      Contact.countDocuments({ ...baseQuery, verificationStatus: 'Valid', isUnsubscribed: false, isBounced: false })
    ]);

    const eligible = await Contact.countDocuments({
      ...baseQuery,
      isUnsubscribed: false,
      isBounced: false,
      verificationStatus: { $nin: ['Invalid', 'Risky'] }
    });

    return res.json({
      total,
      eligible,
      verifiedValid,
      excluded: {
        unsubscribed,
        bounced,
        invalid,
        risky
      }
    });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const sendCampaign = async (req, res) => {
  try {
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    const result = await dispatchCampaign(campaign._id);
    return res.json({
      message: 'Campaign dispatched to queue worker.',
      dispatched: result.dispatched
    });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const scheduleCampaign = async (req, res) => {
  try {
    const { scheduledAt, timezone } = req.body;
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    campaign.scheduledAt = new Date(scheduledAt);
    campaign.timezone = timezone || 'UTC';
    campaign.status = 'scheduled';
    await campaign.save();

    await ScheduledJob.findOneAndUpdate(
      { campaignId: campaign._id },
      {
        userId: req.user._id,
        scheduledAt: new Date(scheduledAt),
        timezone: timezone || 'UTC',
        status: 'pending'
      },
      { upsert: true }
    );

    return res.json({ message: 'Campaign scheduled successfully', campaign });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const cancelSchedule = async (req, res) => {
  try {
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    campaign.status = 'draft';
    campaign.scheduledAt = undefined;
    await campaign.save();

    await ScheduledJob.findOneAndUpdate(
      { campaignId: campaign._id, status: 'pending' },
      { status: 'cancelled' }
    );

    return res.json({ message: 'Schedule cancelled. Campaign reverted to draft.' });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const pauseCampaign = async (req, res) => {
  try {
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    campaign.status = 'paused';
    await campaign.save();
    return res.json({ message: 'Campaign sending paused.' });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const resumeCampaign = async (req, res) => {
  try {
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    await dispatchCampaign(campaign._id);
    return res.json({ message: 'Campaign delivery resumed.' });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const sendTestEmail = async (req, res) => {
  try {
    const { campaign, campaignId, testRecipient } = req.body;
    let target = campaign;

    if (!target && campaignId) {
      target = await Campaign.findById(campaignId);
    }

    if (!target) {
      return res.status(400).json({ message: 'Campaign details required for test send.' });
    }

    const sampleContact = {
      firstName: 'Arun',
      lastName: 'Patel',
      companyName: 'ABC Technologies',
      email: testRecipient,
      jobTitle: 'Senior Platform Engineer'
    };

    const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
    const personalizedSubject = personalizeSubject({ subject: `[TEST] ${target.subject}`, contact: sampleContact });
    const personalizedBody = personalizeContent({ template: target.body, contact: sampleContact, baseUrl });

    const smtpSettings = req.user?.smtpSettings || {};
    const fromAddress = `"${target.senderName || 'MailFlow'}" <${target.senderEmail || 'test@mailflow.app'}>`;

    const result = await emailService.sendEmail({
      from: fromAddress,
      to: testRecipient,
      subject: personalizedSubject,
      html: personalizedBody,
      smtpSettings
    });

    return res.json({ message: 'Test email dispatched successfully!', result });
  } catch (err) {
    return res.status(500).json({ message: `Test email failed: ${err.message}` });
  }
};

export const resendFailed = async (req, res) => {
  try {
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    // Find only logs that failed (Duplicate send protection!)
    const failedLogs = await EmailLog.find({
      campaignId: campaign._id,
      status: { $in: ['failed', 'bounced'] }
    });

    if (failedLogs.length === 0) {
      return res.json({ message: 'No failed recipients found for this campaign.' });
    }

    // Reset status to queued for retry
    for (const log of failedLogs) {
      log.status = 'queued';
      log.errorMessage = '';
      await log.save();
    }

    // Re-dispatch
    await dispatchCampaign(campaign._id);
    return res.json({ message: `Queued ${failedLogs.length} failed recipients for retry.` });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
