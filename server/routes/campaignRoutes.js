import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  getCampaigns,
  getCampaign,
  createCampaign,
  updateCampaign,
  deleteCampaign,
  sendCampaign,
  scheduleCampaign,
  cancelSchedule,
  pauseCampaign,
  resumeCampaign,
  sendTestEmail,
  resendFailed,
  getAudienceSummary
} from '../controllers/campaignController.js';
import { authenticateJWT } from '../middleware/auth.js';

const router = express.Router();

const sendLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { message: 'Too many send/test requests. Please slow down.' }
});

router.use(authenticateJWT);

router.get('/', getCampaigns);
router.get('/audience-summary', getAudienceSummary);
router.post('/', createCampaign);
router.post('/test-send', sendLimiter, sendTestEmail);

router.get('/:id', getCampaign);
router.put('/:id', updateCampaign);
router.delete('/:id', deleteCampaign);

router.post('/:id/send', sendLimiter, sendCampaign);
router.post('/:id/schedule', scheduleCampaign);
router.post('/:id/cancel', cancelSchedule);
router.post('/:id/pause', pauseCampaign);
router.post('/:id/resume', sendLimiter, resumeCampaign);
router.post('/:id/resend-failed', sendLimiter, resendFailed);

export default router;
