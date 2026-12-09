const jwt = require('jsonwebtoken');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');

const JWT_SECRET = process.env.JWT_SECRET || 'royal-stay-hotel-super-secret-jwt-key-2026';

async function authenticate(req, res, next) {
  try {
    let token = '';
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.query && req.query.token) {
      token = String(req.query.token).trim();
    }

    if (!token) {
      return res.status(401).json({ message: 'Authentication required. Please log in.' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Session invalid or account deactivated.' });
    }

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

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Access denied. Required role: ${allowedRoles.join(' or ')}. Your role: ${req.user.role}.`,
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
  logActivity,
  JWT_SECRET,
};
