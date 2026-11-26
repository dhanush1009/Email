import multer from 'multer';
import path from 'path';

// Memory storage for CSV/Excel imports to process buffer directly
const memoryStorage = multer.memoryStorage();

export const uploadFile = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.csv' || ext === '.xlsx' || ext === '.xls') {
      cb(null, true);
    } else {
      cb(new Error('Only .csv, .xlsx, and .xls files are allowed!'), false);
    }
  }
});

// Attachment upload storage
export const uploadAttachment = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, 'uploads/attachments/'),
    filename: (req, file, cb) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
      cb(null, uniqueSuffix + '-' + file.originalname);
    }
  }),
  limits: { fileSize: 25 * 1024 * 1024 }
});
