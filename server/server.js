import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';

import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import contactRoutes from './routes/contactRoutes.js';
import campaignRoutes from './routes/campaignRoutes.js';
import templateRoutes from './routes/templateRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import trackingRoutes from './routes/trackingRoutes.js';
import replyRoutes from './routes/replyRoutes.js';
import smartImportRoutes from './routes/smartImportRoutes.js';
import verificationRoutes from './routes/verificationRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import { initScheduler } from './jobs/cronScheduler.js';
import { seedInitialData } from './utils/seeder.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

// Security and middleware
app.use(helmet({
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: false // Allows email preview frames & tracking images
}));

app.use(cors({
  origin: true,
  credentials: true
}));

app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));
app.use(morgan('dev'));

// Rate limiting for auth
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many requests from this IP, please try again after 15 minutes'
});
app.use('/api/auth/login', authLimiter);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/campaigns', campaignRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/replies', replyRoutes);
app.use('/api/smart-import', smartImportRoutes);
app.use('/api/verify', verificationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api', trackingRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    service: 'MailFlow Email Automation API'
  });
});

// Serve frontend build in production
const clientDistPath = path.join(__dirname, '../client/dist');
app.use(express.static(clientDistPath));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }
  res.sendFile(path.join(clientDistPath, 'index.html'));
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('[MailFlow Server Error]:', err.stack);
  res.status(err.status || 500).json({
    message: err.message || 'An unexpected internal server error occurred.'
  });
});

// Start Server & Connect Database
const startServer = async () => {
  try {
    await connectDB();
    console.log('[MailFlow Server] Database connected successfully.');

    // Seed default demo data (admin, prebuilt templates, sample contacts)
    await seedInitialData();

    // Start automated scheduler watchdog
    initScheduler();

    app.listen(PORT, () => {
      console.log(`[MailFlow Server] Server running on http://localhost:${PORT}`);
      console.log(`[MailFlow Client] Serving on http://localhost:5173 (dev) or http://localhost:${PORT} (prod)`);
    });
  } catch (err) {
    console.error('[MailFlow Server Init Failed]:', err.message);
    process.exit(1);
  }
};

startServer();
