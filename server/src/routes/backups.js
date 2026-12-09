const express = require('express');
const fs = require('fs');
const multer = require('multer');
const BackupRecord = require('../models/BackupRecord');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const {
  runBackup,
  restoreFromEncryptedBuffer,
  resolveBackupFilePath,
  getBackupStatusSummary,
} = require('../utils/backup');

const router = express.Router();

const uploadBackup = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

router.get('/', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const summary = await getBackupStatusSummary();
    res.json(summary);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const record = await runBackup('manual', req.user);
    await logActivity(req, 'CREATE_BACKUP', 'BackupRecord', record._id, `Created encrypted backup ${record.backupCode} (${record.sizeBytes} bytes)`);
    res.status(201).json(record);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/:id/download', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const record = await BackupRecord.findById(req.params.id);
    if (!record) return res.status(404).json({ message: 'Backup record not found.' });
    const filePath = resolveBackupFilePath(record);
    if (!filePath) return res.status(404).json({ message: 'Backup archive file missing from primary and secondary locations.' });

    await logActivity(req, 'DOWNLOAD_BACKUP', 'BackupRecord', record._id, `Downloaded encrypted backup ${record.backupCode}`);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${record.fileName}"`);
    res.sendFile(filePath);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/:id/restore', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    if (!req.body || req.body.confirm !== true) {
      return res.status(400).json({ message: 'Admin confirmation is required to restore a backup.' });
    }
    const record = await BackupRecord.findById(req.params.id);
    if (!record) return res.status(404).json({ message: 'Backup record not found.' });
    const filePath = resolveBackupFilePath(record);
    if (!filePath) return res.status(404).json({ message: 'Backup file not found on disk.' });

    const encrypted = fs.readFileSync(filePath);
    const result = await restoreFromEncryptedBuffer(encrypted, { user: req.user, takeSafetyBackup: true });

    await logActivity(
      req,
      'RESTORE_BACKUP',
      'BackupRecord',
      record._id,
      `Restored backup ${record.backupCode} (Customers: ${result.restoredCounts.customers || 0}, Bookings: ${result.restoredCounts.bookings || 0}, Docs: ${result.restoredCounts.customerDocuments || 0})`
    );
    res.json({ message: `Backup ${record.backupCode} restored successfully.`, ...result });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/restore-upload', authenticate, authorize('ADMIN'), uploadBackup.single('backupFile'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Backup archive file (.rshbak.enc) is required.' });
    const result = await restoreFromEncryptedBuffer(req.file.buffer, { user: req.user, takeSafetyBackup: true });
    await logActivity(req, 'RESTORE_UPLOADED_BACKUP', 'BackupRecord', '', `Restored uploaded backup ${result.backupCode}`);
    res.json({ message: `Uploaded backup ${result.backupCode} restored successfully.`, ...result });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.delete('/:id', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const record = await BackupRecord.findById(req.params.id);
    if (!record) return res.status(404).json({ message: 'Backup record not found.' });

    for (const p of [record.primaryPath, record.secondaryPath]) {
      if (p && fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore
        }
      }
    }

    await BackupRecord.findByIdAndDelete(record._id);
    await logActivity(req, 'DELETE_BACKUP', 'BackupRecord', req.params.id, `Deleted old backup ${record.backupCode}`);
    res.json({ message: `Backup ${record.backupCode} deleted.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
