import express from 'express';
import rateLimit from 'express-rate-limit';
import { register, login, getMe, updateProfile, testSmtp } from '../controllers/authController.js';
import { authenticateJWT } from '../middleware/auth.js';

const router = express.Router();

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 25,
  message: { message: 'Too many registration attempts. Please try again later.' }
});

router.post('/register', registerLimiter, register);
router.post('/login', login);
router.get('/me', authenticateJWT, getMe);
router.put('/profile', authenticateJWT, updateProfile);
router.post('/test-smtp', authenticateJWT, testSmtp);

export default router;
