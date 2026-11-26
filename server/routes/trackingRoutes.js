import express from 'express';
import { trackOpen, trackClick, handleUnsubscribe } from '../controllers/trackingController.js';

const router = express.Router();

// Public Tracking Endpoints
router.get('/track/open/:logId', trackOpen);
router.get('/track/click/:logId', trackClick);
router.get('/unsubscribe/:contactId/:campaignId', handleUnsubscribe);

export default router;
