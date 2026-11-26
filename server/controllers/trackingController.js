import EmailLog from '../models/EmailLog.js';
import Campaign from '../models/Campaign.js';
import Contact from '../models/Contact.js';

// 1x1 transparent PNG buffer
const TRANSPARENT_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

export const trackOpen = async (req, res) => {
  try {
    const { logId } = req.params;
    const cleanLogId = logId.replace('.png', '');

    const log = await EmailLog.findById(cleanLogId);
    if (log && log.status !== 'opened') {
      log.status = 'opened';
      log.openedAt = new Date();
      await log.save();

      await Campaign.findByIdAndUpdate(log.campaignId, {
        $inc: { openedCount: 1 }
      });
    }

    res.set({
      'Content-Type': 'image/png',
      'Content-Length': TRANSPARENT_1X1_PNG.length,
      'Cache-Control': 'no-store, no-cache, must-revalidate, private'
    });

    return res.end(TRANSPARENT_1X1_PNG);
  } catch (err) {
    res.set('Content-Type', 'image/png');
    return res.end(TRANSPARENT_1X1_PNG);
  }
};

export const trackClick = async (req, res) => {
  try {
    const { logId } = req.params;
    const { url } = req.query;

    const log = await EmailLog.findById(logId);
    if (log) {
      if (log.status !== 'opened' && log.status !== 'clicked') {
        log.status = 'opened';
        log.openedAt = log.openedAt || new Date();
      }
      log.clickedAt = new Date();
      await log.save();

      await Campaign.findByIdAndUpdate(log.campaignId, {
        $inc: { clickedCount: 1 }
      });
    }

    if (url) {
      return res.redirect(decodeURIComponent(url));
    }
    return res.send('Link recorded.');
  } catch (err) {
    return res.redirect('/');
  }
};

export const handleUnsubscribe = async (req, res) => {
  try {
    const { contactId, campaignId } = req.params;

    const contact = await Contact.findById(contactId);
    if (contact) {
      contact.isUnsubscribed = true;
      contact.unsubscribedAt = new Date();
      await contact.save();
    }

    return res.send(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>Unsubscribed — MailFlow</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background-color: #f8fafc; color: #1e293b; }
          .card { background: white; border: 1px solid #e2e8f0; border-radius: 16px; padding: 40px; text-align: center; max-width: 450px; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.05); }
          h2 { margin-top: 0; color: #0f172a; }
          p { color: #64748b; font-size: 14px; line-height: 1.6; }
          .badge { display: inline-block; background: #ecfdf5; color: #059669; font-weight: 600; font-size: 12px; padding: 4px 12px; border-radius: 9999px; margin-bottom: 16px; border: 1px solid #a7f3d0; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="badge">&#10003; Preferences Updated</div>
          <h2>Successfully Unsubscribed</h2>
          <p>You have been removed from this sender's mailing list. You will not receive any further automated bulk campaigns.</p>
        </div>
      </body>
      </html>
    `);
  } catch (err) {
    return res.status(500).send('An error occurred processing your unsubscribe request.');
  }
};
