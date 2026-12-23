import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Users, UserPlus, Edit, Eye, ShieldAlert, X } from 'lucide-react';
import { apiFetch, authUrl, formatDate, formatMoney } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import CustomerFormModal from '../components/CustomerFormModal';
import SearchBar from '../components/SearchBar';
import { PaginationBar, SortHeader, useTableState } from '../components/Pagination';

export default function CustomersPage() {
  const { user, settings, showToast } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [q, setQ] = useState('');
  const [customers, setCustomers] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [revealedNumber, setRevealedNumber] = useState('');

  const loadCustomers = useCallback(async () => {
    try {
      const list = await apiFetch(`/api/customers?q=${encodeURIComponent(q)}`);
      setCustomers(list);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [q, showToast]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const table = useTableState(customers, 'createdAt', 'desc', 10);

  const openDetail = useCallback(async (id) => {
    try {
      setRevealedNumber('');
      const d = await apiFetch(`/api/customers/${id}`);
      setSelectedDetail(d);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [showToast]);

  useEffect(() => {
    const h = searchParams.get('highlight');
    if (h) openDetail(h);
  }, [searchParams, openDetail]);

  async function handleRevealId(id) {
    try {
      const res = await apiFetch(`/api/customers/${id}/reveal-id`, { method: 'POST' });
      setRevealedNumber(res.idProofNumber);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const isFrontDesk = ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'].includes(user?.role);

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-royal-800">Customer Records & Guest History</h1>
            <p className="text-xs text-slate-500">Search by name, mobile, or ID proof; view visit history and protected ID documents.</p>
          </div>
        </div>
        {isFrontDesk && (
          <button
            onClick={() => {
              setEditingCustomer(null);
              setShowModal(true);
            }}
            className="btn-gold"
          >
            <UserPlus className="w-4 h-4" /> Register New Customer
          </button>
        )}
      </div>

      <div className="card-premium p-4">
        <SearchBar
          value={q}
          onChange={setQ}
          placeholder="Search customer database by Name, Mobile Number, or ID Proof Number..."
        />
      </div>

      <div className="card-premium overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="table-header">
              <tr>
                <th className="text-left px-4 py-3">
                  <SortHeader label="Customer Name" sortKey="fullName" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-4 py-3">Mobile Number</th>
                <th className="text-left px-4 py-3">Address</th>
                <th className="text-left px-4 py-3">ID Proof (Masked)</th>
                <th className="text-center px-4 py-3">
                  <SortHeader label="Visits" sortKey="totalVisits" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-right px-4 py-3">
                  <SortHeader label="Total Paid" sortKey="totalPaid" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} align="right" />
                </th>
                <th className="text-right px-4 py-3">
                  <SortHeader label="Pending" sortKey="pendingBalance" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} align="right" />
                </th>
                <th className="text-right px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {table.paged.map((c) => (
                <tr key={c._id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-bold text-slate-900">
                    <div>{c.fullName}</div>
                    {c.email && <div className="text-[11px] font-normal text-slate-500">{c.email}</div>}
                  </td>
                  <td className="px-4 py-3 font-semibold">{c.mobile}</td>
                  <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                    {c.address}, {c.city}, {c.state} - {c.pinCode}
                  </td>
                  <td className="px-4 py-3">
                    {c.idProofType} <span className="text-slate-500 font-mono">({c.idProofNumberMasked || c.idProofNumber})</span>
                  </td>
                  <td className="px-4 py-3 text-center font-bold">{c.totalVisits}</td>
                  <td className="px-4 py-3 text-right font-bold text-emerald-700">
                    {formatMoney(c.totalPaid, settings.currencySymbol)}
                  </td>
                  <td className={`px-4 py-3 text-right font-bold ${c.pendingBalance > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                    {formatMoney(c.pendingBalance, settings.currencySymbol)}
                  </td>
                  <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                    <button onClick={() => openDetail(c._id)} className="btn-secondary h-8 px-2.5 text-xs">
                      <Eye className="w-3.5 h-3.5" /> View
                    </button>
                    {isFrontDesk && (
                      <button
                        onClick={() => {
                          setEditingCustomer(c);
                          setShowModal(true);
                        }}
                        className="btn-secondary h-8 px-2.5 text-xs"
                      >
                        <Edit className="w-3.5 h-3.5" /> Edit
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {table.paged.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-slate-400">
                    No customer records yet. Click &ldquo;Register New Customer&rdquo; to add a guest.
                  </td>
                </tr>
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

      {showModal && (
        <CustomerFormModal
          initialData={editingCustomer}
          allowOptionalBooking
          onClose={() => setShowModal(false)}
          onSaved={() => {
            setShowModal(false);
            loadCustomers();
          }}
        />
      )}

      {selectedDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="flex items-center justify-between px-6 py-4 bg-royal-800 text-white rounded-t-2xl">
              <div>
                <h2 className="text-lg font-bold">{selectedDetail.fullName}</h2>
                <p className="text-xs text-slate-300">Mobile: {selectedDetail.mobile} &bull; Registered: {formatDate(selectedDetail.createdAt)}</p>
              </div>
              <button onClick={() => setSelectedDetail(null)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs">
                <div>
                  <div className="font-bold text-royal-800 uppercase mb-1">Address & Contact</div>
                  <div>{selectedDetail.address}</div>
                  <div>
                    {selectedDetail.city}, {selectedDetail.state} - {selectedDetail.pinCode}
                  </div>
                  {selectedDetail.email && <div>Email: {selectedDetail.email}</div>}
                  {selectedDetail.alternateMobile && <div>Alt Mobile: {selectedDetail.alternateMobile}</div>}
                </div>
                <div>
                  <div className="font-bold text-royal-800 uppercase mb-1">Protected Identity Proof</div>
                  <div>
                    {selectedDetail.idProofType}: <b className="font-mono">{revealedNumber || selectedDetail.idProofNumberMasked}</b>
                    {!revealedNumber && (
                      <button onClick={() => handleRevealId(selectedDetail._id)} className="ml-2 text-royal-700 font-bold underline">
                        Reveal
                      </button>
                    )}
                  </div>
                  {selectedDetail.idDocumentPath ? (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await apiFetch(`/api/customers/${selectedDetail._id}/document`);
                          if (res?.signedUrl) window.open(res.signedUrl, '_blank', 'noopener,noreferrer');
                        } catch (err) {
                          showToast(err.message, 'error');
                        }
                      }}
                      className="btn-primary h-8 px-3 text-xs mt-2 inline-flex"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-gold-400" /> View Protected ID Document
                    </button>
                  ) : (
                    <div className="text-slate-400 mt-1">No ID scan uploaded</div>
                  )}
                </div>
              </div>

              <div>
                <h3 className="font-extrabold text-royal-800 text-sm mb-2">Previous & Active Booking History ({selectedDetail.bookings?.length || 0})</h3>
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="table-header">
                      <tr>
                        <th className="text-left px-3 py-2">Booking ID</th>
                        <th className="text-left px-3 py-2">Room</th>
                        <th className="text-left px-3 py-2">Check-In</th>
                        <th className="text-left px-3 py-2">Status</th>
                        <th className="text-right px-3 py-2">Total</th>
                        <th className="text-right px-3 py-2">Paid</th>
                        <th className="text-right px-3 py-2">Due</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(selectedDetail.bookings || []).map((b) => (
                        <tr key={b._id}>
                          <td className="px-3 py-2 font-bold text-royal-800">{b.bookingCode}</td>
                          <td className="px-3 py-2">Room {b.roomNumber}</td>
                          <td className="px-3 py-2">{formatDate(b.checkInDate)}</td>
                          <td className="px-3 py-2 font-semibold">{b.status}</td>
                          <td className="px-3 py-2 text-right">{formatMoney(b.totalAmount, settings.currencySymbol)}</td>
                          <td className="px-3 py-2 text-right text-emerald-700">{formatMoney(b.paidAmount, settings.currencySymbol)}</td>
                          <td className="px-3 py-2 text-right text-rose-700 font-bold">{formatMoney(b.remainingAmount, settings.currencySymbol)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {isFrontDesk && (
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => {
                      setSelectedDetail(null);
                      navigate(`/new-booking?customerId=${selectedDetail._id}`);
                    }}
                    className="btn-primary h-9 px-3 text-xs"
                  >
                    New Booking for Guest
                  </button>
                  <button
                    onClick={() => {
                      setSelectedDetail(null);
                      navigate(`/walk-in?customerId=${selectedDetail._id}`);
                    }}
                    className="btn-gold h-9 px-3 text-xs"
                  >
                    Walk-In Check-In
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
