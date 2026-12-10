import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  IdCard,
  Eye,
  ShieldCheck,
  FileText,
  Lock,
  X,
  Edit,
  History,
  Upload,
  RefreshCw,
  Trash2,
  Download,
  CheckCircle2,
  XCircle,
  Loader2,
} from 'lucide-react';
import { apiFetch, apiUploadWithProgress, formatDate, formatDateTime, getToken, resolveApiUrl } from '../lib/api';
import { ID_PROOF_OPTIONS, isAadhaarOption } from '../lib/idProofValidator';
import { useAuth } from '../context/AuthContext';
import SearchBar from '../components/SearchBar';
import CustomerFormModal from '../components/CustomerFormModal';
import DocumentUploadZone from '../components/DocumentUploadZone';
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

export default function CustomerIdRecordsPage() {
  const { user, settings, showToast } = useAuth();
  const [range, setRange] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [idType, setIdType] = useState('');
  const [docStatus, setDocStatus] = useState('all');
  const [q, setQ] = useState('');
  const [records, setRecords] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [policy, setPolicy] = useState({
    idProofRetentionDays: 730,
    idProofAutoPurgeEnabled: false,
    idProofAuthorizedRoles: ['ADMIN', 'RECEPTIONIST'],
    aadhaarLegalAuthorization: false,
  });
  const [loading, setLoading] = useState(true);
  const [revealedMap, setRevealedMap] = useState({});
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [editingCustomer, setEditingCustomer] = useState(null);

  // Upload / Replace Document Modal
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadCustId, setUploadCustId] = useState('');
  const [replacingDoc, setReplacingDoc] = useState(null);
  const [uploadDocType, setUploadDocType] = useState('Aadhaar Card');
  const [uploadAadhaarMask, setUploadAadhaarMask] = useState('Masked');
  const [uploadFiles, setUploadFiles] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');
  const uploadLockRef = useRef(false);

  // Secure In-Memory Blob Preview State
  const [previewDoc, setPreviewDoc] = useState(null); // { doc, blobUrl, mimeType }
  const [loadingPreview, setLoadingPreview] = useState(false);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ range, q, docStatus });
      if (idType) params.set('idType', idType);
      if (range === 'custom') {
        if (startDate) params.set('startDate', startDate);
        if (endDate) params.set('endDate', endDate);
      }
      const [res, custList] = await Promise.all([
        apiFetch(`/api/customers/id-proof-records?${params.toString()}`),
        apiFetch('/api/customers'),
      ]);
      setRecords(res.records || []);
      if (res.retentionPolicy) setPolicy(res.retentionPolicy);
      setCustomers(Array.isArray(custList) ? custList : []);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate, idType, docStatus, q, showToast]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  useEffect(() => {
    return () => {
      if (previewDoc?.blobUrl) URL.revokeObjectURL(previewDoc.blobUrl);
    };
  }, [previewDoc]);

  const table = useTableState(records, 'registrationDate', 'desc', 10);
  const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);
  const authorizedRoles = policy.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'];
  const isAuthorizedForDocs =
    isAdmin || authorizedRoles.includes(user?.role);
  const canEdit = ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'].includes(user?.role);
  const aadhaarAuth = Boolean(policy.aadhaarLegalAuthorization ?? settings?.aadhaarLegalAuthorization);

  function closePreview() {
    if (previewDoc?.blobUrl) {
      URL.revokeObjectURL(previewDoc.blobUrl);
    }
    setPreviewDoc(null);
  }

  async function fetchDocumentBlob(urlPath) {
    const token = getToken();
    const res = await fetch(resolveApiUrl(urlPath), {
      method: 'GET',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = 'Unable to retrieve identity document.';
      try {
        const json = await res.json();
        if (json?.message) msg = json.message;
      } catch {
        // ignore parse error
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    return {
      blobUrl: URL.createObjectURL(blob),
      mimeType: res.headers.get('content-type') || blob.type || '',
    };
  }

  async function handlePreviewCustomerLatest(rec) {
    try {
      const detail = await apiFetch(`/api/customers/${rec.customerId}`);
      setSelectedCustomer({ ...detail, activeRecord: rec });
      if (detail.documents?.[0]) {
        await handlePreviewDoc(detail._id, detail.documents[0]);
      } else if (detail.idDocumentPath) {
        setLoadingPreview(true);
        closePreview();
        const { blobUrl, mimeType } = await fetchDocumentBlob(`/api/customers/${detail._id}/document`);
        setPreviewDoc({
          doc: {
            _id: 'legacy',
            originalName: detail.idDocumentOriginalName || `${detail.customerCode}-id`,
            documentType: detail.idProofType,
            mimeType: detail.idDocumentMimeType || mimeType,
          },
          customerId: detail._id,
          blobUrl,
          mimeType: detail.idDocumentMimeType || mimeType,
        });
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handlePreviewDoc(customerId, doc) {
    setLoadingPreview(true);
    closePreview();
    try {
      const urlPath =
        doc._id === 'legacy'
          ? `/api/customers/${customerId}/document`
          : `/api/customers/${customerId}/documents/${doc._id}/file`;
      const { blobUrl, mimeType } = await fetchDocumentBlob(urlPath);
      setPreviewDoc({ doc, customerId, blobUrl, mimeType: doc.mimeType || mimeType });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleDownloadDoc(customerId, doc) {
    try {
      const urlPath =
        doc?._id && doc._id !== 'legacy'
          ? `/api/customers/${customerId}/documents/${doc._id}/file?download=1`
          : `/api/customers/${customerId}/document?download=1`;
      const { blobUrl } = await fetchDocumentBlob(urlPath);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = doc?.originalName || `id-document-${customerId}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleRevealId(customerId) {
    try {
      const res = await apiFetch(`/api/customers/${customerId}/reveal-id`, { method: 'POST' });
      setRevealedMap((prev) => ({ ...prev, [customerId]: res.idProofNumber }));
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleInspectCustomer(customerId, rec = null) {
    closePreview();
    try {
      const detail = await apiFetch(`/api/customers/${customerId}`);
      setSelectedCustomer({ ...detail, activeRecord: rec });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleOpenEdit(customerId) {
    try {
      const detail = await apiFetch(`/api/customers/${customerId}`);
      setEditingCustomer(detail);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function openUploadModal({ customerId = '', doc = null, docType = 'Aadhaar Card' } = {}) {
    setReplacingDoc(doc);
    setUploadCustId(customerId || customers[0]?._id || '');
    const initialType = doc?.documentType || docType || 'Aadhaar Card';
    setUploadDocType(initialType === 'Other' ? 'Other Government ID' : initialType);
    setUploadAadhaarMask(
      doc?.aadhaarMaskStatus === 'Non-Masked' || initialType === 'Non-Masked Aadhaar'
        ? 'Non-Masked'
        : 'Masked'
    );
    setUploadFiles([]);
    setUploadProgress(0);
    setUploadError('');
    setUploadSuccess('');
    setShowUploadModal(true);
  }

  async function handleUploadSubmit(e) {
    e.preventDefault();
    if (uploading || uploadLockRef.current) return;

    setUploadError('');
    setUploadSuccess('');

    if (!uploadCustId) {
      setUploadError('Please select a customer.');
      return;
    }
    if (uploadFiles.length === 0) {
      setUploadError('Please select at least one identity document file to upload.');
      return;
    }

    const effectiveMask = !isAadhaarOption(uploadDocType)
      ? 'Not Applicable'
      : uploadDocType === 'Masked Aadhaar'
      ? 'Masked'
      : uploadDocType === 'Non-Masked Aadhaar'
      ? 'Non-Masked'
      : uploadAadhaarMask;

    if (effectiveMask === 'Non-Masked' && !aadhaarAuth) {
      setUploadError(
        'Non-Masked Aadhaar uploads require Admin Legal Authorization in Settings. Select Masked Aadhaar instead.'
      );
      return;
    }

    uploadLockRef.current = true;
    setUploading(true);
    setUploadProgress(0);

    try {
      const fd = new FormData();
      fd.append('documentType', uploadDocType);
      fd.append('aadhaarMaskStatus', effectiveMask);

      if (replacingDoc) {
        fd.append('document', uploadFiles[0]);
        await apiUploadWithProgress(
          `/api/customers/${uploadCustId}/documents/${replacingDoc._id}`,
          fd,
          { method: 'PUT', onProgress: (pct) => setUploadProgress(pct) }
        );
      } else {
        for (const f of uploadFiles) {
          fd.append('documents', f);
        }
        await apiUploadWithProgress(`/api/customers/${uploadCustId}/documents`, fd, {
          method: 'POST',
          onProgress: (pct) => setUploadProgress(pct),
        });
      }

      const msg = replacingDoc
        ? `Replaced ${replacingDoc.documentCode} securely with AES-256 encryption.`
        : `Uploaded ${uploadFiles.length} identity document(s) securely.`;
      setUploadSuccess(msg);
      showToast(msg);
      setShowUploadModal(false);
      await loadRecords();
      if (selectedCustomer && String(selectedCustomer._id) === String(uploadCustId)) {
        const refreshed = await apiFetch(`/api/customers/${uploadCustId}`);
        setSelectedCustomer((prev) => (prev ? { ...refreshed, activeRecord: prev.activeRecord } : null));
      }
    } catch (err) {
      setUploadError(err.message || 'Document upload failed. Please try again.');
    } finally {
      uploadLockRef.current = false;
      setUploading(false);
    }
  }

  async function handleVerifyDoc(customerId, docId, verificationStatus) {
    try {
      await apiFetch(`/api/customers/${customerId}/documents/${docId}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ verificationStatus }),
      });
      showToast(`Marked document as ${verificationStatus}.`);
      const refreshed = await apiFetch(`/api/customers/${customerId}`);
      setSelectedCustomer((prev) => (prev ? { ...refreshed, activeRecord: prev.activeRecord } : null));
      loadRecords();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDeleteDoc(customerId, doc) {
    const reason = window.prompt(
      `ADMIN ACTION: Enter reason for permanently removing ${doc.documentCode} (${doc.documentType}):`
    );
    if (!reason || !reason.trim()) return;
    try {
      await apiFetch(`/api/customers/${customerId}/documents/${doc._id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      showToast(`Removed ${doc.documentCode} (${doc.documentType}).`);
      if (previewDoc?.doc?._id === doc._id) closePreview();
      const refreshed = await apiFetch(`/api/customers/${customerId}`);
      setSelectedCustomer((prev) => (prev ? { ...refreshed, activeRecord: prev.activeRecord } : null));
      loadRecords();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const retentionLabel =
    Number(policy.idProofRetentionDays) === 0
      ? 'Indefinite'
      : `${Math.round((Number(policy.idProofRetentionDays) || 730) / 365)} Year(s)`;

  return (
    <div className="max-w-[1440px] mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center shrink-0">
            <IdCard className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-royal-800">CUSTOMER ID PROOF RECORDS</h1>
            <p className="text-xs text-slate-500">
              AES-256 encrypted guest identity archive linked to booking history. ID numbers are masked by default.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            Retention: {retentionLabel} &bull; Auto-Delete: {policy.idProofAutoPurgeEnabled ? 'On' : 'Off'}
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => openUploadModal()}
              className="btn-gold h-9 px-3.5 text-xs"
            >
              <Upload className="w-4 h-4" /> Upload Identity Document
            </button>
          )}
        </div>
      </div>

      {/* Filters & Search */}
      <div className="card-premium p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {DATE_RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                range === r.key
                  ? 'bg-royal-800 text-gold-400 border-royal-800 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-6">
            <label className="label-text">Search Archive</label>
            <SearchBar
              value={q}
              onChange={setQ}
              placeholder={
                isAuthorizedForDocs
                  ? 'Search Name, Mobile, ID Type, ID Number, Booking ID, or Room...'
                  : 'Search Name, Mobile, ID Type, Booking ID, or Room...'
              }
            />
          </div>
          <div className="lg:col-span-3">
            <label className="label-text">ID Proof Type</label>
            <select className="input-field" value={idType} onChange={(e) => setIdType(e.target.value)}>
              <option value="">All ID Types</option>
              {ID_PROOF_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-3">
            <label className="label-text">Document Status</label>
            <select className="input-field" value={docStatus} onChange={(e) => setDocStatus(e.target.value)}>
              <option value="all">All Statuses</option>
              <option value="uploaded">Document Uploaded</option>
              <option value="missing">Not Uploaded</option>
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

      {/* Table */}
      <div className="card-premium overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="table-header">
              <tr>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <SortHeader label="Reg. Date" sortKey="registrationDate" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <SortHeader label="Customer Name" sortKey="customerName" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Mobile</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">ID / Document Type</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">ID Number (Masked)</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Room / Booking</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Upload Date</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Document Status</th>
                <th className="text-right px-3 py-3 whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-500">Loading ID proof records...</td>
                </tr>
              ) : table.paged.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-10 text-center text-slate-400">
                    No customer ID proof records match your selected date range or search.
                  </td>
                </tr>
              ) : (
                table.paged.map((r) => {
                  const unmasked = revealedMap[r.customerId];
                  return (
                    <tr key={r.recordKey} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 whitespace-nowrap">{formatDate(r.registrationDate)}</td>
                      <td className="px-3 py-2.5 font-bold text-slate-900 whitespace-nowrap">{r.customerName}</td>
                      <td className="px-3 py-2.5 font-semibold whitespace-nowrap">{r.mobile}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-800">{r.documentType || r.idProofType}</div>
                        {r.latestDocument?.aadhaarMaskStatus && r.latestDocument.aadhaarMaskStatus !== 'Not Applicable' && (
                          <span className="text-[10px] text-slate-500">{r.latestDocument.aadhaarMaskStatus}</span>
                        )}
                        {r.idProofExceptionApproved && (
                          <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">EX</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                        <span>{unmasked || r.idProofNumberMasked}</span>
                        {isAuthorizedForDocs && !unmasked && (
                          <button
                            onClick={() => handleRevealId(r.customerId)}
                            className="ml-2 text-[11px] font-sans font-bold text-royal-700 underline"
                          >
                            Reveal
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-bold text-royal-800">
                          {r.roomNumber === '-' ? '-' : `Room ${r.roomNumber}`}
                        </div>
                        <div className="text-[11px] text-slate-500">{r.bookingCode}</div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                        {r.documentUploadDate ? formatDate(r.documentUploadDate) : '-'}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {r.hasDocument ? (
                          isAuthorizedForDocs ? (
                            <button
                              type="button"
                              onClick={() => handlePreviewCustomerLatest(r)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold hover:bg-emerald-200 transition-colors"
                            >
                              <FileText className="w-3 h-3" />
                              {r.documentsCount > 1 ? `${r.documentsCount} Files (Open)` : 'Uploaded (Open)'}
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                              <Lock className="w-3 h-3" /> Restricted
                            </span>
                          )
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold">Not Uploaded</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openUploadModal({ customerId: r.customerId, docType: r.idProofType })}
                            className="btn-gold h-7 px-2 text-[11px]"
                            title="Upload ID Document(s)"
                          >
                            <Upload className="w-3 h-3" /> Upload
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleInspectCustomer(r.customerId, r)}
                          className="btn-secondary h-7 px-2 text-[11px]"
                          title="View Details, Documents & History"
                        >
                          <Eye className="w-3 h-3" /> View
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(r.customerId)}
                            className="btn-secondary h-7 px-2 text-[11px]"
                            title="Edit Record"
                          >
                            <Edit className="w-3 h-3" /> Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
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

      {/* Customer, ID Proof Documents & Booking History Modal */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto border border-slate-200">
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 bg-royal-800 text-white sticky top-0 z-10">
              <div>
                <h2 className="text-base sm:text-lg font-bold">{selectedCustomer.fullName} — ID Proof Records &amp; Documents</h2>
                <p className="text-xs text-slate-300">
                  Registered: {formatDate(selectedCustomer.createdAt)} &bull; Mobile: {selectedCustomer.mobile}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  closePreview();
                  setSelectedCustomer(null);
                }}
                className="p-1.5 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-1">
                  <div className="font-bold text-royal-800 uppercase">Identity Verification</div>
                  <div>Registered ID Type: <b>{selectedCustomer.idProofType}</b></div>
                  <div>
                    ID Number: <b className="font-mono">{revealedMap[selectedCustomer._id] || selectedCustomer.idProofNumberMasked}</b>
                    {isAuthorizedForDocs && !revealedMap[selectedCustomer._id] && (
                      <button onClick={() => handleRevealId(selectedCustomer._id)} className="ml-2 text-royal-700 font-bold underline">
                        Reveal Full Number
                      </button>
                    )}
                  </div>
                  {selectedCustomer.idProofExceptionApproved && (
                    <div className="text-amber-800 font-semibold">
                      Admin Exception: {selectedCustomer.idProofExceptionReason}
                    </div>
                  )}
                  <div>Nationality: {selectedCustomer.nationality}</div>
                </div>
                <div className="space-y-1">
                  <div className="font-bold text-royal-800 uppercase">Guest Address &amp; Contact</div>
                  <div>{selectedCustomer.address}</div>
                  <div>{selectedCustomer.city}, {selectedCustomer.state} - {selectedCustomer.pinCode}</div>
                  {selectedCustomer.email && <div>Email: {selectedCustomer.email}</div>}
                </div>
              </div>

              {/* Uploaded Identity Documents Section */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-royal-800 uppercase flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-gold-600" />
                    Uploaded Identity Documents ({selectedCustomer.documents?.length || (selectedCustomer.idDocumentPath ? 1 : 0)})
                  </h3>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openUploadModal({ customerId: selectedCustomer._id, docType: selectedCustomer.idProofType })}
                      className="btn-gold h-8 px-3 text-xs"
                    >
                      <Upload className="w-3.5 h-3.5" /> Add / Upload Documents
                    </button>
                  )}
                </div>

                {!isAuthorizedForDocs ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-rose-700 font-semibold flex items-center gap-2">
                    <Lock className="w-4 h-4" /> Viewing identity documents is restricted to authorized roles ({authorizedRoles.join(', ')}).
                  </div>
                ) : (selectedCustomer.documents || []).length === 0 && !selectedCustomer.idDocumentPath ? (
                  <div className="p-5 rounded-xl border border-dashed border-slate-300 text-center text-slate-400">
                    No identity documents uploaded for this customer yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(selectedCustomer.documents || []).map((doc) => (
                      <div key={doc._id} className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">{doc.documentType}</span>
                            {doc.aadhaarMaskStatus && doc.aadhaarMaskStatus !== 'Not Applicable' && (
                              <span className="px-2 py-0.5 rounded-full bg-royal-50 text-royal-800 font-semibold text-[10px]">
                                {doc.aadhaarMaskStatus}
                              </span>
                            )}
                            <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                              doc.verificationStatus === 'Verified'
                                ? 'bg-emerald-100 text-emerald-800'
                                : doc.verificationStatus === 'Rejected'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}>
                              {doc.verificationStatus || 'Pending'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 truncate">
                            {doc.originalName} ({doc.fileFormat || 'File'}) &bull; Uploaded {formatDateTime(doc.uploadDate)}
                            {doc.uploadedByName ? ` by ${doc.uploadedByName}` : ''}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePreviewDoc(selectedCustomer._id, doc)}
                            className="btn-primary h-7 px-2.5 text-[11px]"
                          >
                            <Eye className="w-3 h-3" /> Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadDoc(selectedCustomer._id, doc)}
                            className="btn-secondary h-7 px-2.5 text-[11px]"
                          >
                            <Download className="w-3 h-3" /> Download
                          </button>
                          {canEdit && doc.verificationStatus !== 'Verified' && (
                            <button
                              type="button"
                              onClick={() => handleVerifyDoc(selectedCustomer._id, doc._id, 'Verified')}
                              className="btn-success h-7 px-2 text-[11px]"
                              title="Mark Verified"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Verify
                            </button>
                          )}
                          {canEdit && doc.verificationStatus !== 'Rejected' && (
                            <button
                              type="button"
                              onClick={() => handleVerifyDoc(selectedCustomer._id, doc._id, 'Rejected')}
                              className="btn-secondary h-7 px-2 text-[11px] text-rose-700"
                              title="Mark Rejected"
                            >
                              <XCircle className="w-3 h-3" />
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openUploadModal({ customerId: selectedCustomer._id, doc })}
                              className="btn-secondary h-7 px-2.5 text-[11px]"
                              title="Replace Document"
                            >
                              <RefreshCw className="w-3 h-3" /> Replace
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteDoc(selectedCustomer._id, doc)}
                              className="btn-danger h-7 px-2 text-[11px]"
                              title="Admin Remove Document"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Live Encrypted Preview Panel */}
                {loadingPreview && (
                  <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center gap-2 text-royal-800 font-semibold">
                    <Loader2 className="w-4 h-4 animate-spin" /> Decrypting secure document preview...
                  </div>
                )}

                {!loadingPreview && previewDoc && (
                  <div className="rounded-xl border border-royal-200 bg-slate-50 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-royal-800">
                        Preview: {previewDoc.doc.originalName} ({previewDoc.doc.documentType})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDownloadDoc(previewDoc.customerId, previewDoc.doc)}
                          className="btn-secondary h-7 px-2.5 text-[11px]"
                        >
                          <Download className="w-3 h-3" /> Download
                        </button>
                        <button
                          type="button"
                          onClick={closePreview}
                          className="btn-secondary h-7 px-2.5 text-[11px]"
                        >
                          Close Preview
                        </button>
                      </div>
                    </div>
                    {String(previewDoc.mimeType || '').includes('pdf') ? (
                      <iframe
                        title="Identity Document PDF Preview"
                        src={previewDoc.blobUrl}
                        className="w-full h-[420px] rounded-lg border border-slate-200 bg-white"
                      />
                    ) : String(previewDoc.mimeType || '').includes('heic') || String(previewDoc.mimeType || '').includes('heif') ? (
                      <div className="p-6 text-center bg-white rounded-lg border border-slate-200 text-slate-600 space-y-2">
                        <p className="font-semibold">HEIC preview is not natively rendered by this desktop browser.</p>
                        <button
                          type="button"
                          onClick={() => handleDownloadDoc(previewDoc.customerId, previewDoc.doc)}
                          className="btn-primary h-8 px-3 text-xs"
                        >
                          <Download className="w-3.5 h-3.5" /> Download HEIC File
                        </button>
                      </div>
                    ) : (
                      <img
                        src={previewDoc.blobUrl}
                        alt={previewDoc.doc.originalName}
                        className="max-h-[420px] mx-auto rounded-lg border border-slate-200 bg-white object-contain"
                      />
                    )}
                  </div>
                )}
              </div>

              <div>
                <h3 className="font-bold text-royal-800 uppercase mb-2 flex items-center gap-1.5">
                  <History className="w-4 h-4 text-gold-600" />
                  Booking History ({selectedCustomer.bookings?.length || 0})
                </h3>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-52 overflow-y-auto">
                  {(selectedCustomer.bookings || []).length === 0 ? (
                    <div className="p-4 text-center text-slate-400">No bookings linked yet.</div>
                  ) : (
                    selectedCustomer.bookings.map((b) => (
                      <div key={b._id} className="px-3 py-2 flex flex-wrap justify-between gap-2">
                        <span>
                          <b>{b.bookingCode}</b> &bull; Room {b.roomNumber} ({b.status})
                        </span>
                        <span className="text-slate-600">
                          {formatDate(b.actualCheckInAt || b.checkInDate)} &rarr; {formatDate(b.actualCheckOutAt || b.expectedCheckOutDate)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upload / Replace Identity Documents Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto border border-slate-200">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white rounded-t-2xl sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <Upload className="w-5 h-5 text-gold-400" />
                <h2 className="text-base font-bold">
                  {replacingDoc ? `Replace Document (${replacingDoc.documentCode})` : 'Upload Customer Identity Document'}
                </h2>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => setShowUploadModal(false)}
                className="p-1.5 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="label-text">Customer <span className="text-red-600">*</span></label>
                  <select
                    className="input-field"
                    disabled={Boolean(replacingDoc)}
                    value={uploadCustId}
                    onChange={(e) => {
                      setUploadCustId(e.target.value);
                      setUploadError('');
                    }}
                  >
                    <option value="">Select Customer</option>
                    {customers.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.fullName} ({c.mobile})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="label-text">Document Type <span className="text-red-600">*</span></label>
                  <select
                    className="input-field"
                    value={uploadDocType}
                    onChange={(e) => {
                      const next = e.target.value;
                      setUploadDocType(next);
                      if (next === 'Masked Aadhaar') setUploadAadhaarMask('Masked');
                      else if (next === 'Non-Masked Aadhaar') setUploadAadhaarMask('Non-Masked');
                      setUploadError('');
                    }}
                  >
                    {ID_PROOF_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {uploadDocType === 'Aadhaar Card' && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="font-bold text-slate-700">Aadhaar Document Version</div>
                  <div className="flex flex-wrap gap-4 font-semibold">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="idRecordAadhaarMask"
                        checked={uploadAadhaarMask === 'Masked'}
                        onChange={() => {
                          setUploadAadhaarMask('Masked');
                          setUploadError('');
                        }}
                      />
                      Masked Aadhaar (UIDAI Compliant)
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="idRecordAadhaarMask"
                        checked={uploadAadhaarMask === 'Non-Masked'}
                        onChange={() => {
                          setUploadAadhaarMask('Non-Masked');
                          setUploadError('');
                        }}
                      />
                      Non-Masked Aadhaar {aadhaarAuth ? '(Legally Authorized)' : '(Requires Admin Setting)'}
                    </label>
                  </div>
                </div>
              )}

              <DocumentUploadZone
                files={uploadFiles}
                onFilesChange={(next) => {
                  setUploadFiles(next);
                  setUploadError('');
                  setUploadSuccess('');
                }}
                error={uploadError}
                onError={(msg) => setUploadError(msg)}
                existingName={replacingDoc?.originalName || ''}
                multiple={!replacingDoc}
                uploading={uploading}
                progress={uploadProgress}
                successMessage={uploadSuccess}
              />

              <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setShowUploadModal(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading || uploadFiles.length === 0}
                  className="btn-primary"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Uploading...
                    </>
                  ) : replacingDoc ? (
                    'Replace Encrypted Document'
                  ) : (
                    `Upload ${uploadFiles.length > 1 ? `${uploadFiles.length} Documents` : 'Document'}`
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingCustomer && (
        <CustomerFormModal
          initialData={editingCustomer}
          onClose={() => setEditingCustomer(null)}
          onSaved={() => {
            setEditingCustomer(null);
            loadRecords();
          }}
        />
      )}
    </div>
  );
}
