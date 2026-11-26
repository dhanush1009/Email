import express from 'express';
import {
  getDashboardStats,
  getCampaignAnalytics,
  getRecipientLogs
} from '../controllers/analyticsController.js';
import { authenticateJWT } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateJWT);

router.get('/dashboard', getDashboardStats);
router.get('/campaigns/:id', getCampaignAnalytics);
router.get('/campaigns/:id/logs', getRecipientLogs);

export default router;
