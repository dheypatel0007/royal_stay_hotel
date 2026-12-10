const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const transactionSchema = new mongoose.Schema(
  {
    transactionCode: { type: String, required: true, unique: true },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'bookings', required: true },
    bookingCode: { type: String, required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'customers', required: true },
    customerName: { type: String, required: true },
    roomNumber: { type: String, required: true },
    paymentDate: { type: Date, required: true, default: Date.now },
    paymentTimeStr: { type: String, default: '' },
    amount: { type: Number, required: true, min: 0 },
    paymentType: {
      type: String,
      enum: ['Advance', 'Partial', 'Final', 'Additional', 'Refund'],
      default: 'Partial',
    },
    paymentMethod: {
      type: String,
      enum: ['Cash', 'UPI', 'Google Pay', 'PhonePe', 'Paytm', 'Debit Card', 'Credit Card', 'Bank Transfer'],
      required: true,
    },
    referenceNumber: { type: String, trim: true, default: '' },
    idempotencyKey: { type: String, default: '' },
    status: {
      type: String,
      enum: ['Completed', 'Refunded', 'Pending', 'Cancelled'],
      default: 'Completed',
    },
    notes: { type: String, default: '' },
    handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users' },
    handledByName: { type: String, default: '' },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

transactionSchema.index({ bookingId: 1, paymentDate: -1 });
transactionSchema.index({ paymentDate: -1, status: 1 });

module.exports = createModel('transactions', transactionSchema);
