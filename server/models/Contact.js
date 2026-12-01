import mongoose from 'mongoose';

const contactSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    firstName: {
      type: String,
      trim: true,
      default: ''
    },
    lastName: {
      type: String,
      trim: true,
      default: ''
    },
    company: {
      type: String,
      trim: true,
      default: ''
    },
    companyName: {
      type: String,
      trim: true,
      default: ''
    },
    jobTitle: {
      type: String,
      trim: true,
      default: ''
    },
    phone: {
      type: String,
      trim: true,
      default: ''
    },
    city: {
      type: String,
      trim: true,
      default: ''
    },
    group: {
      type: String,
      trim: true,
      default: ''
    },
    category: {
      type: String,
      trim: true,
      default: 'General',
      index: true
    },
    tags: [
      {
        type: String,
        trim: true
      }
    ],
    customFields: {
      type: Map,
      of: mongoose.Schema.Types.Mixed,
      default: {}
    },
    isUnsubscribed: {
      type: Boolean,
      default: false,
      index: true
    },
    unsubscribedAt: {
      type: Date
    },
    isBounced: {
      type: Boolean,
      default: false,
      index: true
    },
    isBlocked: {
      type: Boolean,
      default: false,
      index: true
    },
    blockedReason: {
      type: String,
      default: ''
    },
    bounceReason: {
      type: String,
      default: ''
    },
    consentGivenAt: {
      type: Date,
      default: Date.now
    },

    // Source tracking for Smart Excel Extraction
    importSourceFile: {
      type: String,
      default: ''
    },
    importBatchId: {
      type: String,
      default: ''
    },

    // Aggregated reply status tracking
    latestReplyStatus: {
      type: String,
      default: 'Never Contacted'
    },
    lastRepliedAt: {
      type: Date
    },

    // Email Validation & Spam Risk Detection Fields
    verificationStatus: {
      type: String,
      enum: ['Valid', 'Invalid', 'Risky', 'Role-Based', 'Catch-All', 'Unknown', 'Duplicate', 'Unverified'],
      default: 'Unverified',
      index: true
    },
    verificationReason: {
      type: String,
      default: ''
    },
    syntaxStatus: {
      type: String,
      default: 'unverified'
    },
    domainStatus: {
      type: String,
      default: 'unverified'
    },
    mxStatus: {
      type: String,
      default: 'unverified'
    },
    mailboxStatus: {
      type: String,
      default: 'unverified'
    },
    verifiedAt: {
      type: Date
    },
    mxRecordFound: {
      type: Boolean,
      default: false
    },
    mxHost: {
      type: String,
      default: ''
    },
    isDisposable: {
      type: Boolean,
      default: false,
      index: true
    },
    isRoleBased: {
      type: Boolean,
      default: false
    },
    spamScore: {
      type: Number,
      default: 0
    },
    verificationProvider: {
      type: String,
      default: 'Local DNS/MX Engine'
    },
    verificationMethod: {
      type: String,
      default: 'dns_mx_smtp'
    },
    verificationDate: {
      type: Date
    },
    verificationConfidence: {
      type: Number,
      default: 0
    },
    nextReverificationDate: {
      type: Date
    },
    unsubscribeToken: {
      type: String,
      index: true
    },
    globalSuppressed: {
      type: Boolean,
      default: false,
      index: true
    },
    suppressionSource: {
      type: String,
      default: ''
    },
    activityHistory: [
      {
        action: { type: String, required: true },
        details: { type: String, default: '' },
        timestamp: { type: Date, default: Date.now }
      }
    ]
  },
  {
    timestamps: true
  }
);

// Compound index to ensure uniqueness of email per user
contactSchema.index({ userId: 1, email: 1 }, { unique: true });
contactSchema.index({ userId: 1, group: 1 });
contactSchema.index({ userId: 1, category: 1 });
contactSchema.index({ userId: 1, isUnsubscribed: 1, isBounced: 1, isBlocked: 1, verificationStatus: 1, group: 1 });
contactSchema.index({ userId: 1, importBatchId: 1 });
contactSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model('Contact', contactSchema);
