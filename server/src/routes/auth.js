const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const {
  authenticate,
  authorize,
  logActivity,
  revokeToken,
  extractTokenFromRequest,
  JWT_SECRET,
  AUTH_COOKIE_NAME,
} = require('../middleware/auth');
const { validateIdParams } = require('../middleware/security');

const router = express.Router();

const BCRYPT_ROUNDS = process.env.NODE_ENV === 'test' ? 10 : 12;
const MAX_FAILED_LOGINS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_REGEX = /^[a-z0-9._-]{3,32}$/;

const signupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.SIGNUP_RATE_LIMIT_MAX) || 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many registration attempts. Please try again later.' },
});

const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.FORGOT_RATE_LIMIT_MAX) || 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many password reset requests. Please try again later.' },
});

function validateStrongPassword(pw) {
  const s = String(pw || '');
  if (s.length < 8 || s.length > 128) {
    return 'Password must be between 8 and 128 characters long.';
  }
  if (!/[A-Z]/.test(s) || !/[a-z]/.test(s) || !/[0-9]/.test(s) || !/[^A-Za-z0-9]/.test(s)) {
    return 'Password must include uppercase, lowercase, a number, and a special character.';
  }
  return '';
}

function normalizePhoneDigits(val) {
  return String(val || '').replace(/[\s\-+()]/g, '');
}

function sanitizeUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    username: user.username,
    email: user.email || '',
    role: user.role,
    roleTitle: user.roleTitle || user.role,
    phone: user.phone || '',
    emailVerified: user.emailVerified !== false,
    isActive: Boolean(user.isActive),
    mustChangePassword: Boolean(user.mustChangePassword),
  };
}

