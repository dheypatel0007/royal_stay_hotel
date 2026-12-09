const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const serviceSchema = new mongoose.Schema(
  {
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'bookings', required: true },
    roomNumber: { type: String, required: true },
    category: {
      type: String,
      enum: ['Food', 'Laundry', 'Room Service', 'Extra Bed', 'Late Checkout', 'Other Charges'],
      required: true,
    },
    description: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 1, default: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users' },
    addedByName: { type: String, default: '' },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = createModel('services', serviceSchema);
