import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { emailService } from '../services/emailService.js';
import { getJwtSecret, safeErrorMessage } from '../utils/crypto.js';
import { isValidEmail, hasCRLF, sanitizeHeaderValue } from '../utils/validators.js';

const generateToken = (id) => {
  return jwt.sign({ id }, getJwtSecret(), {
    expiresIn: '30d'
  });
};

export const register = async (req, res) => {
  try {
    const { name, email, password, company } = req.body;

    if (!name || !String(name).trim() || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }

    const cleanEmail = String(email).toLowerCase().trim();
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ message: 'Please provide a valid email address.' });
    }

    if (String(password).length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters long.' });
    }

    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(400).json({ message: 'A user with this email address already exists.' });
    }

    const user = await User.create({
      name: String(name).trim(),
      email: cleanEmail,
      password: String(password),
      company: company ? String(company).trim() : ''
    });

    const token = generateToken(user._id);

    return res.status(201).json({
      token,
      user: user.toSafeObject()
    });
  } catch (err) {
    console.error('Register error:', err.message);
    return res.status(500).json({ message: safeErrorMessage(err, 'Server error during registration.') });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Please provide both email and password.' });
    }

    const cleanEmail = String(email).toLowerCase().trim();
    let user = await User.findOne({ email: cleanEmail }).select('+password +smtpSettings.pass +imapSettings.pass +brevoApiKey');

    // Only allow demo seeding in non-production environments with exact demo password
    if (
      !user &&
      process.env.NODE_ENV !== 'production' &&
      cleanEmail === 'demo@mailflow.app' &&
      password === 'MailFlow2026!'
    ) {
      user = await User.create({
        name: 'Demo Administrator',
        email: 'demo@mailflow.app',
        password,
        company: 'MailFlow Technologies',
        role: 'admin'
      });
    }

    if (!user || !(await user.comparePassword(String(password)))) {
      return res.status(401).json({ message: 'Invalid credentials. Please check your email and password.' });
    }

    const token = generateToken(user._id);

    return res.json({
      token,
      user: user.toSafeObject()
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ message: safeErrorMessage(err, 'Server error during login.') });
  }
};

export const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('+smtpSettings.pass +imapSettings.pass +brevoApiKey');
    if (!user) return res.status(404).json({ message: 'User not found.' });
    return res.json({ user: user.toSafeObject() });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch user profile.') });
  }
};

