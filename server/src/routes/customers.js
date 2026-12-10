const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const Customer = require('../models/Customer');
const CustomerDocument = require('../models/CustomerDocument');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const Invoice = require('../models/Invoice');
const HotelSettings = require('../models/HotelSettings');
const { authenticate, authorize, isRoleAuthorized, logActivity } = require('../middleware/auth');
const { validateIdParams } = require('../middleware/security');
const { toISTDateISO } = require('../utils/istTime');
const { VALID_ID_TYPES, validateAndNormalizeIdProof, validateAadhaarDocumentPolicy } = require('../utils/idProofValidator');
const { MAX_DOCUMENT_BYTES, validateUploadedIdentityFile } = require('../utils/fileValidator');
const { generateCustomerCode, generateDocumentCode } = require('../utils/counters');
const { putEncryptedObject, getDecryptedObject, deleteEncryptedObject } = require('../utils/objectStorage');

const router = express.Router();

const LEGACY_DOCS_DIR = path.join(__dirname, '../../uploads/id-proofs');

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
  'application/octet-stream',
  '',
]);

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_BYTES },
  fileFilter: (_, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (ALLOWED_UPLOAD_MIMES.has(mime)) {
      cb(null, true);
    } else {
      const err = new Error('Unsupported file format. Please upload PDF, JPG, JPEG, PNG, WEBP, or HEIC.');
      err.status = 400;
      cb(err);
    }
  },
});

function sanitizeDocMetadata(doc) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    _id: String(plain._id),
    documentCode: plain.documentCode,
    customerId: String(plain.customerId),
    documentType: plain.documentType,
    aadhaarMaskStatus: plain.aadhaarMaskStatus || 'Not Applicable',
    originalName: plain.originalName || '',
    fileFormat: plain.fileFormat || '',
    mimeType: plain.mimeType || '',
    sizeBytes: Number(plain.sizeBytes) || 0,
    encrypted: Boolean(plain.encrypted !== false),
    uploadDate: plain.uploadDate || plain.createdAt,
    uploadedByName: plain.uploadedByName || '',
    verificationStatus: plain.verificationStatus || 'Pending',
    retentionUntil: plain.retentionUntil || null,
  };
}

function maskIdProofNumber(raw) {
  const s = String(raw || '').trim();
  if (!s) return '-';
  if (/^X{4}-X{4}-\d{4}$/i.test(s)) return s;
  if (s.length <= 4) return '*'.repeat(s.length);
  const tail = s.slice(-4);
  const maskedPrefix = s.slice(0, -4).replace(/[A-Za-z0-9]/g, 'X');
  return `${maskedPrefix}${tail}`;
}

function sanitizeCustomerForResponse(c) {
  const plain = typeof c.toObject === 'function' ? c.toObject() : { ...c };
  const masked = maskIdProofNumber(plain.idProofNumber);
  delete plain.idProofNumber;
  return {
    ...plain,
    idProofNumberMasked: masked,
  };
}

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

function validateMobileServer(val) {
  const digits = String(val || '').replace(/[\s\-+()]/g, '');
  return /^\d{10,13}$/.test(digits);
}

function hasBiometricFields(body = {}) {
  const forbidden = ['biometric', 'biometrics', 'fingerprint', 'iris', 'biometricData'];
  return forbidden.some((k) => body[k] !== undefined && body[k] !== '');
}

