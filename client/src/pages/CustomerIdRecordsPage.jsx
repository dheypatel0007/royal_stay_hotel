import React, { useEffect, useState, useCallback } from 'react';
import { IdCard, Eye, ShieldCheck, FileText, Lock, X, Edit, History } from 'lucide-react';
import { apiFetch, authUrl, formatDate } from '../lib/api';
import { ID_PROOF_OPTIONS } from '../lib/idProofValidator';
import { useAuth } from '../context/AuthContext';
import SearchBar from '../components/SearchBar';
import CustomerFormModal from '../components/CustomerFormModal';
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
  const { user, showToast } = useAuth();
  const [range, setRange] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [idType, setIdType] = useState('');
  const [docStatus, setDocStatus] = useState('all');
  const [q, setQ] = useState('');
  const [records, setRecords] = useState([]);
  const [policy, setPolicy] = useState({ idProofRetentionDays: 730, idProofAutoPurgeEnabled: false, idProofAuthorizedRoles: ['ADMIN', 'RECEPTIONIST'] });
  const [loading, setLoading] = useState(true);
  const [revealedMap, setRevealedMap] = useState({});
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [editingCustomer, setEditingCustomer] = useState(null);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ range, q, docStatus });
      if (idType) params.set('idType', idType);
      if (range === 'custom') {
        if (startDate) params.set('startDate', startDate);
        if (endDate) params.set('endDate', endDate);
      }
      const res = await apiFetch(`/api/customers/id-proof-records?${params.toString()}`);
      setRecords(res.records || []);
      if (res.retentionPolicy) setPolicy(res.retentionPolicy);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate, idType, docStatus, q, showToast]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const table = useTableState(records, 'registrationDate', 'desc', 10);
  const isAuthorizedForDocs = (policy.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST']).includes(user?.role);
  const canEdit = ['ADMIN', 'RECEPTIONIST'].includes(user?.role);

  async function handleRevealId(customerId) {
    try {
      const res = await apiFetch(`/api/customers/${customerId}/reveal-id`, { method: 'POST' });
      setRevealedMap((prev) => ({ ...prev, [customerId]: res.idProofNumber }));
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleInspectCustomer(customerId, rec = null) {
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
              Long-term guest identity archive linked to booking history. ID numbers are masked by default.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
          Retention: {retentionLabel} &bull; Auto-Delete: {policy.idProofAutoPurgeEnabled ? 'On' : 'Off'}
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
                <th className="text-left px-3 py-3 whitespace-nowrap">ID Proof Type</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">ID Number (Masked)</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Room</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Booking ID</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Check-In</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Check-Out</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Document Status</th>
                <th className="text-right px-3 py-3 whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={11} className="p-8 text-center text-slate-500">Loading ID proof records...</td>
                </tr>
              ) : table.paged.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-10 text-center text-slate-400">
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
                        {r.idProofType}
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
                      <td className="px-3 py-2.5 font-bold text-royal-800 whitespace-nowrap">
                        {r.roomNumber === '-' ? '-' : `Room ${r.roomNumber}`}
                      </td>
                      <td className="px-3 py-2.5 font-semibold whitespace-nowrap">{r.bookingCode}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{formatDate(r.checkInDate)}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{formatDate(r.checkOutDate)}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {r.hasDocument ? (
                          isAuthorizedForDocs ? (
                            <a
                              href={authUrl(`/api/customers/${r.customerId}/document`)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold hover:bg-emerald-200"
                            >
                              <FileText className="w-3 h-3" /> Uploaded (Open)
                            </a>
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
                        <button
                          onClick={() => handleInspectCustomer(r.customerId, r)}
                          className="btn-secondary h-7 px-2 text-[11px]"
                          title="View Details & History"
                        >
                          <Eye className="w-3 h-3" /> View
                        </button>
                        {canEdit && (
                          <button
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

      {/* Customer & ID Proof Details + Booking History Modal */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 bg-royal-800 text-white sticky top-0">
              <div>
                <h2 className="text-base sm:text-lg font-bold">{selectedCustomer.fullName} — ID Proof & History</h2>
                <p className="text-xs text-slate-300">
                  Registered: {formatDate(selectedCustomer.createdAt)} &bull; Mobile: {selectedCustomer.mobile}
                </p>
              </div>
              <button onClick={() => setSelectedCustomer(null)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-1">
                  <div className="font-bold text-royal-800 uppercase">Identity Verification</div>
                  <div>ID Proof Type: <b>{selectedCustomer.idProofType}</b></div>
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
                  <div className="font-bold text-royal-800 uppercase">Guest Address & Document</div>
                  <div>{selectedCustomer.address}</div>
                  <div>{selectedCustomer.city}, {selectedCustomer.state} - {selectedCustomer.pinCode}</div>
                  {selectedCustomer.email && <div>Email: {selectedCustomer.email}</div>}
                  <div className="pt-2">
                    {selectedCustomer.idDocumentPath ? (
                      isAuthorizedForDocs ? (
                        <a
                          href={authUrl(`/api/customers/${selectedCustomer._id}/document`)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-primary h-8 px-3 text-xs inline-flex"
                        >
                          <FileText className="w-3.5 h-3.5" /> Open Uploaded Document
                        </a>
                      ) : (
                        <span className="text-rose-700 font-semibold">Restricted to authorized roles</span>
                      )
                    ) : (
                      <span className="text-slate-400">No ID document file uploaded</span>
                    )}
                  </div>
                </div>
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
