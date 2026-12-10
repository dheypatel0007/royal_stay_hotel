const PASSWORD_FIELDS = new Set(['password', 'currentPassword', 'newPassword', 'confirmPassword', 'temporaryPassword']);
const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const UNSAFE_HTTP_METHODS = new Set(['TRACE', 'TRACK', 'CONNECT']);

function hasForbiddenMongoKey(val, depth = 0) {
  if (depth > 12 || val === null || val === undefined) return false;
  if (Array.isArray(val)) {
    return val.some((item) => hasForbiddenMongoKey(item, depth + 1));
  }
  if (typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
    for (const key of Object.keys(val)) {
      if (
        key.startsWith('$') ||
        key.includes('.') ||
        key === '__proto__' ||
        key === 'constructor' ||
        key === 'prototype'
      ) {
        return true;
      }
      if (hasForbiddenMongoKey(val[key], depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

function sanitizeString(str) {
  return str
    .replace(/\0/g, '')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<\/?script[^>]*>/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/\bon\w+\s*=\s*(['"])?[^'">\s]*\1?/gi, '');
}

function sanitizeObjectInPlace(obj, parentKey = '', depth = 0) {
  if (depth > 12 || obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    return PASSWORD_FIELDS.has(parentKey) ? obj.replace(/\0/g, '') : sanitizeString(obj);
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeObjectInPlace(item, parentKey, depth + 1));
  }
  if (typeof obj === 'object' && !(obj instanceof Date) && !Buffer.isBuffer(obj)) {
    for (const key of Object.keys(obj)) {
      obj[key] = sanitizeObjectInPlace(obj[key], key, depth + 1);
    }
  }
  return obj;
}

function rejectUnsafeMethods(req, res, next) {
  if (UNSAFE_HTTP_METHODS.has(String(req.method || '').toUpperCase())) {
    return res.status(405).json({ message: 'HTTP method not allowed.' });
  }
  next();
}

function requestSanitizer(req, res, next) {
  if (hasForbiddenMongoKey(req.body) || hasForbiddenMongoKey(req.query) || hasForbiddenMongoKey(req.params)) {
    return res.status(400).json({ message: 'Invalid request payload: prohibited query operators detected.' });
  }
  if (req.body && typeof req.body === 'object') sanitizeObjectInPlace(req.body);
  if (req.query && typeof req.query === 'object') sanitizeObjectInPlace(req.query);
  if (req.params && typeof req.params === 'object') sanitizeObjectInPlace(req.params);
  next();
}

function isValidObjectId(val) {
  return OBJECT_ID_REGEX.test(String(val || '').trim());
}

function validateIdParams(...paramNames) {
  const names = paramNames.length > 0 ? paramNames : ['id'];
  return (req, res, next) => {
    for (const name of names) {
      if (req.params[name] !== undefined && !isValidObjectId(req.params[name])) {
        return res.status(400).json({ message: `Invalid ${name} format.` });
      }
    }
    next();
  };
}

module.exports = {
  hasForbiddenMongoKey,
  sanitizeString,
  rejectUnsafeMethods,
  requestSanitizer,
  isValidObjectId,
  validateIdParams,
};
