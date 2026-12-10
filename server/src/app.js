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
const backupRoutes = require('./routes/backups');
const exportRoutes = require('./routes/exports');
const expenseRoutes = require('./routes/expenses');
const { getDbMode } = require('./db/connection');
const { rejectUnsafeMethods, requestSanitizer } = require('./middleware/security');
const { MAX_DOCUMENT_BYTES } = require('./utils/fileValidator');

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

  const trustedDefaults = [
    'https://royal-stay-hotel-self.vercel.app',
    'https://royal-stay-hotel.vercel.app',
  ];
  const allowedSet = new Set([...trustedDefaults, ...configured]);
  const isProd = process.env.NODE_ENV === 'production';
  const localOriginPattern = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
  const projectVercelPreviewPattern = /^https:\/\/royal-stay-hotel(?:-[a-z0-9-]+)?\.vercel\.app$/i;

  return {
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const cleanOrigin = origin.trim().replace(/\/+$/, '');
      if (
        allowedSet.has('*') ||
        allowedSet.has(cleanOrigin) ||
        projectVercelPreviewPattern.test(cleanOrigin)
      ) {
        return callback(null, true);
      }
      if (!isProd && localOriginPattern.test(cleanOrigin)) {
        return callback(null, true);
      }
      const err = new Error('Origin not permitted by CORS policy.');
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
  app.disable('x-powered-by');

  const corsOptions = buildCorsOptions();
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));
  app.use(rejectUnsafeMethods);
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(requestSanitizer);

  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan('tiny'));
  }

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.API_RATE_LIMIT_MAX) || (process.env.NODE_ENV === 'test' ? 5000 : 400),
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many API requests. Please slow down and try again shortly.' },
  });

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.LOGIN_RATE_LIMIT_MAX) || 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many login attempts. Please try again after 15 minutes.' },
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

  app.use('/api', apiLimiter);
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
    const isMulter = err && err.name === 'MulterError';
    const isTooLarge = err && err.type === 'entity.too.large';
    const status = isMulter
      ? 400
      : isTooLarge
      ? 413
      : err.status || (err.name === 'CastError' || err.name === 'ValidationError' ? 400 : 500);
    console.error(`[API Error] ${req.method} ${req.originalUrl} -> ${status}: ${err.message}`);
    if (isMulter) {
      const maxMb = Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024));
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? `Uploaded file exceeds the ${maxMb} MB size limit.`
          : err.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'Too many files selected or unexpected upload field.'
          : err.message;
      return res.status(400).json({ message: msg });
    }
    if (isTooLarge) {
      return res.status(413).json({ message: 'Request payload exceeds allowed size limit.' });
    }
    const isProd = process.env.NODE_ENV === 'production';
    const safeMessage =
      status >= 500 && isProd ? 'An unexpected server error occurred. Please try again.' : err.message || 'Internal server error';
    res.status(status).json({ message: safeMessage });
  });

  return app;
}

module.exports = { createApp };
