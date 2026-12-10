const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const expenseSchema = new mongoose.Schema(
  {
    expenseCode: { type: String, required: true, unique: true, trim: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    expenseDate: { type: Date, required: true },
    expenseDateISO: { type: String, required: true, trim: true }, // YYYY-MM-DD (IST)
    monthKey: { type: String, required: true, trim: true }, // YYYY-MM (IST)
    paymentMethod: {
      type: String,
      enum: ['Cash', 'UPI', 'Bank Transfer', 'Card'],
      required: true,
      default: 'Cash',
    },
    paymentStatus: {
      type: String,
      enum: ['Paid', 'Unpaid'],
      required: true,
      default: 'Paid',
    },
    paidAt: { type: Date, default: null },
    paidByName: { type: String, default: '', trim: true },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users', default: null },
    recordedByName: { type: String, default: '', trim: true },
    vendorName: { type: String, default: '', trim: true },
    receiptStorageProvider: { type: String, default: '' },
    receiptStorageReference: { type: String, default: '' },
    receiptOriginalName: { type: String, default: '' },
    receiptMimeType: { type: String, default: '' },
    receiptSizeBytes: { type: Number, default: 0 },
    notes: { type: String, default: '', trim: true },
    isRecurring: { type: Boolean, default: false },
    recurringRuleId: { type: String, default: '', trim: true },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

expenseSchema.index({ monthKey: 1, expenseDateISO: -1 });
expenseSchema.index({ category: 1, paymentStatus: 1 });
expenseSchema.index({ recurringRuleId: 1, monthKey: 1 });

module.exports = createModel('expenses', expenseSchema);
