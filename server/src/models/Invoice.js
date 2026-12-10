const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'bookings', required: true },
    bookingCode: { type: String, required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'customers', required: true },
    customerSnapshot: {
      fullName: String,
      mobile: String,
      address: String,
      city: String,
      state: String,
      pinCode: String,
      idProofType: String,
      idProofNumber: String,
    },
    hotelSnapshot: {
      hotelName: String,
      address: String,
      email: String,
      contact: String,
      logoPath: String,
      gstNumber: String,
      invoiceHeaderNote: String,
      invoiceFooterNote: String,
      invoiceTerms: String,
    },
    roomNumber: { type: String, required: true },
    roomType: { type: String, required: true },
    checkInAt: { type: Date, required: true },
    checkOutAt: { type: Date, required: true },
    nights: { type: Number, required: true },
    roomRatePerNight: { type: Number, required: true },
    roomCharges: { type: Number, required: true },
    services: [
      {
        category: String,
        description: String,
        quantity: Number,
        unitPrice: Number,
        total: Number,
      },
    ],
    extraChargesTotal: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    taxRatePercent: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    grandTotal: { type: Number, required: true },
    advancePaid: { type: Number, default: 0 },
    totalPaid: { type: Number, default: 0 },
    remainingBalance: { type: Number, default: 0 },
    paymentMethodSummary: { type: String, default: '' },
    transactionReferences: { type: [String], default: [] },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users' },
    issuedByName: { type: String, default: '' },
    issuedAt: { type: Date, default: Date.now },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

invoiceSchema.index({ bookingId: 1 });
invoiceSchema.index({ issuedAt: -1 });

module.exports = createModel('invoices', invoiceSchema);
