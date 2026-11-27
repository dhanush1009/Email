/**
 * MailFlow Server Personalization & Delivery Engine
 * Dynamic variable replacement, fallback values, tracking pixel injection, and unsubscribe links.
 */

export const personalizeContent = ({
  template = '',
  contact = {},
  campaign = {},
  logId = '',
  baseUrl = 'http://localhost:5000'
}) => {
  if (!template) return '';

  const unsubscribeUrl = `${baseUrl}/api/unsubscribe/${contact._id || contact.id}/${campaign._id || campaign.id}`;

  let personalized = template.replace(/\{\{\s*([a-zA-Z0-9_.]+)(?:\|([^}]+))?\s*\}\}/g, (match, rawKey, fallbackVal) => {
    const key = rawKey.trim();
    const fallback = fallbackVal !== undefined ? fallbackVal.trim() : '';

    if (key === 'unsubscribeUrl') return unsubscribeUrl;
    if (key === 'currentDate') {
      return new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
    if (key === 'senderName') {
      return campaign.senderName || fallback || 'Our Team';
    }
    if (key === 'senderEmail') {
      return campaign.senderEmail || fallback || '';
    }

    let value = contact[key];

    // Check customFields map or object
    if (value === undefined && contact.customFields) {
      if (typeof contact.customFields.get === 'function') {
        value = contact.customFields.get(key) || contact.customFields.get(key.replace('customFields.', ''));
      } else {
        value = contact.customFields[key] || contact.customFields[key.replace('customFields.', '')];
      }
    }

    // Name aliases
    if (value === undefined || value === null || value === '') {
      if (key === 'company' && contact.companyName) value = contact.companyName;
      if (key === 'companyName' && contact.company) value = contact.company;
      if (key === 'name' && (contact.firstName || contact.lastName)) {
        value = [contact.firstName, contact.lastName].filter(Boolean).join(' ');
      }
    }

    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return String(value);
    }

    return fallback;
  });

  // Check if template is plain text (no HTML tags)
  const isHtml = /<[a-z][\s\S]*>/i.test(template);

  if (!isHtml) {
    const trackingPixel = logId
      ? `<img src="${baseUrl}/api/track/open/${logId}.png" width="1" height="1" style="display:none !important;" alt="" />`
      : '';

    const lines = personalized
      .split('\n')
      .map((line) => (line.trim() === '' ? '<br/>' : `<p style="margin: 0 0 12px 0;">${line}</p>`))
      .join('\n');

    return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; padding: 24px 20px; white-space: pre-wrap; word-break: break-word;">
  ${lines}
  <div style="font-size: 11px; color: #94a3b8; margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0; text-align: left;">
    Sent with MailFlow &bull; <a href="${unsubscribeUrl}" style="color: #64748b; text-decoration: underline;">Unsubscribe</a>
  </div>
  ${trackingPixel}
</div>`;
  }

  // HTML template handling:
  if (logId) {
    const trackingPixel = `<img src="${baseUrl}/api/track/open/${logId}.png" width="1" height="1" style="display:none !important;" alt="" />`;
    if (personalized.includes('</body>')) {
      personalized = personalized.replace('</body>', `${trackingPixel}</body>`);
    } else {
      personalized += trackingPixel;
    }
  }

  // Ensure unsubscribe link is present if not already in template (anti-spam law compliance)
  if (!personalized.includes(unsubscribeUrl) && !personalized.includes('unsubscribe')) {
    personalized += `\n<div style="font-size: 11px; color: #94a3b8; text-align: center; margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0;">
      <p>You received this email because you are in our audience. <a href="${unsubscribeUrl}" style="color: #64748b; text-decoration: underline;">Unsubscribe</a></p>
    </div>`;
  }

  return personalized;
};

export const getRawTextContent = ({
  template = '',
  contact = {},
  campaign = {},
  baseUrl = 'http://localhost:5000'
}) => {
  if (!template) return '';
  const unsubscribeUrl = `${baseUrl}/api/unsubscribe/${contact._id || contact.id}/${campaign._id || campaign.id}`;

  const text = template.replace(/\{\{\s*([a-zA-Z0-9_.]+)(?:\|([^}]+))?\s*\}\}/g, (match, rawKey, fallbackVal) => {
    const key = rawKey.trim();
    const fallback = fallbackVal !== undefined ? fallbackVal.trim() : '';

    if (key === 'unsubscribeUrl') return unsubscribeUrl;
    if (key === 'currentDate') {
      return new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
    if (key === 'senderName') {
      return campaign.senderName || fallback || 'Our Team';
    }
    if (key === 'senderEmail') {
      return campaign.senderEmail || fallback || '';
    }

    let value = contact[key];
    if (value === undefined && contact.customFields) {
      if (typeof contact.customFields.get === 'function') {
        value = contact.customFields.get(key) || contact.customFields.get(key.replace('customFields.', ''));
      } else {
        value = contact.customFields[key] || contact.customFields[key.replace('customFields.', '')];
      }
    }

    if (value === undefined || value === null || value === '') {
      if (key === 'company' && contact.companyName) value = contact.companyName;
      if (key === 'companyName' && contact.company) value = contact.company;
      if (key === 'name' && (contact.firstName || contact.lastName)) {
        value = [contact.firstName, contact.lastName].filter(Boolean).join(' ');
      }
    }

    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return String(value);
    }
    return fallback;
  });

  return `${text}\n\nUnsubscribe: ${unsubscribeUrl}`;
};

export const personalizeSubject = ({ subject = '', contact = {} }) => {
  if (!subject) return '';

  return subject.replace(/\{\{\s*([a-zA-Z0-9_.]+)(?:\|([^}]+))?\s*\}\}/g, (match, rawKey, fallbackVal) => {
    const key = rawKey.trim();
    const fallback = fallbackVal !== undefined ? fallbackVal.trim() : '';

    if (key === 'currentDate') {
      return new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }

    let value = contact[key];

    if (value === undefined && contact.customFields) {
      if (typeof contact.customFields.get === 'function') {
        value = contact.customFields.get(key) || contact.customFields.get(key.replace('customFields.', ''));
      } else {
        value = contact.customFields[key] || contact.customFields[key.replace('customFields.', '')];
      }
    }

    if (value === undefined || value === null || value === '') {
      if (key === 'company' && contact.companyName) value = contact.companyName;
      if (key === 'companyName' && contact.company) value = contact.company;
      if (key === 'name' && (contact.firstName || contact.lastName)) {
        value = [contact.firstName, contact.lastName].filter(Boolean).join(' ');
      }
    }

    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return String(value);
    }

    return fallback;
  });
};
