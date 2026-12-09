const VALID_ID_TYPES = [
  'Aadhaar Card',
  'PAN Card',
  'Passport',
  'Driving Licence',
  'Voter ID',
  'Other Government ID',
  'Other',
];

function validateAndNormalizeIdProof({
  idProofType,
  idProofNumber,
  adminException = false,
  exceptionReason = '',
  userRole = 'RECEPTIONIST',
  aadhaarLegalAuthorization = false,
}) {
  const type = String(idProofType || '').trim();
  const raw = String(idProofNumber || '').trim();

  if (!VALID_ID_TYPES.includes(type)) {
    return { valid: false, message: 'Please select a valid ID Proof Type.' };
  }
  if (!raw) {
    return { valid: false, message: 'ID Proof Number is mandatory and cannot be empty.' };
  }

  if (adminException) {
    if (userRole !== 'ADMIN') {
      return { valid: false, message: 'Only ADMIN can approve an ID proof format exception.' };
    }
    if (!String(exceptionReason || '').trim()) {
      return { valid: false, message: 'Please provide an exception reason for audit logging.' };
    }
    return {
      valid: true,
      normalizedNumber: raw.replace(/\s+/g, ' ').toUpperCase(),
      usedException: true,
      exceptionReason: String(exceptionReason).trim(),
    };
  }

  if (type === 'Aadhaar Card') {
    const compact = raw.replace(/[\s-]+/g, '').toUpperCase();
    const isMaskedAadhaar = /^[X*]{8}\d{4}$/.test(compact);
    const isFull12 = /^\d{12}$/.test(compact) && !/^(\d)\1{11}$/.test(compact);

    if (!isMaskedAadhaar && !isFull12) {
      return {
        valid: false,
        message: 'Aadhaar must be a valid Masked Aadhaar (XXXX-XXXX-1234) or 12 numeric digits.',
      };
    }

    // UIDAI compliance: without explicit legal authorization, never store full 12-digit Aadhaar — store Masked Aadhaar only
    if (!aadhaarLegalAuthorization) {
      const last4 = compact.slice(-4);
      return {
        valid: true,
        normalizedNumber: `XXXX-XXXX-${last4}`,
        usedException: false,
        maskedForCompliance: isFull12,
      };
    }

    return { valid: true, normalizedNumber: compact, usedException: false };
  }

  if (type === 'PAN Card') {
    const normalized = raw.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalized)) {
      return {
        valid: false,
        message: 'PAN Card must follow the standard 10-character format (e.g., ABCDE1234F).',
      };
    }
    return { valid: true, normalizedNumber: normalized, usedException: false };
  }

  if (type === 'Passport') {
    const normalized = raw.replace(/\s+/g, '').toUpperCase();
    const hasLetter = /[A-Z]/.test(normalized);
    const hasDigit = /[0-9]/.test(normalized);
    if (!/^[A-Z0-9]{6,12}$/.test(normalized) || !hasLetter || !hasDigit) {
      return {
        valid: false,
        message: 'Passport number must be 6–12 alphanumeric characters containing both letters and digits (e.g., P1234567).',
      };
    }
    return { valid: true, normalizedNumber: normalized, usedException: false };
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
    return { valid: true, normalizedNumber: normalized, usedException: false };
  }

  if (type === 'Voter ID') {
    const normalized = raw.replace(/[\s-]+/g, '').toUpperCase();
    if (!/^[A-Z]{2,4}[0-9]{6,9}$/.test(normalized)) {
      return {
        valid: false,
        message: 'Voter ID (EPIC) must start with 2–4 letters followed by 6–9 digits (e.g., ABC1234567).',
      };
    }
    return { valid: true, normalizedNumber: normalized, usedException: false };
  }

  // Other Government ID / Other
  const normalized = raw.replace(/\s+/g, ' ').toUpperCase();
  if (normalized.length < 4 || normalized.length > 30 || !/^[A-Z0-9\-\/ ]{4,30}$/.test(normalized)) {
    return {
      valid: false,
      message: 'Other Government ID must be 4–30 alphanumeric characters (hyphens or slashes allowed).',
    };
  }
  return { valid: true, normalizedNumber: normalized, usedException: false };
}

module.exports = {
  VALID_ID_TYPES,
  validateAndNormalizeIdProof,
};
