export const ID_PROOF_OPTIONS = [
  'Aadhaar Card',
  'Masked Aadhaar',
  'Non-Masked Aadhaar',
  'PAN Card',
  'Passport',
  'Driving Licence',
  'Voter ID',
  'Other Government ID',
];

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOC_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.pdf'];
const ALLOWED_DOC_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
];

export const DOCUMENT_ACCEPT_ATTR =
  '.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif';

export function isAadhaarOption(type) {
  return ['Aadhaar Card', 'Masked Aadhaar', 'Non-Masked Aadhaar'].includes(String(type || '').trim());
}

export function validateDocumentFileClient(file) {
  if (!file) return { valid: true, message: '' };
  const name = String(file.name || '').toLowerCase();
  const mime = String(file.type || '').toLowerCase();
  const hasAllowedExt = !name.includes('.') || ALLOWED_DOC_EXTS.some((ext) => name.endsWith(ext));
  const hasAllowedMime = !mime || mime === 'application/octet-stream' || ALLOWED_DOC_MIMES.includes(mime);

  if (!hasAllowedExt || !hasAllowedMime) {
    return {
      valid: false,
      message: 'Unsupported format. Please upload PDF, JPG, JPEG, PNG, WEBP, or HEIC.',
    };
  }
  if (file.size <= 0) {
    return { valid: false, message: 'Selected file is empty.' };
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    return { valid: false, message: 'File size exceeds the 10 MB limit.' };
  }
  return { valid: true, message: '' };
}

export function validateIdProofClient({
  idProofType,
  idProofNumber,
  adminException = false,
  exceptionReason = '',
  isAdmin = false,
  aadhaarLegalAuthorization = false,
}) {
  const type = String(idProofType || '').trim();
  const raw = String(idProofNumber || '').trim();

  if (!type) return { valid: false, message: 'Please select an ID Proof Type.' };
  if (!raw) return { valid: false, message: 'ID Proof Number is mandatory.' };

  if (adminException) {
    if (!isAdmin) return { valid: false, message: 'Only Admin can approve an ID proof exception.' };
    if (!String(exceptionReason || '').trim()) {
      return { valid: false, message: 'Please enter a reason for the Admin exception.' };
    }
    return { valid: true, normalized: raw.replace(/\s+/g, ' ').toUpperCase(), message: '' };
  }

  if (isAadhaarOption(type)) {
    const compact = raw.replace(/[\s-]+/g, '').toUpperCase();
    const isMasked = /^[X*]{8}\d{4}$/.test(compact);
    const isFull12 = /^\d{12}$/.test(compact) && !/^(\d)\1{11}$/.test(compact);
    if (!isMasked && !isFull12) {
      return {
        valid: false,
        message: 'Aadhaar must be Masked Aadhaar (XXXX-XXXX-1234) or 12 numeric digits.',
      };
    }
    if (type === 'Non-Masked Aadhaar' && !aadhaarLegalAuthorization) {
      return {
        valid: false,
        message: 'Non-Masked Aadhaar requires Admin Legal Authorization in Settings. Select Masked Aadhaar instead.',
      };
    }
    if (type === 'Masked Aadhaar' || !aadhaarLegalAuthorization) {
      return { valid: true, normalized: `XXXX-XXXX-${compact.slice(-4)}`, message: '' };
    }
    return { valid: true, normalized: compact, message: '' };
  }

  if (type === 'PAN Card') {
    const normalized = raw.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalized)) {
      return {
        valid: false,
        message: 'PAN Card must follow the 10-character format (e.g., ABCDE1234F).',
      };
    }
    return { valid: true, normalized, message: '' };
  }

  if (type === 'Passport') {
    const normalized = raw.replace(/\s+/g, '').toUpperCase();
    const hasLetter = /[A-Z]/.test(normalized);
    const hasDigit = /[0-9]/.test(normalized);
    if (!/^[A-Z0-9]{6,12}$/.test(normalized) || !hasLetter || !hasDigit) {
      return {
        valid: false,
        message: 'Passport number must be 6–12 alphanumeric characters with letters and digits (e.g., P1234567).',
      };
    }
    return { valid: true, normalized, message: '' };
  }

  if (type === 'Driving Licence') {
    const normalized = raw.replace(/\s+/g, ' ').toUpperCase();
    const compact = normalized.replace(/[\s\-/]+/g, '');
    const letterCount = (compact.match(/[A-Z]/g) || []).length;
    const digitCount = (compact.match(/[0-9]/g) || []).length;
    if (
      compact.length < 8 ||
      compact.length > 20 ||
      !/^[A-Z0-9][A-Z0-9\-\/ ]{7,22}$/.test(normalized) ||
      letterCount < 2 ||
      digitCount < 4
    ) {
      return {
        valid: false,
        message: 'Driving Licence must be 8–20 characters with regional letters and digits (e.g., GJ01 20190045123).',
      };
    }
    return { valid: true, normalized, message: '' };
  }

  if (type === 'Voter ID') {
    const normalized = raw.replace(/[\s-]+/g, '').toUpperCase();
    if (!/^[A-Z]{2,4}[0-9]{6,9}$/.test(normalized)) {
      return {
        valid: false,
        message: 'Voter ID (EPIC) must start with 2–4 letters followed by 6–9 digits (e.g., ABC1234567).',
      };
    }
    return { valid: true, normalized, message: '' };
  }

  // Other Government ID / Other
  const normalized = raw.replace(/\s+/g, ' ').toUpperCase();
  if (normalized.length < 4 || normalized.length > 30 || !/^[A-Z0-9\-\/ ]{4,30}$/.test(normalized)) {
    return {
      valid: false,
      message: 'Other Government ID must be 4–30 alphanumeric characters (hyphens or slashes allowed).',
    };
  }
  return { valid: true, normalized, message: '' };
}

export function getIdPlaceholder(type) {
  if (isAadhaarOption(type)) return 'Masked XXXX-XXXX-1234 (or 12 digits)';
  if (type === 'PAN Card') return '10-char PAN (e.g. ABCDE1234F)';
  if (type === 'Passport') return 'Passport No. (e.g. P1234567)';
  if (type === 'Driving Licence') return 'DL No. (e.g. GJ01 20190045123)';
  if (type === 'Voter ID') return 'EPIC No. (e.g. ABC1234567)';
  return 'Enter Government ID Number';
}
