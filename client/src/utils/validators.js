const STRICT_EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export const isValidEmail = (email = '') => {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  const parts = trimmed.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const tld = parts[1].split('.').pop();
  if (!tld || tld.length < 2) return false;
  return STRICT_EMAIL_REGEX.test(trimmed);
};

export const validateContact = (contact = {}) => {
  const errors = {};
  if (!contact.email || !contact.email.trim()) {
    errors.email = 'Email address is required';
  } else if (!isValidEmail(contact.email)) {
    errors.email = 'Please provide a valid email format (e.g. name@domain.com)';
  }
  return {
    isValid: Object.keys(errors).length === 0,
    errors
  };
};

export const validateCampaign = (campaign = {}) => {
  const errors = {};
  if (!campaign.name || !campaign.name.trim()) errors.name = 'Campaign name is required';
  if (!campaign.subject || !campaign.subject.trim()) errors.subject = 'Email subject is required';
  if (!campaign.senderEmail || !campaign.senderEmail.trim()) {
    errors.senderEmail = 'Sender email is required';
  } else if (!isValidEmail(campaign.senderEmail)) {
    errors.senderEmail = 'Sender email must be valid';
  }
  if (campaign.replyTo && campaign.replyTo.trim() && !isValidEmail(campaign.replyTo)) {
    errors.replyTo = 'Reply-To email address must be valid';
  }
  if (!campaign.senderName || !campaign.senderName.trim()) errors.senderName = 'Sender name is required';
  if (!campaign.body || !campaign.body.trim()) errors.body = 'Email content body cannot be empty';
  if (campaign.recipientType === 'group' && (!campaign.group || !campaign.group.trim())) {
    errors.group = 'Please select a target contact group';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors
  };
};