function setAuthCookie(res, token, rememberMe = false) {
  const isProd = process.env.NODE_ENV === 'production';
  const maxAgeMs = rememberMe ? 7 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const parts = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    isProd ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearAuthCookie(res) {
  const isProd = process.env.NODE_ENV === 'production';
  const parts = [
    `${AUTH_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
    isProd ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function signSessionToken(user, rememberMe = false) {
  const jti = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
  const expiresIn = rememberMe ? '7d' : process.env.JWT_EXPIRES_IN || '12h';
  return jwt.sign(
    {
      id: String(user._id),
      role: user.role,
      username: user.username,
      tv: Number(user.tokenVersion || 0),
      jti,
    },
    JWT_SECRET,
    { expiresIn }
  );
}

router.post('/login', async (req, res) => {
  try {
    const { username, password, rememberMe = false } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return res.status(400).json({ message: 'Username and password are required.' });
    }

    const cleanUsername = username.trim().toLowerCase();
    const user = await User.findOne({ username: cleanUsername });

    // Lockout check before password compare
    if (user && user.lockUntil && new Date(user.lockUntil).getTime() > Date.now()) {
      console.warn(`[Security] Locked login attempt for username: ${cleanUsername}`);
      await logActivity(req, 'AUTH_LOGIN_LOCKED', 'User', user._id, `Blocked login attempt on temporarily locked account ${cleanUsername}`);
      return res.status(429).json({
        message: 'Too many failed login attempts. Please try again later.',
      });
    }

    if (!user || !user.isActive || user.emailVerified === false) {
      console.warn(`[Security] Failed login attempt (unknown/inactive/unverified): ${cleanUsername}`);
      await logActivity(req, 'AUTH_LOGIN_FAILED', 'Auth', '', `Failed login attempt for username "${cleanUsername}"`);
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      const nextAttempts = (Number(user.failedLoginAttempts) || 0) + 1;
      user.failedLoginAttempts = nextAttempts;
      if (nextAttempts >= MAX_FAILED_LOGINS) {
        user.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
      }
      await user.save();

      console.warn(`[Security] Invalid password attempt (${nextAttempts}/${MAX_FAILED_LOGINS}) for ${cleanUsername}`);
      await logActivity(req, 'AUTH_LOGIN_FAILED', 'User', user._id, `Invalid credentials attempt #${nextAttempts} for ${cleanUsername}`);

      if (nextAttempts >= MAX_FAILED_LOGINS) {
        return res.status(429).json({
          message: 'Too many failed login attempts. Please try again later.',
        });
      }
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    user.lastLoginAt = new Date();
    await user.save();

    const token = signSessionToken(user, Boolean(rememberMe));
    setAuthCookie(res, token, Boolean(rememberMe));

    req.user = { id: String(user._id), name: user.name, username: user.username, role: user.role };
    await logActivity(req, 'STAFF_LOGIN', 'User', user._id, `${user.name} (${user.role}) logged in`);

    res.json({
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    res.status(500).json({ message: 'Authentication service error.' });
  }
});

router.post('/signup', signupLimiter, async (req, res) => {
  try {
    const body = req.body || {};

    // Bot/spam honeypot field check
    if (body.website || body.companyTrap) {
      return res.status(400).json({ message: 'Registration rejected.' });
    }

    // Completely block public staff/privileged account creation via signup
    const requestedRole = body.role !== undefined ? String(body.role).trim().toUpperCase() : '';
    const requestedType = body.accountType || body.userType || '';
    if (
      (requestedRole && requestedRole !== 'CUSTOMER') ||
      String(requestedType).trim().toLowerCase() === 'staff' ||
      body.isAdmin ||
      body.isSuperAdmin ||
      body.isStaff
    ) {
      console.warn(`[Security] Blocked public staff/privileged signup attempt with role=${body.role || requestedType}`);
      return res.status(403).json({
        message: 'Public staff registration is disabled. Staff accounts can only be created by an authorized Hotel Administrator.',
      });
    }

    const fullName = String(body.fullName || body.name || '').trim();
    const username = String(body.username || '').trim().toLowerCase();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.mobile || body.phone || '').trim();
    const password = typeof body.password === 'string' ? body.password : '';
    const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

    if (fullName.length < 2 || fullName.length > 80) {
      return res.status(400).json({ message: 'Full name must be between 2 and 80 characters.' });
    }
    if (!USERNAME_REGEX.test(username)) {
      return res.status(400).json({ message: 'Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens.' });
    }
    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: 'Please enter a valid email address.' });
    }
    const phoneDigits = normalizePhoneDigits(phone);
    if (!/^\d{10,13}$/.test(phoneDigits)) {
      return res.status(400).json({ message: 'Mobile number must contain 10 to 13 digits.' });
    }
    const pwErr = validateStrongPassword(password);
    if (pwErr) {
      return res.status(400).json({ message: pwErr });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ message: 'Password and confirm password do not match.' });
    }

    const allUsers = await User.find({});
    if (allUsers.some((u) => String(u.username || '').toLowerCase() === username)) {
      return res.status(409).json({ message: 'An account with this username already exists.' });
    }
    if (allUsers.some((u) => u.email && String(u.email).toLowerCase() === email)) {
      return res.status(409).json({ message: 'An account with this email address already exists.' });
    }
    if (allUsers.some((u) => u.phone && normalizePhoneDigits(u.phone) === phoneDigits)) {
      return res.status(409).json({ message: 'An account with this mobile number already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const rawVerifyToken = crypto.randomBytes(32).toString('hex');
    const verificationTokenHash = crypto.createHash('sha256').update(rawVerifyToken).digest('hex');

    const created = await User.create({
      name: fullName,
      username,
      email,
      passwordHash,
      role: 'CUSTOMER',
      roleTitle: 'Customer',
      phone,
      isActive: true,
      emailVerified: true,
      verificationTokenHash: '',
      verificationExpiresAt: null,
      mustChangePassword: false,
      tokenVersion: 0,
      isSampleData: false,
    });

    await logActivity(req, 'CUSTOMER_SIGNUP', 'User', created._id, `Public customer registration (${username})`);

    res.status(201).json({
      message: 'Customer account created successfully. You can now sign in.',
      emailVerificationPending: false,
      user: sanitizeUser(created),
    });
  } catch (err) {
    res.status(500).json({ message: 'Unable to complete registration.' });
  }
});

