import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import EmailLog from '../models/EmailLog.js';
import ScheduledJob from '../models/ScheduledJob.js';
import SuppressionEntry from '../models/SuppressionEntry.js';
import User from '../models/User.js';
import { dispatchCampaign } from '../jobs/emailQueue.js';
import { emailService } from '../services/emailService.js';
import { personalizeContent, personalizeSubject } from '../utils/personalize.js';
import { sanitizeEmailHtml } from '../utils/sanitizeHtml.js';
import { safeErrorMessage } from '../utils/crypto.js';
import {
  isValidObjectId,
  escapeRegex,
  clampPagination,
  isValidEmail,
  hasCRLF,
  sanitizeHeaderValue
} from '../utils/validators.js';

export const getCampaigns = async (req, res) => {
  try {
    const { search, status, page = 1, limit = 50 } = req.query;
    const { limit: safeLimit, skip, page: safePage } = clampPagination(page, limit, 100);
    const query = { userId: req.user._id };

    if (status && status !== 'all') {
      query.status = String(status);
    }

    if (search) {
      const safeSearch = escapeRegex(search);
      query.$or = [
        { name: { $regex: safeSearch, $options: 'i' } },
        { subject: { $regex: safeSearch, $options: 'i' } }
      ];
    }

    const [campaigns, total] = await Promise.all([
      Campaign.find(query).sort({ createdAt: -1 }).skip(skip).limit(safeLimit),
      Campaign.countDocuments(query)
    ]);

    return res.json({ campaigns, total, page: safePage, limit: safeLimit });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch campaigns.') });
  }
};

export const getCampaign = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid campaign ID.' });
    }
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });
    return res.json(campaign);
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch campaign.') });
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
      category,
      scheduledAt,
      timezone,
      status,
      followUpConfig
    } = req.body;

    if (!name || !subject || !body || !senderEmail || !senderName) {
      return res.status(400).json({ message: 'Please complete all required campaign fields.' });
    }

    if (!isValidEmail(senderEmail) || (replyTo && !isValidEmail(replyTo))) {
      return res.status(400).json({ message: 'Please provide valid sender/reply-to email addresses.' });
    }

    if (hasCRLF(senderName) || hasCRLF(senderEmail) || hasCRLF(replyTo) || hasCRLF(subject)) {
      return res.status(400).json({ message: 'Invalid newline characters detected in campaign headers.' });
    }

    let parsedSchedule;
    if (scheduledAt) {
      parsedSchedule = new Date(scheduledAt);
      if (Number.isNaN(parsedSchedule.getTime())) {
        return res.status(400).json({ message: 'Invalid scheduledAt date.' });
      }
    }

    // Never allow client to force completed/processing without going through /send
    const allowedInitialStatuses = new Set(['draft', 'scheduled']);
    const initialStatus = parsedSchedule
      ? 'scheduled'
      : allowedInitialStatuses.has(status)
      ? status
      : 'draft';

    const campaign = await Campaign.create({
      userId: req.user._id,
      name: String(name).trim(),
      description: description ? String(description).trim() : '',
      senderName: sanitizeHeaderValue(senderName),
      senderEmail: sanitizeHeaderValue(senderEmail),
      replyTo: replyTo ? sanitizeHeaderValue(replyTo) : '',
      subject: sanitizeHeaderValue(subject),
      body: sanitizeEmailHtml(String(body)),
      recipientType: ['all', 'group', 'category', 'csv'].includes(recipientType) ? recipientType : 'all',
      group: group ? String(group).trim() : '',
      category: category ? String(category).trim() : '',
      scheduledAt: parsedSchedule,
      timezone: timezone ? String(timezone).trim() : 'UTC',
      status: initialStatus,
      followUpConfig: followUpConfig && typeof followUpConfig === 'object' ? followUpConfig : undefined
    });

    if (parsedSchedule) {
      await ScheduledJob.findOneAndUpdate(
        { campaignId: campaign._id },
        {
          userId: req.user._id,
          campaignId: campaign._id,
          scheduledAt: parsedSchedule,
          timezone: campaign.timezone,
          status: 'pending',
          errorMessage: ''
        },
        { upsert: true }
      );
    }

    return res.status(201).json(campaign);
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to create campaign.') });
  }
};

