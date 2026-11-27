import express from 'express';
import {
  getReplyStats,
  getReplyRecipients,
  getConversation,
  syncMailbox,
  simulateReply,
  cancelFollowUp,
  triggerFollowUpRun,
  sendManualReply
} from '../controllers/replyController.js';
import { authenticateJWT } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateJWT);

router.get('/stats', getReplyStats);
router.get('/recipients', getReplyRecipients);
router.get('/conversation/:logId', getConversation);
router.post('/sync', syncMailbox);
router.post('/simulate', simulateReply);
router.post('/cancel-followup/:logId', cancelFollowUp);
router.post('/trigger-run', triggerFollowUpRun);
router.post('/send-manual-reply', sendManualReply);

export default router;
