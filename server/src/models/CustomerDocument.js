const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const customerDocumentSchema = new mongoose.Schema(
  {
    documentCode: { type: String, required: true, unique: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'customers', required: true },
    documentType: {
      type: String,
      enum: [
        'Aadhaar Card',
        'Masked Aadhaar',
        'Non-Masked Aadhaar',
        'PAN Card',
        'Passport',
        'Driving Licence',
        'Voter ID',
        'Other Government ID',
        'Masked Aadhaar Reference',
      ],
      required: true,
    },
    aadhaarMaskStatus: {
      type: String,
      enum: ['Masked', 'Non-Masked', 'Not Applicable'],
      default: 'Not Applicable',
    },
    storageProvider: { type: String, default: 'private_encrypted_vault' },
    storageReference: { type: String, required: true },
    originalName: { type: String, default: '' },
    fileFormat: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    sizeBytes: { type: Number, default: 0 },
    sha256Checksum: { type: String, default: '' },
    encrypted: { type: Boolean, default: true },
    uploadDate: { type: Date, default: Date.now },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users' },
    uploadedByName: { type: String, default: '' },
    verificationStatus: {
      type: String,
      enum: ['Pending', 'Verified', 'Rejected'],
      default: 'Pending',
    },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users', default: null },
    verifiedAt: { type: Date, default: null },
    accessPermissions: { type: [String], default: ['ADMIN', 'RECEPTIONIST'] },
    consentObtained: { type: Boolean, required: true, default: true },
    consentPurpose: { type: String, default: 'Guest Identity Verification & Statutory Hotel Register' },
    retentionUntil: { type: Date, default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    deletedByName: { type: String, default: '' },
    deletionReason: { type: String, default: '' },
  },
  { timestamps: true }
);

customerDocumentSchema.index({ customerId: 1, isDeleted: 1, uploadDate: -1 });
customerDocumentSchema.index({ uploadDate: -1 });

module.exports = createModel('customerDocuments', customerDocumentSchema);
