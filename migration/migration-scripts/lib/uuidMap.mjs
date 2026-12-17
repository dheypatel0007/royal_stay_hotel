import crypto from 'node:crypto';

const NAMESPACE = 'a7c4e910-8b2d-4c5a-9e1f-0192837465ab';

/**
 * Deterministic UUID v5 from (collectionName, mongoId) so re-running migration scripts
 * always produces the exact same PostgreSQL UUID and preserves relationships idempotently.
 */
export function deterministicUuid(collectionName, mongoId) {
  if (!mongoId) return null;
  const nsHex = NAMESPACE.replace(/-/g, '');
  const nsBytes = Buffer.from(nsHex, 'hex');
  const nameBytes = Buffer.from(`${collectionName}:${String(mongoId)}`, 'utf8');
  const hash = crypto.createHash('sha1').update(nsBytes).update(nameBytes).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50; // version 5
  hash[8] = (hash[8] & 0x3f) | 0x80; // variant RFC 4122
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}
