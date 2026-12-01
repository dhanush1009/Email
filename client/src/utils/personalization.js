import { escapeHtml } from './sanitizeHtml';

export const STANDARD_VARIABLES = [
  { key: 'firstName', label: 'First Name', example: 'Arun', description: "Recipient's first name" },
  { key: 'lastName', label: 'Last Name', example: 'Patel', description: "Recipient's last name" },
  { key: 'companyName', label: 'Company Name', example: 'ABC Technologies', description: "Recipient's company" },
  { key: 'email', label: 'Email Address', example: 'arun@example.com', description: "Recipient's email address" },
  { key: 'senderName', label: 'Sender Name', example: 'Your Company', description: 'Your business or sender name' },
  { key: 'jobTitle', label: 'Job Title / Role', example: 'Senior Engineer', description: "Recipient's professional title" },
  { key: 'phone', label: 'Phone Number', example: '+1 (555) 234-5678', description: "Recipient's phone" },
  { key: 'city', label: 'City', example: 'San Francisco', description: "Recipient's city location" },
  { key: 'unsubscribeUrl', label: 'Unsubscribe Link', example: 'https://mailflow.app/unsub/...', description: 'One-click unsubscribe URL' },
  {
    key: 'currentDate',
    label: 'Current Date',
    example: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    description: "Today's formatted date"
  }
];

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

const resolveField = (key, contact = {}, fallbackGlobals = {}) => {
  if (key === 'currentDate') {
    return new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  if (key === 'unsubscribeUrl') {
    return contact.unsubscribeUrl || '#unsubscribe';
  }
  if (key === 'senderName') {
    return contact.senderName || fallbackGlobals.senderName || '';
  }
  if (key === 'senderEmail') {
    return contact.senderEmail || fallbackGlobals.senderEmail || '';
  }

  let value;
  if (SAFE_CONTACT_KEYS.has(key) && Object.prototype.hasOwnProperty.call(contact, key)) {
    value = contact[key];
  } else if (contact.customFields) {
    const subKey = key.startsWith('customFields.') ? key.slice('customFields.'.length) : key;
    if (subKey !== '__proto__' && subKey !== 'constructor' && subKey !== 'prototype') {
      value = contact.customFields[subKey];
    }
  }

  if (value === undefined || value === null || value === '') {
    if (key === 'company' && contact.companyName) value = contact.companyName;
    if (key === 'companyName' && contact.company) value = contact.company;
    if (key === 'name' && (contact.firstName || contact.lastName)) {
      value = [contact.firstName, contact.lastName].filter(Boolean).join(' ');
    }
  }

  return value;
};

export const replaceVariables = (template = '', contact = {}, fallbackGlobals = {}, options = {}) => {
  if (!template) return '';
  const shouldEscapeHtml = Boolean(options.escapeValues);

  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)(?:\|([^}]+))?\s*\}\}/g, (match, rawKey, fallbackVal) => {
    const key = rawKey.trim();
    const fallback = fallbackVal !== undefined ? fallbackVal.trim() : fallbackGlobals[key] || '';
    const value = resolveField(key, contact, fallbackGlobals);

    const resolved =
      value !== undefined && value !== null && String(value).trim() !== ''
        ? String(value)
        : key === 'senderName'
        ? fallback || 'Our Team'
        : fallback;

    if (shouldEscapeHtml && key !== 'unsubscribeUrl') {
      return escapeHtml(resolved);
    }
    return resolved;
  });
};

export const extractVariables = (text = '') => {
  if (!text) return [];
  const regex = /\{\{\s*([a-zA-Z0-9_.]+)(?:\|([^}]+))?\s*\}\}/g;
  const vars = [];
  const seen = new Set();
  let match;

  while ((match = regex.exec(text)) !== null) {
    const key = match[1].trim();
    const fallback = match[2] ? match[2].trim() : null;
    if (!seen.has(key)) {
      seen.add(key);
      vars.push({ key, fallback, raw: match[0] });
    }
  }

  return vars;
};

const SYSTEM_EXEMPT_KEYS = new Set(['unsubscribeUrl', 'currentDate', 'senderName', 'senderEmail']);

export const validatePersonalization = (subject = '', body = '', contacts = []) => {
  const subjectVars = extractVariables(subject);
  const bodyVars = extractVariables(body);
  const allVars = [...subjectVars, ...bodyVars.filter((bv) => !subjectVars.some((sv) => sv.key === bv.key))];

  if (allVars.length === 0 || contacts.length === 0) {
    return {
      isValid: true,
      variablesCount: allVars.length,
      variables: allVars,
      warnings: [],
      contactsWithMissingData: []
    };
  }

  const warnings = [];
  const missingByContact = [];
  const nonFallbackVars = allVars.filter((v) => !v.fallback && !SYSTEM_EXEMPT_KEYS.has(v.key));

  if (nonFallbackVars.length === 0) {
    return {
      isValid: true,
      variablesCount: allVars.length,
      variables: allVars,
      warnings: [],
      contactsWithMissingData: []
    };
  }

  contacts.forEach((contact) => {
    const missing = [];
    nonFallbackVars.forEach((v) => {
      const val = resolveField(v.key, contact, {});
      if (val === undefined || val === null || String(val).trim() === '') {
        missing.push(v.key);
      }
    });

    if (missing.length > 0) {
      missingByContact.push({
        contact: `${contact.firstName || ''} ${contact.lastName || ''} (${contact.email})`.trim(),
        email: contact.email,
        missingFields: missing
      });
    }
  });

  if (missingByContact.length > 0) {
    warnings.push({
      type: 'missing_fields',
      message: `${missingByContact.length} of ${contacts.length} recipients have missing values for variables without fallbacks (${nonFallbackVars
        .map((v) => `{{${v.key}}}`)
        .join(', ')}). Consider adding fallback syntax like {{${nonFallbackVars[0]?.key || 'name'}|Valued Member}} or updating contacts.`,
      affectedCount: missingByContact.length
    });
  }

  return {
    isValid: warnings.length === 0,
    variablesCount: allVars.length,
    variables: allVars,
    warnings,
    contactsWithMissingData: missingByContact
  };
};
