import mongoose from 'mongoose';

const importBatchSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    batchId: {
      type: String,
      required: true,
      unique: true
    },
    source: {
      type: String,
      enum: ['smart-import', 'verification', 'contacts-import'],
      default: 'smart-import'
    },
    filename: {
      type: String,
      default: ''
    },
    category: {
      type: String,
      default: 'General'
    },
    group: {
      type: String,
      default: ''
    },
    totalRows: {
      type: Number,
      default: 0
    },
    importedCount: {
      type: Number,
      default: 0
    },
    duplicateCount: {
      type: Number,
      default: 0
    },
    invalidCount: {
      type: Number,
      default: 0
    },
    skippedCount: {
      type: Number,
      default: 0
    },
    status: {
      type: String,
      enum: ['completed', 'partial', 'failed'],
      default: 'completed'
    },
    notes: {
      type: String,
      default: ''
    }
  },
  {
    timestamps: true
  }
);

importBatchSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model('ImportBatch', importBatchSchema);
