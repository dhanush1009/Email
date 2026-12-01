import mongoose from 'mongoose';

const STRICT_EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export const isValidEmail = (email = '') => {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  const parts = trimmed.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64 || !domain || domain.length > 255) return false;
  const tld = domain.split('.').pop();
  if (!tld || tld.length < 2) return false;
  return STRICT_EMAIL_REGEX.test(trimmed);
};

export const isValidObjectId = (id) => {
  if (!id || typeof id !== 'string') return false;
  return mongoose.Types.ObjectId.isValid(id) && String(new mongoose.Types.ObjectId(id)) === id;
};

export const escapeRegex = (str = '', maxLength = 100) => {
  const safe = String(str || '').slice(0, maxLength);
  return safe.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

export const clampPagination = (page = 1, limit = 50, maxLimit = 200) => {
  const parsedPage = Number.parseInt(page, 10);
  const parsedLimit = Number.parseInt(limit, 10);

  const safePage = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  const safeLimit =
    Number.isFinite(parsedLimit) && parsedLimit >= 1
      ? Math.min(parsedLimit, maxLimit)
      : Math.min(50, maxLimit);

  return {
    page: safePage,
    limit: safeLimit,
    skip: (safePage - 1) * safeLimit
  };
};

export const hasCRLF = (value = '') => /[\r\n]/.test(String(value || ''));

export const sanitizeHeaderValue = (value = '') => {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
};

export const isSafeHttpUrl = (rawUrl = '') => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * Protect CSV and Excel exports from spreadsheet formula injection (DDE/CSV injection).
 */
export const sanitizeSpreadsheetCell = (value) => {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
};
