import nodemailer from 'nodemailer';
import { decryptSecret } from '../utils/crypto.js';

let etherealTestAccount = null;

// Pooled transporter cache keyed by provider credentials
const transporterPool = new Map();

// Per-account rolling quota & circuit-breaker trackers
const accountQuotaTracker = new Map();
const providerCircuitBreaker = new Map();

export const PROVIDER_RATE_PROFILES = {
  gmail: {
    name: 'Gmail SMTP',
    maxPerSecond: 1,
    maxPerMinute: 20,
    maxPerHour: 100,
    maxPerDay: 450,
    concurrency: 2,
    maxConnections: 2
  },
  brevo: {
    name: 'Brevo SMTP',
    maxPerSecond: 5,
    maxPerMinute: 120,
    maxPerHour: 1000,
    maxPerDay: 5000,
    concurrency: 5,
    maxConnections: 4
  },
  ses: {
    name: 'Amazon SES',
    maxPerSecond: 10,
    maxPerMinute: 300,
    maxPerHour: 3000,
    maxPerDay: 10000,
    concurrency: 5,
    maxConnections: 5
  },
  custom: {
    name: 'Custom SMTP',
    maxPerSecond: 2,
    maxPerMinute: 60,
    maxPerHour: 500,
    maxPerDay: 2000,
    concurrency: 3,
    maxConnections: 3
  }
};

export const detectProviderProfile = (smtpSettings = {}) => {
  const host = String(smtpSettings.host || process.env.SMTP_HOST || '').toLowerCase();
  const user = String(smtpSettings.user || process.env.SMTP_USER || '').toLowerCase();

  if (host.includes('gmail') || user.endsWith('@gmail.com') || user.endsWith('@googlemail.com')) {
    return { key: 'gmail', ...PROVIDER_RATE_PROFILES.gmail };
  }
  if (host.includes('brevo') || host.includes('sendinblue')) {
    return { key: 'brevo', ...PROVIDER_RATE_PROFILES.brevo };
  }
  if (host.includes('amazonaws.com') || host.includes('ses')) {
    return { key: 'ses', ...PROVIDER_RATE_PROFILES.ses };
  }
  return { key: 'custom', ...PROVIDER_RATE_PROFILES.custom };
};

export const checkAccountQuota = (accountKey, smtpSettings = {}) => {
  const profile = detectProviderProfile(smtpSettings);
  const dailyLimit = Number(smtpSettings.dailyLimit) || profile.maxPerDay;
  const hourlyLimit = Number(smtpSettings.hourlyLimit) || profile.maxPerHour;
  const minuteLimit = profile.maxPerMinute;

  // Check circuit breaker first
  const cb = providerCircuitBreaker.get(accountKey);
  if (cb && cb.pausedUntil > Date.now()) {
    return {
      allowed: false,
      reason: `Circuit breaker active due to repeated SMTP failures (${cb.lastError}). Cooling down.`,
      retryAfterMs: cb.pausedUntil - Date.now(),
      profile,
      usage: { minute: 0, hour: 0, day: 0, dailyLimit, hourlyLimit, minuteLimit }
    };
  }

  const now = Date.now();
  const oneDayAgo = now - 24 * 3600 * 1000;
  const oneHourAgo = now - 3600 * 1000;
  const oneMinAgo = now - 60 * 1000;

  let timestamps = accountQuotaTracker.get(accountKey) || [];
  timestamps = timestamps.filter((t) => t > oneDayAgo);
  accountQuotaTracker.set(accountKey, timestamps);

  const dayCount = timestamps.length;
  const hourCount = timestamps.filter((t) => t > oneHourAgo).length;
  const minCount = timestamps.filter((t) => t > oneMinAgo).length;

  const usage = {
    minute: minCount,
    hour: hourCount,
    day: dayCount,
    minuteLimit,
    hourlyLimit,
    dailyLimit
  };

  if (dayCount >= dailyLimit) {
    return {
      allowed: false,
      reason: `Daily sending quota reached (${dayCount}/${dailyLimit}) for ${profile.name}.`,
      retryAfterMs: 15 * 60 * 1000,
      profile,
      usage
    };
  }
  if (hourCount >= hourlyLimit) {
    return {
      allowed: false,
      reason: `Hourly sending limit reached (${hourCount}/${hourlyLimit}) for ${profile.name}.`,
      retryAfterMs: 5 * 60 * 1000,
      profile,
      usage
    };
  }
  if (minCount >= minuteLimit) {
    return {
      allowed: false,
      reason: `Per-minute rate limit reached (${minCount}/${minuteLimit}) for ${profile.name}.`,
      retryAfterMs: 15 * 1000,
      profile,
      usage
    };
  }

  timestamps.push(now);
  accountQuotaTracker.set(accountKey, timestamps);
  return { allowed: true, profile, usage, retryAfterMs: 0 };
};

