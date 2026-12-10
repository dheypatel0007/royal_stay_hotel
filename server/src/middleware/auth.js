const jwt = require('jsonwebtoken');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');

const DEV_FALLBACK_JWT_SECRET = 'royal-stay-hotel-dev-jwt-secret-key-2026';

function resolveJwtSecret() {
  const configured = (process.env.JWT_SECRET || '').trim();
  if (process.env.NODE_ENV === 'production') {
    if (!configured || configured.length < 32) {
      throw new Error('[Security] A strong JWT_SECRET (>= 32 chars) is required in production.');
    }
    return configured;
  }
  return configured || DEV_FALLBACK_JWT_SECRET;
}

const JWT_SECRET = resolveJwtSecret();
const AUTH_COOKIE_NAME = 'rsh_session';

// In-memory revoked token registry (jti -> expMs) for immediate logout invalidation
const revokedTokens = new Map();

function revokeToken(jti, expMs = Date.now() + 24 * 60 * 60 * 1000) {
  if (!jti) return;
  revokedTokens.set(String(jti), Number(expMs) || Date.now() + 86400000);
  if (revokedTokens.size > 5000) {
    const now = Date.now();
    for (const [k, exp] of revokedTokens.entries()) {
      if (exp <= now) revokedTokens.delete(k);
    }
  }
}

function isTokenRevoked(jti) {
  if (!jti) return false;
  const exp = revokedTokens.get(String(jti));
  if (!exp) return false;
  if (exp <= Date.now()) {
    revokedTokens.delete(String(jti));
    return false;
  }
  return true;
}

function parseCookies(cookieHeader = '') {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function extractTokenFromRequest(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie || '');
  if (cookies[AUTH_COOKIE_NAME]) {
    return String(cookies[AUTH_COOKIE_NAME]).trim();
  }
  if (req.method === 'GET' && req.query && req.query.token) {
    return String(req.query.token).trim();
  }
  return '';
}

async function authenticate(req, res, next) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) {
      return res.status(401).json({ message: 'Authentication required. Please log in.' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.jti && isTokenRevoked(decoded.jti)) {
      return res.status(401).json({ message: 'Session has been logged out. Please sign in again.' });
    }

    const user = await User.findById(decoded.id);
    if (!user || !user.isActive || user.emailVerified === false) {
      return res.status(401).json({ message: 'Session invalid or account deactivated.' });
    }

    if (Number(decoded.tv || 0) !== Number(user.tokenVersion || 0)) {
      return res.status(401).json({ message: 'Session expired. Please sign in again.' });
    }

    req.auth = {
      jti: decoded.jti || '',
      exp: decoded.exp || 0,
    };
    req.user = {
      id: String(user._id),
      name: user.name,
      username: user.username,
      role: user.role,
    };
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired session token.' });
  }
}

function isRoleAuthorized(userRole, allowedRoles) {
  if (allowedRoles.includes(userRole)) return true;
  if (userRole === 'SUPER_ADMIN' && allowedRoles.includes('ADMIN')) return true;
  return false;
}

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required.' });
    }
    if (!isRoleAuthorized(req.user.role, allowedRoles)) {
      console.warn(`[Security] Unauthorized access attempt by ${req.user.username} (${req.user.role}) on ${req.method} ${req.originalUrl}`);
      logActivity(
        req,
        'UNAUTHORIZED_ACCESS',
        'Security',
        '',
        `Blocked ${req.user.role} from ${req.method} ${req.originalUrl}`
      );
      return res.status(403).json({
        message: 'Access denied. You do not have permission to perform this action.',
      });
    }
    next();
  };
}

async function logActivity(req, action, entityType = '', entityId = '', details = '') {
  try {
    await ActivityLog.create({
      userId: req.user ? req.user.id : null,
      userName: req.user ? req.user.name : 'System',
      userRole: req.user ? req.user.role : 'SYSTEM',
      action,
      entityType,
      entityId: entityId ? String(entityId) : '',
      details,
    });
  } catch (err) {
    console.error('[ActivityLog] Error:', err.message);
  }
}

module.exports = {
  authenticate,
  authorize,
  isRoleAuthorized,
  logActivity,
  revokeToken,
  isTokenRevoked,
  extractTokenFromRequest,
  JWT_SECRET,
  AUTH_COOKIE_NAME,
};