router.post('/verify-email', async (req, res) => {
  try {
    const token = String((req.body && req.body.token) || '').trim();
    if (!token) {
      return res.status(400).json({ message: 'Verification token is required.' });
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({ verificationTokenHash: tokenHash });
    if (!user || !user.verificationExpiresAt || new Date(user.verificationExpiresAt).getTime() < Date.now()) {
      return res.status(400).json({ message: 'Invalid or expired email verification token.' });
    }

    user.emailVerified = true;
    user.isActive = true;
    user.verificationTokenHash = '';
    user.verificationExpiresAt = null;
    if (user.roleTitle === 'Receptionist (Pending Activation)') {
      user.roleTitle = 'Receptionist';
    }
    await user.save();

    await logActivity(req, 'EMAIL_VERIFIED', 'User', user._id, `Verified email and activated account ${user.username}`);
    res.json({ message: 'Email verified and account activated. You can now sign in.' });
  } catch (err) {
    res.status(500).json({ message: 'Verification failed.' });
  }
});

router.post('/forgot-password', forgotLimiter, async (req, res) => {
  try {
    const identifier = String((req.body && req.body.identifier) || '').trim().toLowerCase();
    if (!identifier) {
      return res.status(400).json({ message: 'Please enter your username or email address.' });
    }

    const user = await User.findOne({
      $or: [{ username: identifier }, { email: identifier }],
    });

    if (user) {
      await logActivity(
        { user: { id: String(user._id), name: user.name, role: user.role } },
        'PASSWORD_RESET_REQUEST',
        'User',
        user._id,
        `Password reset requested for staff account ${user.username}`
      );
    }

    // Always return identical generic message to prevent account enumeration
    res.json({
      message: 'If a matching staff account exists, a password reset request has been logged for your Hotel Administrator.',
    });
  } catch (err) {
    res.status(500).json({ message: 'Unable to process password reset request.' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    const token = extractTokenFromRequest(req);
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.jti) {
          revokeToken(decoded.jti, (decoded.exp || 0) * 1000);
        }
        const user = await User.findById(decoded.id);
        if (user) {
          req.user = { id: String(user._id), name: user.name, username: user.username, role: user.role };
          await logActivity(req, 'STAFF_LOGOUT', 'User', user._id, `${user.name} (${user.role}) logged out`);
        }
      } catch {
        // Ignore expired/invalid token on logout, still clear cookie
      }
    }
    clearAuthCookie(res);
    res.json({ message: 'Logged out securely.' });
  } catch (err) {
    clearAuthCookie(res);
    res.json({ message: 'Logged out.' });
  }
});

router.get('/me', authenticate, async (req, res) => {
  const user = await User.findById(req.user.id).select('-passwordHash');
  if (!user) return res.status(404).json({ message: 'User not found.' });
  res.json(sanitizeUser(user));
});

router.post('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current password and new password are required.' });
    }
    const pwErr = validateStrongPassword(newPassword);
    if (pwErr) {
      return res.status(400).json({ message: pwErr });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ message: 'New password must be different from your current password.' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      return res.status(400).json({ message: 'Current password is incorrect.' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    user.mustChangePassword = false;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    await user.save();

    if (req.auth && req.auth.jti) {
      revokeToken(req.auth.jti, (req.auth.exp || 0) * 1000);
    }

    const nextToken = signSessionToken(user, false);
    setAuthCookie(res, nextToken, false);

    await logActivity(req, 'CHANGE_PASSWORD', 'User', user._id, `${user.username} updated their password`);
    res.json({ message: 'Password updated successfully.', token: nextToken, user: sanitizeUser(user) });
  } catch (err) {
    res.status(500).json({ message: 'Unable to update password.' });
  }
});

router.get('/users', authenticate, authorize('SUPER_ADMIN', 'ADMIN'), async (req, res) => {
  const users = await User.find({}).select('-passwordHash -verificationTokenHash').sort({ createdAt: -1 });
  res.json(users);
});

