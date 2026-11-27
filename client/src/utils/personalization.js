/**
 * MailFlow Personalization Engine
 * Handles variable parsing, replacement, fallback values, extraction, and validation.
 */

export const STANDARD_VARIABLES = [
  { key: 'firstName', label: 'First Name', example: 'Arun', description: "Recipient's first name" },
  { key: 'lastName', label: 'Last Name', example: 'Patel', description: "Recipient's last name" },
  { key: 'companyName', label: 'Company Name', example: 'ABC Technologies', description: "Recipient's company" },
  { key: 'email', label: 'Email Address', example: 'arun@example.com', description: "Recipient's email address" },
  { key: 'senderName', label: 'Sender Name', example: 'Befhue Company', description: 'Your business or sender name' },
  { key: 'jobTitle', label: 'Job Title / Role', example: 'Senior Engineer', description: "Recipient's professional title" },
  { key: 'phone', label: 'Phone Number', example: '+1 (555) 234-5678', description: "Recipient's phone" },
  { key: 'city', label: 'City', example: 'San Francisco', description: "Recipient's city location" },
  { key: 'unsubscribeUrl', label: 'Unsubscribe Link', example: 'https://mailflow.app/unsub/...', description: 'One-click unsubscribe URL' },
  { key: 'currentDate', label: 'Current Date', example: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }), description: "Today's formatted date" }
];

/**
 * Replaces {{variable}} or {{variable|fallback}} with contact's real values
 */
export const replaceVariables = (template = '', contact = {}, fallbackGlobals = {}) => {
  if (!template) return '';

  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)(?:\|([^}]+))?\s*\}\}/g, (match, rawKey, fallbackVal) => {
    const key = rawKey.trim();
    const fallback = fallbackVal !== undefined ? fallbackVal.trim() : (fallbackGlobals[key] || '');

    // Handle special system variables
    if (key === 'currentDate') {
      return new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
    if (key === 'unsubscribeUrl') {
      return contact.unsubscribeUrl || '#unsubscribe';
    }
    if (key === 'senderName') {
      return contact.senderName || fallbackGlobals.senderName || fallback || 'Our Team';
    }
    if (key === 'senderEmail') {
      return contact.senderEmail || fallbackGlobals.senderEmail || fallback || '';
    }

    // Check direct contact fields
    let value = contact[key];

    // Check nested customFields e.g. customFields.tier or just tier
    if (value === undefined && contact.customFields) {
      if (key.startsWith('customFields.')) {
        const subKey = key.replace('customFields.', '');
        value = contact.customFields[subKey];
      } else {
        value = contact.customFields[key];
      }
    }

    // Check fallback aliases
    if (value === undefined || value === null || value === '') {
      if (key === 'company' && contact.companyName) value = contact.companyName;
      if (key === 'companyName' && contact.company) value = contact.company;
      if (key === 'name' && (contact.firstName || contact.lastName)) {
        value = [contact.firstName, contact.lastName].filter(Boolean).join(' ');
      }
    }

    // Return value if present and non-empty, otherwise use fallback or original tag if configured
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return String(value);
    }

    return fallback;
  });
};

/**
 * Extracts all unique {{variables}} found in a string
 */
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

/**
 * Validates whether all variables in subject & body have values or fallbacks
 */
export const validatePersonalization = (subject = '', body = '', contacts = []) => {
  const subjectVars = extractVariables(subject);
  const bodyVars = extractVariables(body);
  const allVars = [...subjectVars, ...bodyVars.filter(bv => !subjectVars.some(sv => sv.key === bv.key))];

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

  // Check variables that don't have a fallback
  const nonFallbackVars = allVars.filter(v => !v.fallback && v.key !== 'unsubscribeUrl' && v.key !== 'currentDate');

  contacts.slice(0, 50).forEach(contact => {
    const missing = [];
    nonFallbackVars.forEach(v => {
      let val = contact[v.key];
      if (val === undefined && contact.customFields) {
        val = contact.customFields[v.key.replace('customFields.', '')];
      }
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
      message: `${missingByContact.length} of ${contacts.length} recipients have missing values for variables without fallbacks (${nonFallbackVars.map(v => `{{${v.key}}}`).join(', ')}). Consider adding fallback syntax like {{${nonFallbackVars[0]?.key || 'name'}|Valued Member}} or updating contacts.`,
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
