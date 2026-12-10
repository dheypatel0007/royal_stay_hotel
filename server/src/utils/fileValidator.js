const path = require('path');

const MAX_DOCUMENT_BYTES = Math.max(
  1024 * 1024,
  Number(process.env.MAX_DOCUMENT_BYTES) || 10 * 1024 * 1024
); // Configurable (default 10 MB)

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.pdf']);
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.ps1', '.vbs', '.js', '.mjs', '.cjs',
  '.msi', '.dll', '.com', '.scr', '.pif', '.jar', '.php', '.py', '.rb',
  '.pl', '.html', '.htm', '.svg',
]);
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);
const GENERIC_MOBILE_MIMES = new Set(['', 'application/octet-stream']);

/**
 * Inspects actual file buffer magic bytes to verify genuine PDF, JPG/JPEG, PNG, WEBP, or HEIC content
 * and reject disguised executables/scripts.
 */
function detectFileFormatFromBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return null;
  }

  // Block Windows PE executables (MZ), ELF binaries, shebang scripts, SVG/HTML/script payloads
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) return 'EXECUTABLE_BLOCKED';
  if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    return 'EXECUTABLE_BLOCKED';
  }
  const probeText = buffer.subarray(0, Math.min(buffer.length, 256)).toString('latin1').trimStart().toLowerCase();
  if (probeText.startsWith('#!') || probeText.startsWith('<svg') || probeText.startsWith('<!doctype html') || probeText.startsWith('<html') || probeText.includes('<script')) {
    return 'EXECUTABLE_BLOCKED';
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

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'WEBP';
  }

  // HEIC / HEIF: ISO BMFF ....ftyp(heic|heix|hevc|hevx|mif1|msf1|heis|heif)
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heis', 'heif'].includes(brand)) {
      return 'HEIC';
    }
  }

  // PDF: %PDF- (allow optional leading whitespace/BOM before %PDF-)
  const head = buffer.subarray(0, Math.min(buffer.length, 32)).toString('latin1');
  if (head.includes('%PDF-')) {
    return 'PDF';
  }

  return null;
}

function getNormalizedMime(detected) {
  if (detected === 'PDF') return 'application/pdf';
  if (detected === 'PNG') return 'image/png';
  if (detected === 'WEBP') return 'image/webp';
  if (detected === 'HEIC') return 'image/heic';
  return 'image/jpeg';
}

/**
 * Validates uploaded identity document file size, extension, MIME type, and actual binary signature.
 */
function validateUploadedIdentityFile(file) {
  if (!file || !file.buffer) {
    return { valid: false, message: 'Please select a document file to upload.' };
  }

  const size = Number(file.size || file.buffer.length || 0);
  if (size <= 0) {
    return { valid: false, message: 'Uploaded document file is empty.' };
  }
  const maxMb = Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024));
  if (size > MAX_DOCUMENT_BYTES) {
    return { valid: false, message: `Document size exceeds the ${maxMb} MB limit.` };
  }

  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();

  if (ext && BLOCKED_EXTENSIONS.has(ext)) {
    return { valid: false, message: 'Executable or script files are strictly prohibited.' };
  }
  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      message: 'Unsupported file format. Please upload PDF, JPG, JPEG, PNG, WEBP, or HEIC.',
    };
  }
  if (!ALLOWED_MIME_TYPES.has(mime) && !GENERIC_MOBILE_MIMES.has(mime)) {
    return {
      valid: false,
      message: 'Unsupported file type. Please upload PDF, JPG, JPEG, PNG, WEBP, or HEIC.',
    };
  }

  const detected = detectFileFormatFromBuffer(file.buffer);
  if (detected === 'EXECUTABLE_BLOCKED') {
    return {
      valid: false,
      message: 'Potentially unsafe executable or script content detected and blocked.',
    };
  }
  if (!detected) {
    return {
      valid: false,
      message: 'Invalid or corrupted file. Please upload a valid PDF or image (JPG, PNG, WEBP, HEIC).',
    };
  }

  // Ensure explicit MIME and extension align with genuine magic bytes (prevents spoofed uploads)
  const isPdfMime = mime === 'application/pdf';
  if (detected === 'PDF' && ((mime && !GENERIC_MOBILE_MIMES.has(mime) && !isPdfMime) || (ext && ext !== '.pdf'))) {
    return { valid: false, message: 'File content is PDF but extension or file type does not match.' };
  }
  if (detected !== 'PDF' && (isPdfMime || ext === '.pdf')) {
    return { valid: false, message: 'File does not contain valid PDF content.' };
  }
  if (detected === 'PNG' && ((mime && !GENERIC_MOBILE_MIMES.has(mime) && mime !== 'image/png') || (ext && ext !== '.png'))) {
    return { valid: false, message: 'File content is PNG but extension or file type does not match.' };
  }
  if (
    detected === 'JPEG' &&
    ((mime && !GENERIC_MOBILE_MIMES.has(mime) && !['image/jpeg', 'image/jpg'].includes(mime)) ||
      (ext && !['.jpg', '.jpeg'].includes(ext)))
  ) {
    return { valid: false, message: 'File content is JPEG but extension or file type does not match.' };
  }
  if (detected === 'WEBP' && ((mime && !GENERIC_MOBILE_MIMES.has(mime) && mime !== 'image/webp') || (ext && ext !== '.webp'))) {
    return { valid: false, message: 'File content is WEBP but extension or file type does not match.' };
  }
  if (
    detected === 'HEIC' &&
    ((mime && !GENERIC_MOBILE_MIMES.has(mime) && !['image/heic', 'image/heif'].includes(mime)) ||
      (ext && !['.heic', '.heif'].includes(ext)))
  ) {
    return { valid: false, message: 'File content is HEIC but extension or file type does not match.' };
  }

  const formatLabel = detected === 'JPEG' && ext === '.jpg' ? 'JPG' : detected;
  return {
    valid: true,
    fileFormat: formatLabel,
    normalizedMime: getNormalizedMime(detected),
    sizeBytes: size,
  };
}

module.exports = {
  MAX_DOCUMENT_BYTES,
  ALLOWED_EXTENSIONS,
  ALLOWED_MIME_TYPES,
  detectFileFormatFromBuffer,
  validateUploadedIdentityFile,
};
