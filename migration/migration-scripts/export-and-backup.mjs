import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { sha256 } from './lib/uuidMap.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const SERVER_DIR = path.join(ROOT, 'server');
const LOCAL_DB_DIR = path.join(SERVER_DIR, 'data', 'db');
const EXPORT_BASE = path.join(ROOT, 'migration', 'mongodb-export');

const require = createRequire(path.join(SERVER_DIR, 'package.json'));
const dotenv = require('dotenv');
dotenv.config({ path: path.join(SERVER_DIR, '.env'), quiet: true });

const COLLECTION_FILES = [
  { name: 'users', file: 'users.json' },
  { name: 'hotelSettings', file: 'hotelSettings.json' },
  { name: 'rooms', file: 'rooms.json' },
  { name: 'customers', file: 'customers.json' },
  { name: 'customerDocuments', file: 'customerDocuments.json' },
  { name: 'bookings', file: 'bookings.json' },
  { name: 'serviceCharges', file: 'services.json' },
  { name: 'transactions', file: 'transactions.json' },
  { name: 'invoices', file: 'invoices.json' },
  { name: 'cashRegisters', file: 'cashRegisters.json' },
  { name: 'expenses', file: 'expenses.json' },
  { name: 'recurringExpenses', file: 'recurringExpenses.json' },
  { name: 'housekeepingLogs', file: 'housekeeping.json' },
  { name: 'backups', file: 'backups.json' },
  { name: 'activityLogs', file: 'activityLogs.json' },
];

async function tryMongoAtlasExport(stampDir) {
  const uri = process.env.MONGODB_URI;
  if (!uri || !uri.startsWith('mongodb')) {
    return { attempted: false, reason: 'MONGODB_URI not configured' };
  }
  const mongoose = require('mongoose');
  const atlasDir = path.join(stampDir, 'atlas');
  fs.mkdirSync(atlasDir, { recursive: true });
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    const collections = await mongoose.connection.db.listCollections().toArray();
    const counts = {};
    for (const c of collections) {
      const docs = await mongoose.connection.db.collection(c.name).find({}).toArray();
      const cleaned = c.name === 'users'
        ? docs.map(({ password, passwordHash, ...rest }) => rest)
        : docs;
      const outPath = path.join(atlasDir, `${c.name}.json`);
      fs.writeFileSync(outPath, JSON.stringify(cleaned, null, 2), 'utf8');
      counts[c.name] = docs.length;
    }
    await mongoose.disconnect();
    return { attempted: true, success: true, counts };
  } catch (err) {
    try { await mongoose.disconnect(); } catch {}
    return { attempted: true, success: false, reason: err.message };
  }
}

function exportLocalStore(stampDir) {
  const localDir = path.join(stampDir, 'local-store');
  fs.mkdirSync(localDir, { recursive: true });
  const counts = {};
  const checksums = {};
  for (const item of COLLECTION_FILES) {
    const src = path.join(LOCAL_DB_DIR, item.file);
    let docs = [];
    if (fs.existsSync(src)) {
      docs = JSON.parse(fs.readFileSync(src, 'utf8'));
    }
    const sanitized = item.name === 'users'
      ? docs.map(({ password, passwordHash, ...rest }) => rest)
      : docs;
    const serialized = JSON.stringify(sanitized, null, 2);
    fs.writeFileSync(path.join(localDir, item.file), serialized, 'utf8');
    counts[item.name] = sanitized.length;
    checksums[item.file] = sha256(serialized);
  }
  return { counts, checksums };
}

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const stampDir = path.join(EXPORT_BASE, `backup-${stamp}`);
  fs.mkdirSync(stampDir, { recursive: true });

  const localResult = exportLocalStore(stampDir);
  const atlasResult = await tryMongoAtlasExport(stampDir);

  const manifest = {
    createdAt: new Date().toISOString(),
    snapshotDir: path.relative(ROOT, stampDir),
    localStore: localResult,
    mongoAtlas: atlasResult,
  };
  fs.writeFileSync(path.join(stampDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  fs.writeFileSync(path.join(EXPORT_BASE, 'LATEST_SNAPSHOT.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(JSON.stringify(manifest, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
