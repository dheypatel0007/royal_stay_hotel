const VALID_ID_TYPES = [
  'Aadhaar Card',
  'Masked Aadhaar',
  'Non-Masked Aadhaar',
  'PAN Card',
  'Passport',
  'Driving Licence',
  'Voter ID',
  'Other Government ID',
  'Other',
];

const AADHAAR_ID_TYPES = new Set(['Aadhaar Card', 'Masked Aadhaar', 'Non-Masked Aadhaar']);

function isAadhaarType(type) {
  return AADHAAR_ID_TYPES.has(String(type || '').trim());
}

/**
 * Resolves Aadhaar upload eligibility and masked/non-masked status without bypassing UIDAI rules.
 * - Masked Aadhaar is always permitted.
 * - Non-Masked Aadhaar is permitted only when Admin has enabled aadhaarLegalAuthorization.
 */
function validateAadhaarDocumentPolicy({
  documentType,
  aadhaarMaskStatus = '',
  aadhaarLegalAuthorization = false,
}) {
  const type = String(documentType || '').trim();
  if (!isAadhaarType(type)) {
    return { valid: true, aadhaarMaskStatus: 'Not Applicable', normalizedDocType: type };
  }

  let resolvedMask = String(aadhaarMaskStatus || '').trim();
  if (type === 'Masked Aadhaar') resolvedMask = 'Masked';
  else if (type === 'Non-Masked Aadhaar') resolvedMask = 'Non-Masked';
  else if (!['Masked', 'Non-Masked'].includes(resolvedMask)) {
    resolvedMask = 'Masked';
  }

  if (resolvedMask === 'Non-Masked' && !aadhaarLegalAuthorization) {
    return {
      valid: false,
      message:
        'Non-Masked Aadhaar uploads require Admin Legal Authorization in Settings. Select Masked Aadhaar or upload another government ID.',
    };
  }

  return {
    valid: true,
    aadhaarMaskStatus: resolvedMask,
    normalizedDocType: type,
  };
}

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
    if (!['ADMIN', 'SUPER_ADMIN'].includes(userRole)) {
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

  if (isAadhaarType(type)) {
    const compact = raw.replace(/[\s-]+/g, '').toUpperCase();
    const isMaskedAadhaar = /^[X*]{8}\d{4}$/.test(compact);
    const isFull12 = /^\d{12}$/.test(compact) && !/^(\d)\1{11}$/.test(compact);

    if (!isMaskedAadhaar && !isFull12) {
      return {
        valid: false,
        message: 'Aadhaar must be a valid Masked Aadhaar (XXXX-XXXX-1234) or 12 numeric digits.',
      };
    }

    if (type === 'Non-Masked Aadhaar' && !aadhaarLegalAuthorization) {
      return {
        valid: false,
        message: 'Non-Masked Aadhaar requires Admin Legal Authorization in Settings. Use Masked Aadhaar instead.',
      };
    }

    // UIDAI compliance: for Masked Aadhaar or when legal authorization is off, store Masked Aadhaar only
    if (type === 'Masked Aadhaar' || !aadhaarLegalAuthorization) {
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
  isAadhaarType,
  validateAadhaarDocumentPolicy,
  validateAndNormalizeIdProof,
};
