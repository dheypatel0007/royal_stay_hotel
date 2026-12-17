import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, FileDown, FileSpreadsheet, Printer, Eye, X, Receipt } from 'lucide-react';
import { apiFetch, formatDateTime, formatMoney } from '../lib/api';
import { exportReceptionRegister } from '../lib/supabaseExportService';
import { useAuth } from '../context/AuthContext';
import SearchBar from '../components/SearchBar';
import { PaginationBar, SortHeader, useTableState } from '../components/Pagination';

const REGISTER_RANGES = [
  { key: 'all', label: 'All Records' },
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'thisMonth', label: 'This Month' },
  { key: 'lastMonth', label: 'Last Month' },
  { key: 'custom', label: 'Custom Date Range' },
];

export default function ReceptionRegisterPage() {
  const { settings, realtimeTick, showToast } = useAuth();
  const navigate = useNavigate();

  const [range, setRange] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [bookingDetail, setBookingDetail] = useState(null);

  const buildParams = useCallback(() => {
    const p = new URLSearchParams();
    p.set('range', range);
    if (range === 'custom') {
      if (startDate) p.set('startDate', startDate);
      if (endDate) p.set('endDate', endDate);
    }
    if (statusFilter) p.set('status', statusFilter);
    if (q) p.set('q', q);
    return p.toString();
  }, [range, startDate, endDate, statusFilter, q]);

  const loadRegister = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiFetch(`/api/reports/reception-register?${buildParams()}`);
      setRows(list);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [buildParams, showToast]);

  useEffect(() => {
    loadRegister();
  }, [loadRegister, realtimeTick]);

  async function openBookingDetail(row) {
    try {
      const d = await apiFetch(`/api/bookings/${row.bookingId}`);
      setBookingDetail(d);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const table = useTableState(rows, 'serialNumber', 'asc', 10);
  const queryStr = buildParams();

  return (
    <div className="max-w-[1440px] mx-auto space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-royal-800">Daily Reception Register</h1>
            <p className="text-xs text-slate-500">
              All guest reservations, check-ins, check-outs, payment balances, and cancellations (IST).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => window.print()} className="btn-secondary h-9 px-3 text-xs">
            <Printer className="w-4 h-4" /> Print Register
          </button>
          <button type="button" onClick={() => exportReceptionRegister(queryStr, 'pdf', settings.hotelName)} className="btn-primary h-9 px-3 text-xs">
            <FileDown className="w-4 h-4" /> Export PDF
          </button>
          <button type="button" onClick={() => exportReceptionRegister(queryStr, 'excel', settings.hotelName)} className="btn-gold h-9 px-3 text-xs">
            <FileSpreadsheet className="w-4 h-4" /> Export Excel (.xls)
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print card-premium p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {REGISTER_RANGES.map((r) => (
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
            <label className="label-text">Search Register</label>
            <SearchBar
              value={q}
              onChange={setQ}
              placeholder="Search Customer Name, Mobile, Room Number, Booking ID, or Invoice Number..."
            />
          </div>
          <div className="lg:col-span-3">
            <label className="label-text">Booking Status</label>
            <select className="input-field" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="Pending">Pending (Online)</option>
              <option value="Reserved">Reserved</option>
              <option value="Checked-In">Checked-In</option>
              <option value="Checked-Out">Checked-Out</option>
              <option value="Cancellation Requested">Cancellation Requested</option>
              <option value="Rejected">Rejected</option>
              <option value="Cancelled">Cancelled</option>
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

      {/* Register Table */}
      <div className="card-premium overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="table-header">
              <tr>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <SortHeader label="S.No" sortKey="serialNumber" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Booking ID</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <SortHeader label="Customer Name" sortKey="customerName" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Mobile</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">ID Proof Type</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Room</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Check-In Date</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Check-In Time</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Expected Check-Out</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Actual Check-Out</th>
                <th className="text-center px-3 py-3 whitespace-nowrap">Guests</th>
                <th className="text-right px-3 py-3 whitespace-nowrap">
                  <SortHeader label="Total" sortKey="bookingAmount" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} align="right" />
                </th>
                <th className="text-right px-3 py-3 whitespace-nowrap">Advance</th>
                <th className="text-right px-3 py-3 whitespace-nowrap">Paid</th>
                <th className="text-right px-3 py-3 whitespace-nowrap">Balance</th>
                <th className="text-left px-3 py-3 whitespace-nowrap">Status</th>
                <th className="no-print text-right px-3 py-3 whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={17} className="p-8 text-center text-slate-500">Loading reception register...</td>
                </tr>
              ) : table.paged.length === 0 ? (
                <tr>
                  <td colSpan={17} className="p-10 text-center text-slate-400">
                    No reception register entries found for the selected filter.
                  </td>
                </tr>
              ) : (
                table.paged.map((r) => (
                  <tr key={r.bookingId} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-bold">{r.serialNumber}</td>
                    <td className="px-3 py-2.5 font-bold text-royal-800 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{r.bookingCode}</span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            r.bookingSource === 'Online'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {r.bookingSource === 'Online' ? 'Online' : r.bookingType === 'Walk-In' ? 'Walk-In' : 'Desk'}
                        </span>
                      </div>
                      {r.invoiceNumber !== '-' && <div className="text-[10px] text-slate-500 font-normal">{r.invoiceNumber}</div>}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-slate-900 whitespace-nowrap">{r.customerName}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.mobile}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.idProofType}</td>
                    <td className="px-3 py-2.5 font-bold text-royal-800 whitespace-nowrap">
                      {r.roomNumber && r.roomNumber !== '-' ? `Room ${r.roomNumber}` : 'Unassigned'} ({r.acType || 'AC'})
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.checkInDateStr}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.checkInTimeStr}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.expectedCheckOutStr}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.actualCheckOutStr}</td>
                    <td className="px-3 py-2.5 text-center whitespace-nowrap font-semibold">{r.guestsSummary}</td>
                    <td className="px-3 py-2.5 text-right font-bold whitespace-nowrap">{formatMoney(r.bookingAmount, settings.currencySymbol)}</td>
                    <td className="px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">{formatMoney(r.advancePaid, settings.currencySymbol)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700 font-semibold whitespace-nowrap">{formatMoney(r.paidAmount, settings.currencySymbol)}</td>
                    <td className={`px-3 py-2.5 text-right font-bold whitespace-nowrap ${r.remainingAmount > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                      {formatMoney(r.remainingAmount, settings.currencySymbol)}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                          r.bookingStatus === 'Cancelled'
                            ? 'bg-slate-200 text-slate-700'
                            : r.bookingStatus === 'Checked-In'
                            ? 'bg-rose-100 text-rose-800'
                            : r.bookingStatus === 'Checked-Out'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {r.bookingStatus}
                      </span>
                    </td>
                    <td className="no-print px-3 py-2.5 text-right whitespace-nowrap">
                      <button onClick={() => openBookingDetail(r)} className="btn-secondary h-7 px-2.5 text-[11px]">
                        <Eye className="w-3 h-3" /> Details
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="no-print">
          <PaginationBar
            page={table.page}
            totalPages={table.totalPages}
            totalItems={table.totalItems}
            pageSize={table.pageSize}
            onPageChange={table.setPage}
            onPageSizeChange={table.setPageSize}
          />
        </div>
      </div>

      {/* Complete Booking, Guest & Payment Detail Modal */}
      {bookingDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 bg-royal-800 text-white sticky top-0">
              <div>
                <h2 className="text-base sm:text-lg font-bold">
                  {bookingDetail.bookingCode} — Stay & Payment Details
                </h2>
                <p className="text-xs text-slate-300">
                  Room {bookingDetail.roomNumber} ({bookingDetail.roomType}) &bull; Status: {bookingDetail.status}
                </p>
              </div>
              <button onClick={() => setBookingDetail(null)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-1">
                  <div className="font-bold text-royal-800 uppercase">Customer Details</div>
                  <div className="font-bold text-sm text-slate-900">{bookingDetail.customerId?.fullName}</div>
                  <div>Mobile: <b>{bookingDetail.customerId?.mobile}</b></div>
                  <div>ID Proof Type: <b>{bookingDetail.customerId?.idProofType}</b></div>
                  <div>Guests: {bookingDetail.adults} Adult(s), {bookingDetail.children} Child(ren)</div>
                </div>
                <div className="space-y-1">
                  <div className="font-bold text-royal-800 uppercase">Check-In & Check-Out (IST)</div>
                  <div>Check-In: <b>{formatDateTime(bookingDetail.actualCheckInAt || bookingDetail.checkInDate)}</b></div>
                  <div>Expected Check-Out: {formatDateTime(bookingDetail.expectedCheckOutDate)}</div>
                  <div>Actual Check-Out: <b>{bookingDetail.actualCheckOutAt ? formatDateTime(bookingDetail.actualCheckOutAt) : 'Not checked out yet'}</b></div>
                  <div>Total: <b>{formatMoney(bookingDetail.totalAmount, settings.currencySymbol)}</b> &bull; Due: <b className="text-rose-700">{formatMoney(bookingDetail.remainingAmount, settings.currencySymbol)}</b></div>
                </div>
              </div>

              <div>
                <h3 className="font-bold text-royal-800 uppercase mb-2">Payment History ({bookingDetail.transactions?.length || 0})</h3>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="table-header">
                      <tr>
                        <th className="text-left px-3 py-2">TXN ID</th>
                        <th className="text-left px-3 py-2">Date & Time</th>
                        <th className="text-left px-3 py-2">Method</th>
                        <th className="text-right px-3 py-2">Amount</th>
                        <th className="text-left px-3 py-2">Staff</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(bookingDetail.transactions || []).length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-4 text-center text-slate-400">No payments recorded for this booking.</td>
                        </tr>
                      ) : (
                        bookingDetail.transactions.map((t) => (
                          <tr key={t._id}>
                            <td className="px-3 py-2 font-bold text-royal-800">{t.transactionCode}</td>
                            <td className="px-3 py-2">{formatDateTime(t.paymentDate)}</td>
                            <td className="px-3 py-2">{t.paymentMethod}</td>
                            <td className="px-3 py-2 text-right font-bold text-emerald-700">{formatMoney(t.amount, settings.currencySymbol)}</td>
                            <td className="px-3 py-2">{t.handledByName || 'Staff'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  onClick={() => {
                    const id = bookingDetail._id;
                    setBookingDetail(null);
                    navigate(`/billing?bookingId=${id}`);
                  }}
                  className="btn-primary h-9 px-3 text-xs"
                >
                  <Receipt className="w-4 h-4" /> Open Invoice / Bill
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
