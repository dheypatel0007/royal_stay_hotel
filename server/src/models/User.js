const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    email: { type: String, trim: true, lowercase: true, default: '' },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'],
      required: true,
      default: 'RECEPTIONIST',
    },
    roleTitle: { type: String, default: '' },
    phone: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: false },
    isSampleData: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = createModel('users', userSchema);