export const recordProviderSuccess = (accountKey) => {
  providerCircuitBreaker.delete(accountKey);
};

export const recordProviderError = (accountKey, errMsg = '') => {
  const existing = providerCircuitBreaker.get(accountKey) || { failures: 0, pausedUntil: 0, lastError: '' };
  existing.failures += 1;
  existing.lastError = errMsg;
  if (existing.failures >= 5) {
    existing.pausedUntil = Date.now() + 2 * 60 * 1000; // Pause 2 minutes after 5 consecutive provider errors
    console.warn(`[Circuit Breaker] Temporarily pausing SMTP account ${accountKey} for 2m: ${errMsg}`);
  }
  providerCircuitBreaker.set(accountKey, existing);
};

export const getQuotaSnapshot = (accountKey, smtpSettings = {}) => {
  const profile = detectProviderProfile(smtpSettings);
  const now = Date.now();
  const oneDayAgo = now - 24 * 3600 * 1000;
  const oneHourAgo = now - 3600 * 1000;
  const timestamps = (accountQuotaTracker.get(accountKey) || []).filter((t) => t > oneDayAgo);
  const cb = providerCircuitBreaker.get(accountKey);

  return {
    provider: profile.name,
    dailyUsed: timestamps.length,
    dailyLimit: Number(smtpSettings.dailyLimit) || profile.maxPerDay,
    hourlyUsed: timestamps.filter((t) => t > oneHourAgo).length,
    hourlyLimit: Number(smtpSettings.hourlyLimit) || profile.maxPerHour,
    circuitBreakerPaused: Boolean(cb && cb.pausedUntil > now),
    circuitBreakerUntil: cb && cb.pausedUntil > now ? new Date(cb.pausedUntil).toISOString() : null
  };
};

export const getEtherealTransporter = async () => {
  if (!etherealTestAccount) {
    etherealTestAccount = await nodemailer.createTestAccount();
    console.log(`[EmailService] Initialized Ethereal sandbox account: ${etherealTestAccount.user}`);
  }
  return nodemailer.createTransport({
    host: 'smtp.ethereal.email',
    port: 587,
    secure: false,
    auth: {
      user: etherealTestAccount.user,
      pass: etherealTestAccount.pass
    }
  });
};

const buildSmtpConfig = (smtpSettings = {}) => {
  const rawUserPass = decryptSecret(smtpSettings.pass || '');
  const isCustomConfig =
    smtpSettings.user &&
    rawUserPass &&
    smtpSettings.user !== 'mailflow_demo_login' &&
    rawUserPass !== 'brevo_demo_key';

  if (isCustomConfig) {
    return {
      host: String(smtpSettings.host || '').trim(),
      port: Number(smtpSettings.port) || 587,
      user: String(smtpSettings.user).trim(),
      pass: rawUserPass.trim().replace(/\s+/g, ''),
      fromEmail: smtpSettings.fromEmail || '',
      fromName: smtpSettings.fromName || '',
      isConfigured: true,
      source: 'user'
    };
  }

  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    return {
      host: String(process.env.SMTP_HOST || '').trim(),
      port: Number(process.env.SMTP_PORT) || 587,
      user: String(process.env.SMTP_USER).trim(),
      pass: String(process.env.SMTP_PASS).trim().replace(/\s+/g, ''),
      fromEmail: process.env.DEFAULT_FROM_EMAIL || process.env.SMTP_USER,
      fromName: process.env.DEFAULT_FROM_NAME || 'MailFlow Platform',
      isConfigured: true,
      source: 'env'
    };
  }

  return { isConfigured: false };
};

