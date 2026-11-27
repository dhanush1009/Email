import express from 'express';
import { analyzeUpload, confirmSmartImport } from '../controllers/smartImportController.js';
import { authenticateJWT } from '../middleware/auth.js';
import { uploadFile } from '../middleware/upload.js';

const router = express.Router();

router.use(authenticateJWT);

router.post('/analyze', uploadFile.single('file'), analyzeUpload);
router.post('/confirm', confirmSmartImport);

export default router;
