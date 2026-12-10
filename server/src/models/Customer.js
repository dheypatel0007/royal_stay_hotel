const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const customerSchema = new mongoose.Schema(
  {
    customerCode: { type: String, trim: true, default: '' },
    fullName: { type: String, required: true, trim: true },
    mobile: { type: String, required: true, trim: true },
    alternateMobile: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    address: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pinCode: { type: String, required: true, trim: true },
    nationality: { type: String, required: true, trim: true, default: 'Indian' },
    idProofType: {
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
        'Other',
      ],
      required: true,
    },
    idProofNumber: { type: String, required: true, trim: true },
    idProofExceptionApproved: { type: Boolean, default: false },
    idProofExceptionReason: { type: String, default: '' },
    idProofExceptionApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users', default: null },
    idDocumentPath: { type: String, default: '' },
    idDocumentOriginalName: { type: String, default: '' },
    idDocumentMimeType: { type: String, default: '' },
    // Privacy, Purpose & Consent
    consentObtained: { type: Boolean, default: true },
    consentPurpose: { type: String, default: 'Guest Identity Verification & Statutory Hotel Register' },
    consentRecordedAt: { type: Date, default: Date.now },
    consentRecordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users', default: null },
    adults: { type: Number, required: true, min: 1, default: 1 },
    children: { type: Number, min: 0, default: 0 },
    notes: { type: String, default: '' },
    totalVisits: { type: Number, default: 0 },
    isSampleData: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users' },
  },
  { timestamps: true }
);

customerSchema.index({ mobile: 1 });
customerSchema.index({ fullName: 1 });

module.exports = createModel('customers', customerSchema);
