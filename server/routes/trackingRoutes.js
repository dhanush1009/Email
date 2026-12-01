import express from 'express';
import {
  trackOpen,
  trackClick,
  handleUnsubscribeGet,
  handleUnsubscribeOneClick
} from '../controllers/trackingController.js';

const router = express.Router();

// Public Tracking & RFC 8058 Unsubscribe Endpoints
router.get('/track/open/:logId', trackOpen);
router.get('/track/click/:logId', trackClick);
router.get('/unsubscribe/:contactId/:campaignId', handleUnsubscribeGet);
router.post('/unsubscribe/:contactId/:campaignId', handleUnsubscribeOneClick);

export default router;
