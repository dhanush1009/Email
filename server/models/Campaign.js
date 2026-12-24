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
      enum: ['all', 'group', 'category', 'csv'],
      default: 'all'
    },
    group: {
      type: String,
      default: ''
    },
    category: {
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
    blockedCount: {
      type: Number,
      default: 0
    },
    sentAt: {
      type: Date
    },
    completedAt: {
      type: Date
    },

    // Automated Follow-up Configuration
    followUpConfig: {
      enabled: {
        type: Boolean,
        default: true
      },
      waitHours: {
        type: Number,
        default: 48 // 48 hours = 2 days
      },
      maxFollowUps: {
        type: Number,
        default: 2
      },
      isPaused: {
        type: Boolean,
        default: false
      },
      sequences: [
        {
          stepNumber: {
            type: Number,
            default: 1
          },
          delayHours: {
            type: Number,
            default: 48
          },
          subject: {
            type: String,
            default: 'Following Up – {{originalSubject}}'
          },
          body: {
            type: String,
            default: 'Hi {{firstName}},\n\nI wanted to follow up on my previous email regarding {{companyName}}.\n\nI would appreciate hearing your thoughts whenever you have a chance.\n\nBest Regards,\n{{senderName}}'
          }
        },
        {
          stepNumber: {
            type: Number,
            default: 2
          },
          delayHours: {
            type: Number,
            default: 48
          },
          subject: {
            type: String,
            default: 'Quick check-in regarding {{companyName}}'
          },
          body: {
            type: String,
            default: 'Hi {{firstName}},\n\nJust floating this to the top of your inbox in case it got buried. Let me know if you would like more details or if another time works better.\n\nWarmly,\n{{senderName}}'
          }
        }
      ]
    },

    // Reply and Follow-up Metrics
    replyCount: {
      type: Number,
      default: 0
    },
    waitingReplyCount: {
      type: Number,
      default: 0
    },
    followUpScheduledCount: {
      type: Number,
      default: 0
    },
    followUpSentCount: {
      type: Number,
      default: 0
    },
    dispatchLockId: {
      type: String,
      default: ''
    },
    lastDispatchAt: {
      type: Date
    }
  },
  {
    timestamps: true
  }
);

campaignSchema.index({ userId: 1, status: 1 });
campaignSchema.index({ userId: 1, createdAt: -1 });
campaignSchema.index({ status: 1, scheduledAt: 1 });
campaignSchema.index({ 'followUpConfig.enabled': 1 });

export default mongoose.model('Campaign', campaignSchema);
