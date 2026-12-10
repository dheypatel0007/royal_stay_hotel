const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const roomSchema = new mongoose.Schema(
  {
    roomNumber: { type: String, required: true, unique: true, trim: true },
    floor: { type: Number, required: true, default: 1 },
    floorName: { type: String, required: true, default: 'Floor 1' },
    roomType: {
      type: String,
      required: true,
      default: 'Standard Room',
      trim: true,
    },
    acType: { type: String, enum: ['AC', 'Non-AC'], required: true, default: 'AC' },
    bedType: {
      type: String,
      enum: ['Single', 'Double', 'Queen', 'King', 'Twin'],
      required: true,
      default: 'Double',
    },
    pricePerNight: { type: Number, required: true, min: 0 },
    maxGuests: { type: Number, required: true, min: 1, default: 2 },
    status: {
      type: String,
      enum: ['Available', 'Occupied', 'Reserved', 'Cleaning', 'Maintenance'],
      required: true,
      default: 'Available',
    },
    housekeepingStatus: {
      type: String,
      enum: ['Dirty', 'Cleaning', 'Clean', 'Maintenance'],
      required: true,
      default: 'Clean',
    },
    currentBookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'bookings', default: null },
    amenities: { type: [String], default: ['Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom'] },
    notes: { type: String, default: '' },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = createModel('rooms', roomSchema);
