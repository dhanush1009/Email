import 'dotenv/config';
import express from 'express';
import cors from 'cors';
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
import mongoose from 'mongoose';
import { initScheduler, getSchedulerHealthStatus } from './jobs/cronScheduler.js';
import { getQueueHealthStatus, getRedisClient, closeQueueConnections } from './jobs/emailQueue.js';
import { emailService } from './services/emailService.js';
import { seedInitialData } from './utils/seeder.js';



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

// Health & Subsystem Readiness Endpoint (Safe: exposes no credentials or secrets)
app.get('/api/health', (req, res) => {
  const queueStatus = getQueueHealthStatus();
  const schedulerStatus = getSchedulerHealthStatus();
  const smtpStatus = emailService.getSmtpHealthStatus();
  const dbConnected = mongoose.connection.readyState === 1;
  const degraded = !dbConnected || (process.env.NODE_ENV === 'production' && !queueStatus.redisConnected);

  res.status(dbConnected ? 200 : 503).json({
    status: degraded ? 'degraded' : 'healthy',
    timestamp: new Date().toISOString(),
    service: 'MailFlow Email Automation API',
    database: {
      connected: dbConnected
    },
    redis: {
      connected: queueStatus.redisConnected,
      mode: queueStatus.mode,
      fallbackEnabled: Boolean(queueStatus.fallbackEnabled),
      dispatchPaused: queueStatus.mode === 'degraded-paused',
      lastError: queueStatus.lastError ? 'Connection issue detected' : null
    },
    scheduler: {
      lastTickAt: schedulerStatus.lastSchedulerTickAt,
      overdueScheduledCount: schedulerStatus.overdueScheduledCount
    },
    smtp: {
      configured: smtpStatus.configured,
      provider: smtpStatus.provider,
      circuitBreakerPaused: smtpStatus.circuitBreakerPaused
    }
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

// Error handling middleware (redacts stack in production)
app.use((err, req, res, next) => {
  console.error('[MailFlow Server Error]:', err.message);
  res.status(err.status || 500).json({
    message:
      process.env.NODE_ENV === 'production'
        ? err.status && err.status < 500
          ? err.message
          : 'An unexpected internal server error occurred.'
        : err.message || 'An unexpected internal server error occurred.'
  });
});

let httpServer = null;

// Start Server & Connect Database
const startServer = async () => {
  try {
    await connectDB();
    console.log('[MailFlow Server] Database connected successfully.');

    await seedInitialData();
    initScheduler();

    httpServer = app.listen(PORT, () => {
      console.log(`[MailFlow Server] Server running on http://localhost:${PORT}`);
      console.log(`[MailFlow Client] Serving on http://localhost:5173 (dev) or http://localhost:${PORT} (prod)`);
    });

    httpServer.on('error', (listenErr) => {
      if (listenErr.code === 'EADDRINUSE') {
        console.error(
          `[MailFlow Server Error] Port ${PORT} is already in use by another application. Stop that process or set PORT=5001 in server/.env and BACKEND_PORT=5001 for the dev proxy.`
        );
      } else {
        console.error('[MailFlow Server Error]:', listenErr.message);
      }
      process.exit(1);
    });
  } catch (err) {
    console.error('[MailFlow Server Init Failed]:', err.message);
    process.exit(1);
  }
};

const gracefulShutdown = async (signal) => {
  console.log(`[MailFlow Server] Received ${signal}. Closing server connections gracefully...`);
  try {
    emailService.closeAllPools();
    await closeQueueConnections();
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.connection.close().catch(() => {});
  } finally {
    process.exit(0);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]:', reason?.message || reason);
});

startServer();