export const createTransporter = async (smtpSettings = {}) => {
  const cfg = buildSmtpConfig(smtpSettings);

  if (!cfg.isConfigured) {
    if (process.env.NODE_ENV !== 'production' && process.env.ALLOW_ETHEREAL_SANDBOX === 'true') {
      return getEtherealTransporter();
    }
    const err = new Error('SMTP credentials are not configured. Configure SMTP settings in Settings or environment variables.');
    err.code = 'SMTP_NOT_CONFIGURED';
    throw err;
  }

  const profile = detectProviderProfile(cfg);
  const cacheKey = `${cfg.host}|${cfg.port}|${cfg.user}|${cfg.pass.length}`;

  if (transporterPool.has(cacheKey)) {
    return transporterPool.get(cacheKey);
  }

  const allowInsecureTls = process.env.SMTP_ALLOW_SELF_SIGNED === 'true';

  let transporter;
  if (cfg.host.includes('@') || cfg.host.toLowerCase().includes('gmail') || cfg.user.toLowerCase().endsWith('@gmail.com')) {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      pool: true,
      maxConnections: profile.maxConnections,
      rateDelta: 1000,
      rateLimit: profile.maxPerSecond,
      auth: { user: cfg.user, pass: cfg.pass },
      tls: {
        rejectUnauthorized: !allowInsecureTls
      }
    });
  } else {
    transporter = nodemailer.createTransport({
      host: cfg.host || 'smtp-relay.brevo.com',
      port: cfg.port,
      secure: cfg.port === 465,
      pool: true,
      maxConnections: profile.maxConnections,
      rateDelta: 1000,
      rateLimit: profile.maxPerSecond,
      auth: { user: cfg.user, pass: cfg.pass },
      tls: {
        rejectUnauthorized: !allowInsecureTls
      }
    });
  }

  transporterPool.set(cacheKey, transporter);
  return transporter;
};

