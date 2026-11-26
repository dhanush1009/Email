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

  // Inject tracking pixel before </body> or at the end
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
