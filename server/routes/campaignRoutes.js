import express from 'express';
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

router.use(authenticateJWT);

router.get('/', getCampaigns);
router.get('/audience-summary', getAudienceSummary);
router.post('/', createCampaign);
router.post('/test-send', sendTestEmail);

router.get('/:id', getCampaign);
router.put('/:id', updateCampaign);
router.delete('/:id', deleteCampaign);

router.post('/:id/send', sendCampaign);
router.post('/:id/schedule', scheduleCampaign);
router.post('/:id/cancel', cancelSchedule);
router.post('/:id/pause', pauseCampaign);
router.post('/:id/resume', resumeCampaign);
router.post('/:id/resend-failed', resendFailed);

export default router;
