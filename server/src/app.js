const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');

const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const settingsRoutes = require('./routes/settings');
const customerRoutes = require('./routes/customers');
const roomRoutes = require('./routes/rooms');
const bookingRoutes = require('./routes/bookings');
const transactionRoutes = require('./routes/transactions');
const invoiceRoutes = require('./routes/invoices');
const reportRoutes = require('./routes/reports');
const searchRoutes = require('./routes/search');
const documentRoutes = require('./routes/documents');
const backupRoutes = require('./routes/backups');
const exportRoutes = require('./routes/exports');
const expenseRoutes = require('./routes/expenses');
const { getDbMode } = require('./db/connection');

function buildCorsOptions() {
  const configured = [
    process.env.CORS_ORIGIN,
    process.env.FRONTEND_URL,
    process.env.CLIENT_URL,
  ]
    .filter(Boolean)
    .flatMap((v) => String(v).split(','))
    .map((v) => v.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const allowAllVercel = configured.length === 0;
  const localOriginPattern = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
  const vercelOriginPattern = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/i;

  return {
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const cleanOrigin = origin.trim().replace(/\/+$/, '');
      if (configured.includes('*') || configured.includes(cleanOrigin)) {
        return callback(null, true);
      }
      if (localOriginPattern.test(cleanOrigin)) {
        return callback(null, true);
      }
      if (allowAllVercel && vercelOriginPattern.test(cleanOrigin)) {
        return callback(null, true);
      }
      const err = new Error(`CORS blocked for origin: ${cleanOrigin}`);
      err.status = 403;
      return callback(err);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}

function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const corsOptions = buildCorsOptions();
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan('tiny'));
  }

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.get('/api/health', (req, res) => {
    const dbMode = getDbMode();
    res.json({
      status: 'ok',
      app: 'ROYAL STAY HOTEL RMS',
      dbMode,
      atlasConnected: dbMode === 'atlas' && mongoose.connection.readyState === 1,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth/login', loginLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/rooms', roomRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/transactions', transactionRoutes);
  app.use('/api/invoices', invoiceRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/search', searchRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/backups', backupRoutes);
  app.use('/api/exports', exportRoutes);
  app.use('/api/expenses', expenseRoutes);

  // Never fall through to SPA HTML for unknown API routes
  app.use('/api', (req, res) => {
    res.status(404).json({ message: `API endpoint not found: ${req.method} ${req.originalUrl}` });
  });

  // Serve built React app in production if client/dist exists
  const clientDist = path.join(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => {
      res.json({ status: 'ok', app: 'ROYAL STAY HOTEL API', health: '/api/health' });
    });
  }

  app.use((err, req, res, next) => {
    console.error('[API Error]', err.message);
    if (err && err.name === 'MulterError') {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Uploaded file exceeds the 10 MB size limit.' : err.message;
      return res.status(400).json({ message: msg });
    }
    res.status(err.status || 500).json({ message: err.message || 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
