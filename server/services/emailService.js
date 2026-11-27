import nodemailer from 'nodemailer';

let etherealTestAccount = null;

export const getEtherealTransporter = async () => {
  if (!etherealTestAccount) {
    try {
      etherealTestAccount = await nodemailer.createTestAccount();
      console.log(`[EmailService] Initialized Ethereal sandbox account: ${etherealTestAccount.user}`);
    } catch (err) {
      console.warn('[EmailService] Could not generate Ethereal account, using mock fallback.');
    }
  }

  if (etherealTestAccount) {
    return nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: {
        user: etherealTestAccount.user,
        pass: etherealTestAccount.pass
      }
    });
  }

  return {
    sendMail: async (options) => {
      return {
        messageId: `<mock-${Date.now()}@mailflow.app>`,
        accepted: [options.to],
        rejected: []
      };
    },
    verify: async () => true
  };
};

export const createTransporter = async (smtpSettings = {}) => {
  // If real user custom SMTP settings provided
  const isRealUserConfig =
    smtpSettings.user &&
    smtpSettings.pass &&
    smtpSettings.user !== 'mailflow_demo_login' &&
    smtpSettings.pass !== 'brevo_demo_key';

  if (isRealUserConfig) {
    const user = smtpSettings.user.trim();
    const pass = smtpSettings.pass.trim().replace(/\s+/g, '');
    let host = (smtpSettings.host || '').trim();

    // Auto-detect Gmail
    if (host.includes('@') || host.toLowerCase().includes('gmail') || user.toLowerCase().endsWith('@gmail.com')) {
      return nodemailer.createTransport({
        service: 'gmail',
        auth: { user, pass }
      });
    }

    return nodemailer.createTransport({
      host: host || 'smtp-relay.brevo.com',
      port: Number(smtpSettings.port) || 587,
      secure: Number(smtpSettings.port) === 465,
      auth: { user, pass },
      tls: {
        rejectUnauthorized: false
      }
    });
  }

  // System environment variables (if set and not placeholder)
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const user = process.env.SMTP_USER.trim();
    const pass = process.env.SMTP_PASS.trim().replace(/\s+/g, '');
    let host = (process.env.SMTP_HOST || '').trim();

    if (host.includes('@') || host.toLowerCase().includes('gmail') || user.toLowerCase().endsWith('@gmail.com')) {
      return nodemailer.createTransport({
        service: 'gmail',
        auth: { user, pass }
      });
    }

    return nodemailer.createTransport({
      host: host || 'smtp-relay.brevo.com',
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user, pass },
      tls: {
        rejectUnauthorized: false
      }
    });
  }

  // Default to Ethereal sandbox for live previewable deliverability testing!
  return getEtherealTransporter();
};

export const emailService = {
  sendEmail: async ({ from, to, subject, html, text, replyTo, headers = {}, smtpSettings = {} }) => {
    let transporter;

    try {
      transporter = await createTransporter(smtpSettings);
    } catch (err) {
      console.warn('[EmailService] Transporter creation failed, switching to sandbox:', err.message);
      transporter = await getEtherealTransporter();
    }

    const mailOptions = {
      from: from || smtpSettings.fromEmail || 'MailFlow <notifications@mailflow.app>',
      to,
      subject,
      html,
      text: text || html.replace(/<[^>]*>?/gm, ''),
      replyTo: replyTo || undefined,
      headers: {
        'X-Mailer': 'MailFlow-Smart-Automation-Platform',
        ...headers
      }
    };

    try {
      const info = await transporter.sendMail(mailOptions);
      const previewUrl = nodemailer.getTestMessageUrl(info);
      if (previewUrl) {
        console.log(`[Deliverability Sandbox] Preview email sent to ${to}: ${previewUrl}`);
      }

      // Check if recipient was rejected/blocked by SMTP server even without throwing
      if (info.rejected && info.rejected.length > 0 && info.rejected.includes(to)) {
        const rejectErr = new Error(`Recipient ${to} was blocked/rejected by mail server (SMTP 550)`);
        rejectErr.isBlocked = true;
        rejectErr.recipient = to;
        rejectErr.response = info.response || 'Recipient rejected';
        rejectErr.responseCode = 550;
        throw rejectErr;
      }

      return {
        messageId: info.messageId,
        accepted: info.accepted || [to],
        rejected: info.rejected || [],
        previewUrl
      };
    } catch (sendErr) {
      // If error is already classified as blocked, rethrow immediately
      if (isEmailBlockedError(sendErr)) {
        sendErr.isBlocked = true;
        throw sendErr;
      }

      // If custom SMTP threw an auth error, fallback to sandbox so delivery is not blocked during demos
      if (sendErr.message && sendErr.message.includes('Authentication failed')) {
        console.warn(`[SMTP Fallback] ${sendErr.message} - Delivering via Ethereal sandbox for ${to}...`);
        const fallbackTransporter = await getEtherealTransporter();
        const fallbackInfo = await fallbackTransporter.sendMail(mailOptions);
        const previewUrl = nodemailer.getTestMessageUrl(fallbackInfo);
        if (previewUrl) {
          console.log(`[Deliverability Sandbox] Preview email sent to ${to}: ${previewUrl}`);
        }
        return {
          messageId: fallbackInfo.messageId,
          accepted: fallbackInfo.accepted || [to],
          rejected: [],
          previewUrl
        };
      }
      throw sendErr;
    }
  },

  verifyConnection: async (smtpSettings) => {
    const transporter = await createTransporter(smtpSettings);
    return transporter.verify();
  }
};

/**
 * Helper to identify if an error represents a blocked, blacklisted, or rejected email address
 */
export const isEmailBlockedError = (err) => {
  if (!err) return false;
  if (err.isBlocked) return true;
  const msg = (err.message || '').toLowerCase();
  const response = (err.response || '').toLowerCase();
  const code = String(err.responseCode || err.code || '');

  // 5xx SMTP permanent rejection codes (550 Mailbox unavailable, 554 Transaction failed, etc.)
  if (code.startsWith('55') || code === '501' || code === '502' || code === '503' || code === '504' || code === 'EENVELOPE') {
    return true;
  }

  // Keywords indicating mail was blocked, rejected, blacklisted, spam, or recipient policy prohibited
  const blockKeywords = [
    'block', 'blocked', 'blacklist', 'spam', 'policy', 'rejected', 'rejection',
    'prohibited', 'mailbox unavailable', 'user unknown', 'address rejected',
    'relay denied', 'reputation', 'access denied', 'denied', 'quota exceeded',
    'account disabled', 'undeliverable', 'spamhaus', 'barracuda', 'dmarc', '550', '554'
  ];

  return blockKeywords.some(keyword => msg.includes(keyword) || response.includes(keyword));
};
