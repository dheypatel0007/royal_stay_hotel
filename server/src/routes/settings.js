const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const HotelSettings = require('../models/HotelSettings');
const Room = require('../models/Room');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { runBackup, getBackupStatusSummary } = require('../utils/backup');
const { getDbMode } = require('../db/connection');
const { cleanupSampleDataOnly, DEFAULT_12_ROOMS } = require('../seed');

const router = express.Router();

const LOGO_DIR = path.join(__dirname, '../../uploads/logos');
if (!fs.existsSync(LOGO_DIR)) fs.mkdirSync(LOGO_DIR, { recursive: true });

const logoStorage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, LOGO_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname) || '.png';
    cb(null, `hotel-logo-${Date.now()}${ext}`);
  },
});

const uploadLogo = multer({
  storage: logoStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    if (/^image\/(png|jpe?g|webp)$/i.test(file.mimetype)) cb(null, true);
    else cb(new Error('Only PNG, JPG, or WEBP logo images are allowed.'));
  },
});

router.get('/public', async (req, res) => {
  const settings = await HotelSettings.findOne();
  res.json({
    hotelName: settings ? settings.hotelName : 'ROYAL STAY HOTEL',
    address: settings ? settings.address : '',
    email: settings ? settings.email : '',
    contact: settings ? settings.contact : '',
    logoPath: settings ? settings.logoPath : '',
    acRoomPrice: settings ? Number(settings.acRoomPrice ?? 2000) : 2000,
    nonAcRoomPrice: settings ? Number(settings.nonAcRoomPrice ?? 1500) : 1500,
    dbMode: getDbMode(),
  });
});

router.get('/', authenticate, async (req, res) => {
  let settings = await HotelSettings.findOne();
  if (!settings) {
    settings = await HotelSettings.create({ hotelName: 'ROYAL STAY HOTEL', address: '', email: '', contact: '' });
  }
  const obj = typeof settings.toObject === 'function' ? settings.toObject() : { ...settings };
  obj.dbMode = getDbMode();
  if (req.user.role === 'CUSTOMER') {
    return res.json({
      hotelName: obj.hotelName || 'ROYAL STAY HOTEL',
      address: obj.address || '',
      email: obj.email || '',
      contact: obj.contact || '',
      logoPath: obj.logoPath || '',
      checkInTime: obj.checkInTime || '12:00',
      checkOutTime: obj.checkOutTime || '11:00',
      currencySymbol: obj.currencySymbol || '₹',
      dbMode: obj.dbMode,
    });
  }
  if (req.user.role === 'HOUSEKEEPING') {
    delete obj.aadhaarAuthorizationNote;
    delete obj.aadhaarLegalAuthorization;
    delete obj.idProofRetentionDays;
    delete obj.idProofAutoPurgeEnabled;
    delete obj.idProofAuthorizedRoles;
    delete obj.gstNumber;
    delete obj.expenseCategories;
  }
  res.json(obj);
});

router.put('/', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    let settings = await HotelSettings.findOne();
    if (!settings) {
      settings = await HotelSettings.create({});
    }
    const allowedFields = [
      'hotelName',
      'address',
      'email',
      'contact',
      'checkInTime',
      'checkOutTime',
      'currencySymbol',
      'taxEnabled',
      'taxRatePercent',
      'gstNumber',
      'invoicePrefix',
      'invoiceHeaderNote',
      'invoiceFooterNote',
      'invoiceTerms',
      'autoBackupEnabled',
      'idProofRetentionDays',
      'idProofAutoPurgeEnabled',
      'idProofAuthorizedRoles',
      'aadhaarLegalAuthorization',
      'aadhaarAuthorizationNote',
      'backupIntervalHours',
      'acRoomPrice',
      'nonAcRoomPrice',
      'expenseCategories',
    ];
    const prevAcPrice = settings.acRoomPrice;
    const prevNonAcPrice = settings.nonAcRoomPrice;
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        if (key === 'acRoomPrice' || key === 'nonAcRoomPrice') {
          settings[key] = Math.max(0, Number(req.body[key]) || 0);
        } else {
          settings[key] = req.body[key];
        }
      }
    }
    await settings.save();

    if (
      (req.body.acRoomPrice !== undefined && Number(settings.acRoomPrice) !== Number(prevAcPrice)) ||
      (req.body.nonAcRoomPrice !== undefined && Number(settings.nonAcRoomPrice) !== Number(prevNonAcPrice))
    ) {
      const rooms = await Room.find({});
      for (const r of rooms) {
        if (r.acType === 'Non-AC' && req.body.nonAcRoomPrice !== undefined) {
          r.pricePerNight = Number(settings.nonAcRoomPrice);
          await r.save();
        } else if (r.acType === 'AC' && req.body.acRoomPrice !== undefined) {
          r.pricePerNight = Number(settings.acRoomPrice);
          await r.save();
        }
      }
    }
    await logActivity(req, 'UPDATE_SETTINGS', 'HotelSettings', settings._id, 'Updated hotel profile, invoice, or retention settings');
    res.json(settings);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/logo', authenticate, authorize('ADMIN'), uploadLogo.single('logo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Logo image file is required.' });
    let settings = await HotelSettings.findOne();
    if (!settings) settings = await HotelSettings.create({});
    settings.logoPath = `/api/settings/logo/${req.file.filename}`;
    await settings.save();
    await logActivity(req, 'UPLOAD_LOGO', 'HotelSettings', settings._id, `Uploaded logo ${req.file.filename}`);
    res.json({ logoPath: settings.logoPath, settings });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/logo/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const fullPath = path.join(LOGO_DIR, safeName);
  if (!fs.existsSync(fullPath)) return res.status(404).end();
  res.sendFile(fullPath);
});

router.get('/backups', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const summary = await getBackupStatusSummary();
    res.json(summary.history || []);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/backups', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const result = await runBackup('manual', req.user);
    await logActivity(req, 'RUN_BACKUP', 'Backup', result.backupCode, 'Manual database backup created');
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/clear-sample-data', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    await cleanupSampleDataOnly();
    const existingRooms = await Room.countDocuments();
    if (existingRooms === 0) {
      await Room.insertMany(
        DEFAULT_12_ROOMS.map((r) => ({
          ...r,
          status: 'Available',
          housekeepingStatus: 'Clean',
          currentBookingId: null,
          notes: '',
          isSampleData: false,
        }))
      );
    }
    await logActivity(req, 'CLEAR_SAMPLE_DATA', 'System', '', 'Cleaned sample records while preserving genuine data and 12-room Floor 1 inventory');
    res.json({ message: 'Sample records cleared. Genuine records and 12-room Floor 1 setup preserved.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
