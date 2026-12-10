const express = require('express');
const path = require('path');
const multer = require('multer');
const Customer = require('../models/Customer');
const CustomerDocument = require('../models/CustomerDocument');
const Booking = require('../models/Booking');
const HotelSettings = require('../models/HotelSettings');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { toISTDateISO } = require('../utils/istTime');
const { generateDocumentCode } = require('../utils/counters');
const { signTemporaryToken, verifyTemporaryToken } = require('../utils/cryptoVault');
const { putEncryptedObject, getDecryptedObject, deleteEncryptedObject } = require('../utils/objectStorage');

const { validateAadhaarDocumentPolicy } = require('../utils/idProofValidator');
const { validateUploadedIdentityFile } = require('../utils/fileValidator');

const router = express.Router();

const ALLOWED_VAULT_DOC_TYPES = [
  'Aadhaar Card',
  'Masked Aadhaar',
  'Non-Masked Aadhaar',
  'PAN Card',
  'Passport',
  'Driving Licence',
  'Voter ID',
  'Other Government ID',
];

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    if (/^(image\/(png|jpe?g)|application\/pdf)$/i.test(file.mimetype)) cb(null, true);
    else {
      const err = new Error('Permitted document formats: JPG, JPEG, PNG, PDF (max 10 MB).');
      err.status = 400;
      cb(err);
    }
  },
});

function getRangeStartISO(range, customStart) {
  const todayISO = toISTDateISO(new Date());
  const todayMs = new Date(`${todayISO}T00:00:00+05:30`).getTime();
  const dayMs = 86400000;
  if (range === '7d') return toISTDateISO(new Date(todayMs - 7 * dayMs));
  if (range === '30d') return toISTDateISO(new Date(todayMs - 30 * dayMs));
  if (range === '3m') return toISTDateISO(new Date(todayMs - 90 * dayMs));
  if (range === '6m') return toISTDateISO(new Date(todayMs - 180 * dayMs));
  if (range === '1y') return toISTDateISO(new Date(todayMs - 365 * dayMs));
  if (range === '2y') return toISTDateISO(new Date(todayMs - 730 * dayMs));
  if (range === 'custom' && customStart) return toISTDateISO(customStart);
  return '';
}

