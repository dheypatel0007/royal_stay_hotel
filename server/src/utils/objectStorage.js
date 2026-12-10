const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { encryptBuffer, decryptBuffer, sha256Hex } = require('./cryptoVault');

const PRIVATE_VAULT_DIR = process.env.PRIVATE_VAULT_DIR || path.join(__dirname, '../../private_vault');

function ensureVaultDir() {
  if (!fs.existsSync(PRIVATE_VAULT_DIR)) {
    fs.mkdirSync(PRIVATE_VAULT_DIR, { recursive: true });
  }
}

function isS3Configured() {
  return Boolean(
    process.env.OBJECT_STORAGE_ENDPOINT &&
      process.env.OBJECT_STORAGE_BUCKET &&
      process.env.OBJECT_STORAGE_ACCESS_KEY &&
      process.env.OBJECT_STORAGE_SECRET_KEY
  );
}

function hmac(key, str, encoding) {
  return crypto.createHmac('sha256', key).update(str, 'utf8').digest(encoding);
}

function signS3Request({ method, objectKey, payloadHash, contentType = 'application/octet-stream' }) {
  const endpoint = new URL(process.env.OBJECT_STORAGE_ENDPOINT);
  const bucket = process.env.OBJECT_STORAGE_BUCKET;
  const region = process.env.OBJECT_STORAGE_REGION || 'ap-south-1';
  const accessKey = process.env.OBJECT_STORAGE_ACCESS_KEY;
  const secretKey = process.env.OBJECT_STORAGE_SECRET_KEY;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const canonicalUri = `/${bucket}/${objectKey.replace(/^\/+/, '')}`;
  const host = endpoint.host;

  const headers = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (method === 'PUT') headers['content-type'] = contentType;

  const sortedHeaderKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n');

  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = hmac(kSigning, stringToSign, 'hex');

  headers.authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: `${endpoint.origin}${canonicalUri}`,
    headers,
  };
}

/**
 * Encrypts buffer with AES-256-GCM and stores it in S3-compatible private cloud storage (if configured)
 * or private encrypted vault directory (never publicly accessible).
 */
async function putEncryptedObject(objectKey, plainBuffer) {
  const safeKey = objectKey.replace(/[^a-zA-Z0-9._\-\/]/g, '_');
  const encrypted = encryptBuffer(plainBuffer);
  const checksum = sha256Hex(plainBuffer);

  if (isS3Configured()) {
    const payloadHash = sha256Hex(encrypted);
    const { url, headers } = signS3Request({ method: 'PUT', objectKey: safeKey, payloadHash });
    const res = await fetch(url, { method: 'PUT', headers, body: encrypted });
    if (!res.ok) {
      throw new Error(`Private object storage upload failed (${res.status})`);
    }
    return {
      storageProvider: 's3_compatible',
      storageReference: safeKey,
      checksum,
      encryptedSize: encrypted.length,
    };
  }

  ensureVaultDir();
  const fullPath = path.join(PRIVATE_VAULT_DIR, path.basename(safeKey));
  fs.writeFileSync(fullPath, encrypted);
  return {
    storageProvider: 'private_encrypted_vault',
    storageReference: path.basename(safeKey),
    checksum,
    encryptedSize: encrypted.length,
  };
}

async function getDecryptedObject(storageProvider, storageReference) {
  if (storageProvider === 's3_compatible' && isS3Configured()) {
    const emptyHash = sha256Hex(Buffer.alloc(0));
    const { url, headers } = signS3Request({ method: 'GET', objectKey: storageReference, payloadHash: emptyHash });
    const res = await fetch(url, { method: 'GET', headers });
    if (!res.ok) throw new Error('Encrypted document not found in cloud object storage.');
    const arr = Buffer.from(await res.arrayBuffer());
    return decryptBuffer(arr);
  }

  ensureVaultDir();
  const fullPath = path.join(PRIVATE_VAULT_DIR, path.basename(storageReference));
  if (!fs.existsSync(fullPath)) {
    throw new Error('Encrypted document file missing from private vault.');
  }
  const encrypted = fs.readFileSync(fullPath);
  return decryptBuffer(encrypted);
}

async function deleteEncryptedObject(storageProvider, storageReference) {
  if (!storageReference) return;
  if (storageProvider === 's3_compatible' && isS3Configured()) {
    const emptyHash = sha256Hex(Buffer.alloc(0));
    const { url, headers } = signS3Request({ method: 'DELETE', objectKey: storageReference, payloadHash: emptyHash });
    await fetch(url, { method: 'DELETE', headers }).catch(() => {});
    return;
  }
  const fullPath = path.join(PRIVATE_VAULT_DIR, path.basename(storageReference));
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
}

function listVaultFilesForBackup() {
  ensureVaultDir();
  const files = {};
  for (const name of fs.readdirSync(PRIVATE_VAULT_DIR)) {
    const full = path.join(PRIVATE_VAULT_DIR, name);
    if (fs.statSync(full).isFile()) {
      files[name] = fs.readFileSync(full).toString('base64');
    }
  }
  return files;
}

function restoreVaultFilesFromBackup(filesMap = {}) {
  ensureVaultDir();
  for (const [name, b64] of Object.entries(filesMap || {})) {
    const safe = path.basename(name);
    fs.writeFileSync(path.join(PRIVATE_VAULT_DIR, safe), Buffer.from(b64, 'base64'));
  }
}

module.exports = {
  PRIVATE_VAULT_DIR,
  isS3Configured,
  putEncryptedObject,
  getDecryptedObject,
  deleteEncryptedObject,
  listVaultFilesForBackup,
  restoreVaultFilesFromBackup,
};