router.post('/users', authenticate, authorize('SUPER_ADMIN', 'ADMIN'), async (req, res) => {
  try {
    const { name, username, email, password, role, roleTitle, phone, mustChangePassword = true } = req.body || {};
    if (!name || !username || !password || !role) {
      return res.status(400).json({ message: 'Name, username, password, and role are required.' });
    }
    if (!['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'].includes(role)) {
      return res.status(400).json({ message: 'Invalid staff role.' });
    }
    if (role === 'SUPER_ADMIN' && req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'Only Super Admin can assign the SUPER_ADMIN role.' });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters.' });
    }
    const cleanUsername = String(username).trim().toLowerCase();
    if (!USERNAME_REGEX.test(cleanUsername)) {
      return res.status(400).json({ message: 'Username must be 3–32 characters (lowercase letters, numbers, ., _, -).' });
    }
    const exists = await User.findOne({ username: cleanUsername });
    if (exists) {
      return res.status(409).json({ message: 'Username already exists.' });
    }
    const passwordHash = await bcrypt.hash(String(password), BCRYPT_ROUNDS);
    const created = await User.create({
      name: String(name).trim(),
      username: cleanUsername,
      email: email ? String(email).trim().toLowerCase() : '',
      passwordHash,
      role,
      roleTitle: roleTitle || role,
      phone: phone || '',
      isActive: true,
      emailVerified: true,
      mustChangePassword: Boolean(mustChangePassword),
      tokenVersion: 0,
    });
    await logActivity(req, 'CREATE_USER', 'User', created._id, `Created user ${created.username} (${created.role})`);
    const obj = typeof created.toObject === 'function' ? created.toObject() : { ...created };
    delete obj.passwordHash;
    delete obj.verificationTokenHash;
    res.status(201).json(obj);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/users/:id', authenticate, authorize('SUPER_ADMIN', 'ADMIN'), validateIdParams('id'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    if (user.role === 'SUPER_ADMIN' && req.user.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'Only Super Admin can modify a Super Admin account.' });
    }
    const { name, email, role, roleTitle, phone, isActive, password, mustChangePassword } = req.body || {};
    if (name !== undefined) user.name = String(name).trim();
    if (email !== undefined) user.email = String(email).trim().toLowerCase();
    if (role !== undefined) {
      if (!['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'].includes(role)) {
        return res.status(400).json({ message: 'Invalid staff role.' });
      }
      if (role === 'SUPER_ADMIN' && req.user.role !== 'SUPER_ADMIN') {
        return res.status(403).json({ message: 'Only Super Admin can assign the SUPER_ADMIN role.' });
      }
      if (user.role !== role) {
        user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
      }
      user.role = role;
      if (roleTitle === undefined) {
        user.roleTitle = role;
      }
    }
    if (roleTitle !== undefined) user.roleTitle = String(roleTitle).trim();
    if (phone !== undefined) user.phone = String(phone).trim();
    if (isActive !== undefined) {
      user.isActive = Boolean(isActive);
      if (user.isActive) {
        user.emailVerified = true;
        user.verificationTokenHash = '';
        user.failedLoginAttempts = 0;
        user.lockUntil = null;
      } else {
        user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
      }
    }
    if (mustChangePassword !== undefined) user.mustChangePassword = Boolean(mustChangePassword);
    if (password && String(password).length >= 8) {
      user.passwordHash = await bcrypt.hash(String(password), BCRYPT_ROUNDS);
      user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    }
    await user.save();
    await logActivity(req, 'UPDATE_USER', 'User', user._id, `Updated user ${user.username}`);
    const obj = typeof user.toObject === 'function' ? user.toObject() : { ...user };
    delete obj.passwordHash;
    delete obj.verificationTokenHash;
    res.json(obj);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/users/:id/reset-password', authenticate, authorize('SUPER_ADMIN', 'ADMIN'), validateIdParams('id'), async (req, res) => {
  try {
    const { newPassword, requireChangeOnNextLogin = true } = req.body || {};
    if (!newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ message: 'Temporary password must be at least 8 characters.' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    user.passwordHash = await bcrypt.hash(String(newPassword), BCRYPT_ROUNDS);
    user.mustChangePassword = Boolean(requireChangeOnNextLogin);
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    await user.save();

    await logActivity(req, 'ADMIN_RESET_PASSWORD', 'User', user._id, `Admin reset password for ${user.username}`);
    res.json({ message: `Password reset for ${user.username}.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