router.get('/', authenticate, async (req, res) => {
  try {
    const settings = await HotelSettings.findOne();
    const authorizedRoles = settings?.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'];
    if (req.user.role !== 'ADMIN' && !authorizedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Unauthorized: Document Vault access is restricted to authorized hotel staff.' });
    }

    const { range = 'all', startDate = '', endDate = '', q = '', documentType = '', verificationStatus = '' } = req.query;
    const [docs, customers, bookings] = await Promise.all([
      CustomerDocument.find({ isDeleted: { $ne: true } }).sort({ uploadDate: -1 }),
      Customer.find({}),
      Booking.find({}).sort({ checkInDate: -1 }),
    ]);

    const custMap = new Map(customers.map((c) => [String(c._id), c]));
    const latestBookingByCust = new Map();
    for (const b of bookings) {
      const cid = String(b.customerId?._id || b.customerId || '');
      if (cid && !latestBookingByCust.has(cid)) latestBookingByCust.set(cid, b);
    }

    const rangeStart = getRangeStartISO(range, startDate);
    const rangeEnd = range === 'custom' && endDate ? toISTDateISO(endDate) : '';
    const term = String(q || '').trim().toLowerCase();

    const enriched = docs
      .map((d) => {
        const c = custMap.get(String(d.customerId)) || {};
        const b = latestBookingByCust.get(String(d.customerId)) || null;
        return {
          _id: String(d._id),
          documentCode: d.documentCode,
          customerId: String(d.customerId),
          customerCode: c.customerCode || '-',
          customerName: c.fullName || 'Unknown',
          mobile: c.mobile || '-',
          documentType: d.documentType,
          aadhaarMaskStatus: d.aadhaarMaskStatus || 'Not Applicable',
          storageProvider: d.storageProvider,
          storageReference: d.storageReference,
          originalName: d.originalName,
          fileFormat: d.fileFormat || (String(d.mimeType || '').includes('pdf') ? 'PDF' : String(d.mimeType || '').includes('png') ? 'PNG' : 'JPEG'),
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes,
          encrypted: d.encrypted,
          uploadDate: d.uploadDate,
          uploadedByName: d.uploadedByName,
          verificationStatus: d.verificationStatus,
          consentObtained: d.consentObtained,
          consentPurpose: d.consentPurpose,
          retentionUntil: d.retentionUntil,
          latestBookingCode: b ? b.bookingCode : '-',
          latestRoomNumber: b ? b.roomNumber : '-',
          dateISO: toISTDateISO(d.uploadDate),
        };
      })
      .filter((row) => {
        if (rangeStart && row.dateISO < rangeStart) return false;
        if (rangeEnd && row.dateISO > rangeEnd) return false;
        if (documentType && row.documentType !== documentType) return false;
        if (verificationStatus && row.verificationStatus !== verificationStatus) return false;
        if (term) {
          return (
            row.documentCode.toLowerCase().includes(term) ||
            row.customerCode.toLowerCase().includes(term) ||
            row.customerName.toLowerCase().includes(term) ||
            row.mobile.toLowerCase().includes(term) ||
            row.documentType.toLowerCase().includes(term) ||
            row.latestBookingCode.toLowerCase().includes(term) ||
            row.latestRoomNumber.toLowerCase().includes(term)
          );
        }
        return true;
      });

    res.json({
      documents: enriched,
      aadhaarLegalAuthorization: Boolean(settings?.aadhaarLegalAuthorization),
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/', authenticate, authorize('ADMIN', 'RECEPTIONIST'), uploadMemory.single('document'), async (req, res) => {
  try {
    const { customerId, documentType, aadhaarMaskStatus = '', consentObtained, consentPurpose } = req.body || {};
    if (!customerId || !documentType || !req.file) {
      return res.status(400).json({ message: 'Customer, Document Type, and Document File (JPG, JPEG, PNG, PDF) are required.' });
    }
    if (!ALLOWED_VAULT_DOC_TYPES.includes(String(documentType).trim())) {
      return res.status(400).json({ message: 'Please select a valid identity document type.' });
    }
    if (consentObtained !== 'true' && consentObtained !== true) {
      return res.status(400).json({ message: 'Customer consent must be confirmed before uploading to Document Vault.' });
    }

    const fileCheck = validateUploadedIdentityFile(req.file);
    if (!fileCheck.valid) {
      return res.status(400).json({ message: fileCheck.message });
    }

    const [customer, settings] = await Promise.all([Customer.findById(customerId), HotelSettings.findOne()]);
    if (!customer) return res.status(404).json({ message: 'Customer not found.' });

    const aadhaarPolicy = validateAadhaarDocumentPolicy({
      documentType,
      aadhaarMaskStatus,
      aadhaarLegalAuthorization: Boolean(settings?.aadhaarLegalAuthorization),
    });
    if (!aadhaarPolicy.valid) {
      return res.status(400).json({ message: aadhaarPolicy.message });
    }

    const retentionDays = Number(settings?.idProofRetentionDays ?? 730);
    const retentionUntil = retentionDays > 0 ? new Date(Date.now() + retentionDays * 86400000) : null;

    const ext = path.extname(req.file.originalname) || '.bin';
    const objectKey = `vault-${customer._id}-${Date.now()}${ext}`;
    const stored = await putEncryptedObject(objectKey, req.file.buffer);
    const documentCode = await generateDocumentCode();

    const docMeta = await CustomerDocument.create({
      documentCode,
      customerId: customer._id,
      documentType: aadhaarPolicy.normalizedDocType,
      aadhaarMaskStatus: aadhaarPolicy.aadhaarMaskStatus,
      storageProvider: stored.storageProvider,
      storageReference: stored.storageReference,
      originalName: req.file.originalname,
      fileFormat: fileCheck.fileFormat,
      mimeType: fileCheck.normalizedMime,
      sizeBytes: fileCheck.sizeBytes,
      sha256Checksum: stored.checksum,
      encrypted: true,
      uploadDate: new Date(),
      uploadedBy: req.user.id,
      uploadedByName: req.user.name,
      verificationStatus: 'Pending',
      accessPermissions: settings?.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'],
      consentObtained: true,
      consentPurpose: consentPurpose || 'Guest Identity Verification & Statutory Hotel Register',
      retentionUntil,
      isDeleted: false,
    });

    customer.idDocumentPath = docMeta.storageReference;
    customer.idDocumentOriginalName = req.file.originalname;
    customer.idDocumentMimeType = fileCheck.normalizedMime;
    await customer.save();

    await logActivity(req, 'UPLOAD_VAULT_DOCUMENT', 'CustomerDocument', docMeta._id, `Encrypted ${docMeta.documentType} (${documentCode}) uploaded for ${customer.fullName}`);
    res.status(201).json(docMeta);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Replace an existing uploaded document securely in the encrypted vault
router.put('/:id/replace', authenticate, authorize('ADMIN', 'RECEPTIONIST'), uploadMemory.single('document'), async (req, res) => {
  try {
    const doc = await CustomerDocument.findById(req.params.id);
    if (!doc || doc.isDeleted) return res.status(404).json({ message: 'Document not found.' });
    if (!req.file) {
      return res.status(400).json({ message: 'Replacement document file (JPG, JPEG, PNG, PDF) is required.' });
    }

    const fileCheck = validateUploadedIdentityFile(req.file);
    if (!fileCheck.valid) {
      return res.status(400).json({ message: fileCheck.message });
    }

    const nextType = String((req.body && req.body.documentType) || doc.documentType).trim();
    if (!ALLOWED_VAULT_DOC_TYPES.includes(nextType)) {
      return res.status(400).json({ message: 'Please select a valid identity document type.' });
    }

    const [customer, settings] = await Promise.all([Customer.findById(doc.customerId), HotelSettings.findOne()]);
    const aadhaarPolicy = validateAadhaarDocumentPolicy({
      documentType: nextType,
      aadhaarMaskStatus: (req.body && req.body.aadhaarMaskStatus) || doc.aadhaarMaskStatus,
      aadhaarLegalAuthorization: Boolean(settings?.aadhaarLegalAuthorization),
    });
    if (!aadhaarPolicy.valid) {
      return res.status(400).json({ message: aadhaarPolicy.message });
    }

    const ext = path.extname(req.file.originalname) || '.bin';
    const objectKey = `vault-${doc.customerId}-${Date.now()}${ext}`;
    const stored = await putEncryptedObject(objectKey, req.file.buffer);

    const oldProvider = doc.storageProvider;
    const oldReference = doc.storageReference;

    doc.documentType = aadhaarPolicy.normalizedDocType;
    doc.aadhaarMaskStatus = aadhaarPolicy.aadhaarMaskStatus;
    doc.storageProvider = stored.storageProvider;
    doc.storageReference = stored.storageReference;
    doc.originalName = req.file.originalname;
    doc.fileFormat = fileCheck.fileFormat;
    doc.mimeType = fileCheck.normalizedMime;
    doc.sizeBytes = fileCheck.sizeBytes;
    doc.sha256Checksum = stored.checksum;
    doc.encrypted = true;
    doc.uploadDate = new Date();
    doc.uploadedBy = req.user.id;
    doc.uploadedByName = req.user.name;
    doc.verificationStatus = 'Pending';
    await doc.save();

    if (oldReference) {
      await deleteEncryptedObject(oldProvider, oldReference);
    }

    if (customer) {
      customer.idDocumentPath = doc.storageReference;
      customer.idDocumentOriginalName = req.file.originalname;
      customer.idDocumentMimeType = fileCheck.normalizedMime;
      await customer.save();
    }

    await logActivity(
      req,
      'REPLACE_VAULT_DOCUMENT',
      'CustomerDocument',
      doc._id,
      `Replaced encrypted ${doc.documentType} (${doc.documentCode}) for ${customer ? customer.fullName : doc.customerId}`
    );

    res.json(doc);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.patch('/:id/verify', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const doc = await CustomerDocument.findById(req.params.id);
    if (!doc || doc.isDeleted) return res.status(404).json({ message: 'Document not found.' });
    const { verificationStatus } = req.body || {};
    if (!['Pending', 'Verified', 'Rejected'].includes(verificationStatus)) {
      return res.status(400).json({ message: 'Invalid verification status.' });
    }
    doc.verificationStatus = verificationStatus;
    doc.verifiedBy = req.user.id;
    doc.verifiedAt = new Date();
    await doc.save();

    await logActivity(req, 'VERIFY_VAULT_DOCUMENT', 'CustomerDocument', doc._id, `Marked ${doc.documentCode} as ${verificationStatus}`);
    res.json(doc);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Generate short-lived (120s) signed temporary URL for viewing/downloading a protected document
router.post('/:id/signed-url', authenticate, async (req, res) => {
  try {
    const [doc, settings] = await Promise.all([CustomerDocument.findById(req.params.id), HotelSettings.findOne()]);
    if (!doc || doc.isDeleted) return res.status(404).json({ message: 'Document not found.' });

    const allowedRoles = settings?.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'];
    if (req.user.role !== 'ADMIN' && !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Unauthorized: You do not have permission to access this customer document.' });
    }

    const download = Boolean(req.body && req.body.download);
    const sig = signTemporaryToken(
      {
        docId: String(doc._id),
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
        download,
      },
      120
    );

    res.json({
      url: `/api/documents/${doc._id}/stream?sig=${encodeURIComponent(sig)}`,
      expiresInSeconds: 120,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Stream decrypted document using temporary signed token (no static exposure)
router.get('/:id/stream', async (req, res) => {
  try {
    const payload = verifyTemporaryToken(req.query.sig);
    if (!payload || String(payload.docId) !== String(req.params.id)) {
      return res.status(401).json({ message: 'Invalid or expired temporary document link.' });
    }

    const doc = await CustomerDocument.findById(req.params.id);
    if (!doc || doc.isDeleted) return res.status(404).json({ message: 'Document not found.' });

    const plainBuffer = await getDecryptedObject(doc.storageProvider, doc.storageReference);

    await logActivity(
      { user: { id: payload.userId, name: payload.userName, role: payload.userRole } },
      payload.download ? 'DOWNLOAD_VAULT_DOCUMENT' : 'VIEW_VAULT_DOCUMENT',
      'CustomerDocument',
      doc._id,
      `Accessed encrypted document ${doc.documentCode} (${doc.documentType})`
    );

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (doc.mimeType) res.setHeader('Content-Type', doc.mimeType);
    const disposition = payload.download ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="${doc.originalName || doc.documentCode}"`);
    res.send(plainBuffer);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Legal deletion (Admin only, requires reason, maintains permanent deletion audit record)
router.delete('/:id', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const doc = await CustomerDocument.findById(req.params.id);
    if (!doc || doc.isDeleted) return res.status(404).json({ message: 'Document not found.' });
    const reason = String((req.body && req.body.reason) || (req.query && req.query.reason) || '').trim();
    if (!reason) {
      return res.status(400).json({ message: 'A legal/privacy deletion reason is required for the audit log.' });
    }

    await deleteEncryptedObject(doc.storageProvider, doc.storageReference);
    doc.isDeleted = true;
    doc.deletedAt = new Date();
    doc.deletedByName = req.user.name;
    doc.deletionReason = reason;
    await doc.save();

    const customer = await Customer.findById(doc.customerId);
    if (customer && customer.idDocumentPath === doc.storageReference) {
      customer.idDocumentPath = '';
      customer.idDocumentOriginalName = '';
      customer.idDocumentMimeType = '';
      await customer.save();
    }

    await logActivity(
      req,
      'DELETE_VAULT_DOCUMENT',
      'CustomerDocument',
      doc._id,
      `Deleted ${doc.documentCode} (${doc.documentType}) for customer ${customer ? customer.fullName : doc.customerId}. Reason: ${reason}`
    );

    res.json({ message: `Document ${doc.documentCode} permanently deleted and audited.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Retention cleanup for expired documents
router.post('/retention/purge-expired', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const settings = await HotelSettings.findOne();
    const now = new Date();
    const allDocs = await CustomerDocument.find({ isDeleted: { $ne: true } });
    const expired = allDocs.filter((d) => d.retentionUntil && new Date(d.retentionUntil).getTime() <= now.getTime());

    let purgedCount = 0;
    for (const d of expired) {
      await deleteEncryptedObject(d.storageProvider, d.storageReference);
      d.isDeleted = true;
      d.deletedAt = now;
      d.deletedByName = req.user.name;
      d.deletionReason = `Retention period expired (${settings?.idProofRetentionDays || 730} days)`;
      await d.save();
      purgedCount++;
      await logActivity(req, 'RETENTION_PURGE_DOCUMENT', 'CustomerDocument', d._id, `Purged expired document ${d.documentCode}`);
    }

    res.json({ purgedCount, checkedCount: allDocs.length });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
