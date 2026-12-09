const mongoose = require('mongoose');
const { createModel } = require('../db/connection');

const backupRecordSchema = new mongoose.Schema(
  {
    backupCode: { type: String, required: true, unique: true },
    triggerType: { type: String, enum: ['daily_auto', 'manual', 'pre_restore', 'cli'], default: 'manual' },
    status: { type: String, enum: ['Success', 'Failed'], required: true, default: 'Success' },
    fileName: { type: String, required: true },
    primaryPath: { type: String, default: '' },
    secondaryPath: { type: String, default: '' },
    sizeBytes: { type: Number, default: 0 },
    encrypted: { type: Boolean, default: true },
    checksumSha256: { type: String, default: '' },
    counts: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'users', default: null },
    createdByName: { type: String, default: 'System' },
    errorMessage: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = createModel('backups', backupRecordSchema);
