import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import EmailLog from '../models/EmailLog.js';
import ScheduledJob from '../models/ScheduledJob.js';

export const getDashboardStats = async (req, res) => {
  try {
    const userId = req.user._id;
    const { range = '30d' } = req.query;

    let startDate = new Date();
    if (range === '7d') startDate.setDate(startDate.getDate() - 7);
    else if (range === '30d') startDate.setDate(startDate.getDate() - 30);
    else if (range === '90d') startDate.setDate(startDate.getDate() - 90);
    else startDate = new Date(0); // All time

    const [
      totalContacts,
      totalCampaigns,
      scheduledCampaigns,
      campaignAgg,
      recentCampaigns,
      logsByDay,
      categoryAgg,
      verificationAgg
    ] = await Promise.all([
      Contact.countDocuments({ userId }),
      Campaign.countDocuments({ userId }),
      Campaign.countDocuments({ userId, status: 'scheduled' }),
      Campaign.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: null,
            totalSent: { $sum: '$sentCount' },
            totalDelivered: { $sum: '$deliveredCount' },
            totalOpened: { $sum: '$openedCount' },
            totalFailed: { $sum: '$failedCount' }
          }
        }
      ]),
      Campaign.find({ userId }).sort({ createdAt: -1 }).limit(5),
      EmailLog.aggregate([
        { $match: { userId, createdAt: { $gte: startDate } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            sent: { $sum: 1 },
            delivered: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] }
            },
            opened: {
              $sum: { $cond: [{ $eq: ['$status', 'opened'] }, 1, 0] }
            }
          }
        },
        { $sort: { _id: 1 } }
      ]),
      Contact.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: {
              $cond: [
                { $and: [{ $ne: ['$category', ''] }, { $ne: ['$category', null] }] },
                '$category',
                { $cond: [{ $and: [{ $ne: ['$group', ''] }, { $ne: ['$group', null] }] }, '$group', 'General'] }
              ]
            },
            count: { $sum: 1 }
          }
        }
      ]),
      Contact.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: { $ifNull: ['$verificationStatus', 'Unverified'] },
            count: { $sum: 1 }
          }
        }
      ])
    ]);

    const sent = campaignAgg[0]?.totalSent || 0;
    const delivered = campaignAgg[0]?.totalDelivered || 0;
    const opened = campaignAgg[0]?.totalOpened || 0;
    const failed = campaignAgg[0]?.totalFailed || 0;

    const deliveryRate = sent > 0 ? (delivered / sent) * 100 : 0;
    const openRate = delivered > 0 ? (opened / delivered) * 100 : 0;

    // Process category counts
    let realEstateEmails = 0;
    let videoEditingEmails = 0;
    const categoryDistribution = [];

    categoryAgg.forEach((cat) => {
      const name = cat._id || 'General';
      if (/real\s*estate/i.test(name)) {
        realEstateEmails += cat.count;
      } else if (/video\s*edit/i.test(name)) {
        videoEditingEmails += cat.count;
      }
      categoryDistribution.push({ name, count: cat.count });
    });

    // Process verification counts
    let validEmails = 0;
    let invalidEmails = 0;
    let duplicateEmails = 0;
    let pendingVerification = 0;

    verificationAgg.forEach((v) => {
      const status = (v._id || '').toLowerCase();
      if (status === 'valid') validEmails += v.count;
      else if (status === 'invalid') invalidEmails += v.count;
      else if (status === 'duplicate') duplicateEmails += v.count;
      else if (status === 'unverified' || status === 'unknown') pendingVerification += v.count;
    });

    // Format activity chart data
    const activityChart = logsByDay.map(d => ({
      date: d._id,
      sent: d.sent,
      delivered: d.delivered,
      opened: d.opened
    }));

    // If chart is empty, generate nice placeholder days
    if (activityChart.length === 0) {
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        activityChart.push({
          date: d.toISOString().split('T')[0],
          sent: 0,
          delivered: 0,
          opened: 0
        });
      }
    }

    return res.json({
      stats: {
        totalContacts,
        totalEmails: totalContacts,
        realEstateEmails,
        videoEditingEmails,
        validEmails,
        invalidEmails,
        duplicateEmails,
        pendingVerification,
        categoryDistribution,
        totalCampaigns,
        emailsSent: sent,
        emailsDelivered: delivered,
        emailsFailed: failed,
        scheduledCampaigns,
        deliveryRate,
        openRate,
        emailsOpened: opened
      },
      recentCampaigns,
      activityChart
    });
  } catch (err) {
    console.error('Analytics error:', err);
    return res.status(500).json({ message: err.message });
  }
};

export const getCampaignAnalytics = async (req, res) => {
  try {
    const { id } = req.params;
    const campaign = await Campaign.findOne({ _id: id, userId: req.user._id });
    if (!campaign) return res.status(404).json({ message: 'Campaign not found' });

    const logCounts = await EmailLog.aggregate([
      { $match: { campaignId: campaign._id } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);

    const counts = {
      queued: 0,
      sent: 0,
      delivered: 0,
      opened: 0,
      clicked: 0,
      failed: 0,
      bounced: 0
    };

    logCounts.forEach(c => {
      counts[c._id] = c.count;
    });

    const totalSent = counts.delivered + counts.opened + counts.clicked + counts.sent;
    const totalDelivered = counts.delivered + counts.opened + counts.clicked;
    const totalOpened = counts.opened + counts.clicked;
    const totalFailed = counts.failed + counts.bounced;

    const deliveryRate = totalSent > 0 ? (totalDelivered / totalSent) * 100 : 0;
    const openRate = totalDelivered > 0 ? (totalOpened / totalDelivered) * 100 : 0;

    return res.json({
      campaign,
      stats: {
        sent: totalSent,
        accepted: totalDelivered,
        delivered: totalDelivered,
        opened: totalOpened,
        failed: totalFailed,
        deliveryRate,
        openRate
      }
    });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const getRecipientLogs = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, search, page = 1, limit = 50 } = req.query;

    const query = { campaignId: id };
    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      query.$or = [
        { recipientEmail: { $regex: search, $options: 'i' } },
        { recipientName: { $regex: search, $options: 'i' } }
      ];
    }

    const logs = await EmailLog.find(query)
      .sort({ updatedAt: -1 })
      .skip((Number(page) - 1) * Number(limit))
      .limit(Number(limit));

    const total = await EmailLog.countDocuments(query);

    return res.json({ logs, total });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
