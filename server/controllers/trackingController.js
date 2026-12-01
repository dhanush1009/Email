import EmailLog from '../models/EmailLog.js';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';
import SuppressionEntry from '../models/SuppressionEntry.js';
import { isValidObjectId, isSafeHttpUrl } from '../utils/validators.js';
import { escapeHtml } from '../utils/sanitizeHtml.js';

// 1x1 transparent PNG buffer
const TRANSPARENT_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

const BOT_UA_REGEX =
  /(bot|crawler|spider|preview|scanner|barracuda|mimecast|proofpoint|Symantec|defender|safelinks|curl|wget|python-requests|go-http-client|headless|PhantomJS)/i;

const analyzeTrackingEvent = (req, sentAt) => {
  const ua = String(req.headers['user-agent'] || '');
  const now = new Date();
  let isBot = false;
  let botReason = '';
  let source = 'pixel';

  if (ua.includes('GoogleImageProxy')) {
    source = 'gmail_image_proxy';
  } else if (BOT_UA_REGEX.test(ua)) {
    isBot = true;
    botReason = `Automated scanner/bot user-agent (${ua.slice(0, 80)})`;
    source = 'scanner_bot';
  } else if (sentAt && now.getTime() - new Date(sentAt).getTime() < 3000) {
    isBot = true;
    botReason = 'Immediate automated prefetch within 3 seconds of delivery';
    source = 'prefetch_bot';
  }

  return { ua, now, isBot, botReason, source };
};

export const trackOpen = async (req, res) => {
  const sendPixel = () => {
    res.set({
      'Content-Type': 'image/png',
      'Content-Length': TRANSPARENT_1X1_PNG.length,
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
      Expires: '0'
    });
    return res.end(TRANSPARENT_1X1_PNG);
  };

  try {
    const cleanLogId = String(req.params.logId || '').replace('.png', '').trim();
    if (!isValidObjectId(cleanLogId)) {
      return sendPixel();
    }

    const log = await EmailLog.findById(cleanLogId);
    if (!log) return sendPixel();

    // Validate token when supplied
    const providedToken = req.query.t ? String(req.query.t) : '';
    const tokenMismatch = Boolean(providedToken && log.trackingToken && providedToken !== log.trackingToken);
    if (tokenMismatch) {
      return sendPixel();
    }

    const { now, isBot, botReason, source } = analyzeTrackingEvent(req, log.sentAt);
    const isFirstOpen = !log.firstOpenedAt && log.status !== 'opened' && log.status !== 'clicked';

    const updateOps = {
      $inc: { openCount: 1 },
      $set: {
        lastOpenedAt: now,
        trackingSource: source
      }
    };

    if (isFirstOpen) {
      updateOps.$set.firstOpenedAt = now;
      updateOps.$set.openedAt = now;
      updateOps.$set.status = 'opened';
    }
    if (isBot && !log.firstOpenedAt) {
      updateOps.$set.isBotSuspected = true;
      updateOps.$set.botReason = botReason;
    } else if (!isBot && log.isBotSuspected) {
      // Later genuine human open overrides initial prefetch flag
      updateOps.$set.isBotSuspected = false;
      updateOps.$set.botReason = '';
    }

    await EmailLog.updateOne({ _id: log._id }, updateOps);

    if (isFirstOpen) {
      await Campaign.findByIdAndUpdate(log.campaignId, {
        $inc: { openedCount: 1 }
      });
    }

    return sendPixel();
  } catch {
    return sendPixel();
  }
};