async function storeEncryptedCustomerDoc({ customer, file, fileCheck, documentType, aadhaarMaskStatus = 'Not Applicable', req, settings, replaceExisting = false }) {
  const retentionDays = Number(settings?.idProofRetentionDays ?? 730);
  const retentionUntil = retentionDays > 0 ? new Date(Date.now() + retentionDays * 86400000) : null;
  const ext = path.extname(file.originalname) || '.bin';
  const objectKey = `cust-${customer._id}-${Date.now()}${ext}`;
  const stored = await putEncryptedObject(objectKey, file.buffer);

  if (replaceExisting) {
    const existingDocs = await CustomerDocument.find({ customerId: String(customer._id), isDeleted: { $ne: true } }).sort({ uploadDate: -1 });
    if (existingDocs[0]) {
      const targetDoc = existingDocs[0];
      const oldProvider = targetDoc.storageProvider;
      const oldRef = targetDoc.storageReference;
      targetDoc.documentType = documentType;
      targetDoc.aadhaarMaskStatus = aadhaarMaskStatus;
      targetDoc.storageProvider = stored.storageProvider;
      targetDoc.storageReference = stored.storageReference;
      targetDoc.originalName = file.originalname;
      targetDoc.fileFormat = fileCheck.fileFormat;
      targetDoc.mimeType = fileCheck.normalizedMime;
      targetDoc.sizeBytes = fileCheck.sizeBytes;
      targetDoc.sha256Checksum = stored.checksum;
      targetDoc.encrypted = true;
      targetDoc.uploadDate = new Date();
      targetDoc.uploadedBy = req.user.id;
      targetDoc.uploadedByName = req.user.name;
      targetDoc.verificationStatus = 'Pending';
      targetDoc.retentionUntil = retentionUntil;
      await targetDoc.save();
      if (oldRef) await deleteEncryptedObject(oldProvider, oldRef);

      customer.idDocumentPath = targetDoc.storageReference;
      customer.idDocumentOriginalName = file.originalname;
      customer.idDocumentMimeType = fileCheck.normalizedMime;
      await customer.save();
      return targetDoc;
    }
  }

  const docCode = await generateDocumentCode();
  const docMeta = await CustomerDocument.create({
    documentCode: docCode,
    customerId: customer._id,
    documentType,
    aadhaarMaskStatus,
    storageProvider: stored.storageProvider,
    storageReference: stored.storageReference,
    originalName: file.originalname,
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
    consentPurpose: customer.consentPurpose || 'Guest Identity Verification & Statutory Hotel Register',
    retentionUntil,
    isDeleted: false,
  });

  customer.idDocumentPath = docMeta.storageReference;
  customer.idDocumentOriginalName = file.originalname;
  customer.idDocumentMimeType = fileCheck.normalizedMime;
  await customer.save();

  return docMeta;
}

