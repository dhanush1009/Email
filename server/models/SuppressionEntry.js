import mongoose from 'mongoose';

const suppressionEntrySchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true
    },
    scope: {
      type: String,
      enum: ['user', 'global'],
      default: 'user'
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true
    },
    reason: {
      type: String,
      enum: ['unsubscribe', 'hard_bounce', 'spam_complaint', 'manual', 'blocked'],
      default: 'unsubscribe'
    },
    sourceCampaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Campaign',
      default: null
    },
    sourceContactId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Contact',
      default: null
    },
    sourceMethod: {
      type: String,
      default: 'web_form'
    },
    details: {
      type: String,
      default: ''
    },
    ipAddress: {
      type: String,
      default: ''
    },
    userAgent: {
      type: String,
      default: ''
    }
  },
  {
    timestamps: true
  }
);

suppressionEntrySchema.index({ email: 1, scope: 1, userId: 1 }, { unique: true });

export default mongoose.model('SuppressionEntry', suppressionEntrySchema);