export const trackClick = async (req, res) => {
  try {
    const { logId } = req.params;
    const rawUrl = req.query.url ? String(req.query.url) : '';
    let decodedUrl = '';
    try {
      decodedUrl = rawUrl ? decodeURIComponent(rawUrl) : '';
    } catch {
      decodedUrl = rawUrl;
    }

    if (isValidObjectId(logId)) {
      const log = await EmailLog.findById(logId);
      if (log) {
        const providedToken = req.query.t ? String(req.query.t) : '';
        if (!providedToken || !log.trackingToken || providedToken === log.trackingToken) {
          const { now, isBot, botReason } = analyzeTrackingEvent(req, log.sentAt);
          const isFirstClick = !log.firstClickedAt;

          const updateOps = {
            $inc: { clickCount: 1 },
            $set: {
              lastClickedAt: now,
              clickedAt: now,
              trackingSource: isBot ? 'link_scanner_bot' : 'click_redirect'
            }
          };

          if (!log.firstOpenedAt) {
            updateOps.$set.firstOpenedAt = now;
            updateOps.$set.openedAt = now;
            updateOps.$set.status = 'opened';
          }
          if (isFirstClick) {
            updateOps.$set.firstClickedAt = now;
          }
          if (isBot && isFirstClick) {
            updateOps.$set.isBotSuspected = true;
            updateOps.$set.botReason = botReason;
          } else if (!isBot) {
            updateOps.$set.isBotSuspected = false;
            updateOps.$set.botReason = '';
          }

          await EmailLog.updateOne({ _id: log._id }, updateOps);

          if (isFirstClick) {
            await Campaign.findByIdAndUpdate(log.campaignId, {
              $inc: { clickedCount: 1 }
            });
          }
        }
      }
    }

    if (decodedUrl && isSafeHttpUrl(decodedUrl)) {
      return res.redirect(decodedUrl);
    }
    return res.status(400).send('Invalid or unsafe redirect link.');
  } catch {
    return res.status(400).send('Unable to process tracking link.');
  }
};

