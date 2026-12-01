import mongoose from 'mongoose';

const scheduledJobSchema = new mongoose.Schema(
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
    scheduledAt: {
      type: Date,
      required: true,
      index: true
    },
    timezone: {
      type: String,
      default: 'UTC'
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'cancelled', 'failed'],
      default: 'pending',
      index: true
    },
    executedAt: {
      type: Date
    },
    executionId: {
      type: String,
      default: ''
    },
    lockedAt: {
      type: Date
    },
    lockedBy: {
      type: String,
      default: ''
    },
    errorMessage: {
      type: String,
      default: ''
    }
  },
  {
    timestamps: true
  }
);

scheduledJobSchema.index({ status: 1, scheduledAt: 1 });
scheduledJobSchema.index({ campaignId: 1, status: 1 });

export default mongoose.model('ScheduledJob', scheduledJobSchema);