export const updateCampaign = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid campaign ID.' });
    }
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    // Strict whitelist: never allow overriding userId or metric counters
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
      category,
      scheduledAt,
      timezone,
      followUpConfig
    } = req.body || {};

    if (senderEmail !== undefined && !isValidEmail(senderEmail)) {
      return res.status(400).json({ message: 'Invalid sender email address.' });
    }
    if (replyTo !== undefined && replyTo !== '' && !isValidEmail(replyTo)) {
      return res.status(400).json({ message: 'Invalid reply-to email address.' });
    }
    if (hasCRLF(senderName) || hasCRLF(senderEmail) || hasCRLF(replyTo) || hasCRLF(subject)) {
      return res.status(400).json({ message: 'Invalid characters in campaign headers.' });
    }

    if (name !== undefined) campaign.name = String(name).trim();
    if (description !== undefined) campaign.description = String(description || '').trim();
    if (senderName !== undefined) campaign.senderName = sanitizeHeaderValue(senderName);
    if (senderEmail !== undefined) campaign.senderEmail = sanitizeHeaderValue(senderEmail);
    if (replyTo !== undefined) campaign.replyTo = sanitizeHeaderValue(replyTo);
    if (subject !== undefined) campaign.subject = sanitizeHeaderValue(subject);
    if (body !== undefined) campaign.body = sanitizeEmailHtml(String(body));
    if (recipientType !== undefined && ['all', 'group', 'category', 'csv'].includes(recipientType)) {
      campaign.recipientType = recipientType;
    }
    if (group !== undefined) campaign.group = String(group || '').trim();
    if (category !== undefined) campaign.category = String(category || '').trim();
    if (timezone !== undefined) campaign.timezone = String(timezone || 'UTC').trim();
    if (followUpConfig && typeof followUpConfig === 'object') {
      campaign.followUpConfig = {
        ...campaign.followUpConfig,
        ...followUpConfig
      };
    }

    if (scheduledAt !== undefined) {
      if (scheduledAt === null || scheduledAt === '') {
        campaign.scheduledAt = undefined;
      } else {
        const parsed = new Date(scheduledAt);
        if (Number.isNaN(parsed.getTime())) {
          return res.status(400).json({ message: 'Invalid scheduledAt date.' });
        }
        campaign.scheduledAt = parsed;
      }
    }

    await campaign.save();
    return res.json(campaign);
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to update campaign.') });
  }
};

export const deleteCampaign = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid campaign ID.' });
    }

    // Critical ownership guard before deleting dependent ScheduledJob / EmailLog records
    const deletedCampaign = await Campaign.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id
    });

    if (!deletedCampaign) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    await Promise.all([
      ScheduledJob.deleteMany({ campaignId: deletedCampaign._id, userId: req.user._id }),
      EmailLog.deleteMany({ campaignId: deletedCampaign._id, userId: req.user._id })
    ]);

    return res.json({ message: 'Campaign and associated logs removed' });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to delete campaign.') });
  }
};

export const getAudienceSummary = async (req, res) => {
  try {
    const { recipientType = 'all', group = '', category = '' } = req.query;
    const userId = req.user._id;

    const baseQuery = { userId };
    if (recipientType === 'group' && String(group).trim()) {
      baseQuery.group = { $regex: new RegExp(`^${escapeRegex(String(group).trim())}$`, 'i') };
    } else if (recipientType === 'category' && String(category).trim()) {
      baseQuery.category = { $regex: new RegExp(`^${escapeRegex(String(category).trim())}$`, 'i') };
    }

    const baseEligibleQuery = {
      ...baseQuery,
      isUnsubscribed: false,
      isBounced: false,
      isBlocked: { $ne: true },
      globalSuppressed: { $ne: true },
      verificationStatus: { $nin: ['Invalid', 'Risky'] }
    };

    const [total, unsubscribed, bounced, blocked, invalid, risky, verifiedValid, candidateDocs] =
      await Promise.all([
        Contact.countDocuments(baseQuery),
        Contact.countDocuments({ ...baseQuery, isUnsubscribed: true }),
        Contact.countDocuments({ ...baseQuery, isBounced: true, isUnsubscribed: false }),
        Contact.countDocuments({ ...baseQuery, isBlocked: true, isUnsubscribed: false, isBounced: false }),
        Contact.countDocuments({ ...baseQuery, verificationStatus: 'Invalid', isUnsubscribed: false, isBounced: false }),
        Contact.countDocuments({ ...baseQuery, verificationStatus: 'Risky', isUnsubscribed: false, isBounced: false }),
        Contact.countDocuments({ ...baseQuery, verificationStatus: 'Valid', isUnsubscribed: false, isBounced: false }),
        Contact.find(baseEligibleQuery).select('email').lean()
      ]);

    const candidateEmails = candidateDocs.map((c) => String(c.email || '').toLowerCase().trim()).filter(Boolean);
    let suppressedCount = 0;
    if (candidateEmails.length > 0) {
      const suppDocs = await SuppressionEntry.find({
        email: { $in: candidateEmails },
        $or: [{ scope: 'global' }, { scope: 'user', userId }]
      })
        .select('email')
        .lean();
      const suppSet = new Set(suppDocs.map((s) => String(s.email || '').toLowerCase().trim()));
      suppressedCount = candidateEmails.filter((e) => suppSet.has(e)).length;
    }

    const eligible = Math.max(0, candidateDocs.length - suppressedCount);

    return res.json({
      recipientType,
      group: String(group || '').trim(),
      category: String(category || '').trim(),
      total,
      eligible,
      verifiedValid,
      excluded: {
        unsubscribed,
        bounced,
        blocked,
        invalid,
        risky,
        suppressed: suppressedCount
      }
    });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to load audience summary.') });
  }
};

