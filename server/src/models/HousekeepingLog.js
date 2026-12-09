const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const housekeepingSchema = new mongoose.Schema(
  {
    roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'rooms', required: true },
    roomNumber: { type: String, required: true },
    previousStatus: { type: String, default: '' },
    newStatus: {
      type: String,
      enum: ['Dirty', 'Cleaning', 'Clean', 'Maintenance'],
      required: true,
    },
    notes: { type: String, default: '' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users' },
    updatedByName: { type: String, default: '' },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = createModel('housekeeping', housekeepingSchema);
