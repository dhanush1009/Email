import crypto from 'crypto';

const ENC_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';

/**
 * Derive a deterministic 32-byte key from environment secret without exposing raw secrets.
 * Falls back cleanly in local development while warning in production if unset.
 */
const getEncryptionKey = () => {
  const rawSecret =
    process.env.CREDENTIALS_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    'mailflow_dev_only_fallback_key_change_in_prod';

  if (
    process.env.NODE_ENV === 'production' &&
    !process.env.CREDENTIALS_ENCRYPTION_KEY &&
    !process.env.JWT_SECRET
  ) {
    console.warn('[Security Warning] CREDENTIALS_ENCRYPTION_KEY or JWT_SECRET should be set in production.');
  }

  return crypto.createHash('sha256').update(String(rawSecret)).digest();
};

export const isEncryptedSecret = (val) => {
  return typeof val === 'string' && val.startsWith(ENC_PREFIX);
};

/**
 * Encrypt sensitive credential strings (SMTP pass, API keys) at rest using AES-256-GCM.
 */
export const encryptSecret = (plainText) => {
  if (plainText === undefined || plainText === null || plainText === '') return '';
  const str = String(plainText);
  if (isEncryptedSecret(str)) return str;

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENC_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
};

/**
 * Decrypt stored credential strings. Backward-compatible with legacy plaintext rows.
 */
export const decryptSecret = (storedValue) => {
  if (storedValue === undefined || storedValue === null || storedValue === '') return '';
  const str = String(storedValue);

  if (!isEncryptedSecret(str)) {
    return str;
  }

  try {
    const payload = str.slice(ENC_PREFIX.length);
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return '';

    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));

    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final()
    ]);

    return decrypted.toString('utf8');
  } catch (err) {
    console.error('[Crypto] Failed to decrypt stored credential:', err.message);
    return '';
  }
};

export const generateSecureToken = (bytes = 24) => {
  return crypto.randomBytes(bytes).toString('hex');
};

export const getJwtSecret = () => {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim()) {
    return process.env.JWT_SECRET.trim();
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn('[Security Warning] JWT_SECRET is missing in production environment!');
  }
  return 'mailflow_dev_secret_key_change_me';
};

export const safeErrorMessage = (err, fallback = 'An unexpected server error occurred.') => {
  if (process.env.NODE_ENV === 'production') {
    return fallback;
  }
  return err?.message || fallback;
};
