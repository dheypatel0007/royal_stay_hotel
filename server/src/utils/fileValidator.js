const path = require('path');

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.pdf']);
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'application/pdf']);

/**
 * Inspects actual file buffer magic bytes to verify genuine JPG/JPEG, PNG, or PDF content.
 */
function detectFileFormatFromBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'PNG';
  }

  // JPEG / JPG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'JPEG';
  }

  // PDF: %PDF- (allow optional leading whitespace/BOM before %PDF-)
  const head = buffer.subarray(0, Math.min(buffer.length, 32)).toString('latin1');
  if (head.includes('%PDF-')) {
    return 'PDF';
  }

  return null;
}

/**
 * Validates uploaded identity document file size, extension, MIME type, and actual binary signature.
 */
function validateUploadedIdentityFile(file) {
  if (!file || !file.buffer) {
    return { valid: false, message: 'No document file received.' };
  }

  const size = Number(file.size || file.buffer.length || 0);
  if (size <= 0) {
    return { valid: false, message: 'Uploaded document file is empty.' };
  }
  if (size > MAX_DOCUMENT_BYTES) {
    return { valid: false, message: 'Document exceeds maximum allowed size of 10 MB.' };
  }

  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();

  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      message: 'Unsupported file extension. Allowed formats: JPG, JPEG, PNG, PDF.',
    };
  }
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    return {
      valid: false,
      message: 'Unsupported file type. Allowed formats: JPG, JPEG, PNG, PDF.',
    };
  }

  const detected = detectFileFormatFromBuffer(file.buffer);
  if (!detected) {
    return {
      valid: false,
      message: 'Invalid file content. Only genuine JPG, JPEG, PNG, or PDF documents are permitted.',
    };
  }

  // Ensure MIME/extension aligns with actual file signature (prevent PDF disguised as image or vice versa)
  const isPdfMime = mime === 'application/pdf';
  if (detected === 'PDF' && !isPdfMime) {
    return { valid: false, message: 'File content is PDF but MIME type does not match.' };
  }
  if ((detected === 'PNG' || detected === 'JPEG') && isPdfMime) {
    return { valid: false, message: 'File content is an image but MIME type says PDF.' };
  }
  if (detected === 'PNG' && mime !== 'image/png') {
    return { valid: false, message: 'File content is PNG but MIME type does not match.' };
  }
  if (detected === 'JPEG' && !['image/jpeg', 'image/jpg'].includes(mime)) {
    return { valid: false, message: 'File content is JPEG but MIME type does not match.' };
  }

  const formatLabel = detected === 'JPEG' && ext === '.jpg' ? 'JPG' : detected;
  return {
    valid: true,
    fileFormat: formatLabel,
    normalizedMime: detected === 'PDF' ? 'application/pdf' : detected === 'PNG' ? 'image/png' : 'image/jpeg',
    sizeBytes: size,
  };
}

module.exports = {
  MAX_DOCUMENT_BYTES,
  detectFileFormatFromBuffer,
  validateUploadedIdentityFile,
};
