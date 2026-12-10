const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const bookingSchema = new mongoose.Schema(
  {
    bookingCode: { type: String, required: true, unique: true },
    bookingType: { type: String, enum: ['Reservation', 'Walk-In'], required: true, default: 'Reservation' },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'customers', required: true },
    roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'rooms', required: true },
    roomNumber: { type: String, required: true },
    roomType: { type: String, required: true, default: 'Standard Room' },
    acType: { type: String, enum: ['AC', 'Non-AC', ''], default: '' },
    checkInDate: { type: Date, required: true },
    expectedCheckOutDate: { type: Date, required: true },
    actualCheckInAt: { type: Date, default: null },
    actualCheckOutAt: { type: Date, default: null },
    checkInTimeStr: { type: String, default: '12:00' },
    expectedCheckOutTimeStr: { type: String, default: '11:00' },
    adults: { type: Number, required: true, min: 1, default: 1 },
    children: { type: Number, min: 0, default: 0 },
    nights: { type: Number, required: true, min: 1, default: 1 },
    roomRatePerNight: { type: Number, required: true, min: 0 },
    roomCharges: { type: Number, required: true, min: 0 },
    extraChargesTotal: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    advanceAmount: { type: Number, default: 0, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    refundedAmount: { type: Number, default: 0, min: 0 },
    remainingAmount: { type: Number, default: 0 },
    paymentStatus: {
      type: String,
      enum: ['Unpaid', 'Partial', 'Paid', 'Refunded'],
      default: 'Unpaid',
    },
    status: {
      type: String,
      enum: ['Reserved', 'Checked-In', 'Checked-Out', 'Cancelled'],
      required: true,
      default: 'Reserved',
    },
    specialInstructions: { type: String, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users' },
    checkedInBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users', default: null },
    checkedOutBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users', default: null },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

bookingSchema.index({ status: 1, roomId: 1 });
bookingSchema.index({ customerId: 1, createdAt: -1 });
bookingSchema.index({ checkInDate: -1 });

module.exports = createModel('bookings', bookingSchema);
