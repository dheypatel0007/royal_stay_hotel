import React, { useEffect, useState, useCallback } from 'react';
import {
  FolderLock,
  Upload,
  Eye,
  Download,
  CheckCircle2,
  XCircle,
  Trash2,
  ShieldCheck,
  X,
  FileText,
} from 'lucide-react';
import { apiFetch, formatDate, formatDateTime, formatMoney, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import SearchBar from '../components/SearchBar';
import { PaginationBar, SortHeader, useTableState } from '../components/Pagination';

const DATE_RANGES = [
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: '3m', label: 'Last 3 Months' },
  { key: '6m', label: 'Last 6 Months' },
  { key: '1y', label: 'Last 1 Year' },
  { key: '2y', label: 'Last 2 Years' },
  { key: 'all', label: 'All Records' },
  { key: 'custom', label: 'Custom Date Range' },
];

const PERMITTED_DOC_TYPES = ['PAN Card', 'Passport', 'Driving Licence', 'Voter ID', 'Other Government ID'];

export default function CustomerDocumentVaultPage() {
  const { user, settings, showToast } = useAuth();
  const [range, setRange] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [q, setQ] = useState('');

  const [documents, setDocuments] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [aadhaarAuth, setAadhaarAuth] = useState(false);
  const [loading, setLoading] = useState(true);

  // Upload Modal
  const [showUpload, setShowUpload] = useState(false);
  const [upCustId, setUpCustId] = useState('');
  const [upDocType, setUpDocType] = useState('PAN Card');
  const [upFile, setUpFile] = useState(null);
  const [upConsent, setUpConsent] = useState(false);
  const [upPurpose, setUpPurpose] = useState('Guest Identity Verification & Statutory Hotel Register');
  const [uploading, setUploading] = useState(false);

  // Document & Customer Full Viewer Modal
  const [viewer, setViewer] = useState(null); // { doc, customerDetail, signedUrl }

  const loadVault = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ range, q });
      if (range === 'custom') {
        if (startDate) p.set('startDate', startDate);
        if (endDate) p.set('endDate', endDate);
      }
      if (docTypeFilter) p.set('documentType', docTypeFilter);
      if (statusFilter) p.set('verificationStatus', statusFilter);

      const [res, custs] = await Promise.all([
        apiFetch(`/api/documents?${p.toString()}`),
        apiFetch('/api/customers'),
      ]);
      setDocuments(res.documents || []);
      setAadhaarAuth(Boolean(res.aadhaarLegalAuthorization));
      setCustomers(custs);
      if (custs[0] && !upCustId) setUpCustId(custs[0]._id);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate, docTypeFilter, statusFilter, q, upCustId, showToast]);

  useEffect(() => {
    loadVault();
  }, [loadVault]);

  const table = useTableState(documents, 'uploadDate', 'desc', 10);

  async function handleUpload(e) {
    e.preventDefault();
    if (!upCustId || !upFile) {
      showToast('Select a customer and choose a JPG, PNG, or PDF file.', 'error');
      return;
    }
    if (!upConsent) {
      showToast('You must confirm guest consent before storing an identity document.', 'error');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('customerId', upCustId);
      fd.append('documentType', upDocType);
      fd.append('consentObtained', 'true');
      fd.append('consentPurpose', upPurpose);
      fd.append('document', upFile);

      await apiFetch('/api/documents', { method: 'POST', body: fd });
      showToast('Document encrypted (AES-256-GCM) and saved to Private Vault.');
      setShowUpload(false);
      setUpFile(null);
      setUpConsent(false);
      loadVault();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleOpenViewer(doc) {
    try {
      const [signed, customerDetail] = await Promise.all([
        apiFetch(`/api/documents/${doc._id}/signed-url`, { method: 'POST', body: JSON.stringify({ download: false }) }),
        apiFetch(`/api/customers/${doc.customerId}`),
      ]);
      setViewer({ doc, signedUrl: resolveApiUrl(signed.url), customerDetail });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDownload(doc) {
    try {
      const signed = await apiFetch(`/api/documents/${doc._id}/signed-url`, {
        method: 'POST',
        body: JSON.stringify({ download: true }),
      });
      window.open(resolveApiUrl(signed.url), '_blank', 'noopener,noreferrer');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleVerify(doc, verificationStatus) {
    try {
      await apiFetch(`/api/documents/${doc._id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ verificationStatus }),
      });
      showToast(`Document marked ${verificationStatus}.`);
      loadVault();
      if (viewer && viewer.doc._id === doc._id) {
        setViewer((v) => ({ ...v, doc: { ...v.doc, verificationStatus } }));
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDeleteDoc(doc) {
    const reason = window.prompt(`Enter legal/privacy reason to permanently delete ${doc.documentCode} (${doc.customerName}):`);
    if (!reason || !reason.trim()) return;
    try {
      await apiFetch(`/api/documents/${doc._id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      showToast(`Document ${doc.documentCode} permanently deleted and audited.`);
      if (viewer && viewer.doc._id === doc._id) setViewer(null);
      loadVault();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleRunRetentionPurge() {
    if (!window.confirm('Purge only documents whose configured retention period has expired? Active records within retention will not be touched.')) return;
    try {
      const res = await apiFetch('/api/documents/retention/purge-expired', { method: 'POST' });
      showToast(`Retention check complete: ${res.purgedCount} expired document(s) purged.`);
      loadVault();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const uploadOptions = aadhaarAuth ? [...PERMITTED_DOC_TYPES, 'Aadhaar Card'] : PERMITTED_DOC_TYPES;

  return (
    <div className="max-w-[1440px] mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center shrink-0">
            <FolderLock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-royal-800">CUSTOMER DOCUMENT VAULT</h1>
            <p className="text-xs text-slate-500">
              AES-256-GCM encrypted private storage for permitted guest identity documents & temporary signed viewing.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user?.role === 'ADMIN' && (
            <button onClick={handleRunRetentionPurge} className="btn-secondary h-9 px-3 text-xs">
              <ShieldCheck className="w-4 h-4 text-emerald-700" /> Run Retention Check
            </button>
          )}
          <button onClick={() => setShowUpload(true)} className="btn-gold h-9 px-3.5 text-xs">
            <Upload className="w-4 h-4" /> Upload Permitted Document
          </button>
        </div>
      </div>

      {/* Compliance Notice */}
      <div className="p-3 rounded-xl bg-royal-50 border border-royal-100 text-xs text-royal-900 flex flex-wrap items-center justify-between gap-2">
        <span>
          <b>UIDAI & Privacy Compliance:</b> {aadhaarAuth ? 'Admin legal authorization active for Aadhaar scans.' : 'Aadhaar photocopy uploads & full Aadhaar storage are disabled. Use Masked Aadhaar (XXXX-XXXX-1234) or upload PAN, Passport, Driving Licence, or Voter ID.'}
        </span>
        <span className="font-semibold text-emerald-700">Encryption at Rest: AES-256-GCM Active</span>
      </div>

      {/* Filters */}
      <div className="card-premium p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {DATE_RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                range === r.key
                  ? 'bg-royal-800 text-gold-400 border-royal-800'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-6">
            <label className="label-text">Search Vault</label>
            <SearchBar
              value={q}
              onChange={setQ}
              placeholder="Search Document ID, Customer ID, Name, Mobile, Room, or Booking ID..."
            />
          </div>
          <div className="lg:col-span-3">
            <label className="label-text">Document Type</label>
            <select className="input-field" value={docTypeFilter} onChange={(e) => setDocTypeFilter(e.target.value)}>
              <option value="">All Document Types</option>
              {[...PERMITTED_DOC_TYPES, 'Aadhaar Card'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-3">
            <label className="label-text">Verification Status</label>
            <select className="input-field" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Verified">Verified</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>
          {range === 'custom' && (
            <>
              <div className="lg:col-span-3">
                <label className="label-text">From Date (IST)</label>
                <input type="date" className="input-field" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div className="lg:col-span-3">
                <label className="label-text">To Date (IST)</label>
                <input type="date" className="input-field" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Vault Table */}
      <div className="card-premium overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="table-header">
              <tr>
                <th className="text-left px-3 py-3 whitespace-nowrap">Doc ID</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <SortHeader label="Customer" sortKey="customerName" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Document Type</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">File / Size</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <SortHeader label="Upload Date" sortKey="uploadDate" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Retention Until</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Uploaded By</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Verification</th>
                <th className="text-right px-3 py-3 whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-500">Loading encrypted document vault...</td>
                </tr>
              ) : table.paged.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-10 text-center text-slate-400">
                    No permitted documents stored in vault yet.
                  </td>
                </tr>
              ) : (
                table.paged.map((d) => (
                  <tr key={d._id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono font-bold text-royal-800 whitespace-nowrap">{d.documentCode}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-bold text-slate-900">{d.customerName}</div>
                      <div className="text-[11px] text-slate-500">{d.mobile} &bull; {d.customerCode}</div>
                    </td>
                    <td className="px-3 py-2.5 font-semibold whitespace-nowrap">{d.documentType}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="truncate max-w-[160px]">{d.originalName}</div>
                      <div className="text-[10px] text-emerald-700 font-semibold">
                        AES-256 &bull; {Math.max(1, Math.round((d.sizeBytes || 0) / 1024))} KB
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{formatDateTime(d.uploadDate)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{d.retentionUntil ? formatDate(d.retentionUntil) : 'Indefinite'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{d.uploadedByName || 'Staff'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                          d.verificationStatus === 'Verified'
                            ? 'bg-emerald-100 text-emerald-800'
                            : d.verificationStatus === 'Rejected'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {d.verificationStatus}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                      <button onClick={() => handleOpenViewer(d)} className="btn-primary h-7 px-2.5 text-[11px]">
                        <Eye className="w-3 h-3" /> View
                      </button>
                      <button onClick={() => handleDownload(d)} className="btn-secondary h-7 px-2 text-[11px]" title="Temporary Download">
                        <Download className="w-3 h-3" />
                      </button>
                      {user?.role === 'ADMIN' && (
                        <button onClick={() => handleDeleteDoc(d)} className="btn-danger h-7 px-2 text-[11px]" title="Legal Delete">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationBar
          page={table.page}
          totalPages={table.totalPages}
          totalItems={table.totalItems}
          pageSize={table.pageSize}
          onPageChange={table.setPage}
          onPageSizeChange={table.setPageSize}
        />
      </div>

      {/* Upload Permitted Document Modal */}
      {showUpload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white">
              <h2 className="font-bold">Upload Permitted Document to Encrypted Vault</h2>
              <button onClick={() => setShowUpload(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleUpload} className="p-5 space-y-4">
              <div>
                <label className="label-text">Select Customer *</label>
                <select className="input-field" required value={upCustId} onChange={(e) => setUpCustId(e.target.value)}>
                  {customers.length === 0 && <option value="">No registered customers yet</option>}
                  {customers.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.fullName} ({c.mobile}) — {c.customerCode || ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text">Permitted Document Type *</label>
                <select className="input-field" value={upDocType} onChange={(e) => setUpDocType(e.target.value)}>
                  {uploadOptions.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text">Document File (JPG, JPEG, PNG, PDF — Max 10 MB) *</label>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                  required
                  className="input-field pt-1.5 text-xs"
                  onChange={(e) => setUpFile(e.target.files?.[0] || null)}
                />
              </div>
              <div>
                <label className="label-text">Collection Purpose</label>
                <input className="input-field" value={upPurpose} onChange={(e) => setUpPurpose(e.target.value)} />
              </div>
              <label className="flex items-start gap-2 text-xs text-slate-700 font-medium cursor-pointer bg-slate-50 p-3 rounded-lg border border-slate-200">
                <input type="checkbox" checked={upConsent} onChange={(e) => setUpConsent(e.target.checked)} className="mt-0.5" />
                <span>I confirm the guest has consented to storing this permitted identity document for check-in verification and statutory records.</span>
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowUpload(false)} className="btn-secondary">Cancel</button>
                <button type="submit" disabled={uploading || !upCustId} className="btn-primary">
                  {uploading ? 'Encrypting & Uploading...' : 'Encrypt & Save to Vault'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Authenticated Document & Full Customer History Viewer Modal */}
      {viewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white shrink-0">
              <div>
                <h2 className="text-base sm:text-lg font-bold">
                  {viewer.doc.documentCode} — {viewer.doc.documentType} ({viewer.customerDetail.fullName})
                </h2>
                <p className="text-[11px] text-slate-300">
                  Temporary signed URL (expires in 120s) &bull; Access logged in Audit Trail
                </p>
              </div>
              <button onClick={() => setViewer(null)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Decrypted Document Preview */}
              <div className="lg:col-span-6 space-y-3">
                <div className="border border-slate-200 rounded-xl bg-slate-100 min-h-[340px] flex items-center justify-center overflow-hidden p-2">
                  {String(viewer.doc.mimeType || '').includes('pdf') ? (
                    <iframe title="Document Preview" src={viewer.signedUrl} className="w-full h-[420px] rounded-lg bg-white" />
                  ) : (
                    <img src={viewer.signedUrl} alt={viewer.doc.documentType} className="max-h-[420px] object-contain rounded-lg" />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-2">
                    <button onClick={() => handleVerify(viewer.doc, 'Verified')} className="btn-success h-8 px-3 text-xs">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Verified
                    </button>
                    <button onClick={() => handleVerify(viewer.doc, 'Rejected')} className="btn-danger h-8 px-3 text-xs">
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                  <button onClick={() => handleDownload(viewer.doc)} className="btn-secondary h-8 px-3 text-xs">
                    <FileText className="w-3.5 h-3.5" /> Download Copy
                  </button>
                </div>
              </div>

              {/* Right: Customer Profile, Booking, Room, Invoices & Payment History */}
              <div className="lg:col-span-6 space-y-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-bold text-royal-800 uppercase">Customer Profile ({viewer.customerDetail.customerCode})</div>
                  <div className="text-sm font-bold text-slate-900">{viewer.customerDetail.fullName}</div>
                  <div>Mobile: <b>{viewer.customerDetail.mobile}</b> {viewer.customerDetail.email ? `• ${viewer.customerDetail.email}` : ''}</div>
                  <div>Address: {viewer.customerDetail.address}, {viewer.customerDetail.city}, {viewer.customerDetail.state}</div>
                  <div>ID: {viewer.customerDetail.idProofType} ({viewer.customerDetail.idProofNumberMasked})</div>
                  <div>Consent: <b>{viewer.customerDetail.consentObtained ? 'Recorded' : 'Pending'}</b> — {viewer.customerDetail.consentPurpose}</div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3 py-2 bg-slate-100 font-bold text-royal-800 uppercase">
                    Booking & Room History ({viewer.customerDetail.bookings?.length || 0})
                  </div>
                  <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto">
                    {(viewer.customerDetail.bookings || []).length === 0 ? (
                      <div className="p-3 text-slate-400">No bookings yet.</div>
                    ) : (
                      viewer.customerDetail.bookings.map((b) => (
                        <div key={b._id} className="px-3 py-2 flex justify-between">
                          <span><b>{b.bookingCode}</b> &bull; Room {b.roomNumber} ({b.status})</span>
                          <span>{formatDate(b.actualCheckInAt || b.checkInDate)} &rarr; {formatDate(b.actualCheckOutAt || b.expectedCheckOutDate)}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3 py-2 bg-slate-100 font-bold text-royal-800 uppercase">
                    Invoices & Payments ({viewer.customerDetail.invoices?.length || 0} Invoices / {viewer.customerDetail.transactions?.length || 0} Payments)
                  </div>
                  <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto">
                    {(viewer.customerDetail.transactions || []).length === 0 ? (
                      <div className="p-3 text-slate-400">No payments yet.</div>
                    ) : (
                      viewer.customerDetail.transactions.map((t) => (
                        <div key={t._id} className="px-3 py-2 flex justify-between">
                          <span><b>{t.transactionCode}</b> ({t.paymentMethod})</span>
                          <span className="font-bold text-emerald-700">{formatMoney(t.amount, settings.currencySymbol)}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
