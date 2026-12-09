const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const cashRegisterSchema = new mongoose.Schema(
  {
    dateKey: { type: String, required: true, unique: true }, // YYYY-MM-DD
    openingCashBalance: { type: Number, required: true, default: 0 },
    cashReceived: { type: Number, default: 0 },
    upiReceived: { type: Number, default: 0 },
    cardReceived: { type: Number, default: 0 },
    bankTransferReceived: { type: Number, default: 0 },
    refunds: { type: Number, default: 0 },
    expenses: [
      {
        title: String,
        amount: Number,
        notes: String,
        addedByName: String,
        addedAt: { type: Date, default: Date.now },
      },
    ],
    totalExpenses: { type: Number, default: 0 },
    closingCashBalance: { type: Number, default: 0 },
    status: { type: String, enum: ['Open', 'Closed'], default: 'Open' },
    openedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users' },
    openedByName: { type: String, default: '' },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users', default: null },
    closedByName: { type: String, default: '' },
    closedAt: { type: Date, default: null },
    notes: { type: String, default: '' },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = createModel('cashRegisters', cashRegisterSchema);