export const updateProfile = async (req, res) => {
  try {
    const { name, company, smtpSettings, imapSettings, brevoApiKey, clearBrevoApiKey } = req.body;
    const user = await User.findById(req.user._id).select('+smtpSettings.pass +imapSettings.pass +brevoApiKey');
    if (!user) return res.status(404).json({ message: 'User not found.' });

    if (name && String(name).trim()) user.name = String(name).trim();
    if (company !== undefined) user.company = String(company || '').trim();

    if (clearBrevoApiKey) {
      user.brevoApiKey = '';
    } else if (typeof brevoApiKey === 'string' && brevoApiKey.trim()) {
      user.brevoApiKey = brevoApiKey.trim();
    }

    if (smtpSettings && typeof smtpSettings === 'object') {
      if (smtpSettings.fromEmail && !isValidEmail(smtpSettings.fromEmail)) {
        return res.status(400).json({ message: 'Invalid sender From Email address.' });
      }
      if (hasCRLF(smtpSettings.fromName) || hasCRLF(smtpSettings.fromEmail) || hasCRLF(smtpSettings.host)) {
        return res.status(400).json({ message: 'Invalid characters in SMTP settings.' });
      }

      const nextPort = smtpSettings.port !== undefined ? Number(smtpSettings.port) : user.smtpSettings.port;
      if (!Number.isInteger(nextPort) || nextPort < 1 || nextPort > 65535) {
        return res.status(400).json({ message: 'SMTP port must be between 1 and 65535.' });
      }

      user.smtpSettings.host = smtpSettings.host !== undefined ? sanitizeHeaderValue(smtpSettings.host) : user.smtpSettings.host;
      user.smtpSettings.port = nextPort;
      user.smtpSettings.user = smtpSettings.user !== undefined ? String(smtpSettings.user).trim() : user.smtpSettings.user;
      user.smtpSettings.fromEmail =
        smtpSettings.fromEmail !== undefined ? sanitizeHeaderValue(smtpSettings.fromEmail) : user.smtpSettings.fromEmail;
      user.smtpSettings.fromName =
        smtpSettings.fromName !== undefined ? sanitizeHeaderValue(smtpSettings.fromName) : user.smtpSettings.fromName;

      if (smtpSettings.dailyLimit !== undefined) {
        user.smtpSettings.dailyLimit = Math.max(1, Math.min(10000, Number(smtpSettings.dailyLimit) || 400));
      }
      if (smtpSettings.hourlyLimit !== undefined) {
        user.smtpSettings.hourlyLimit = Math.max(1, Math.min(2000, Number(smtpSettings.hourlyLimit) || 80));
      }

      // Preserve existing encrypted password unless explicitly provided
      if (typeof smtpSettings.pass === 'string' && smtpSettings.pass.trim() !== '') {
        user.smtpSettings.pass = smtpSettings.pass;
      } else if (smtpSettings.clearPass) {
        user.smtpSettings.pass = '';
      }
    }

    if (imapSettings && typeof imapSettings === 'object') {
      const nextImapPort = imapSettings.port !== undefined ? Number(imapSettings.port) : (user.imapSettings?.port || 993);
      if (!Number.isInteger(nextImapPort) || nextImapPort < 1 || nextImapPort > 65535) {
        return res.status(400).json({ message: 'IMAP port must be between 1 and 65535.' });
      }
      user.imapSettings = {
        host: imapSettings.host !== undefined ? sanitizeHeaderValue(imapSettings.host) : (user.imapSettings?.host || ''),
        port: nextImapPort,
        user: imapSettings.user !== undefined ? String(imapSettings.user).trim() : (user.imapSettings?.user || ''),
        pass:
          typeof imapSettings.pass === 'string' && imapSettings.pass.trim() !== ''
            ? imapSettings.pass
            : (user.imapSettings?.pass || ''),
        tls: imapSettings.tls !== undefined ? Boolean(imapSettings.tls) : (user.imapSettings?.tls !== false)
      };
    }

    await user.save();

    return res.json({
      user: user.toSafeObject()
    });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to update user profile.') });
  }
};

export const testSmtp = async (req, res) => {
  try {
    const { host, port, user: smtpUser, pass, brevoApiKey: bodyBrevoKey } = req.body || {};
    const dbUser = await User.findById(req.user._id).select('+smtpSettings.pass +brevoApiKey');
    const savedSmtp = dbUser ? dbUser.getDecryptedSmtpSettings() : {};
    const savedBrevoKey = dbUser ? dbUser.getDecryptedBrevoApiKey() : '';

    const finalHost = String(host || savedSmtp.host || '').trim();
    const finalPort = Number(port || savedSmtp.port || 587);
    const finalUser = String(smtpUser || savedSmtp.user || '').trim();
    const finalPass = typeof pass === 'string' && pass.trim() !== '' ? pass : savedSmtp.pass;
    const finalBrevoKey = typeof bodyBrevoKey === 'string' && bodyBrevoKey.trim() !== '' ? bodyBrevoKey.trim() : savedBrevoKey;

    if ((!finalHost || !finalUser || !finalPass) && !finalBrevoKey && !(typeof finalPass === 'string' && finalPass.startsWith('xkeysib-'))) {
      return res.status(400).json({
        message: 'SMTP host, username, and password/app-password (or a Brevo API key) are required to verify connection.'
      });
    }

    if (!Number.isInteger(finalPort) || finalPort < 1 || finalPort > 65535) {
      return res.status(400).json({ message: 'SMTP port must be a valid port number (1-65535).' });
    }

    await emailService.verifyConnection(
      {
        host: finalHost,
        port: finalPort,
        user: finalUser,
        pass: finalPass
      },
      finalBrevoKey
    );

    return res.json({ message: `Mail delivery connection verified successfully${finalBrevoKey && (!finalUser || !finalPass) ? ' via Brevo API' : ` on ${finalHost}:${finalPort}`}!` });
  } catch (err) {
    return res.status(400).json({ message: `SMTP verification failed: ${err.message}` });
  }
};
