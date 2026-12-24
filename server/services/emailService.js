import nodemailer from 'nodemailer';
import { decryptSecret } from '../utils/crypto.js';
import { isValidEmail } from '../utils/validators.js';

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

const parseFromHeader = (rawFrom = '', fallbackEmail = '', fallbackName = 'MailFlow') => {
  const trimmed = String(rawFrom || '').trim();
  const bracketMatch = trimmed.match(/^"?([^"<]+?)"?\s*<\s*([^>\s]+@[^>\s]+)\s*>$/);
  if (bracketMatch) {
    return {
      name: bracketMatch[1].trim() || fallbackName,
      email: bracketMatch[2].trim()
    };
  }
  if (isValidEmail(trimmed)) {
    return { name: fallbackName, email: trimmed };
  }
  return { name: fallbackName, email: fallbackEmail };
};

const sendViaBrevoApi = async ({ apiKey, from, to, subject, html, text, replyTo, headers = {} }) => {
  const parsedSender = parseFromHeader(from, process.env.DEFAULT_FROM_EMAIL || '', process.env.DEFAULT_FROM_NAME || 'MailFlow');
  if (!parsedSender.email || !isValidEmail(parsedSender.email)) {
    const senderErr = new Error('A valid sender email (From Email) is required to send via Brevo API.');
    senderErr.code = 'SMTP_NOT_CONFIGURED';
    throw senderErr;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const payload = {
      sender: {
        name: parsedSender.name || 'MailFlow',
        email: parsedSender.email
      },
      to: [{ email: to }],
      subject,
      htmlContent: html || `<p>${String(text || '')}</p>`,
      textContent: text || undefined,
      headers: Object.keys(headers).length > 0 ? headers : undefined
    };

    if (replyTo && isValidEmail(replyTo)) {
      payload.replyTo = { email: String(replyTo).trim() };
    }

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'content-type': 'application/json',
        'api-key': apiKey
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const apiMsg = data?.message || `Brevo API error (${res.status})`;
      const err = new Error(apiMsg);
      if (res.status === 401 || res.status === 403) {
        err.responseCode = 535;
        err.code = 'EAUTH';
      } else if (res.status === 429 || res.status >= 500) {
        err.responseCode = res.status;
      } else {
        err.responseCode = 550;
        err.isBlocked = /invalid_parameter|recipient|bounce|blacklist/i.test(String(data?.code || apiMsg));
      }
      throw err;
    }

    return {
      messageId: data?.messageId || `<brevo-${Date.now()}@brevo.api>`,
      accepted: [to],
      rejected: [],
      provider: 'Brevo API'
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutErr = new Error('Brevo API request timed out');
      timeoutErr.code = 'ETIMEDOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
};

const buildSmtpConfig = (smtpSettings = {}) => {
  const rawUserPass = decryptSecret(smtpSettings.pass || '');
  const trimmedPass = rawUserPass.trim().replace(/\s+/g, '');
  const trimmedUser = String(smtpSettings.user || '').trim();
  let trimmedHost = String(smtpSettings.host || '').trim();

  if (!trimmedHost && trimmedUser.toLowerCase().endsWith('@gmail.com')) {
    trimmedHost = 'smtp.gmail.com';
  }

  // Detect Brevo v3 REST API keys (xkeysib-...) pasted into SMTP password box
  if (trimmedPass.startsWith('xkeysib-')) {
    return {
      host: trimmedHost || 'smtp-relay.brevo.com',
      port: Number(smtpSettings.port) || 587,
      user: trimmedUser,
      pass: '',
      fromEmail: smtpSettings.fromEmail || (isValidEmail(trimmedUser) ? trimmedUser : ''),
      fromName: smtpSettings.fromName || '',
      isConfigured: false,
      isBrevoApiKeyOnly: true,
      brevoApiKey: trimmedPass,
      source: 'user'
    };
  }

  const isCustomConfig =
    trimmedUser &&
    trimmedPass &&
    trimmedUser !== 'mailflow_demo_login' &&
    trimmedPass !== 'brevo_demo_key';

  if (isCustomConfig) {
    return {
      host: trimmedHost,
      port: Number(smtpSettings.port) || 587,
      user: trimmedUser,
      pass: trimmedPass,
      fromEmail: smtpSettings.fromEmail || (isValidEmail(trimmedUser) ? trimmedUser : ''),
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
    const gmailPort = Number(cfg.port) || 587;
    transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: gmailPort,
      secure: gmailPort === 465,
      family: 4, // Force IPv4 so Linux/Render containers do not hang 120s on unreachable IPv6
      pool: true,
      maxConnections: profile.maxConnections,
      rateDelta: 1000,
      rateLimit: profile.maxPerSecond,
      connectionTimeout: 12000,
      greetingTimeout: 12000,
      socketTimeout: 20000,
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
      family: 4,
      pool: true,
      maxConnections: profile.maxConnections,
      rateDelta: 1000,
      rateLimit: profile.maxPerSecond,
      connectionTimeout: 12000,
      greetingTimeout: 12000,
      socketTimeout: 20000,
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
    return {
      classification: 'transient',
      retryable: true,
      isRecipientBlocked: false,
      isAuthError: false,
      isSenderLimit: false,
      retryAfterMs: 30000
    };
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
      isSenderLimit: false,
      retryAfterMs: 0
    };
  }

  // Sender-account daily/hourly sending quota exhausted (e.g. Gmail 550-5.4.5 Daily user sending limit exceeded)
  const isSenderLimit =
    combined.includes('5.4.5') ||
    combined.includes('daily user sending limit') ||
    combined.includes('daily sending quota') ||
    combined.includes('sending limit exceeded') ||
    combined.includes('exceeded your daily limit') ||
    combined.includes('unusual sending activity') ||
    combined.includes('relay limit');

  if (isSenderLimit) {
    return {
      classification: 'transient',
      retryable: false,
      isRecipientBlocked: false,
      isAuthError: false,
      isSenderLimit: true,
      retryAfterMs: 3600000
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
      isSenderLimit: false,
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
      isSenderLimit: false,
      retryAfterMs: 0
    };
  }

  return {
    classification: code.startsWith('5') ? 'permanent' : 'transient',
    retryable: !code.startsWith('5'),
    isRecipientBlocked: false,
    isAuthError: false,
    isSenderLimit: false,
    retryAfterMs: code.startsWith('5') ? 0 : 30000
  };
};

export const isEmailBlockedError = (err) => {
  return classifySmtpError(err).isRecipientBlocked;
};

export const emailService = {
  sendEmail: async ({ from, to, subject, html, text, replyTo, unsubscribeUrl, headers = {}, smtpSettings = {}, brevoApiKey = '' }) => {
    const cleanTo = String(to || '').trim().toLowerCase();
    const cfg = buildSmtpConfig(smtpSettings);
    const resolvedBrevoKey =
      decryptSecret(brevoApiKey || '').trim() ||
      cfg.brevoApiKey ||
      String(process.env.BREVO_API_KEY || '').trim();
    const accountKey = cfg.user || cfg.fromEmail || 'system-default';

    const quota = checkAccountQuota(accountKey, smtpSettings);
    if (!quota.allowed) {
      const rateErr = new Error(quota.reason);
      rateErr.code = 'QUOTA_EXCEEDED';
      rateErr.responseCode = 429;
      rateErr.retryAfterMs = quota.retryAfterMs;
      throw rateErr;
    }

    const listHeaders = {};
    if (unsubscribeUrl) {
      listHeaders['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
      listHeaders['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }

    const mergedHeaders = {
      'X-Mailer': 'MailFlow-Smart-Automation-Platform',
      ...listHeaders,
      ...headers
    };

    const parsedFrom = parseFromHeader(
      from,
      cfg.fromEmail || (isValidEmail(cfg.user) ? cfg.user : 'notifications@mailflow.app'),
      cfg.fromName || 'MailFlow'
    );
    const safeFromHeader = `"${parsedFrom.name}" <${parsedFrom.email}>`;

    // Direct Brevo HTTP API path when configured without SMTP or using an xkeysib REST key
    if (resolvedBrevoKey && (!cfg.isConfigured || cfg.isBrevoApiKeyOnly)) {
      try {
        const brevoRes = await sendViaBrevoApi({
          apiKey: resolvedBrevoKey,
          from: safeFromHeader,
          to: cleanTo,
          subject,
          html,
          text: text || safeHtmlToText(html),
          replyTo,
          headers: mergedHeaders
        });
        recordProviderSuccess(accountKey);
        return brevoRes;
      } catch (brevoErr) {
        if (!classifySmtpError(brevoErr).isRecipientBlocked) {
          recordProviderError(accountKey, brevoErr.message);
        }
        throw brevoErr;
      }
    }

    const transporter = await createTransporter(smtpSettings);

    const mailOptions = {
      from: safeFromHeader,
      to: cleanTo,
      subject,
      html,
      text: text || safeHtmlToText(html),
      replyTo: replyTo || undefined,
      headers: mergedHeaders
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
      // If cloud host blocks outbound SMTP ports (e.g. ETIMEDOUT / ECONNREFUSED), try SSL 465 for Gmail or Brevo HTTPS API
      let activeErr = sendErr;
      const isNetworkBlocked = (errObj) =>
        /ETIMEDOUT|ECONNREFUSED|ECONNRESET|ESOCKET|ENETUNREACH|EAI_AGAIN/i.test(String(errObj?.code || '')) ||
        /connection timeout|timed out|socket/i.test(String(errObj?.message || ''));

      const currentCfg = buildSmtpConfig(smtpSettings);
      const isGmail587 =
        currentCfg.isConfigured &&
        Number(currentCfg.port || 587) === 587 &&
        (String(currentCfg.host || '').toLowerCase().includes('gmail') ||
          String(currentCfg.user || '').toLowerCase().endsWith('@gmail.com'));

      if (isNetworkBlocked(activeErr) && isGmail587) {
        try {
          console.warn('[EmailService] Gmail port 587 timed out; retrying via SSL port 465.');
          const sslTransporter = await createTransporter({ ...smtpSettings, port: 465 });
          const info465 = await sslTransporter.sendMail(mailOptions);
          recordProviderSuccess(accountKey);
          return {
            messageId: info465.messageId,
            accepted: info465.accepted || [cleanTo],
            rejected: info465.rejected || [],
            previewUrl: nodemailer.getTestMessageUrl(info465),
            provider: quota.profile.name
          };
        } catch (err465) {
          activeErr = err465;
        }
      }

      if (isNetworkBlocked(activeErr) && resolvedBrevoKey) {
        try {
          console.warn(`[EmailService] SMTP connection blocked (${activeErr.code}); routing through Brevo HTTPS API.`);
          const brevoRes = await sendViaBrevoApi({
            apiKey: resolvedBrevoKey,
            from: safeFromHeader,
            to: cleanTo,
            subject,
            html,
            text: text || safeHtmlToText(html),
            replyTo,
            headers: mergedHeaders
          });
          recordProviderSuccess(accountKey);
          return brevoRes;
        } catch (fallbackErr) {
          activeErr = fallbackErr;
        }
      }

      const classified = classifySmtpError(activeErr);
      if (classified.isRecipientBlocked) {
        activeErr.isBlocked = true;
      } else {
        // Track provider/auth/connection errors for circuit breaker (do NOT trip on bad recipient email)
        recordProviderError(accountKey, activeErr.message);
      }
      throw activeErr;
    }
  },

  verifyConnection: async (smtpSettings, brevoApiKey = '') => {
    const cfg = buildSmtpConfig(smtpSettings);
    const resolvedBrevoKey = decryptSecret(brevoApiKey || '').trim() || cfg.brevoApiKey || '';

    if (!cfg.isConfigured && resolvedBrevoKey) {
      const res = await fetch('https://api.brevo.com/v3/account', {
        headers: { 'api-key': resolvedBrevoKey, 'accept': 'application/json' }
      });
      if (!res.ok) {
        throw new Error('Brevo API key authentication failed.');
      }
      return true;
    }

    if (!cfg.isConfigured) {
      throw new Error('SMTP host, username, and password (or Brevo API key) are required.');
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
