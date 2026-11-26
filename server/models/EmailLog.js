import mongoose from 'mongoose';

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
    status: {
      type: String,
      enum: ['queued', 'sent', 'delivered', 'opened', 'clicked', 'failed', 'bounced'],
      default: 'queued',
      index: true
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
      type: String
    },
    trackingToken: {
      type: String,
      index: true
    }
  },
  {
    timestamps: true
  }
);

emailLogSchema.index({ campaignId: 1, recipientEmail: 1 }, { unique: true });
emailLogSchema.index({ campaignId: 1, status: 1 });

export default mongoose.model('EmailLog', emailLogSchema);
