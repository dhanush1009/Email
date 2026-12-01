import mongoose from 'mongoose';

const deadLetterJobSchema = new mongoose.Schema(
  {
    campaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Campaign',
      index: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true
    },
    contactId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Contact'
    },
    logId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EmailLog'
    },
    recipientEmail: {
      type: String,
      default: ''
    },
    errorType: {
      type: String,
      enum: ['permanent', 'transient_exhausted', 'ambiguous'],
      default: 'permanent'
    },
    errorCode: {
      type: String,
      default: ''
    },
    errorMessage: {
      type: String,
      default: ''
    },
    attempts: {
      type: Number,
      default: 1
    },
    resolved: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

deadLetterJobSchema.index({ userId: 1, createdAt: -1 });
deadLetterJobSchema.index({ campaignId: 1, createdAt: -1 });

export default mongoose.model('DeadLetterJob', deadLetterJobSchema);