export const sendCampaign = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid campaign ID.' });
    }
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    if (campaign.status === 'processing' || campaign.status === 'sending') {
      return res.status(409).json({ message: 'Campaign is already processing.' });
    }

    const result = await dispatchCampaign(campaign._id, { allowedFromStatuses: ['draft', 'scheduled', 'paused', 'failed'] });
    return res.json({
      message: result.message || 'Campaign dispatched to queue worker.',
      dispatched: result.dispatched,
      queuedMode: result.queuedMode
    });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({ message: err.message || 'Failed to dispatch campaign.' });
  }
};

export const scheduleCampaign = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid campaign ID.' });
    }
    const { scheduledAt, timezone } = req.body;
    const parsed = new Date(scheduledAt);
    if (!scheduledAt || Number.isNaN(parsed.getTime())) {
      return res.status(400).json({ message: 'Valid scheduledAt date/time is required.' });
    }

    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    if (campaign.status === 'processing' || campaign.status === 'completed') {
      return res.status(409).json({ message: `Cannot schedule a campaign that is already ${campaign.status}.` });
    }

    campaign.scheduledAt = parsed;
    campaign.timezone = timezone ? String(timezone).trim() : 'UTC';
    campaign.status = 'scheduled';
    await campaign.save();

    await ScheduledJob.findOneAndUpdate(
      { campaignId: campaign._id },
      {
        userId: req.user._id,
        campaignId: campaign._id,
        scheduledAt: parsed,
        timezone: campaign.timezone,
        status: 'pending',
        errorMessage: ''
      },
      { upsert: true }
    );

    return res.json({ message: 'Campaign scheduled successfully', campaign });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to schedule campaign.') });
  }
};

export const cancelSchedule = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid campaign ID.' });
    }
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    if (campaign.status === 'completed') {
      return res.status(409).json({ message: 'Completed campaigns cannot be cancelled.' });
    }

    campaign.status = 'draft';
    campaign.scheduledAt = undefined;
    await campaign.save();

    await ScheduledJob.updateMany(
      { campaignId: campaign._id, userId: req.user._id, status: { $in: ['pending', 'processing'] } },
      { status: 'cancelled' }
    );

    return res.json({ message: 'Schedule cancelled. Campaign reverted to draft.' });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to cancel scheduled campaign.') });
  }
};

export const pauseCampaign = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid campaign ID.' });
    }
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    campaign.status = 'paused';
    await campaign.save();
    return res.json({ message: 'Campaign sending paused.' });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to pause campaign.') });
  }
};

export const resumeCampaign = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid campaign ID.' });
    }
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    if (campaign.status !== 'paused' && campaign.status !== 'failed') {
      return res.status(409).json({ message: `Campaign is currently ${campaign.status}.` });
    }

    const result = await dispatchCampaign(campaign._id, { allowedFromStatuses: ['paused', 'failed'] });
    return res.json({ message: 'Campaign delivery resumed.', dispatched: result.dispatched });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({ message: err.message || 'Failed to resume campaign.' });
  }
};

