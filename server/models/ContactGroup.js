import mongoose from 'mongoose';

const contactGroupSchema = new mongoose.Schema(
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
    contactCount: {
      type: Number,
      default: 0
    }
  },
  {
    timestamps: true
  }
);

contactGroupSchema.index({ userId: 1, name: 1 }, { unique: true });

export default mongoose.model('ContactGroup', contactGroupSchema);