const renderUnsubscribePage = ({
  title,
  badge,
  heading,
  message,
  showConfirmForm = false,
  actionUrl = '',
  token = ''
}) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} — MailFlow</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background-color: #f8fafc; color: #1e293b; padding: 16px; }
    .card { background: white; border: 1px solid #e2e8f0; border-radius: 16px; padding: 36px; text-align: center; max-width: 460px; width: 100%; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.06); }
    h2 { margin: 0 0 12px 0; color: #0f172a; font-size: 22px; }
    p { color: #64748b; font-size: 14px; line-height: 1.6; margin: 0 0 20px 0; }
    .badge { display: inline-block; background: #ecfdf5; color: #059669; font-weight: 600; font-size: 12px; padding: 4px 12px; border-radius: 9999px; margin-bottom: 16px; border: 1px solid #a7f3d0; }
    .btn { background: #dc2626; color: #fff; border: none; border-radius: 10px; padding: 12px 24px; font-size: 14px; font-weight: 600; cursor: pointer; }
    .btn:hover { background: #b91c1c; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${escapeHtml(badge)}</div>
    <h2>${escapeHtml(heading)}</h2>
    <p>${escapeHtml(message)}</p>
    ${
      showConfirmForm
        ? `<form method="POST" action="${escapeHtml(actionUrl)}">
             <input type="hidden" name="token" value="${escapeHtml(token)}" />
             <button type="submit" class="btn">Confirm Unsubscribe</button>
           </form>`
        : ''
    }
  </div>
</body>
</html>
`;

const executeUnsubscribe = async ({ contact, campaignId, req, methodLabel }) => {
  const now = new Date();
  contact.isUnsubscribed = true;
  contact.unsubscribedAt = now;
  contact.suppressionSource = methodLabel;
  if (!Array.isArray(contact.activityHistory)) contact.activityHistory = [];
  contact.activityHistory = [
    ...contact.activityHistory.slice(-20),
    { action: 'unsubscribed', details: `Via ${methodLabel}`, timestamp: now }
  ];
  await contact.save();

  await SuppressionEntry.findOneAndUpdate(
    { email: contact.email.toLowerCase().trim(), scope: 'user', userId: contact.userId },
    {
      email: contact.email.toLowerCase().trim(),
      scope: 'user',
      userId: contact.userId,
      reason: 'unsubscribe',
      sourceCampaignId: isValidObjectId(campaignId) ? campaignId : null,
      sourceContactId: contact._id,
      sourceMethod: methodLabel,
      ipAddress: String(req.ip || ''),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 200)
    },
    { upsert: true }
  );

  // Stop any pending follow-ups for this contact immediately
  await EmailLog.updateMany(
    {
      userId: contact.userId,
      contactId: contact._id,
      replyStatus: { $in: ['Email Sent', 'Waiting for Reply', 'Follow-up Scheduled', 'Follow-up Sent'] }
    },
    {
      $set: { replyStatus: 'Unsubscribed', nextFollowUpDate: null }
    }
  );
};

/**
 * Browser GET endpoint: NEVER immediately mutates on scanner GET prefetch.
 * Renders an explicit confirmation form that submits POST.
 */
export const handleUnsubscribeGet = async (req, res) => {
  try {
    const { contactId, campaignId } = req.params;
    const token = req.query.token ? String(req.query.token) : '';

    if (!isValidObjectId(contactId)) {
      return res.status(400).send(
        renderUnsubscribePage({
          title: 'Invalid Link',
          badge: 'Invalid Request',
          heading: 'Invalid Unsubscribe Link',
          message: 'This unsubscribe link appears incomplete or invalid.'
        })
      );
    }

    const contact = await Contact.findById(contactId);
    if (!contact) {
      return res.status(404).send(
        renderUnsubscribePage({
          title: 'Not Found',
          badge: 'Not Found',
          heading: 'Subscription Record Not Found',
          message: 'We could not find an active mailing record for this link.'
        })
      );
    }

    if (contact.unsubscribeToken && token && token !== contact.unsubscribeToken) {
      return res.status(403).send(
        renderUnsubscribePage({
          title: 'Invalid Token',
          badge: 'Verification Failed',
          heading: 'Invalid Unsubscribe Token',
          message: 'This unsubscribe token could not be verified.'
        })
      );
    }

    if (contact.isUnsubscribed) {
      return res.send(
        renderUnsubscribePage({
          title: 'Already Unsubscribed',
          badge: 'Preferences Active',
          heading: 'Already Unsubscribed',
          message: `${contact.email} is already unsubscribed and will not receive further automated emails.`
        })
      );
    }

    const actionUrl = `/api/unsubscribe/${encodeURIComponent(contactId)}/${encodeURIComponent(campaignId || 'none')}${
      token ? `?token=${encodeURIComponent(token)}` : ''
    }`;

    return res.send(
      renderUnsubscribePage({
        title: 'Confirm Unsubscribe',
        badge: 'Email Preferences',
        heading: 'Unsubscribe from Future Emails?',
        message: `Click below to unsubscribe ${contact.email} from future outreach and automated follow-ups.`,
        showConfirmForm: true,
        actionUrl,
        token
      })
    );
  } catch {
    return res.status(500).send('An error occurred processing your unsubscribe request.');
  }
};

/**
 * POST endpoint: Supports both RFC 8058 One-Click Unsubscribe and browser confirmation POST.
 */
export const handleUnsubscribeOneClick = async (req, res) => {
  try {
    const { contactId, campaignId } = req.params;
    const token = String(req.query.token || req.body?.token || '');

    if (!isValidObjectId(contactId)) {
      return res.status(400).json({ message: 'Invalid unsubscribe link.' });
    }

    const contact = await Contact.findById(contactId);
    if (!contact) {
      return res.status(404).json({ message: 'Contact record not found.' });
    }

    // Require matching token when contact has an unsubscribeToken assigned
    if (contact.unsubscribeToken && token !== contact.unsubscribeToken) {
      return res.status(403).json({ message: 'Invalid or missing unsubscribe token.' });
    }

    const isRfc8058 = Boolean(
      req.body &&
      (req.body['List-Unsubscribe'] === 'One-Click' || String(req.headers['content-type'] || '').includes('x-www-form-urlencoded'))
    );

    await executeUnsubscribe({
      contact,
      campaignId,
      req,
      methodLabel: isRfc8058 ? 'rfc8058_one_click_post' : 'browser_confirm_post'
    });

    if (req.headers.accept && req.headers.accept.includes('application/json')) {
      return res.json({ success: true, message: 'Successfully unsubscribed.' });
    }

    return res.send(
      renderUnsubscribePage({
        title: 'Unsubscribed',
        badge: '✓ Preferences Updated',
        heading: 'Successfully Unsubscribed',
        message: `${contact.email} has been unsubscribed and all pending follow-ups have been cancelled.`
      })
    );
  } catch {
    return res.status(500).send('An error occurred processing your unsubscribe request.');
  }
};