export const sendTestEmail = async (req, res) => {
  try {
    const { campaign, campaignId, testRecipient } = req.body || {};

    if (!testRecipient || !isValidEmail(testRecipient)) {
      return res.status(400).json({ message: 'Please provide a valid test recipient email address.' });
    }

    let target = null;
    if (campaignId) {
      if (!isValidObjectId(campaignId)) {
        return res.status(400).json({ message: 'Invalid campaign ID.' });
      }
      target = await Campaign.findOne({ _id: campaignId, userId: req.user._id });
      if (!target) {
        return res.status(404).json({ message: 'Campaign not found.' });
      }
    } else if (campaign && typeof campaign === 'object') {
      target = campaign;
    }

    if (!target || !target.subject || !target.body) {
      return res.status(400).json({ message: 'Campaign subject and body are required for test send.' });
    }

    const user = await User.findById(req.user._id).select('+smtpSettings.pass +brevoApiKey');
    const smtpSettings = user ? user.getDecryptedSmtpSettings() : {};
    const brevoApiKey = user ? user.getDecryptedBrevoApiKey() : '';

    const cleanSenderEmail =
      smtpSettings.fromEmail ||
      (isValidEmail(target.senderEmail) ? sanitizeHeaderValue(target.senderEmail) : '') ||
      user?.email;

    if (!cleanSenderEmail) {
      return res.status(400).json({ message: 'Configured sender email is required.' });
    }

    const senderName = sanitizeHeaderValue(target.senderName || smtpSettings.fromName || user?.name || 'MailFlow');
    const sampleContact = {
      firstName: 'Arun',
      lastName: 'Patel',
      companyName: 'ABC Technologies',
      email: String(testRecipient).trim(),
      jobTitle: 'Senior Platform Engineer'
    };

    const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
    const personalizedSubject = personalizeSubject({ subject: `[TEST] ${target.subject}`, contact: sampleContact });
    const personalizedBody = personalizeContent({ template: target.body, contact: sampleContact, baseUrl });

    const fromAddress = `"${senderName}" <${cleanSenderEmail}>`;

    const result = await emailService.sendEmail({
      from: fromAddress,
      to: String(testRecipient).trim(),
      subject: personalizedSubject,
      html: personalizedBody,
      smtpSettings,
      brevoApiKey
    });

    return res.json({ message: 'Test email dispatched successfully!', result });
  } catch (err) {
    return res.status(500).json({ message: `Test email failed: ${err.message}` });
  }
};

export const resendFailed = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid campaign ID.' });
    }
    const campaign = await Campaign.findOne({ _id: req.params.id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    if (campaign.status === 'processing') {
      return res.status(409).json({ message: 'Campaign is currently processing.' });
    }

    // Recover any valid leads mistakenly flagged 'blocked' by a sender-account quota error (e.g. Gmail 550-5.4.5)
    const senderLimitPattern = /5\.4\.5|daily .*sending limit|sending quota|quota exceeded/i;
    const falseBlockedLogs = await EmailLog.find({
      campaignId: campaign._id,
      userId: req.user._id,
      status: 'blocked',
      blockedReason: senderLimitPattern
    })
      .select('_id contactId recipientEmail')
      .lean();

    let unblockedCount = 0;
    if (falseBlockedLogs.length > 0) {
      const unblockIds = falseBlockedLogs.map((l) => l._id);
      const contactIds = falseBlockedLogs.map((l) => l.contactId).filter(Boolean);
      const emails = falseBlockedLogs.map((l) => String(l.recipientEmail || '').toLowerCase().trim()).filter(Boolean);

      const unblockedLogsRes = await EmailLog.updateMany(
        { _id: { $in: unblockIds }, userId: req.user._id },
        {
          $set: {
            status: 'queued',
            isBlocked: false,
            blockedReason: '',
            errorMessage: '',
            errorClassification: 'none',
            replyStatus: 'Email Sent'
          }
        }
      );
      unblockedCount = unblockedLogsRes.modifiedCount || 0;

      if (contactIds.length > 0) {
        await Contact.updateMany(
          { _id: { $in: contactIds }, userId: req.user._id, bounceReason: senderLimitPattern },
          { $set: { isBlocked: false, isBounced: false, bounceReason: '' } }
        );
      }
      if (emails.length > 0) {
        await SuppressionEntry.deleteMany({
          userId: req.user._id,
          email: { $in: emails },
          sourceMethod: 'smtp_bounce',
          details: senderLimitPattern
        });
      }
    }

    const resetResult = await EmailLog.updateMany(
      {
        campaignId: campaign._id,
        userId: req.user._id,
        status: { $in: ['failed', 'bounced'] },
        isBlocked: { $ne: true }
      },
      {
        $set: { status: 'queued', errorMessage: '' }
      }
    );

    const resetCount = (resetResult.modifiedCount || 0) + unblockedCount;
    if (resetCount === 0) {
      return res.json({ message: 'No retryable failed recipients found for this campaign.' });
    }

    await Campaign.findByIdAndUpdate(campaign._id, {
      $set: {
        failedCount: Math.max(0, (campaign.failedCount || 0) - resetCount),
        blockedCount: Math.max(0, (campaign.blockedCount || 0) - unblockedCount)
      }
    });

    const dispatchRes = await dispatchCampaign(campaign._id, {
      allowedFromStatuses: ['draft', 'completed', 'failed', 'paused'],
      onlyQueuedLogs: true
    });

    return res.json({
      message: `Queued ${resetCount} failed recipients for retry.`,
      dispatched: dispatchRes.dispatched
    });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({ message: err.message || 'Failed to resend failed recipients.' });
  }
};
