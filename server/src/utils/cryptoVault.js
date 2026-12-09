const crypto = require('crypto');

const ALGO = 'aes-256-gcm';

function getMasterKey() {
  const secret = process.env.ENCRYPTION_KEY || process.env.JWT_SECRET || 'royal-stay-hotel-default-dev-vault-key';
  return crypto.createHash('sha256').update(String(secret)).digest();
}

function getSigningSecret() {
  return process.env.JWT_SECRET || process.env.ENCRYPTION_KEY || 'royal-stay-hotel-signing-secret';
}

/**
 * Encrypts a Buffer using AES-256-GCM: [12-byte IV][16-byte AuthTag][Ciphertext]
 */
function encryptBuffer(plainBuffer) {
  const buf = Buffer.isBuffer(plainBuffer) ? plainBuffer : Buffer.from(String(plainBuffer), 'utf8');
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(buf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

function decryptBuffer(encryptedBuffer) {
  const buf = Buffer.isBuffer(encryptedBuffer) ? encryptedBuffer : Buffer.from(encryptedBuffer);
  if (buf.length < 28) {
    throw new Error('Corrupted encrypted payload.');
  }
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ciphertext = buf.subarray(28);
  const key = getMasterKey();
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function signTemporaryToken(payload, ttlSeconds = 120) {
  const body = {
    ...payload,
    exp: Date.now() + ttlSeconds * 1000,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const b64 = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(b64).digest('base64url');
  return `${b64}.${sig}`;
}

function verifyTemporaryToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(b64).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

module.exports = {
  encryptBuffer,
  decryptBuffer,
  sha256Hex,
  signTemporaryToken,
  verifyTemporaryToken,
};
