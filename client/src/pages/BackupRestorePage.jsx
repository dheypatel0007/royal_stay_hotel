import React, { useEffect, useState, useCallback } from 'react';
import {
  DatabaseBackup,
  Download,
  RotateCcw,
  Trash2,
  Plus,
  Clock,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
  Upload,
  FileSpreadsheet,
  FileDown,
} from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';
import { triggerBlobDownload } from '../lib/exportUtils';
import { exportDatasetFromSupabase } from '../lib/supabaseExportService';
import { useAuth } from '../context/AuthContext';

const EXPORT_DATASETS = [
  { key: 'customers', label: 'Customer Records' },
  { key: 'bookings', label: 'Booking Records' },
  { key: 'reception-register', label: 'Reception Register' },
  { key: 'payments', label: 'Payment Records' },
  { key: 'invoices', label: 'Invoice Records' },
  { key: 'expenses', label: 'Expense Records' },
];

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export default function BackupRestorePage() {
  const { showToast } = useAuth();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [restoringId, setRestoringId] = useState('');
  const [includeSensitiveExport, setIncludeSensitiveExport] = useState(false);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/backups');
      setSummary(res);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  async function handleCreateBackup() {
    setCreating(true);
    try {
      const rec = await apiFetch('/api/backups', { method: 'POST' });
      if (rec._snapshotJson) {
        triggerBlobDownload(rec._snapshotJson, rec.fileName || `${rec.backupCode}.json`, 'application/json');
      }
      showToast(`Backup ${rec.backupCode} created (${formatBytes(rec.sizeBytes)}) and downloaded as JSON snapshot.`);
      loadBackups();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setCreating(false);
    }
  }

  async function handleRestore(rec) {
    const ok = window.confirm(
      `ADMIN CONFIRMATION REQUIRED:\n\nRestore full database and encrypted customer document archive from "${rec.backupCode}" (${formatDateTime(rec.createdAt)})?\n\nA pre-restore safety backup will be created automatically before restoring.`
    );
    if (!ok) return;
    setRestoringId(rec._id);
    try {
      const res = await apiFetch(`/api/backups/${rec._id}/restore`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      });
      showToast(res.message);
      loadBackups();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setRestoringId('');
    }
  }

  async function handleRestoreUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const ok = window.confirm(`Restore database & encrypted archive from uploaded file "${file.name}"? A pre-restore safety backup will be taken first.`);
    if (!ok) {
      e.target.value = '';
      return;
    }
    try {
      const fd = new FormData();
      fd.append('backupFile', file);
      const res = await apiFetch('/api/backups/restore-upload', { method: 'POST', body: fd });
      showToast(res.message);
      loadBackups();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      e.target.value = '';
    }
  }

  async function handleDelete(rec) {
    if (!window.confirm(`Permanently delete old backup "${rec.backupCode}" from primary and secondary backup locations?`)) return;
    try {
      await apiFetch(`/api/backups/${rec._id}`, { method: 'DELETE' });
      showToast(`Deleted backup ${rec.backupCode}.`);
      loadBackups();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const history = summary?.history || [];

  return (
    <div className="max-w-[1440px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center shrink-0">
            <DatabaseBackup className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-royal-800">BACKUP &amp; RESTORE</h1>
            <p className="text-xs text-slate-500">
              Daily encrypted database + ID proof document backups stored in primary &amp; separate secondary locations.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="btn-secondary h-9 px-3 text-xs cursor-pointer">
            <Upload className="w-4 h-4" /> Restore From File
            <input type="file" accept=".enc,.rshbak.enc" className="hidden" onChange={handleRestoreUpload} />
          </label>
          <button onClick={handleCreateBackup} disabled={creating} className="btn-gold h-9 px-4 text-xs">
            <Plus className="w-4 h-4" /> {creating ? 'Creating Encrypted Backup...' : 'Create Backup Now'}
          </button>
        </div>
      </div>

      {/* Status Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Last Successful Backup
          </div>
          <div className="text-sm font-extrabold text-royal-800 mt-1.5">
            {summary?.lastSuccessfulBackup ? formatDateTime(summary.lastSuccessfulBackup) : 'Never Run'}
          </div>
        </div>
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-blue-600" /> Next Scheduled Backup
          </div>
          <div className="text-sm font-extrabold text-slate-900 mt-1.5">
            {summary?.nextScheduledBackup ? formatDateTime(summary.nextScheduledBackup) : 'Disabled'}
          </div>
        </div>
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <HardDrive className="w-4 h-4 text-royal-700" /> Backup Size (Latest / Total)
          </div>
          <div className="text-sm font-extrabold text-royal-800 mt-1.5">
            {formatBytes(summary?.latestBackupSizeBytes)} / {formatBytes(summary?.totalSizeBytes)}
          </div>
        </div>
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-gold-600" /> Backup Status
          </div>
          <div className="text-sm font-extrabold text-emerald-700 mt-1.5">
            {summary?.latestStatus || 'Ready'} (AES-256-GCM)
          </div>
        </div>
      </div>

      <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-700 flex flex-wrap gap-4">
        <span><b>Primary Backup Storage:</b> {summary?.primaryLocation}</span>
        <span><b>Secondary Offsite Path:</b> {summary?.secondaryLocation}</span>
      </div>

      {/* Available Backup History */}
      <div className="card-premium overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 font-bold text-sm text-royal-800">
          Available Backup History ({history.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="table-header">
              <tr>
                <th className="text-left px-3.5 py-3">Backup Code</th>
                <th className="text-left px-3.5 py-3">Date &amp; Time (IST)</th>
                <th className="text-left px-3.5 py-3">Trigger</th>
                <th className="text-left px-3.5 py-3">Contents Snapshot</th>
                <th className="text-right px-3.5 py-3">Size</th>
                <th className="text-left px-3.5 py-3">Status</th>
                <th className="text-left px-3.5 py-3">Created By</th>
                <th className="text-right px-3.5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-500">Loading backup history...</td>
                </tr>
              ) : history.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    No backups created yet. Click &ldquo;Create Backup Now&rdquo; to create your first encrypted snapshot.
                  </td>
                </tr>
              ) : (
                history.map((b) => (
                  <tr key={b._id} className="hover:bg-slate-50">
                    <td className="px-3.5 py-2.5 font-mono font-bold text-royal-800 whitespace-nowrap">{b.backupCode}</td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">{formatDateTime(b.createdAt)}</td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">{b.triggerType}</td>
                    <td className="px-3.5 py-2.5 text-slate-600">
                      Cust: <b>{b.counts?.customers ?? 0}</b> &bull; Bkg: <b>{b.counts?.bookings ?? 0}</b> &bull; Pay: <b>{b.counts?.transactions ?? 0}</b> &bull; Docs: <b>{b.counts?.customerDocuments ?? 0}</b>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap">{formatBytes(b.sizeBytes)}</td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${b.status === 'Success' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                        {b.status}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">{b.createdByName || 'System'}</td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={handleCreateBackup}
                        className="btn-secondary h-7 px-2.5 text-[11px]"
                      >
                        <Download className="w-3 h-3" /> Export Snapshot
                      </button>
                      <button
                        onClick={() => handleRestore(b)}
                        disabled={restoringId === b._id || b.status !== 'Success'}
                        className="btn-primary h-7 px-2.5 text-[11px]"
                      >
                        <RotateCcw className="w-3 h-3" /> {restoringId === b._id ? 'Restoring...' : 'Restore'}
                      </button>
                      <button onClick={() => handleDelete(b)} className="btn-danger h-7 px-2 text-[11px]" title="Delete Old Backup">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Data Export Center */}
      <div className="card-premium p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-royal-800">Admin Data Export Center (Excel, CSV &amp; PDF)</h2>
            <p className="text-xs text-slate-500">Sensitive identity numbers are masked by default in all exports.</p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-amber-900 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSensitiveExport}
              onChange={(e) => setIncludeSensitiveExport(e.target.checked)}
            />
            Include Unmasked ID Numbers (Admin Audited Export)
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {EXPORT_DATASETS.map((ds) => {
            const qs = includeSensitiveExport ? '?includeSensitive=true' : '';
            return (
              <div key={ds.key} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-3">
                <div className="font-bold text-sm text-royal-800">{ds.label}</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => exportDatasetFromSupabase(ds.key, 'excel', { includeSensitive: includeSensitiveExport })}
                    className="btn-gold h-8 px-2.5 text-xs flex-1"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => exportDatasetFromSupabase(ds.key, 'csv', { includeSensitive: includeSensitiveExport })}
                    className="btn-secondary h-8 px-2.5 text-xs flex-1"
                  >
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => exportDatasetFromSupabase(ds.key, 'pdf', { includeSensitive: includeSensitiveExport })}
                    className="btn-primary h-8 px-2.5 text-xs flex-1"
                  >
                    <FileDown className="w-3.5 h-3.5" /> PDF
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
