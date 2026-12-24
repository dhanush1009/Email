import express from 'express';
import {
  getContacts,
  getContact,
  createContact,
  updateContact,
  deleteContact,
  bulkDelete,
  importContacts,
  getGroups,
  createGroup,
  deleteGroup,
  assignContactsToGroup,
  getCategoryStats,
  getImportHistory,
  reactivateContacts
} from '../controllers/contactController.js';
import { authenticateJWT } from '../middleware/auth.js';
import { uploadFile } from '../middleware/upload.js';

const router = express.Router();

router.use(authenticateJWT);

router.get('/', getContacts);
router.post('/', createContact);
router.post('/bulk-delete', bulkDelete);
router.post('/reactivate', reactivateContacts);
router.post('/import', uploadFile.single('file'), importContacts);

router.get('/groups', getGroups);
router.post('/groups', createGroup);
router.delete('/groups/:id', deleteGroup);
router.post('/assign-group', assignContactsToGroup);

router.get('/categories/stats', getCategoryStats);
router.get('/import-history', getImportHistory);

router.get('/:id', getContact);
router.put('/:id', updateContact);
router.delete('/:id', deleteContact);

export default router;
