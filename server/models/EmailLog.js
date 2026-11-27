import mongoose from 'mongoose';

const conversationMessageSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['outbound_initial', 'outbound_followup', 'inbound_reply', 'inbound_autoreply', 'manual_reply'],
    required: true
  },
  sender: {
    type: String,
    required: true
  },
  recipient: {
    type: String,
    required: true
  },
  subject: {
    type: String,
    default: ''
  },
  body: {
    type: String,
    default: ''
  },
  timestamp: {
    type: Date,
    default: Date.now
  },
  messageId: {
    type: String
  }
});

const followUpStepSchema = new mongoose.Schema({
  stepNumber: {
    type: Number,
    required: true
  },
  subject: String,
  body: String,
  sentAt: Date,
  smtpMessageId: String,
  status: {
    type: String,
    enum: ['scheduled', 'sent', 'cancelled', 'failed'],
    default: 'scheduled'
  },
  errorMessage: String
});

const emailLogSchema = new mongoose.Schema(
  {
    campaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Campaign',
      required: true,
      index: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    contactId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Contact'
    },
    recipientEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    recipientName: {
      type: String,
      default: ''
    },
    companyName: {
      type: String,
      default: ''
    },
    status: {
      type: String,
      enum: ['queued', 'sent', 'delivered', 'opened', 'clicked', 'failed', 'bounced', 'blocked'],
      default: 'queued',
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
    blockedAt: {
      type: Date
    },
    sentAt: {
      type: Date
    },
    deliveredAt: {
      type: Date
    },
    openedAt: {
      type: Date
    },
    clickedAt: {
      type: Date
    },
    errorMessage: {
      type: String,
      default: ''
    },
    retryCount: {
      type: Number,
      default: 0
    },
    smtpMessageId: {
      type: String,
      index: true
    },
    trackingToken: {
      type: String,
      index: true
    },

    // Reply & Follow-up Status Management (Requirement 1 & 2)
    replyStatus: {
      type: String,
      enum: [
        'Email Sent',
        'Waiting for Reply',
        'Replied',
        'No Reply',
        'Follow-up Scheduled',
        'Follow-up Sent',
        'Bounced',
        'Unsubscribed'
      ],
      default: 'Email Sent',
      index: true
    },
    repliedAt: {
      type: Date
    },
    replySnippet: {
      type: String,
      default: ''
    },
    isAutoReply: {
      type: Boolean,
      default: false // Set to true for out-of-office / automated responders
    },
    autoReplyMessage: {
      type: String,
      default: ''
    },
    followUpCount: {
      type: Number,
      default: 0
    },
    nextFollowUpDate: {
      type: Date,
      index: true
    },
    followUps: [followUpStepSchema],
    conversationHistory: [conversationMessageSchema],

    // Thread References for IMAP / In-Reply-To matching
    threadId: {
      type: String,
      index: true
    },
    inReplyTo: String,
    references: [String]
  },
  {
    timestamps: true
  }
);

emailLogSchema.index({ campaignId: 1, recipientEmail: 1 }, { unique: true });
emailLogSchema.index({ campaignId: 1, status: 1 });
emailLogSchema.index({ userId: 1, replyStatus: 1 });
emailLogSchema.index({ replyStatus: 1, nextFollowUpDate: 1 });

export default mongoose.model('EmailLog', emailLogSchema);
