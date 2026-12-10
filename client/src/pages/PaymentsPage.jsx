import React, { useEffect, useState, useCallback } from 'react';
import { CreditCard, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { apiFetch, formatDate, formatTime, formatMoney } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { QuickPaymentModal } from '../components/QuickModals';
import SearchBar from '../components/SearchBar';
import { PaginationBar, SortHeader, useTableState } from '../components/Pagination';

export default function PaymentsPage() {
  const { user, settings, showToast } = useAuth();
  const [q, setQ] = useState('');
  const [method, setMethod] = useState('');
  const [data, setData] = useState({ transactions: [], summary: {} });
  const [showCollectModal, setShowCollectModal] = useState(false);

  const loadTxns = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (method) params.set('method', method);
      const res = await apiFetch(`/api/transactions?${params.toString()}`);
      setData(res);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [q, method, showToast]);

  useEffect(() => {
    loadTxns();
  }, [loadTxns]);

  const table = useTableState(data.transactions || [], 'paymentDate', 'desc', 10);

  async function handleRefund(txn) {
    if (!window.confirm(`Record full refund of ${formatMoney(txn.amount, settings.currencySymbol)} for ${txn.transactionCode}?`)) return;
    try {
      await apiFetch(`/api/transactions/${txn._id}/refund`, { method: 'POST', body: JSON.stringify({}) });
      showToast('Refund recorded.');
      loadTxns();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDelete(txn) {
    if (!window.confirm(`Admin Delete financial record ${txn.transactionCode}?`)) return;
    try {
      await apiFetch(`/api/transactions/${txn._id}`, { method: 'DELETE' });
      showToast('Transaction deleted.');
      loadTxns();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const s = data.summary || {};

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-royal-800">Payment Management & Transaction Register</h1>
            <p className="text-xs text-slate-500">Multi-payment tracking per booking, duplicate payment guard, UPI refs, and refunds.</p>
          </div>
        </div>
        <button onClick={() => setShowCollectModal(true)} className="btn-gold">
          <Plus className="w-4 h-4" /> Collect Payment
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500">Total Billed Amount</div>
          <div className="text-2xl font-extrabold text-royal-800 mt-1">{formatMoney(s.totalBilled, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500">Total Paid Amount</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{formatMoney(s.totalPaid, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500">Pending Balance</div>
          <div className="text-2xl font-extrabold text-rose-700 mt-1">{formatMoney(s.pendingAmount, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500">Total Refunds</div>
          <div className="text-2xl font-extrabold text-amber-700 mt-1">{formatMoney(s.refunds, settings.currencySymbol)}</div>
        </div>
      </div>

      <div className="card-premium p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2">
          <SearchBar
            value={q}
            onChange={setQ}
            placeholder="Search by Transaction ID, Booking ID, Customer Name, Room, or UPI Ref..."
          />
        </div>
        <select className="input-field" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="">All Payment Methods</option>
          {['Cash', 'UPI', 'Google Pay', 'PhonePe', 'Paytm', 'Debit Card', 'Credit Card', 'Bank Transfer'].map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      <div className="card-premium overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="table-header">
              <tr>
                <th className="text-left px-3 py-3">
                  <SortHeader label="Transaction ID" sortKey="transactionCode" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-3 py-3">
                  <SortHeader label="Customer" sortKey="customerName" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-3 py-3">Booking ID</th>
                <th className="text-left px-3 py-3">Room</th>
                <th className="text-left px-3 py-3">
                  <SortHeader label="Date & Time (IST)" sortKey="paymentDate" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} />
                </th>
                <th className="text-left px-3 py-3">Method / Ref</th>
                <th className="text-right px-3 py-3">
                  <SortHeader label="Amount" sortKey="amount" currentKey={table.sortKey} sortDir={table.sortDir} onSort={table.toggleSort} align="right" />
                </th>
                <th className="text-left px-3 py-3">Status</th>
                <th className="text-left px-3 py-3">Staff</th>
                <th className="text-right px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {table.paged.map((t) => (
                <tr key={t._id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-bold text-royal-800">{t.transactionCode}</td>
                  <td className="px-3 py-2.5 font-semibold">{t.customerName}</td>
                  <td className="px-3 py-2.5">{t.bookingCode}</td>
                  <td className="px-3 py-2.5 font-bold">Room {t.roomNumber}</td>
                  <td className="px-3 py-2.5">
                    {formatDate(t.paymentDate)} {formatTime(t.paymentTimeStr || t.paymentDate)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="font-semibold">{t.paymentMethod}</span>
                    {t.referenceNumber && <div className="text-[11px] text-slate-500">Ref: {t.referenceNumber}</div>}
                  </td>
                  <td className={`px-3 py-2.5 text-right font-extrabold ${t.paymentType === 'Refund' ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {t.paymentType === 'Refund' ? '- ' : ''}
                    {formatMoney(t.amount, settings.currencySymbol)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                        t.status === 'Refunded' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {t.status} ({t.paymentType})
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{t.handledByName || 'Staff'}</td>
                  <td className="px-3 py-2.5 text-right space-x-1 whitespace-nowrap">
                    {['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT'].includes(user?.role) && t.status === 'Completed' && t.paymentType !== 'Refund' && (
                      <button onClick={() => handleRefund(t)} className="btn-secondary h-7 px-2 text-[11px]" title="Refund">
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                    {['SUPER_ADMIN', 'ADMIN'].includes(user?.role) && (
                      <button onClick={() => handleDelete(t)} className="btn-danger h-7 px-2 text-[11px]" title="Admin Delete">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {table.paged.length === 0 && (
                <tr>
                  <td colSpan={10} className="p-10 text-center text-slate-400">
                    No transactions recorded yet.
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

      {showCollectModal && <QuickPaymentModal onClose={() => setShowCollectModal(false)} onSuccess={loadTxns} />}
    </div>
  );
}
