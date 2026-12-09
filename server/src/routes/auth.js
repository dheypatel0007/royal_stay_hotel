const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { authenticate, authorize, logActivity, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

function sanitizeUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    username: user.username,
    email: user.email || '',
    role: user.role,
    roleTitle: user.roleTitle || user.role,
    phone: user.phone || '',
    mustChangePassword: Boolean(user.mustChangePassword),
  };
}

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ message: 'Username and password are required.' });
    }

    const user = await User.findOne({ username: String(username).trim().toLowerCase() });
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    const valid = await bcrypt.compare(String(password), user.passwordHash);
    if (!valid) {
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = jwt.sign(
      { id: String(user._id), role: user.role, username: user.username },
      JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
    );

    req.user = { id: String(user._id), name: user.name, username: user.username, role: user.role };
    await logActivity(req, 'STAFF_LOGIN', 'User', user._id, `${user.name} (${user.role}) logged in`);

    res.json({
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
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
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current password and new password are required.' });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters long.' });
    }
    if (String(currentPassword) === String(newPassword)) {
      return res.status(400).json({ message: 'New password must be different from your current password.' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const valid = await bcrypt.compare(String(currentPassword), user.passwordHash);
    if (!valid) {
      return res.status(400).json({ message: 'Current password is incorrect.' });
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.mustChangePassword = false;
    await user.save();

    await logActivity(req, 'CHANGE_PASSWORD', 'User', user._id, `${user.username} updated their password`);
    res.json({ message: 'Password updated successfully.', user: sanitizeUser(user) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/users', authenticate, authorize('ADMIN'), async (req, res) => {
  const users = await User.find({}).select('-passwordHash').sort({ createdAt: -1 });
  res.json(users);
});

router.post('/users', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const { name, username, email, password, role, roleTitle, phone, mustChangePassword = true } = req.body || {};
    if (!name || !username || !password || !role) {
      return res.status(400).json({ message: 'Name, username, password, and role are required.' });
    }
    if (String(password).length < 4) {
      return res.status(400).json({ message: 'Password must be at least 4 characters.' });
    }
    const cleanUsername = String(username).trim().toLowerCase();
    const exists = await User.findOne({ username: cleanUsername });
    if (exists) {
      return res.status(409).json({ message: 'Username already exists.' });
    }
    const passwordHash = await bcrypt.hash(String(password), 10);
    const created = await User.create({
      name: String(name).trim(),
      username: cleanUsername,
      email: email || '',
      passwordHash,
      role,
      roleTitle: roleTitle || role,
      phone: phone || '',
      isActive: true,
      mustChangePassword: Boolean(mustChangePassword),
    });
    await logActivity(req, 'CREATE_USER', 'User', created._id, `Created user ${created.username} (${created.role})`);
    const obj = typeof created.toObject === 'function' ? created.toObject() : { ...created };
    delete obj.passwordHash;
    res.status(201).json(obj);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/users/:id', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const { name, email, role, roleTitle, phone, isActive, password, mustChangePassword } = req.body || {};
    if (name !== undefined) user.name = String(name).trim();
    if (email !== undefined) user.email = String(email).trim();
    if (role !== undefined) user.role = role;
    if (roleTitle !== undefined) user.roleTitle = String(roleTitle).trim();
    if (phone !== undefined) user.phone = String(phone).trim();
    if (isActive !== undefined) user.isActive = Boolean(isActive);
    if (mustChangePassword !== undefined) user.mustChangePassword = Boolean(mustChangePassword);
    if (password && String(password).length >= 4) {
      user.passwordHash = await bcrypt.hash(String(password), 10);
    }
    await user.save();
    await logActivity(req, 'UPDATE_USER', 'User', user._id, `Updated user ${user.username}`);
    const obj = typeof user.toObject === 'function' ? user.toObject() : { ...user };
    delete obj.passwordHash;
    res.json(obj);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/users/:id/reset-password', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const { newPassword, requireChangeOnNextLogin = true } = req.body || {};
    if (!newPassword || String(newPassword).length < 4) {
      return res.status(400).json({ message: 'Temporary password must be at least 4 characters.' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.mustChangePassword = Boolean(requireChangeOnNextLogin);
    await user.save();

    await logActivity(req, 'ADMIN_RESET_PASSWORD', 'User', user._id, `Admin reset password for ${user.username}`);
    res.json({ message: `Password reset for ${user.username}.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
