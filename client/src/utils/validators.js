/**
 * Email and contact validation helpers
 */

export const isValidEmail = (email = '') => {
  if (!email || typeof email !== 'string') return false;
  const re = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
  return re.test(email.trim());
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
  if (!campaign.senderName || !campaign.senderName.trim()) errors.senderName = 'Sender name is required';
  if (!campaign.body || !campaign.body.trim()) errors.body = 'Email content body cannot be empty';

  return {
    isValid: Object.keys(errors).length === 0,
    errors
  };
};
