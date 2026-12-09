const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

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
const { getDbMode } = require('./db/connection');

function createApp() {
  const app = express();

  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors());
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
    res.json({ status: 'ok', app: 'ROYAL STAY HOTEL RMS', dbMode: getDbMode(), timestamp: new Date().toISOString() });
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

  // Serve built React app in production if client/dist exists
  const clientDist = path.join(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((err, req, res, next) => {
    console.error('[API Error]', err);
    res.status(err.status || 500).json({ message: err.message || 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