// Long-Term Customer ID Proof Records
router.get('/id-proof-records', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const { range = 'all', startDate = '', endDate = '', q = '', idType = '', docStatus = 'all' } = req.query;
    const [customers, bookings, docs, settings] = await Promise.all([
      Customer.find({}).sort({ createdAt: -1 }),
      Booking.find({}).sort({ checkInDate: -1, createdAt: -1 }),
      CustomerDocument.find({ isDeleted: { $ne: true } }).sort({ uploadDate: -1 }),
      HotelSettings.findOne(),
    ]);

    const authorizedRoles = settings?.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'];
    const canSearchByIdNumber = isRoleAuthorized(req.user.role, authorizedRoles);

    const rangeStart = getRangeStartISO(range, startDate);
    const rangeEnd = range === 'custom' && endDate ? toISTDateISO(endDate) : '';
    const term = String(q || '').trim().toLowerCase();

    const bookingsByCustomer = new Map();
    for (const b of bookings) {
      const cid = String(b.customerId?._id || b.customerId || '');
      if (!cid) continue;
      if (!bookingsByCustomer.has(cid)) bookingsByCustomer.set(cid, []);
      bookingsByCustomer.get(cid).push(b);
    }

    const docsByCustomer = new Map();
    for (const d of docs) {
      const cid = String(d.customerId);
      if (!docsByCustomer.has(cid)) docsByCustomer.set(cid, []);
      docsByCustomer.get(cid).push(d);
    }

    const records = [];
    for (const c of customers) {
      const custBookings = bookingsByCustomer.get(String(c._id)) || [];
      const custDocs = docsByCustomer.get(String(c._id)) || [];
      const sanitizedDocs = custDocs.map(sanitizeDocMetadata);
      const latestDoc = sanitizedDocs[0] || null;
      const hasDoc = custDocs.length > 0 || Boolean(c.idDocumentPath);
      const regISO = toISTDateISO(c.createdAt);
      const baseRecord = {
        customerId: String(c._id),
        customerCode: c.customerCode || '',
        customerName: c.fullName,
        mobile: c.mobile,
        email: c.email || '',
        idProofType: c.idProofType,
        idProofNumberMasked: maskIdProofNumber(c.idProofNumber),
        idProofExceptionApproved: Boolean(c.idProofExceptionApproved),
        idProofExceptionReason: c.idProofExceptionReason || '',
        hasDocument: hasDoc,
        documentStatus: hasDoc ? 'Uploaded' : 'Not Uploaded',
        latestDocumentId: latestDoc ? latestDoc._id : '',
        latestDocument: latestDoc,
        documentsCount: sanitizedDocs.length,
        documentType: latestDoc?.documentType || c.idProofType,
        documentUploadDate: latestDoc?.uploadDate || (hasDoc ? c.createdAt : null),
        idDocumentOriginalName: latestDoc?.originalName || c.idDocumentOriginalName || '',
        idDocumentMimeType: latestDoc?.mimeType || c.idDocumentMimeType || '',
        aadhaarMaskStatus: latestDoc?.aadhaarMaskStatus || 'Not Applicable',
        registrationDate: c.createdAt,
        _rawIdForAuthorizedSearch: canSearchByIdNumber ? String(c.idProofNumber || '').toLowerCase() : '',
      };

      if (custBookings.length === 0) {
        records.push({
          ...baseRecord,
          recordKey: `${c._id}-reg`,
          roomNumber: '-',
          bookingCode: '-',
          bookingId: '',
          bookingStatus: 'Registered',
          checkInDate: null,
          checkOutDate: null,
          referenceDateISO: regISO,
        });
      } else {
        for (const b of custBookings) {
          const checkInISO = toISTDateISO(b.actualCheckInAt || b.checkInDate);
          records.push({
            ...baseRecord,
            recordKey: `${c._id}-${b._id}`,
            roomNumber: b.roomNumber || '-',
            bookingCode: b.bookingCode || '-',
            bookingId: String(b._id),
            bookingStatus: b.status,
            checkInDate: b.actualCheckInAt || b.checkInDate,
            checkOutDate: b.actualCheckOutAt || b.expectedCheckOutDate,
            referenceDateISO: checkInISO || regISO,
          });
        }
      }
    }

    const filtered = records
      .filter((r) => {
        if (rangeStart && r.referenceDateISO && r.referenceDateISO < rangeStart) return false;
        if (rangeEnd && r.referenceDateISO && r.referenceDateISO > rangeEnd) return false;
        if (idType && r.idProofType !== idType) return false;
        if (docStatus === 'uploaded' && !r.hasDocument) return false;
        if (docStatus === 'missing' && r.hasDocument) return false;
        if (term) {
          const matchesBasic =
            String(r.customerName).toLowerCase().includes(term) ||
            String(r.customerCode).toLowerCase().includes(term) ||
            String(r.mobile).toLowerCase().includes(term) ||
            String(r.idProofType).toLowerCase().includes(term) ||
            String(r.bookingCode).toLowerCase().includes(term) ||
            String(r.roomNumber).toLowerCase().includes(term);
          const matchesAuthorizedId = canSearchByIdNumber && r._rawIdForAuthorizedSearch.includes(term.replace(/[\s-]+/g, ''));
          if (!matchesBasic && !matchesAuthorizedId) return false;
        }
        return true;
      })
      .map(({ _rawIdForAuthorizedSearch, ...rest }) => rest);

    res.json({
      records: filtered,
      retentionPolicy: {
        idProofRetentionDays: settings?.idProofRetentionDays ?? 730,
        idProofAutoPurgeEnabled: Boolean(settings?.idProofAutoPurgeEnabled),
        idProofAuthorizedRoles: authorizedRoles,
        aadhaarLegalAuthorization: Boolean(settings?.aadhaarLegalAuthorization),
      },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const [allCustomers, bookings, settings] = await Promise.all([
      Customer.find({}).sort({ createdAt: -1 }),
      Booking.find({}),
      HotelSettings.findOne(),
    ]);
    const authorizedRoles = settings?.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'];
    const canSearchId = isRoleAuthorized(req.user.role, authorizedRoles);

    const filtered = q
      ? allCustomers.filter(
          (c) =>
            String(c.fullName || '').toLowerCase().includes(q) ||
            String(c.customerCode || '').toLowerCase().includes(q) ||
            String(c.mobile || '').toLowerCase().includes(q) ||
            String(c.alternateMobile || '').toLowerCase().includes(q) ||
            String(c.email || '').toLowerCase().includes(q) ||
            (canSearchId && String(c.idProofNumber || '').toLowerCase().includes(q.replace(/[\s-]+/g, '')))
        )
      : allCustomers;

    const enriched = filtered.map((c) => {
      const custBookings = bookings.filter((b) => String(b.customerId?._id || b.customerId) === String(c._id) && b.status !== 'Cancelled');
      const totalPaid = custBookings.reduce((s, b) => s + (Number(b.paidAmount) || 0), 0);
      const pendingBalance = custBookings.reduce((s, b) => s + Math.max(0, Number(b.remainingAmount) || 0), 0);
      const safe = sanitizeCustomerForResponse(c);
      return {
        ...safe,
        bookingCount: custBookings.length,
        totalVisits: Math.max(Number(c.totalVisits) || 0, custBookings.length),
        totalPaid,
        pendingBalance,
      };
    });

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/:id', authenticate, authorize('ADMIN', 'RECEPTIONIST'), validateIdParams('id'), async (req, res) => {
  try {
    const customer = await Customer.findById(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found.' });

    const [bookings, transactions, invoices, documents] = await Promise.all([
      Booking.find({ customerId: String(customer._id) }).sort({ createdAt: -1 }),
      Transaction.find({ customerId: String(customer._id) }).sort({ paymentDate: -1 }),
      Invoice.find({ customerId: String(customer._id) }).sort({ issuedAt: -1 }),
      CustomerDocument.find({ customerId: String(customer._id), isDeleted: { $ne: true } }).sort({ uploadDate: -1 }),
    ]);

    const totalPaid = bookings
      .filter((b) => b.status !== 'Cancelled')
      .reduce((s, b) => s + (Number(b.paidAmount) || 0), 0);
    const pendingBalance = bookings
      .filter((b) => b.status !== 'Cancelled')
      .reduce((s, b) => s + Math.max(0, Number(b.remainingAmount) || 0), 0);

    const roomHistory = bookings.map((b) => ({
      bookingId: String(b._id),
      bookingCode: b.bookingCode,
      roomNumber: b.roomNumber,
      roomType: b.roomType,
      status: b.status,
      checkInAt: b.actualCheckInAt || b.checkInDate,
      checkOutAt: b.actualCheckOutAt || b.expectedCheckOutDate,
    }));

    const safe = sanitizeCustomerForResponse(customer);
    res.json({
      ...safe,
      totalPaid,
      pendingBalance,
      bookings,
      roomHistory,
      transactions,
      invoices,
      documents: documents.map(sanitizeDocMetadata),
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/:id/reveal-id', authenticate, validateIdParams('id'), async (req, res) => {
  try {
    const settings = await HotelSettings.findOne();
    const allowedRoles = settings?.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'];
    if (!isRoleAuthorized(req.user.role, allowedRoles)) {
      return res.status(403).json({
        message: `Full ID Proof access is restricted to: ${allowedRoles.join(', ')}.`,
      });
    }
    const customer = await Customer.findById(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found.' });

    await logActivity(req, 'REVEAL_ID_PROOF_NUMBER', 'Customer', customer._id, `Authorized staff viewed unmasked ID type ${customer.idProofType} for ${customer.fullName}`);
    res.json({
      customerId: String(customer._id),
      idProofType: customer.idProofType,
      idProofNumber: customer.idProofNumber,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/', authenticate, authorize('ADMIN', 'RECEPTIONIST'), uploadMemory.single('idDocument'), async (req, res) => {
  try {
    const body = req.body || {};
    if (hasBiometricFields(body)) {
      return res.status(400).json({ message: 'Biometric data collection or storage is strictly prohibited.' });
    }

    const required = ['fullName', 'mobile', 'address', 'city', 'state', 'pinCode', 'nationality', 'idProofType', 'idProofNumber'];
    for (const f of required) {
      if (!body[f] || !String(body[f]).trim()) {
        return res.status(400).json({ message: `Field "${f}" is required.` });
      }
    }

    if (!validateMobileServer(body.mobile)) {
      return res.status(400).json({ message: 'Enter a valid 10 to 13 digit mobile number.' });
    }

    if (body.consentObtained === 'false' || body.consentObtained === false) {
      return res.status(400).json({ message: 'Guest consent must be obtained before collecting identity records.' });
    }

    const settings = await HotelSettings.findOne();
    const aadhaarAuth = Boolean(settings?.aadhaarLegalAuthorization);

    const docTypeForUpload = String(body.idProofType).trim() === 'Other' ? 'Other Government ID' : String(body.idProofType).trim();
    const aadhaarPolicy = validateAadhaarDocumentPolicy({
      documentType: docTypeForUpload,
      aadhaarMaskStatus: body.aadhaarMaskStatus,
      aadhaarLegalAuthorization: aadhaarAuth,
    });
    if (req.file && !aadhaarPolicy.valid) {
      return res.status(400).json({ message: aadhaarPolicy.message });
    }

    let fileCheck = null;
    if (req.file) {
      fileCheck = validateUploadedIdentityFile(req.file);
      if (!fileCheck.valid) {
        return res.status(400).json({ message: fileCheck.message });
      }
    }

    const adminException = body.adminException === true || body.adminException === 'true';
    const idCheck = validateAndNormalizeIdProof({
      idProofType: body.idProofType,
      idProofNumber: body.idProofNumber,
      adminException,
      exceptionReason: body.exceptionReason,
      userRole: req.user.role,
      aadhaarLegalAuthorization: aadhaarAuth,
    });
    if (!idCheck.valid) {
      return res.status(400).json({ message: idCheck.message });
    }

    const customerCode = await generateCustomerCode();
    const customer = await Customer.create({
      customerCode,
      fullName: String(body.fullName).trim(),
      mobile: String(body.mobile).trim(),
      alternateMobile: String(body.alternateMobile || '').trim(),
      email: String(body.email || '').trim().toLowerCase(),
      address: String(body.address).trim(),
      city: String(body.city).trim(),
      state: String(body.state).trim(),
      pinCode: String(body.pinCode).trim(),
      nationality: String(body.nationality).trim(),
      idProofType: String(body.idProofType).trim(),
      idProofNumber: idCheck.normalizedNumber,
      idProofExceptionApproved: Boolean(idCheck.usedException),
      idProofExceptionReason: idCheck.usedException ? idCheck.exceptionReason : '',
      idProofExceptionApprovedBy: idCheck.usedException ? req.user.id : null,
      consentObtained: true,
      consentPurpose: String(body.consentPurpose || 'Guest Identity Verification & Statutory Hotel Register'),
      consentRecordedAt: new Date(),
      consentRecordedBy: req.user.id,
      adults: Math.max(1, Number(body.adults) || 1),
      children: Math.max(0, Number(body.children) || 0),
      notes: String(body.notes || ''),
      totalVisits: 0,
      createdBy: req.user.id,
      isSampleData: false,
    });

    if (req.file) {
      await storeEncryptedCustomerDoc({
        customer,
        file: req.file,
        fileCheck,
        documentType: docTypeForUpload,
        aadhaarMaskStatus: aadhaarPolicy.aadhaarMaskStatus,
        req,
        settings,
      });
    }

    if (idCheck.usedException) {
      await logActivity(
        req,
        'ADMIN_ID_PROOF_EXCEPTION',
        'Customer',
        customer._id,
        `Admin approved ID exception for ${customer.fullName} (${customer.idProofType}). Reason: ${idCheck.exceptionReason}`
      );
    }

    await logActivity(req, 'CREATE_CUSTOMER', 'Customer', customer._id, `Registered guest ${customer.customerCode} ${customer.fullName} (${customer.mobile})`);
    res.status(201).json(sanitizeCustomerForResponse(customer));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/:id', authenticate, authorize('ADMIN', 'RECEPTIONIST'), uploadMemory.single('idDocument'), async (req, res) => {
  try {
    const customer = await Customer.findById(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found.' });

    const body = req.body || {};
    if (hasBiometricFields(body)) {
      return res.status(400).json({ message: 'Biometric data collection or storage is strictly prohibited.' });
    }
    if (body.mobile !== undefined && !validateMobileServer(body.mobile)) {
      return res.status(400).json({ message: 'Enter a valid 10 to 13 digit mobile number.' });
    }

    const settings = await HotelSettings.findOne();
    const aadhaarAuth = Boolean(settings?.aadhaarLegalAuthorization);

    const nextType = body.idProofType !== undefined ? String(body.idProofType).trim() : customer.idProofType;
    const nextNumber = body.idProofNumber !== undefined ? String(body.idProofNumber).trim() : customer.idProofNumber;
    const docTypeForUpload = nextType === 'Other' ? 'Other Government ID' : nextType;

    const aadhaarPolicy = validateAadhaarDocumentPolicy({
      documentType: docTypeForUpload,
      aadhaarMaskStatus: body.aadhaarMaskStatus,
      aadhaarLegalAuthorization: aadhaarAuth,
    });
    if (req.file && !aadhaarPolicy.valid) {
      return res.status(400).json({ message: aadhaarPolicy.message });
    }

    let fileCheck = null;
    if (req.file) {
      fileCheck = validateUploadedIdentityFile(req.file);
      if (!fileCheck.valid) {
        return res.status(400).json({ message: fileCheck.message });
      }
    }

    const adminException = body.adminException === true || body.adminException === 'true';
    if (body.idProofType !== undefined || body.idProofNumber !== undefined) {
      const idCheck = validateAndNormalizeIdProof({
        idProofType: nextType,
        idProofNumber: nextNumber,
        adminException,
        exceptionReason: body.exceptionReason,
        userRole: req.user.role,
        aadhaarLegalAuthorization: aadhaarAuth,
      });
      if (!idCheck.valid) {
        return res.status(400).json({ message: idCheck.message });
      }
      customer.idProofType = nextType;
      customer.idProofNumber = idCheck.normalizedNumber;
      if (idCheck.usedException) {
        customer.idProofExceptionApproved = true;
        customer.idProofExceptionReason = idCheck.exceptionReason;
        customer.idProofExceptionApprovedBy = req.user.id;
        await logActivity(
          req,
          'ADMIN_ID_PROOF_EXCEPTION',
          'Customer',
          customer._id,
          `Admin approved ID exception on update for ${customer.fullName} (${nextType}). Reason: ${idCheck.exceptionReason}`
        );
      } else {
        customer.idProofExceptionApproved = false;
        customer.idProofExceptionReason = '';
      }
    }

    const editable = ['fullName', 'mobile', 'alternateMobile', 'email', 'address', 'city', 'state', 'pinCode', 'nationality', 'notes'];
    for (const f of editable) {
      if (body[f] !== undefined) {
        customer[f] = String(body[f]).trim();
      }
    }
    if (body.adults !== undefined) customer.adults = Math.max(1, Number(body.adults) || 1);
    if (body.children !== undefined) customer.children = Math.max(0, Number(body.children) || 0);
    if (!customer.customerCode) customer.customerCode = await generateCustomerCode();

    await customer.save();

    if (req.file) {
      const replaceExisting = body.replaceExistingDocument === true || body.replaceExistingDocument === 'true';
      await storeEncryptedCustomerDoc({
        customer,
        file: req.file,
        fileCheck,
        documentType: docTypeForUpload,
        aadhaarMaskStatus: aadhaarPolicy.aadhaarMaskStatus,
        req,
        settings,
        replaceExisting,
      });
    }

    await logActivity(req, 'UPDATE_CUSTOMER', 'Customer', customer._id, `Updated guest ${customer.fullName}`);
    res.json(sanitizeCustomerForResponse(customer));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Privacy & Data Subject Access / Correction / Deletion Request Logging
router.post('/:id/data-request', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const customer = await Customer.findById(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found.' });
    const { requestType, details = '' } = req.body || {};
    if (!['Access', 'Correction', 'Deletion'].includes(requestType)) {
      return res.status(400).json({ message: 'Invalid requestType. Must be Access, Correction, or Deletion.' });
    }
    if (requestType === 'Deletion' && req.user.role !== 'ADMIN') {
      return res.status(403).json({ message: 'Only ADMIN can process customer data deletion requests.' });
    }

    await logActivity(
      req,
      `CUSTOMER_DATA_${requestType.toUpperCase()}_REQUEST`,
      'Customer',
      customer._id,
      `Data ${requestType} request for ${customer.fullName}: ${details || 'Logged by staff'}`
    );

    res.json({ message: `Customer data ${requestType} request recorded in audit log.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Protected ID document viewer (supports encrypted storage + legacy fallback, never publicly exposed)
router.get('/:id/document', authenticate, validateIdParams('id'), async (req, res) => {
  try {
    const settings = await HotelSettings.findOne();
    const allowedRoles = settings?.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'];
    if (!isRoleAuthorized(req.user.role, allowedRoles)) {
      return res.status(403).json({
        message: `Access denied. Uploaded ID proof documents are restricted to: ${allowedRoles.join(', ')}.`,
      });
    }

    const customer = await Customer.findById(req.params.id);
    if (!customer) {
      return res.status(404).json({ message: 'Customer not found.' });
    }

    const latestVaultDoc = (await CustomerDocument.find({ customerId: String(customer._id), isDeleted: { $ne: true } }).sort({ uploadDate: -1 }))[0];

    if (latestVaultDoc) {
      const plainBuffer = await getDecryptedObject(latestVaultDoc.storageProvider, latestVaultDoc.storageReference);
      await logActivity(req, 'VIEW_ID_DOCUMENT', 'CustomerDocument', latestVaultDoc._id, `Viewed encrypted document ${latestVaultDoc.documentCode} for ${customer.fullName}`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (latestVaultDoc.mimeType) res.setHeader('Content-Type', latestVaultDoc.mimeType);
      const disp = String(req.query.download || '') === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Disposition', `${disp}; filename="${latestVaultDoc.originalName || latestVaultDoc.documentCode}"`);
      return res.send(plainBuffer);
    }

    if (!customer.idDocumentPath) {
      return res.status(404).json({ message: 'No ID proof document uploaded for this customer.' });
    }

    const safeFile = path.basename(customer.idDocumentPath);
    const fullPath = path.join(LEGACY_DOCS_DIR, safeFile);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ message: 'Document file missing.' });
    }
    await logActivity(req, 'VIEW_ID_DOCUMENT', 'Customer', customer._id, `Viewed protected ID document for ${customer.fullName}`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (customer.idDocumentMimeType) res.setHeader('Content-Type', customer.idDocumentMimeType);
    const disp = String(req.query.download || '') === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disp}; filename="${customer.idDocumentOriginalName || safeFile}"`);
    res.sendFile(fullPath);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Upload one or multiple identity documents directly from ID Proof Records
router.post(
  '/:id/documents',
  authenticate,
  authorize('ADMIN', 'RECEPTIONIST'),
  validateIdParams('id'),
  uploadMemory.fields([
    { name: 'documents', maxCount: 10 },
    { name: 'idDocument', maxCount: 1 },
    { name: 'document', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const customer = await Customer.findById(req.params.id);
      if (!customer) return res.status(404).json({ message: 'Customer not found.' });

      const files = [
        ...((req.files && req.files.documents) || []),
        ...((req.files && req.files.idDocument) || []),
        ...((req.files && req.files.document) || []),
      ];
      if (files.length === 0) {
        return res.status(400).json({ message: 'Please select at least one document file to upload.' });
      }

      const rawType = String((req.body && req.body.documentType) || customer.idProofType || 'Aadhaar Card').trim();
      const docTypeForUpload = rawType === 'Other' ? 'Other Government ID' : rawType;
      if (!VALID_ID_TYPES.includes(docTypeForUpload)) {
        return res.status(400).json({ message: 'Please select a valid identity document type.' });
      }

      const settings = await HotelSettings.findOne();
      const aadhaarPolicy = validateAadhaarDocumentPolicy({
        documentType: docTypeForUpload,
        aadhaarMaskStatus: req.body && req.body.aadhaarMaskStatus,
        aadhaarLegalAuthorization: Boolean(settings?.aadhaarLegalAuthorization),
      });
      if (!aadhaarPolicy.valid) {
        return res.status(400).json({ message: aadhaarPolicy.message });
      }

      // Validate all files and compute checksums before saving anything
      const validatedFiles = [];
      const batchChecksums = new Set();
      for (const file of files) {
        const fileCheck = validateUploadedIdentityFile(file);
        if (!fileCheck.valid) {
          return res.status(400).json({ message: `${file.originalname || 'File'}: ${fileCheck.message}` });
        }
        const sha = crypto.createHash('sha256').update(file.buffer).digest('hex');
        if (batchChecksums.has(sha)) {
          return res.status(400).json({ message: `Duplicate file in batch: "${file.originalname}" appears more than once.` });
        }
        batchChecksums.add(sha);
        validatedFiles.push({ file, fileCheck, sha });
      }

      const existingDocs = await CustomerDocument.find({
        customerId: String(customer._id),
        isDeleted: { $ne: true },
      });
      const existingChecksums = new Set(existingDocs.map((d) => d.sha256Checksum).filter(Boolean));
      for (const item of validatedFiles) {
        if (existingChecksums.has(item.sha)) {
          return res.status(409).json({
            message: `"${item.file.originalname || 'This file'}" has already been uploaded for this customer.`,
          });
        }
      }

      const uploaded = [];
      for (const item of validatedFiles) {
        const docMeta = await storeEncryptedCustomerDoc({
          customer,
          file: item.file,
          fileCheck: item.fileCheck,
          documentType: aadhaarPolicy.normalizedDocType,
          aadhaarMaskStatus: aadhaarPolicy.aadhaarMaskStatus,
          req,
          settings,
          replaceExisting: false,
        });
        uploaded.push(sanitizeDocMetadata(docMeta));
      }

      await logActivity(
        req,
        'UPLOAD_ID_DOCUMENTS',
        'Customer',
        customer._id,
        `Uploaded ${uploaded.length} encrypted ${aadhaarPolicy.normalizedDocType} file(s) for ${customer.fullName}`
      );

      res.status(201).json({
        message: `${uploaded.length} document(s) encrypted and saved.`,
        documents: uploaded,
      });
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// Stream a specific customer identity document (authenticated + role-checked)
router.get('/:id/documents/:docId/file', authenticate, validateIdParams('id', 'docId'), async (req, res) => {
  try {
    const settings = await HotelSettings.findOne();
    const allowedRoles = settings?.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'];
    if (!isRoleAuthorized(req.user.role, allowedRoles)) {
      return res.status(403).json({
        message: `Access denied. Uploaded ID proof documents are restricted to: ${allowedRoles.join(', ')}.`,
      });
    }

    const doc = await CustomerDocument.findById(req.params.docId);
    if (!doc || doc.isDeleted || String(doc.customerId) !== String(req.params.id)) {
      return res.status(404).json({ message: 'Identity document not found.' });
    }

    const plainBuffer = await getDecryptedObject(doc.storageProvider, doc.storageReference);
    await logActivity(req, 'VIEW_ID_DOCUMENT', 'CustomerDocument', doc._id, `Accessed ${doc.documentCode} (${doc.documentType})`);

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (doc.mimeType) res.setHeader('Content-Type', doc.mimeType);
    const disp = String(req.query.download || '') === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disp}; filename="${doc.originalName || doc.documentCode}"`);
    return res.send(plainBuffer);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Replace a specific uploaded customer identity document
router.put(
  '/:id/documents/:docId',
  authenticate,
  authorize('ADMIN', 'RECEPTIONIST'),
  validateIdParams('id', 'docId'),
  uploadMemory.single('document'),
  async (req, res) => {
    try {
      const [customer, doc, settings] = await Promise.all([
        Customer.findById(req.params.id),
        CustomerDocument.findById(req.params.docId),
        HotelSettings.findOne(),
      ]);
      if (!customer) return res.status(404).json({ message: 'Customer not found.' });
      if (!doc || doc.isDeleted || String(doc.customerId) !== String(req.params.id)) {
        return res.status(404).json({ message: 'Document not found.' });
      }
      if (!req.file) {
        return res.status(400).json({ message: 'Please select a replacement document file.' });
      }

      const fileCheck = validateUploadedIdentityFile(req.file);
      if (!fileCheck.valid) {
        return res.status(400).json({ message: fileCheck.message });
      }

      const rawNextType = String((req.body && req.body.documentType) || doc.documentType).trim();
      const nextType = rawNextType === 'Other' ? 'Other Government ID' : rawNextType;
      if (!VALID_ID_TYPES.includes(nextType)) {
        return res.status(400).json({ message: 'Please select a valid identity document type.' });
      }

      const aadhaarPolicy = validateAadhaarDocumentPolicy({
        documentType: nextType,
        aadhaarMaskStatus: (req.body && req.body.aadhaarMaskStatus) || doc.aadhaarMaskStatus,
        aadhaarLegalAuthorization: Boolean(settings?.aadhaarLegalAuthorization),
      });
      if (!aadhaarPolicy.valid) {
        return res.status(400).json({ message: aadhaarPolicy.message });
      }

      const ext = path.extname(req.file.originalname) || '.bin';
      const objectKey = `cust-${customer._id}-${Date.now()}${ext}`;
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

      customer.idDocumentPath = doc.storageReference;
      customer.idDocumentOriginalName = req.file.originalname;
      customer.idDocumentMimeType = fileCheck.normalizedMime;
      await customer.save();

      await logActivity(
        req,
        'REPLACE_ID_DOCUMENT',
        'CustomerDocument',
        doc._id,
        `Replaced ${doc.documentCode} (${doc.documentType}) for ${customer.fullName}`
      );
      res.json(sanitizeDocMetadata(doc));
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// Update verification status on a customer document
router.patch(
  '/:id/documents/:docId/verify',
  authenticate,
  authorize('ADMIN', 'RECEPTIONIST'),
  validateIdParams('id', 'docId'),
  async (req, res) => {
    try {
      const doc = await CustomerDocument.findById(req.params.docId);
      if (!doc || doc.isDeleted || String(doc.customerId) !== String(req.params.id)) {
        return res.status(404).json({ message: 'Document not found.' });
      }
      const { verificationStatus } = req.body || {};
      if (!['Pending', 'Verified', 'Rejected'].includes(verificationStatus)) {
        return res.status(400).json({ message: 'Invalid verification status.' });
      }
      doc.verificationStatus = verificationStatus;
      doc.verifiedBy = req.user.id;
      doc.verifiedAt = new Date();
      await doc.save();
      await logActivity(req, 'VERIFY_ID_DOCUMENT', 'CustomerDocument', doc._id, `Marked ${doc.documentCode} as ${verificationStatus}`);
      res.json(sanitizeDocMetadata(doc));
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// Admin-only audited deletion of a customer identity document
router.delete(
  '/:id/documents/:docId',
  authenticate,
  authorize('ADMIN'),
  validateIdParams('id', 'docId'),
  async (req, res) => {
    try {
      const doc = await CustomerDocument.findById(req.params.docId);
      if (!doc || doc.isDeleted || String(doc.customerId) !== String(req.params.id)) {
        return res.status(404).json({ message: 'Document not found.' });
      }
      const reason = String((req.body && req.body.reason) || (req.query && req.query.reason) || '').trim();
      if (!reason) {
        return res.status(400).json({ message: 'A deletion reason is required for the audit log.' });
      }

      await deleteEncryptedObject(doc.storageProvider, doc.storageReference);
      doc.isDeleted = true;
      doc.deletedAt = new Date();
      doc.deletedByName = req.user.name;
      doc.deletionReason = reason;
      await doc.save();

      const customer = await Customer.findById(doc.customerId);
      if (customer) {
        const remaining = await CustomerDocument.find({ customerId: String(customer._id), isDeleted: { $ne: true } }).sort({ uploadDate: -1 });
        const nextLatest = remaining[0] || null;
        customer.idDocumentPath = nextLatest ? nextLatest.storageReference : '';
        customer.idDocumentOriginalName = nextLatest ? nextLatest.originalName : '';
        customer.idDocumentMimeType = nextLatest ? nextLatest.mimeType : '';
        await customer.save();
      }

      await logActivity(
        req,
        'DELETE_ID_DOCUMENT',
        'CustomerDocument',
        doc._id,
        `Deleted ${doc.documentCode} (${doc.documentType}) for ${customer ? customer.fullName : doc.customerId}. Reason: ${reason}`
      );
      res.json({ message: `Document ${doc.documentCode} permanently removed and audited.` });
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

module.exports = router;