const safeHtmlToText = (html = '') => {
  if (!html || typeof html !== 'string') return '';
  return html
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<[^>]{0,200}>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Classify SMTP error as permanent vs transient and detect recipient-level hard blocks.
 */
export const classifySmtpError = (err) => {
  if (!err) {
    return { classification: 'transient', retryable: true, isRecipientBlocked: false, isAuthError: false, retryAfterMs: 30000 };
  }

  const msg = String(err.message || '').toLowerCase();
  const response = String(err.response || '').toLowerCase();
  const combined = `${msg} ${response}`;
  const code = String(err.responseCode || err.code || '');

  const isAuthError =
    code === '535' ||
    err.code === 'EAUTH' ||
    combined.includes('authentication failed') ||
    combined.includes('username and password not accepted') ||
    combined.includes('invalid login');

  if (isAuthError || err.code === 'SMTP_NOT_CONFIGURED') {
    return {
      classification: 'permanent',
      retryable: false,
      isRecipientBlocked: false,
      isAuthError: true,
      retryAfterMs: 0
    };
  }

  // Transient network / greylisting / 4xx rate limits
  const isTransientCode =
    code.startsWith('4') ||
    ['ETIMEDOUT', 'ECONNRESET', 'ESOCKET', 'ECONNREFUSED', 'EAI_AGAIN', 'EPIPE'].includes(err.code) ||
    combined.includes('timeout') ||
    combined.includes('try again later') ||
    combined.includes('rate limit') ||
    combined.includes('too many') ||
    combined.includes('greylist');

  if (isTransientCode) {
    return {
      classification: 'transient',
      retryable: true,
      isRecipientBlocked: false,
      isAuthError: false,
      retryAfterMs: 30000
    };
  }

  // Recipient-specific permanent rejections (550 5.1.1 user unknown, mailbox unavailable, etc.)
  const isRecipientBlocked =
    Boolean(err.isBlocked) ||
    code.startsWith('55') ||
    code === '501' ||
    code === '502' ||
    code === '503' ||
    code === '504' ||
    code === 'EENVELOPE' ||
    combined.includes('user unknown') ||
    combined.includes('no such user') ||
    combined.includes('mailbox unavailable') ||
    combined.includes('recipient address rejected') ||
    combined.includes('does not exist') ||
    combined.includes('spamhaus') ||
    combined.includes('address rejected');

  if (isRecipientBlocked) {
    return {
      classification: 'permanent',
      retryable: false,
      isRecipientBlocked: true,
      isAuthError: false,
      retryAfterMs: 0
    };
  }

  return {
    classification: code.startsWith('5') ? 'permanent' : 'transient',
    retryable: !code.startsWith('5'),
    isRecipientBlocked: false,
    isAuthError: false,
    retryAfterMs: code.startsWith('5') ? 0 : 30000
  };
};

export const isEmailBlockedError = (err) => {
  return classifySmtpError(err).isRecipientBlocked;
};

export const emailService = {
  sendEmail: async ({ from, to, subject, html, text, replyTo, unsubscribeUrl, headers = {}, smtpSettings = {} }) => {
    const cleanTo = String(to || '').trim().toLowerCase();
    const cfg = buildSmtpConfig(smtpSettings);
    const accountKey = cfg.user || 'system-default';

    const quota = checkAccountQuota(accountKey, smtpSettings);
    if (!quota.allowed) {
      const rateErr = new Error(quota.reason);
      rateErr.code = 'QUOTA_EXCEEDED';
      rateErr.responseCode = 429;
      rateErr.retryAfterMs = quota.retryAfterMs;
      throw rateErr;
    }

    const transporter = await createTransporter(smtpSettings);

    const listHeaders = {};
    if (unsubscribeUrl) {
      listHeaders['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
      listHeaders['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }

    const mailOptions = {
      from: from || cfg.fromEmail || 'MailFlow <notifications@mailflow.app>',
      to: cleanTo,
      subject,
      html,
      text: text || safeHtmlToText(html),
      replyTo: replyTo || undefined,
      headers: {
        'X-Mailer': 'MailFlow-Smart-Automation-Platform',
        ...listHeaders,
        ...headers
      }
    };

    try {
      const info = await transporter.sendMail(mailOptions);
      const previewUrl = nodemailer.getTestMessageUrl(info);
      if (previewUrl) {
        console.log(`[Deliverability Sandbox] Preview email sent to ${cleanTo}: ${previewUrl}`);
      }

      const rejectedLower = (info.rejected || []).map((r) => String(r).toLowerCase().trim());
      if (rejectedLower.includes(cleanTo)) {
        const rejectErr = new Error(`Recipient ${cleanTo} was blocked/rejected by mail server (SMTP 550)`);
        rejectErr.isBlocked = true;
        rejectErr.recipient = cleanTo;
        rejectErr.response = info.response || 'Recipient rejected';
        rejectErr.responseCode = 550;
        throw rejectErr;
      }

      recordProviderSuccess(accountKey);

      return {
        messageId: info.messageId,
        accepted: info.accepted || [cleanTo],
        rejected: info.rejected || [],
        previewUrl,
        provider: quota.profile.name
      };
    } catch (sendErr) {
      const classified = classifySmtpError(sendErr);
      if (classified.isRecipientBlocked) {
        sendErr.isBlocked = true;
      } else {
        // Track provider/auth/connection errors for circuit breaker (do NOT trip on bad recipient email)
        recordProviderError(accountKey, sendErr.message);
      }
      throw sendErr;
    }
  },

  verifyConnection: async (smtpSettings) => {
    const cfg = buildSmtpConfig(smtpSettings);
    if (!cfg.isConfigured) {
      throw new Error('SMTP host, username, and password are required.');
    }
    const transporter = await createTransporter(smtpSettings);
    return transporter.verify();
  },

  getSmtpHealthStatus: (smtpSettings = {}) => {
    const cfg = buildSmtpConfig(smtpSettings);
    const quota = getQuotaSnapshot(cfg.user || 'system-default', smtpSettings);
    return {
      configured: cfg.isConfigured,
      source: cfg.source || 'none',
      host: cfg.host || '',
      ...quota
    };
  },

  closeAllPools: () => {
    for (const transporter of transporterPool.values()) {
      try {
        transporter.close?.();
      } catch {}
    }
    transporterPool.clear();
  }
};
