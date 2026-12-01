import express from 'express';
import {
  analyzeAndVerifyFile,
  confirmVerifiedImport,
  downloadVerificationReport,
  verifySingleEmail,
  reverifyContact,
  checkDomainHealth
} from '../controllers/verificationController.js';
import { authenticateJWT } from '../middleware/auth.js';
import { uploadFile } from '../middleware/upload.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateJWT);

// 1. Upload & Analyze with Full Verification (DNS/MX/Disposable/Role/Spam)
router.post('/analyze', uploadFile.single('file'), analyzeAndVerifyFile);

// 2. Confirm & Import Approved Contacts
router.post('/confirm-import', confirmVerifiedImport);

// 3. Download Verification Report (Excel / CSV)
router.post('/download-report', downloadVerificationReport);

// 4. Verify Single Email On-Demand
router.post('/single', verifySingleEmail);

// 5. Re-verify existing contact in database
router.post('/reverify/:contactId', reverifyContact);

// 6. Sender Domain SPF/DKIM/DMARC Health Check
router.get('/domain-health', checkDomainHealth);

export default router;
