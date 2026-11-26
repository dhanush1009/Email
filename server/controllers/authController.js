import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { emailService } from '../services/emailService.js';

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET || 'mailflow_secret_key_2026_production', {
    expiresIn: '30d'
  });
};

export const register = async (req, res) => {
  try {
    const { name, email, password, company } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }

    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(400).json({ message: 'A user with this email address already exists.' });
    }

    const user = await User.create({
      name,
      email: email.toLowerCase(),
      password,
      company: company || ''
    });

    const token = generateToken(user._id);

    return res.status(201).json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        company: user.company,
        role: user.role,
        smtpSettings: user.smtpSettings
      }
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ message: err.message || 'Server error during registration.' });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Please provide both email and password.' });
    }

    let user = await User.findOne({ email: email.toLowerCase() });

    // Auto-seed demo admin if not present and demo credentials entered
    if (!user && email.toLowerCase() === 'demo@mailflow.app') {
      user = await User.create({
        name: 'Demo Administrator',
        email: 'demo@mailflow.app',
        password: password || 'MailFlow2026!',
        company: 'MailFlow Technologies',
        role: 'admin'
      });
    }

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid credentials. Please check your email and password.' });
    }

    const token = generateToken(user._id);

    return res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        company: user.company,
        role: user.role,
        smtpSettings: user.smtpSettings,
        brevoApiKey: user.brevoApiKey
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ message: err.message || 'Server error during login.' });
  }
};

export const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    return res.json({ user });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const updateProfile = async (req, res) => {
  try {
    const { name, company, smtpSettings, brevoApiKey } = req.body;
    const user = await User.findById(req.user._id);

    if (name) user.name = name;
    if (company !== undefined) user.company = company;
    if (brevoApiKey !== undefined) user.brevoApiKey = brevoApiKey;
    if (smtpSettings) {
      user.smtpSettings = {
        ...user.smtpSettings,
        ...smtpSettings
      };
    }

    await user.save();

    return res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        company: user.company,
        role: user.role,
        smtpSettings: user.smtpSettings,
        brevoApiKey: user.brevoApiKey
      }
    });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const testSmtp = async (req, res) => {
  try {
    const { host, port, user, pass } = req.body;
    await emailService.verifyConnection({ host, port, user, pass });
    return res.json({ message: 'SMTP connection verified successfully!' });
  } catch (err) {
    return res.status(400).json({ message: `SMTP verification failed: ${err.message}` });
  }
};
