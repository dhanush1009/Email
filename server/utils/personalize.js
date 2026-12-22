import { escapeHtml, sanitizeEmailHtml } from './sanitizeHtml.js';

const SAFE_CONTACT_KEYS = new Set([
  'firstName',
  'lastName',
  'email',
  'company',
  'companyName',
  'jobTitle',
  'phone',
  'city',
  'group',
  'category'
]);

const resolveVariableValue = (key, rawContact = {}, rawCampaign = {}, fallback = '', unsubscribeUrl = '') => {
  const contact = rawContact && typeof rawContact.toObject === 'function' ? rawContact.toObject() : (rawContact || {});
  const campaign = rawCampaign && typeof rawCampaign.toObject === 'function' ? rawCampaign.toObject() : (rawCampaign || {});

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

  let value;
  if (SAFE_CONTACT_KEYS.has(key) && Object.prototype.hasOwnProperty.call(contact, key)) {
    value = contact[key];
  } else if (contact.customFields) {
    const cleanCustomKey = key.startsWith('customFields.') ? key.slice('customFields.'.length) : key;
    if (cleanCustomKey !== '__proto__' && cleanCustomKey !== 'constructor' && cleanCustomKey !== 'prototype') {
      if (typeof contact.customFields.get === 'function') {
        value = contact.customFields.get(cleanCustomKey);
      } else if (Object.prototype.hasOwnProperty.call(contact.customFields, cleanCustomKey)) {
        value = contact.customFields[cleanCustomKey];
      }
    }
  }

  // Name & company aliases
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
};

export const buildUnsubscribeUrl = ({ baseUrl = 'http://localhost:5000', contact = {}, campaign = {} }) => {
  const cleanBase = String(baseUrl || 'http://localhost:5000').replace(/\/+$/, '');
  const contactId = encodeURIComponent(String(contact._id || contact.id || ''));
  const campaignId = encodeURIComponent(String(campaign._id || campaign.id || ''));
  const tokenParam = contact.unsubscribeToken ? `?token=${encodeURIComponent(contact.unsubscribeToken)}` : '';
  return `${cleanBase}/api/unsubscribe/${contactId}/${campaignId}${tokenParam}`;
};

const isTemplateHtml = (template = '') => {
  return /<\/?(?:p|div|span|br|a|img|table|tr|td|th|thead|tbody|h[1-6]|ul|ol|li|strong|em|b|i|u|html|head|body|style|section|header|footer)\b[^>]*>/i.test(
    template
  );
};

export const personalizeContent = ({
  template = '',
  contact = {},
  campaign = {},
  logId = '',
  trackingToken = '',
  baseUrl = 'http://localhost:5000'
}) => {
  if (!template) return '';

  const cleanBase = String(baseUrl || 'http://localhost:5000').replace(/\/+$/, '');
  const unsubscribeUrl = buildUnsubscribeUrl({ baseUrl: cleanBase, contact, campaign });
  const isHtml = isTemplateHtml(template);

  let personalized = template.replace(/\{\{\s*([a-zA-Z0-9_.]+)(?:\|([^}]+))?\s*\}\}/g, (match, rawKey, fallbackVal) => {
    const key = rawKey.trim();
    const fallback = fallbackVal !== undefined ? fallbackVal.trim() : '';
    const resolved = resolveVariableValue(key, contact, campaign, fallback, unsubscribeUrl);

    if (key === 'unsubscribeUrl') {
      return resolved;
    }
    return isHtml ? escapeHtml(resolved) : resolved;
  });

  const tokenQuery = trackingToken ? `?t=${encodeURIComponent(trackingToken)}` : '';
  const trackingPixel = logId
    ? `<img src="${escapeHtml(cleanBase)}/api/track/open/${encodeURIComponent(logId)}.png${tokenQuery}" width="1" height="1" style="display:none !important;" alt="" />`
    : '';

  if (!isHtml) {
    const lines = personalized
      .split('\n')
      .map((line) => (line.trim() === '' ? '<br/>' : `<p style="margin: 0 0 12px 0;">${escapeHtml(line)}</p>`))
      .join('\n');

    return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; padding: 24px 20px; white-space: pre-wrap; word-break: break-word;">
  ${lines}
  <div style="font-size: 11px; color: #94a3b8; margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0; text-align: left;">
    Sent with MailFlow &bull; <a href="${escapeHtml(unsubscribeUrl)}" style="color: #64748b; text-decoration: underline;">Unsubscribe</a>
  </div>
  ${trackingPixel}
</div>`;
  }

  personalized = sanitizeEmailHtml(personalized);

  if (trackingPixel) {
    if (/<\/body>/i.test(personalized)) {
      personalized = personalized.replace(/<\/body>/i, `${trackingPixel}</body>`);
    } else {
      personalized += trackingPixel;
    }
  }

  if (!personalized.includes(unsubscribeUrl) && !/\/api\/unsubscribe\//i.test(personalized)) {
    personalized += `\n<div style="font-size: 11px; color: #94a3b8; text-align: center; margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0;">
      <p>You received this email because you are in our audience. <a href="${escapeHtml(unsubscribeUrl)}" style="color: #64748b; text-decoration: underline;">Unsubscribe</a></p>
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
  const unsubscribeUrl = buildUnsubscribeUrl({ baseUrl, contact, campaign });

  const text = template.replace(/\{\{\s*([a-zA-Z0-9_.]+)(?:\|([^}]+))?\s*\}\}/g, (match, rawKey, fallbackVal) => {
    const key = rawKey.trim();
    const fallback = fallbackVal !== undefined ? fallbackVal.trim() : '';
    return resolveVariableValue(key, contact, campaign, fallback, unsubscribeUrl);
  });

  return `${text}\n\nUnsubscribe: ${unsubscribeUrl}`;
};

export const personalizeSubject = ({ subject = '', contact = {} }) => {
  if (!subject) return '';

  return subject
    .replace(/\{\{\s*([a-zA-Z0-9_.]+)(?:\|([^}]+))?\s*\}\}/g, (match, rawKey, fallbackVal) => {
      const key = rawKey.trim();
      const fallback = fallbackVal !== undefined ? fallbackVal.trim() : '';
      return resolveVariableValue(key, contact, {}, fallback, '');
    })
    .replace(/[\r\n]+/g, ' ')
    .trim();
};
