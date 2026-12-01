import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { encryptSecret, decryptSecret, isEncryptedSecret } from '../utils/crypto.js';
import { isValidEmail } from '../utils/validators.js';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      validate: {
        validator: (v) => isValidEmail(v),
        message: 'Invalid email address format'
      }
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
      select: false
    },
    company: {
      type: String,
      trim: true,
      default: ''
    },
    role: {
      type: String,
      enum: ['admin', 'user'],
      default: 'user'
    },
    smtpSettings: {
      host: { type: String, default: 'smtp-relay.brevo.com', trim: true },
      port: { type: Number, default: 587 },
      user: { type: String, default: '', trim: true },
      pass: { type: String, default: '', select: false },
      fromEmail: { type: String, default: 'notifications@mailflow.app', trim: true },
      fromName: { type: String, default: 'MailFlow Platform', trim: true },
      dailyLimit: { type: Number, default: 400 },
      hourlyLimit: { type: Number, default: 80 }
    },
    imapSettings: {
      host: { type: String, default: '', trim: true },
      port: { type: Number, default: 993 },
      user: { type: String, default: '', trim: true },
      pass: { type: String, default: '', select: false },
      tls: { type: Boolean, default: true },
      lastSyncedAt: { type: Date },
      lastUid: { type: Number, default: 0 }
    },
    brevoApiKey: {
      type: String,
      default: '',
      select: false
    }
  },
  {
    timestamps: true
  }
);

// Hash password & encrypt SMTP/IMAP/API secrets before saving
userSchema.pre('save', async function (next) {
  if (this.isModified('password')) {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
  }

  if (this.isModified('smtpSettings.pass') && this.smtpSettings?.pass && !isEncryptedSecret(this.smtpSettings.pass)) {
    this.smtpSettings.pass = encryptSecret(this.smtpSettings.pass);
  }

  if (this.isModified('imapSettings.pass') && this.imapSettings?.pass && !isEncryptedSecret(this.imapSettings.pass)) {
    this.imapSettings.pass = encryptSecret(this.imapSettings.pass);
  }

  if (this.isModified('brevoApiKey') && this.brevoApiKey && !isEncryptedSecret(this.brevoApiKey)) {
    this.brevoApiKey = encryptSecret(this.brevoApiKey);
  }

  next();
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  if (!this.password) return false;
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.getDecryptedSmtpSettings = function () {
  const s = this.smtpSettings || {};
  return {
    host: s.host || '',
    port: s.port || 587,
    user: s.user || '',
    pass: decryptSecret(s.pass || ''),
    fromEmail: s.fromEmail || '',
    fromName: s.fromName || 'MailFlow Platform',
    dailyLimit: s.dailyLimit || 400,
    hourlyLimit: s.hourlyLimit || 80
  };
};

userSchema.methods.getDecryptedImapSettings = function () {
  const imap = this.imapSettings || {};
  const smtp = this.smtpSettings || {};
  return {
    host: imap.host || (smtp.host && smtp.host.includes('gmail') ? 'imap.gmail.com' : ''),
    port: imap.port || 993,
    user: imap.user || smtp.user || '',
    pass: decryptSecret(imap.pass || '') || decryptSecret(smtp.pass || ''),
    tls: imap.tls !== false
  };
};

userSchema.methods.getDecryptedBrevoApiKey = function () {
  return decryptSecret(this.brevoApiKey || '');
};

userSchema.methods.toSafeObject = function () {
  const smtp = this.smtpSettings || {};
  const imap = this.imapSettings || {};
  return {
    id: this._id,
    _id: this._id,
    name: this.name,
    email: this.email,
    company: this.company,
    role: this.role,
    smtpSettings: {
      host: smtp.host || 'smtp-relay.brevo.com',
      port: smtp.port || 587,
      user: smtp.user || '',
      hasPass: Boolean(smtp.pass),
      fromEmail: smtp.fromEmail || '',
      fromName: smtp.fromName || 'MailFlow Platform',
      dailyLimit: smtp.dailyLimit || 400,
      hourlyLimit: smtp.hourlyLimit || 80
    },
    imapSettings: {
      host: imap.host || '',
      port: imap.port || 993,
      user: imap.user || '',
      hasPass: Boolean(imap.pass),
      tls: imap.tls !== false
    },
    hasBrevoApiKey: Boolean(this.brevoApiKey),
    createdAt: this.createdAt
  };
};

export default mongoose.model('User', userSchema);
