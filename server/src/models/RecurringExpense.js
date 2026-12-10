const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const recurringExpenseSchema = new mongoose.Schema(
  {
    ruleCode: { type: String, required: true, unique: true, trim: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    dueDayOfMonth: { type: Number, required: true, min: 1, max: 31, default: 1 },
    paymentMethod: {
      type: String,
      enum: ['Cash', 'UPI', 'Bank Transfer', 'Card'],
      required: true,
      default: 'Bank Transfer',
    },
    vendorName: { type: String, default: '', trim: true },
    notes: { type: String, default: '', trim: true },
    reminderEnabled: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    lastGeneratedMonth: { type: String, default: '' }, // YYYY-MM
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users', default: null },
    createdByName: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = createModel('recurringExpenses', recurringExpenseSchema);
