import mongoose from 'mongoose';

const campaignSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    description: {
      type: String,
      trim: true,
      default: ''
    },
    senderName: {
      type: String,
      required: true,
      trim: true
    },
    senderEmail: {
      type: String,
      required: true,
      trim: true
    },
    replyTo: {
      type: String,
      trim: true,
      default: ''
    },
    subject: {
      type: String,
      required: true,
      trim: true
    },
    body: {
      type: String,
      required: true
    },
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EmailTemplate'
    },
    recipientType: {
      type: String,
      enum: ['all', 'group', 'csv'],
      default: 'all'
    },
    group: {
      type: String,
      default: ''
    },
    status: {
      type: String,
      enum: ['draft', 'scheduled', 'processing', 'completed', 'paused', 'failed', 'cancelled'],
      default: 'draft',
      index: true
    },
    scheduledAt: {
      type: Date,
      index: true
    },
    timezone: {
      type: String,
      default: 'UTC'
    },
    totalRecipients: {
      type: Number,
      default: 0
    },
    sentCount: {
      type: Number,
      default: 0
    },
    deliveredCount: {
      type: Number,
      default: 0
    },
    openedCount: {
      type: Number,
      default: 0
    },
    clickedCount: {
      type: Number,
      default: 0
    },
    failedCount: {
      type: Number,
      default: 0
    },
    sentAt: {
      type: Date
    },
    completedAt: {
      type: Date
    }
  },
  {
    timestamps: true
  }
);

campaignSchema.index({ userId: 1, status: 1 });
campaignSchema.index({ status: 1, scheduledAt: 1 });

export default mongoose.model('Campaign', campaignSchema);
