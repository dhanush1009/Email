import mongoose from 'mongoose';

const emailTemplateSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    category: {
      type: String,
      required: true,
      default: 'General'
    },
    description: {
      type: String,
      default: ''
    },
    subject: {
      type: String,
      required: true
    },
    html: {
      type: String,
      required: true
    },
    format: {
      type: String,
      enum: ['text', 'html'],
      default: 'text'
    },
    isDefault: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

emailTemplateSchema.index({ userId: 1, category: 1 });

export default mongoose.model('EmailTemplate', emailTemplateSchema);
