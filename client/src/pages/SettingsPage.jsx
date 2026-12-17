import React, { useEffect, useState, useCallback } from 'react';
import { Settings, Upload, Save, Database, Users, ShieldCheck, Plus, KeyRound, X } from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import WebsiteCmsSection from '../components/WebsiteCmsSection';

export default function SettingsPage() {
  const { user, settings, refreshSettings, showToast } = useAuth();
  const [form, setForm] = useState({ ...settings });
  const [saving, setSaving] = useState(false);
  const [staff, setStaff] = useState([]);
  const [backups, setBackups] = useState([]);
  const [newUser, setNewUser] = useState({ name: '', username: '', password: '', role: 'RECEPTIONIST', phone: '' });
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPass, setResetPass] = useState('');
  const [requireResetChange, setRequireResetChange] = useState(true);

  const loadAdminExtras = useCallback(async () => {
    try {
      const [u, b] = await Promise.all([apiFetch('/api/auth/users'), apiFetch('/api/backups')]);
      setStaff(u);
      setBackups(b?.history || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    setForm({
      ...settings,
      idProofRetentionDays: settings.idProofRetentionDays ?? 730,
      idProofAutoPurgeEnabled: Boolean(settings.idProofAutoPurgeEnabled),
      idProofAuthorizedRoles: settings.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'],
    });
    loadAdminExtras();
  }, [settings, loadAdminExtras]);

  async function handleSaveSettings(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      await refreshSettings();
      showToast('Hotel profile, invoice, and ID retention settings saved.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('logo', file);
      await apiFetch('/api/settings/logo', { method: 'POST', body: fd });
      await refreshSettings();
      showToast('Hotel logo updated.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleCreateStaff(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/users', {
        method: 'POST',
        body: JSON.stringify(newUser),
      });
      setNewUser({ name: '', username: '', password: '', role: 'RECEPTIONIST', phone: '' });
      showToast('Staff account created.');
      loadAdminExtras();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleToggleUser(u) {
    try {
      await apiFetch(`/api/auth/users/${u._id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      loadAdminExtras();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleChangeUserRole(u, nextRole) {
    if (!nextRole || nextRole === u.role) return;
    try {
      await apiFetch(`/api/auth/users/${u._id}`, {
        method: 'PUT',
        body: JSON.stringify({ role: nextRole }),
      });
      showToast(`Updated role for ${u.username} to ${nextRole}.`);
      loadAdminExtras();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleResetPasswordSubmit(e) {
    e.preventDefault();
    if (!resetTarget || !resetPass) return;
    try {
      await apiFetch(`/api/auth/users/${resetTarget._id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPass, requireChangeOnNextLogin: requireResetChange }),
      });
      showToast(`Password reset for ${resetTarget.username}.`);
      setResetTarget(null);
      setResetPass('');
      loadAdminExtras();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleBackupNow() {
    try {
      const res = await apiFetch('/api/backups', { method: 'POST' });
      showToast(`Backup created: ${res.backupCode}`);
      loadAdminExtras();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function toggleAuthorizedRole(role) {
    if (role === 'ADMIN') return;
    const current = form.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'];
    const next = current.includes(role) ? current.filter((r) => r !== role) : [...current, role];
    setForm({ ...form, idProofAuthorizedRoles: next });
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-royal-800">Admin Settings — Hotel Profile, Retention Policy, Staff & Backups</h1>
          <p className="text-xs text-slate-500">Edit hotel details, logo, check-in/out timings, invoice customization, ID proof retention, staff accounts, and backups.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <form onSubmit={handleSaveSettings} className="lg:col-span-2 card-premium p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-royal-800">Hotel Profile & Invoice Configuration</h2>
            <label className="btn-secondary h-9 px-3 text-xs cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Upload Hotel Logo
              <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label-text">Hotel Name <span className="text-red-600">*</span></label>
              <input className="input-field font-bold" value={form.hotelName || ''} onChange={(e) => setForm({ ...form, hotelName: e.target.value })} />
            </div>
            <div>
              <label className="label-text">Contact Number</label>
              <input className="input-field" value={form.contact || ''} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
            </div>
            <div>
              <label className="label-text">Email</label>
              <input className="input-field" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <label className="label-text">GST Number (Optional)</label>
              <input className="input-field" value={form.gstNumber || ''} onChange={(e) => setForm({ ...form, gstNumber: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Address</label>
              <input className="input-field" value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
            <div>
              <label className="label-text">City</label>
              <input className="input-field" value={form.city || ''} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </div>
            <div>
              <label className="label-text">State / PIN Code</label>
              <div className="flex gap-2">
                <input className="input-field" placeholder="State" value={form.state || ''} onChange={(e) => setForm({ ...form, state: e.target.value })} />
                <input className="input-field w-28" placeholder="PIN" value={form.pinCode || ''} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="label-text">WhatsApp Number (Optional)</label>
              <input className="input-field" value={form.whatsappNumber || ''} onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })} />
            </div>
            <div>
              <label className="label-text">Website Tagline</label>
              <input className="input-field" value={form.tagline || ''} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">About Hotel Introduction (Customer Website)</label>
              <textarea rows={2} className="input-field" value={form.aboutSummary || ''} onChange={(e) => setForm({ ...form, aboutSummary: e.target.value })} />
            </div>
            <div>
              <label className="label-text">Booking Policy</label>
              <textarea rows={2} className="input-field" value={form.bookingPolicy || ''} onChange={(e) => setForm({ ...form, bookingPolicy: e.target.value })} />
            </div>
            <div>
              <label className="label-text">Cancellation Policy</label>
              <textarea rows={2} className="input-field" value={form.cancellationPolicy || ''} onChange={(e) => setForm({ ...form, cancellationPolicy: e.target.value })} />
            </div>
            <div className="sm:col-span-2 flex flex-wrap gap-5 py-1">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={form.onlineBookingEnabled !== false} onChange={(e) => setForm({ ...form, onlineBookingEnabled: e.target.checked })} />
                Accept Online Website Booking Requests
              </label>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={Boolean(form.autoConfirmOnlineBookings)} onChange={(e) => setForm({ ...form, autoConfirmOnlineBookings: e.target.checked })} />
                Auto-Approve Online Requests (instead of Pending Reception Review)
              </label>
            </div>
            <div>
              <label className="label-text">AC Room Price / Night ({form.currencySymbol || '₹'})</label>
              <input
                type="number"
                min="0"
                className="input-field font-bold"
                value={form.acRoomPrice ?? 2000}
                onChange={(e) => setForm({ ...form, acRoomPrice: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="label-text">Non-AC Room Price / Night ({form.currencySymbol || '₹'})</label>
              <input
                type="number"
                min="0"
                className="input-field font-bold"
                value={form.nonAcRoomPrice ?? 1500}
                onChange={(e) => setForm({ ...form, nonAcRoomPrice: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="label-text">Default Check-In Time (IST)</label>
              <input type="time" className="input-field" value={form.checkInTime || '12:00'} onChange={(e) => setForm({ ...form, checkInTime: e.target.value })} />
            </div>
            <div>
              <label className="label-text">Default Check-Out Time (IST)</label>
              <input type="time" className="input-field" value={form.checkOutTime || '11:00'} onChange={(e) => setForm({ ...form, checkOutTime: e.target.value })} />
            </div>
            <div>
              <label className="label-text">Invoice Prefix</label>
              <input className="input-field" value={form.invoicePrefix || 'RSH-INV'} onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value })} />
            </div>
            <div className="flex items-center gap-4 pt-5">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.taxEnabled)}
                  onChange={(e) => setForm({ ...form, taxEnabled: e.target.checked })}
                />
                Enable Tax (%)
              </label>
              {form.taxEnabled && (
                <input
                  type="number"
                  min="0"
                  max="50"
                  className="input-field w-24"
                  value={form.taxRatePercent ?? 12}
                  onChange={(e) => setForm({ ...form, taxRatePercent: Number(e.target.value) })}
                />
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Invoice Header Note</label>
              <input className="input-field" value={form.invoiceHeaderNote || ''} onChange={(e) => setForm({ ...form, invoiceHeaderNote: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Invoice Footer Note</label>
              <input className="input-field" value={form.invoiceFooterNote || ''} onChange={(e) => setForm({ ...form, invoiceFooterNote: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Invoice Terms & Conditions</label>
              <textarea rows={2} className="input-field" value={form.invoiceTerms || ''} onChange={(e) => setForm({ ...form, invoiceTerms: e.target.value })} />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-royal-50 border border-royal-100 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-royal-800">
              <ShieldCheck className="w-4 h-4 text-gold-600" />
              Customer ID Proof Retention & Privacy Policy
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label-text">Minimum Retention Period</label>
                <select
                  className="input-field"
                  value={String(form.idProofRetentionDays ?? 730)}
                  onChange={(e) => setForm({ ...form, idProofRetentionDays: Number(e.target.value) })}
                >
                  <option value="365">1 Year (365 Days)</option>
                  <option value="730">2 Years (730 Days — Recommended)</option>
                  <option value="1095">3 Years (1095 Days)</option>
                  <option value="1825">5 Years (1825 Days)</option>
                  <option value="0">Indefinite (Never Auto-Delete)</option>
                </select>
              </div>
              <div className="flex items-center pt-5">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.idProofAutoPurgeEnabled)}
                    onChange={(e) => setForm({ ...form, idProofAutoPurgeEnabled: e.target.checked })}
                  />
                  Enable Auto-Purge After Retention Period
                </label>
              </div>
            </div>
            <div>
              <label className="label-text">Authorized Roles Allowed to Reveal Full ID Numbers & Open Documents</label>
              <div className="flex flex-wrap gap-3 text-xs font-semibold pt-1">
                {['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'].map((role) => (
                  <label key={role} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={(form.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST']).includes(role)}
                      disabled={role === 'ADMIN'}
                      onChange={() => toggleAuthorizedRole(role)}
                    />
                    {role}
                  </label>
                ))}
              </div>
            </div>
            <div className="pt-2 border-t border-royal-100 space-y-2">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.aadhaarLegalAuthorization)}
                  onChange={(e) => setForm({ ...form, aadhaarLegalAuthorization: e.target.checked })}
                />
                Aadhaar Legal Authorization Enabled (Default: Off — Masked Aadhaar Only)
              </label>
              {form.aadhaarLegalAuthorization && (
                <input
                  className="input-field h-9 text-xs"
                  placeholder="Legal authorization reference / statutory basis"
                  value={form.aadhaarAuthorizationNote || ''}
                  onChange={(e) => setForm({ ...form, aadhaarAuthorizationNote: e.target.value })}
                />
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="btn-primary">
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Hotel Settings'}
            </button>
          </div>
        </form>

        <div className="space-y-5">
          <div className="card-premium p-5 space-y-3">
            <h2 className="text-base font-bold text-royal-800 flex items-center gap-2">
              <Database className="w-5 h-5 text-gold-600" /> Database & Backups
            </h2>
            <div className="text-xs text-slate-600 space-y-1">
              <div>
                Active Mode: <b>Supabase PostgreSQL (Unified Cloud DB)</b>
              </div>
              <div>Last Backup: {settings.lastBackupAt ? formatDateTime(settings.lastBackupAt) : 'Not run yet'}</div>
            </div>
            <button onClick={handleBackupNow} className="w-full btn-gold">
              Create Instant Database Backup
            </button>
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 text-xs pt-2">
              {backups.slice(0, 8).map((b) => (
                <div key={b._id || b.backupCode} className="py-1.5 flex justify-between">
                  <span className="font-mono text-[11px] truncate">{b.backupCode}</span>
                  <span className="text-slate-500">{b.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Staff Accounts Management + Password Reset */}
      <div className="card-premium p-5 space-y-4">
        <h2 className="text-base font-bold text-royal-800 flex items-center gap-2">
          <Users className="w-5 h-5 text-gold-600" /> Staff Accounts, Roles & Password Management
        </h2>

        <form onSubmit={handleCreateStaff} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
          <input className="input-field" placeholder="Full Name *" required value={newUser.name} onChange={(e) => setNewUser({ ...newUser, name: e.target.value })} />
          <input className="input-field" placeholder="Username *" required value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} />
          <input type="password" className="input-field" placeholder="Initial Password *" required value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} />
          <select className="input-field" value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
            <option value="RECEPTIONIST">RECEPTIONIST</option>
            <option value="ADMIN">ADMIN</option>
            {user?.role === 'SUPER_ADMIN' && <option value="SUPER_ADMIN">SUPER_ADMIN</option>}
            <option value="ACCOUNTANT">ACCOUNTANT</option>
            <option value="HOUSEKEEPING">HOUSEKEEPING</option>
          </select>
          <input className="input-field" placeholder="Phone" value={newUser.phone} onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })} />
          <button type="submit" className="btn-primary">
            <Plus className="w-4 h-4" /> Add Staff
          </button>
        </form>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs">
            <thead className="table-header">
              <tr>
                <th className="text-left px-3 py-2.5">Name</th>
                <th className="text-left px-3 py-2.5">Username</th>
                <th className="text-left px-3 py-2.5">Role</th>
                <th className="text-left px-3 py-2.5">Phone</th>
                <th className="text-left px-3 py-2.5">Password Policy</th>
                <th className="text-left px-3 py-2.5">Status</th>
                <th className="text-right px-3 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((u) => (
                <tr key={u._id}>
                  <td className="px-3 py-2.5 font-bold">{u.name}</td>
                  <td className="px-3 py-2.5 font-mono">{u.username}</td>
                  <td className="px-3 py-2.5 font-bold text-royal-800">
                    {['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'].includes(u.role) ? (
                      <select
                        className="input-field h-7 text-xs py-0 px-2 w-auto font-bold text-royal-800"
                        value={u.role}
                        disabled={u.role === 'SUPER_ADMIN' && user?.role !== 'SUPER_ADMIN'}
                        onChange={(e) => handleChangeUserRole(u, e.target.value)}
                      >
                        {user?.role === 'SUPER_ADMIN' && <option value="SUPER_ADMIN">SUPER_ADMIN</option>}
                        <option value="ADMIN">ADMIN</option>
                        <option value="RECEPTIONIST">RECEPTIONIST</option>
                        <option value="ACCOUNTANT">ACCOUNTANT</option>
                        <option value="HOUSEKEEPING">HOUSEKEEPING</option>
                      </select>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                        {u.roleTitle || u.role}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">{u.phone || '-'}</td>
                  <td className="px-3 py-2.5">
                    {u.mustChangePassword ? (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold text-[10px]">Change on Next Login</span>
                    ) : (
                      <span className="text-slate-500">Updated</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${u.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                      {u.isActive ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(u);
                        setResetPass('');
                      }}
                      className="btn-secondary h-7 px-2.5 text-[11px]"
                    >
                      <KeyRound className="w-3 h-3" /> Reset Password
                    </button>
                    <button type="button" onClick={() => handleToggleUser(u)} className="btn-secondary h-7 px-2.5 text-[11px]">
                      {u.isActive ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Website CMS & Room Availability Blocking */}
      <WebsiteCmsSection />

      {/* Admin Password Reset Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white">
              <h3 className="font-bold">Reset Password — {resetTarget.username}</h3>
              <button type="button" onClick={() => setResetTarget(null)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleResetPasswordSubmit} className="p-5 space-y-4">
              <div>
                <label className="label-text">New Temporary Password <span className="text-red-600">*</span></label>
                <input
                  type="password"
                  autoFocus
                  required
                  minLength={8}
                  className="input-field"
                  placeholder="Enter new password (min 8 chars)"
                  value={resetPass}
                  onChange={(e) => setResetPass(e.target.value)}
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireResetChange}
                  onChange={(e) => setRequireResetChange(e.target.checked)}
                />
                Require user to change password on next login
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setResetTarget(null)} className="btn-secondary">Cancel</button>
                <button type="submit" className="btn-primary">Reset Password</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
