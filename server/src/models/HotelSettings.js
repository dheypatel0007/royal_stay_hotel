const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const hotelSettingsSchema = new mongoose.Schema(
  {
    hotelName: { type: String, required: true, default: 'ROYAL STAY HOTEL' },
    address: { type: String, default: 'DUMMY' },
    email: { type: String, default: 'DUMMY' },
    contact: { type: String, default: 'DUMMY' },
    logoPath: { type: String, default: '' },
    checkInTime: { type: String, default: '12:00' },
    checkOutTime: { type: String, default: '11:00' },
    currencySymbol: { type: String, default: '₹' },
    taxEnabled: { type: Boolean, default: false },
    taxRatePercent: { type: Number, default: 12 },
    gstNumber: { type: String, default: '' },
    invoicePrefix: { type: String, default: 'RSH-INV' },
    invoiceHeaderNote: { type: String, default: 'Thank you for choosing ROYAL STAY HOTEL' },
    invoiceFooterNote: { type: String, default: 'We hope you had a pleasant stay. Visit again!' },
    invoiceTerms: { type: String, default: 'Check-out time is 11:00 AM. Please present valid government photo ID at check-in.' },
    autoBackupEnabled: { type: Boolean, default: true },
    backupIntervalHours: { type: Number, default: 24 },
    lastBackupAt: { type: Date, default: null },
    lastBackupStatus: { type: String, default: 'Never Run' },
    // Customer ID Proof Retention & UIDAI / Privacy Policy
    idProofRetentionDays: { type: Number, default: 730 },
    idProofAutoPurgeEnabled: { type: Boolean, default: false },
    idProofAuthorizedRoles: { type: [String], default: ['ADMIN', 'RECEPTIONIST'] },
    aadhaarLegalAuthorization: { type: Boolean, default: false },
    aadhaarAuthorizationNote: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = createModel('hotelSettings', hotelSettingsSchema);
