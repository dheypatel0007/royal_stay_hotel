const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { getAllRegisteredModels, getDbMode } = require('../db/connection');
const HotelSettings = require('../models/HotelSettings');
const BackupRecord = require('../models/BackupRecord');
const { encryptBuffer, decryptBuffer, sha256Hex } = require('./cryptoVault');
const { listVaultFilesForBackup, restoreVaultFilesFromBackup } = require('./objectStorage');

const PRIMARY_BACKUP_DIR = process.env.PRIMARY_BACKUP_DIR || path.join(__dirname, '../../private_backups');
const LOGOS_DIR = path.join(__dirname, '../../uploads/logos');

function getSecondaryBackupDir() {
  const custom = (process.env.BACKUP_SECONDARY_DIR || '').trim();
  if (custom) return custom;
  return path.join(__dirname, '../../private_backups_secondary');
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function listLogosForBackup() {
  if (!fs.existsSync(LOGOS_DIR)) return {};
  const map = {};
  for (const name of fs.readdirSync(LOGOS_DIR)) {
    const full = path.join(LOGOS_DIR, name);
    if (fs.statSync(full).isFile()) {
      map[name] = fs.readFileSync(full).toString('base64');
    }
  }
  return map;
}

function restoreLogosFromBackup(logosMap = {}) {
  ensureDir(LOGOS_DIR);
  for (const [name, b64] of Object.entries(logosMap || {})) {
    fs.writeFileSync(path.join(LOGOS_DIR, path.basename(name)), Buffer.from(b64, 'base64'));
  }
}

function buildStamp(now = new Date()) {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
}

async function runBackup(reason = 'manual', user = null) {
  const primaryDir = PRIMARY_BACKUP_DIR;
  const secondaryDir = getSecondaryBackupDir();
  ensureDir(primaryDir);
  ensureDir(secondaryDir);

  const now = new Date();
  const stamp = buildStamp(now);
  const backupCode = `BKP-${stamp}`;
  const fileName = `${backupCode}-${reason}.rshbak.enc`;

  try {
    const models = getAllRegisteredModels();
    const collections = {};
    const counts = {};

    for (const [name, entry] of Object.entries(models)) {
      if (name === 'backups') continue; // avoid circular backup history bloat inside backup snapshot
      const docs = await entry.proxy.find({});
      const plain = docs.map((d) => (typeof d.toObject === 'function' ? d.toObject() : d));
      collections[name] = plain;
      counts[name] = plain.length;
    }

    const vaultFiles = listVaultFilesForBackup();
    const logos = listLogosForBackup();
    counts.vaultFiles = Object.keys(vaultFiles).length;

    const bundle = {
      format: 'ROYAL_STAY_HOTEL_BACKUP_V1',
      backupCode,
      createdAt: now.toISOString(),
      reason,
      dbMode: getDbMode(),
      collections,
      vaultFiles,
      logos,
    };

    const jsonBuf = Buffer.from(JSON.stringify(bundle), 'utf8');
    const compressed = zlib.gzipSync(jsonBuf);
    const encrypted = encryptBuffer(compressed);
    const checksum = sha256Hex(encrypted);

    const primaryPath = path.join(primaryDir, fileName);
    const secondaryPath = path.join(secondaryDir, fileName);
    fs.writeFileSync(primaryPath, encrypted);
    fs.writeFileSync(secondaryPath, encrypted);

    // Prune local disk backups beyond 30 oldest (keep DB records in sync if pruned)
    for (const dir of [primaryDir, secondaryDir]) {
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.rshbak.enc'))
        .sort()
        .reverse();
      for (const old of files.slice(30)) {
        try {
          fs.unlinkSync(path.join(dir, old));
        } catch {
          // ignore
        }
      }
    }

    const record = await BackupRecord.create({
      backupCode,
      triggerType: reason,
      status: 'Success',
      fileName,
      primaryPath,
      secondaryPath,
      sizeBytes: encrypted.length,
      encrypted: true,
      checksumSha256: checksum,
      counts,
      createdBy: user ? user.id : null,
      createdByName: user ? user.name : 'System Scheduler',
      errorMessage: '',
    });

    const settings = await HotelSettings.findOne();
    if (settings) {
      settings.lastBackupAt = now;
      settings.lastBackupStatus = 'Success';
      await settings.save();
    }

    return record;
  } catch (err) {
    await BackupRecord.create({
      backupCode,
      triggerType: reason,
      status: 'Failed',
      fileName,
      primaryPath: '',
      secondaryPath: '',
      sizeBytes: 0,
      encrypted: true,
      counts: {},
      createdBy: user ? user.id : null,
      createdByName: user ? user.name : 'System Scheduler',
      errorMessage: err.message,
    }).catch(() => {});

    const settings = await HotelSettings.findOne();
    if (settings) {
      settings.lastBackupStatus = `Failed: ${err.message}`;
      await settings.save();
    }
    throw err;
  }
}

async function restoreFromEncryptedBuffer(encryptedBuffer, { user = null, takeSafetyBackup = true } = {}) {
  const compressed = decryptBuffer(encryptedBuffer);
  const jsonBuf = zlib.gunzipSync(compressed);
  const bundle = JSON.parse(jsonBuf.toString('utf8'));

  if (!bundle || bundle.format !== 'ROYAL_STAY_HOTEL_BACKUP_V1' || !bundle.collections) {
    throw new Error('Invalid or incompatible ROYAL STAY HOTEL backup archive.');
  }

  if (takeSafetyBackup) {
    await runBackup('pre_restore', user).catch(() => {});
  }

  const models = getAllRegisteredModels();
  const restoredCounts = {};

  for (const [colName, docs] of Object.entries(bundle.collections)) {
    if (colName === 'backups') continue;
    const entry = models[colName];
    if (!entry) continue;
    await entry.proxy.deleteMany({});
    if (Array.isArray(docs) && docs.length > 0) {
      await entry.proxy.insertMany(docs);
    }
    restoredCounts[colName] = Array.isArray(docs) ? docs.length : 0;
  }

  restoreVaultFilesFromBackup(bundle.vaultFiles || {});
  restoreLogosFromBackup(bundle.logos || {});
  restoredCounts.vaultFiles = Object.keys(bundle.vaultFiles || {}).length;

  return {
    backupCode: bundle.backupCode,
    backupCreatedAt: bundle.createdAt,
    restoredCounts,
  };
}

function resolveBackupFilePath(record) {
  if (record.primaryPath && fs.existsSync(record.primaryPath)) return record.primaryPath;
  if (record.secondaryPath && fs.existsSync(record.secondaryPath)) return record.secondaryPath;
  const fallbackPrimary = path.join(PRIMARY_BACKUP_DIR, path.basename(record.fileName || ''));
  if (fs.existsSync(fallbackPrimary)) return fallbackPrimary;
  const fallbackSecondary = path.join(getSecondaryBackupDir(), path.basename(record.fileName || ''));
  if (fs.existsSync(fallbackSecondary)) return fallbackSecondary;
  return '';
}

async function getBackupStatusSummary() {
  const [records, settings] = await Promise.all([
    BackupRecord.find({}).sort({ createdAt: -1 }),
    HotelSettings.findOne(),
  ]);

  const lastSuccess = records.find((r) => r.status === 'Success') || null;
  const intervalHours = Number(settings?.backupIntervalHours) || 24;
  const baseTime = lastSuccess ? new Date(lastSuccess.createdAt).getTime() : Date.now();
  const nextScheduledBackup = settings?.autoBackupEnabled !== false ? new Date(baseTime + intervalHours * 3600000) : null;
  const totalSizeBytes = records.reduce((s, r) => s + (Number(r.sizeBytes) || 0), 0);

  return {
    lastSuccessfulBackup: lastSuccess ? lastSuccess.createdAt : settings?.lastBackupAt || null,
    nextScheduledBackup,
    totalSizeBytes,
    latestBackupSizeBytes: lastSuccess ? lastSuccess.sizeBytes : 0,
    latestStatus: records[0] ? records[0].status : settings?.lastBackupStatus || 'Never Run',
    autoBackupEnabled: settings?.autoBackupEnabled !== false,
    backupIntervalHours: intervalHours,
    primaryLocation: 'private_backups (AES-256-GCM Encrypted)',
    secondaryLocation: process.env.BACKUP_SECONDARY_DIR ? process.env.BACKUP_SECONDARY_DIR : 'private_backups_secondary (AES-256-GCM Encrypted)',
    history: records,
  };
}

let backupIntervalHandle = null;

function startAutomaticBackupScheduler() {
  if (backupIntervalHandle) return;
  const minutes = Math.max(5, Number(process.env.BACKUP_INTERVAL_MINUTES) || 1440);

  // Check shortly after boot if daily backup is due
  const startupCheck = setTimeout(async () => {
    try {
      const settings = await HotelSettings.findOne();
      if (settings && settings.autoBackupEnabled === false) return;
      const intervalMs = (Number(settings?.backupIntervalHours) || 24) * 3600000;
      const last = settings?.lastBackupAt ? new Date(settings.lastBackupAt).getTime() : 0;
      if (Date.now() - last >= intervalMs) {
        await runBackup('daily_auto', null);
        console.log('[Backup] Daily automatic backup completed.');
      }
    } catch (err) {
      console.error('[Backup] Startup daily backup check failed:', err.message);
    }
  }, 15000);
  if (startupCheck.unref) startupCheck.unref();

  backupIntervalHandle = setInterval(async () => {
    try {
      const settings = await HotelSettings.findOne();
      if (!settings || settings.autoBackupEnabled !== false) {
        await runBackup('daily_auto', null);
        console.log('[Backup] Automatic scheduled backup completed.');
      }
    } catch (err) {
      console.error('[Backup] Automatic backup failed:', err.message);
    }
  }, minutes * 60 * 1000);
  if (backupIntervalHandle.unref) backupIntervalHandle.unref();
}

module.exports = {
  runBackup,
  restoreFromEncryptedBuffer,
  resolveBackupFilePath,
  getBackupStatusSummary,
  startAutomaticBackupScheduler,
  PRIMARY_BACKUP_DIR,
  getSecondaryBackupDir,
};
