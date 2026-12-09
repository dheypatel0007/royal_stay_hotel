import React, { useState } from 'react';
import { KeyRound, Eye, EyeOff, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export default function ChangePasswordModal({ forced = false, onClose }) {
  const { user, refreshUser, logout, showToast } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      await refreshUser();
      showToast('Password changed successfully.');
      if (onClose) onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/75 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-royal-800 text-white">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-gold-400" />
            <div>
              <h2 className="text-base font-bold">
                {forced ? 'Password Update Required' : 'Change Account Password'}
              </h2>
              <p className="text-[11px] text-slate-300">Account: {user?.username} ({user?.roleTitle || user?.role})</p>
            </div>
          </div>
          {!forced && onClose && (
            <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10">
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {forced && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>For security, please set a new personal password before continuing on your first login.</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
              {error}
            </div>
          )}

          <div>
            <label className="label-text">Current Password <span className="text-red-600">*</span></label>
            <input
              type={showPass ? 'text' : 'password'}
              autoFocus
              required
              className="input-field"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
            />
          </div>

          <div>
            <label className="label-text">New Password (min 6 characters) <span className="text-red-600">*</span></label>
            <input
              type={showPass ? 'text' : 'password'}
              required
              minLength={6}
              className="input-field"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password"
            />
          </div>

          <div>
            <label className="label-text">Confirm New Password <span className="text-red-600">*</span></label>
            <input
              type={showPass ? 'text' : 'password'}
              required
              minLength={6}
              className="input-field"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input type="checkbox" checked={showPass} onChange={(e) => setShowPass(e.target.checked)} />
            {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            Show passwords
          </label>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
            {forced ? (
              <button type="button" onClick={logout} className="btn-secondary text-xs">
                Sign Out
              </button>
            ) : (
              <button type="button" onClick={onClose} className="btn-secondary">
                Cancel
              </button>
            )}
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
