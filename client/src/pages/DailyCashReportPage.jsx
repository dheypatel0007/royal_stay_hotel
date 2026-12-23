import React, { useEffect, useState, useCallback } from 'react';
import { Wallet, Plus, Lock, CheckCircle2 } from 'lucide-react';
import { apiFetch, formatDateTime, formatMoney, todayISO } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export default function DailyCashReportPage() {
  const { settings, showToast } = useAuth();
  const [dateKey, setDateKey] = useState(todayISO());
  const [data, setData] = useState(null);
  const [history, setHistory] = useState([]);
  const [openingInput, setOpeningInput] = useState('');
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');

  const loadReport = useCallback(async () => {
    try {
      const [res, hist] = await Promise.all([
        apiFetch(`/api/reports/cash-register?date=${dateKey}`),
        apiFetch('/api/reports/cash-register/history'),
      ]);
      setData(res);
      setHistory(hist);
      setOpeningInput(String(res.register?.openingCashBalance ?? 0));
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [dateKey, showToast]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  async function handleSaveOpening(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/reports/cash-register/opening', {
        method: 'POST',
        body: JSON.stringify({ dateKey, openingCashBalance: Number(openingInput) || 0 }),
      });
      showToast('Opening cash balance updated.');
      loadReport();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleAddExpense(e) {
    e.preventDefault();
    if (!expTitle || !expAmount) return;
    try {
      await apiFetch('/api/reports/cash-register/expense', {
        method: 'POST',
        body: JSON.stringify({ dateKey, title: expTitle, amount: Number(expAmount), notes: expNotes }),
      });
      setExpTitle('');
      setExpAmount('');
      setExpNotes('');
      showToast('Cash expense recorded.');
      loadReport();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleCloseRegister() {
    if (!window.confirm(`Close Daily Cash Register for ${dateKey}?`)) return;
    try {
      await apiFetch('/api/reports/cash-register/close', {
        method: 'POST',
        body: JSON.stringify({ dateKey }),
      });
      showToast(`Cash Register for ${dateKey} closed.`);
      loadReport();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const reg = data?.register || {};
  const txns = data?.transactions || [];
  const isClosed = reg.status === 'Closed';

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-royal-800 text-white">
            <Wallet className="w-6 h-6 text-gold-400" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-royal-800">Daily Cash & Collection Report</h1>
            <p className="text-xs text-slate-500">Live breakdown by Cash, UPI, Card, Bank Transfer, Refunds, Expenses, and Staff Handler.</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <input type="date" className="input-field w-44" value={dateKey} onChange={(e) => setDateKey(e.target.value)} />
          <span
            className={`px-3 py-1.5 rounded-full text-xs font-extrabold ${
              isClosed ? 'bg-slate-200 text-slate-800' : 'bg-emerald-100 text-emerald-800'
            }`}
          >
            Register: {reg.status || 'Open'}
          </span>
          {!isClosed && (
            <button onClick={handleCloseRegister} className="btn-royal py-2 text-xs">
              <Lock className="w-4 h-4" /> Close Daily Cash Register
            </button>
          )}
        </div>
      </div>

      {/* 8 Summary Cards */}
      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="card-premium p-4 border-l-4 border-l-slate-700">
          <div className="text-xs font-bold uppercase text-slate-500">Opening Cash Balance</div>
          <div className="text-xl font-black mt-1">{formatMoney(reg.openingCashBalance, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4 border-l-4 border-l-emerald-600">
          <div className="text-xs font-bold uppercase text-slate-500">Cash Received</div>
          <div className="text-xl font-black text-emerald-700 mt-1">{formatMoney(reg.cashReceived, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4 border-l-4 border-l-indigo-600">
          <div className="text-xs font-bold uppercase text-slate-500">UPI Received</div>
          <div className="text-xl font-black text-indigo-700 mt-1">{formatMoney(reg.upiReceived, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4 border-l-4 border-l-blue-600">
          <div className="text-xs font-bold uppercase text-slate-500">Card Received</div>
          <div className="text-xl font-black text-blue-700 mt-1">{formatMoney(reg.cardReceived, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4 border-l-4 border-l-teal-600">
          <div className="text-xs font-bold uppercase text-slate-500">Bank Transfer Received</div>
          <div className="text-xl font-black text-teal-700 mt-1">{formatMoney(reg.bankTransferReceived, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4 border-l-4 border-l-amber-600">
          <div className="text-xs font-bold uppercase text-slate-500">Refunds</div>
          <div className="text-xl font-black text-amber-700 mt-1">{formatMoney(reg.refunds, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4 border-l-4 border-l-rose-600">
          <div className="text-xs font-bold uppercase text-slate-500">Expenses</div>
          <div className="text-xl font-black text-rose-700 mt-1">{formatMoney(reg.totalExpenses, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4 border-l-4 border-l-gold-500 bg-royal-800 text-white">
          <div className="text-xs font-bold uppercase text-gold-400">Closing Cash Balance</div>
          <div className="text-2xl font-black mt-1">{formatMoney(reg.closingCashBalance, settings.currencySymbol)}</div>
        </div>
      </div>

      {isClosed && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          Register closed by <b>{reg.closedByName}</b> on {formatDateTime(reg.closedAt)}.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Opening Balance & Expenses */}
        <div className="space-y-4">
          <form onSubmit={handleSaveOpening} className="card-premium p-4 space-y-3">
            <h2 className="text-sm font-extrabold text-royal-800 uppercase">Opening Cash Float</h2>
            <div className="flex gap-2">
              <input
                type="number"
                min="0"
                className="input-field font-bold"
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                disabled={isClosed}
              />
              <button type="submit" disabled={isClosed} className="btn-royal py-2 text-xs shrink-0">
                Save
              </button>
            </div>
          </form>

          <form onSubmit={handleAddExpense} className="card-premium p-4 space-y-3">
            <h2 className="text-sm font-extrabold text-royal-800 uppercase">Add Cash Expense</h2>
            <input
              className="input-field"
              placeholder="Expense Title (e.g. Milk, Tea, Stationery)"
              required
              disabled={isClosed}
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="number"
                min="1"
                className="input-field"
                placeholder="Amount"
                required
                disabled={isClosed}
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
              />
              <input
                className="input-field"
                placeholder="Notes"
                disabled={isClosed}
                value={expNotes}
                onChange={(e) => setExpNotes(e.target.value)}
              />
            </div>
            <button type="submit" disabled={isClosed} className="w-full btn-gold py-2 text-xs">
              <Plus className="w-4 h-4" /> Record Expense
            </button>

            {(reg.expenses || []).length > 0 && (
              <div className="pt-2 border-t border-slate-200 space-y-1.5 text-xs">
                {reg.expenses.map((ex, i) => (
                  <div key={i} className="flex justify-between">
                    <span>
                      <b>{ex.title}</b> <span className="text-slate-500">({ex.addedByName})</span>
                    </span>
                    <span className="font-bold text-rose-700">- {formatMoney(ex.amount, settings.currencySymbol)}</span>
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>

        {/* Staff Transaction Attribution for Selected Date */}
        <div className="lg:col-span-2 space-y-4">
          <div className="card-premium overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-extrabold text-sm text-royal-800">
              Transactions & Staff Attribution ({dateKey})
            </div>
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-slate-600 uppercase">
                  <tr>
                    <th className="text-left px-3 py-2">TXN ID</th>
                    <th className="text-left px-3 py-2">Guest / Room</th>
                    <th className="text-left px-3 py-2">Method</th>
                    <th className="text-right px-3 py-2">Amount</th>
                    <th className="text-left px-3 py-2">Handled By Staff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {txns.map((t) => (
                    <tr key={t._id}>
                      <td className="px-3 py-2 font-bold text-royal-800">{t.transactionCode}</td>
                      <td className="px-3 py-2">
                        {t.customerName} (Rm {t.roomNumber})
                      </td>
                      <td className="px-3 py-2">{t.paymentMethod}</td>
                      <td className={`px-3 py-2 text-right font-bold ${t.paymentType === 'Refund' ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {t.paymentType === 'Refund' ? '- ' : ''}
                        {formatMoney(t.amount, settings.currencySymbol)}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-700">{t.handledByName || 'Staff'}</td>
                    </tr>
                  ))}
                  {txns.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-slate-500">
                        No transactions recorded on {dateKey}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card-premium overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-extrabold text-sm text-royal-800">
              Recent Cash Register History
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-slate-600 uppercase">
                  <tr>
                    <th className="text-left px-3 py-2">Date</th>
                    <th className="text-right px-3 py-2">Opening</th>
                    <th className="text-right px-3 py-2">Cash In</th>
                    <th className="text-right px-3 py-2">UPI + Card + Bank</th>
                    <th className="text-right px-3 py-2">Closing Cash</th>
                    <th className="text-left px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((h) => (
                    <tr key={h._id} className="cursor-pointer hover:bg-slate-50" onClick={() => setDateKey(h.dateKey)}>
                      <td className="px-3 py-2 font-bold text-royal-800">{h.dateKey}</td>
                      <td className="px-3 py-2 text-right">{formatMoney(h.openingCashBalance, settings.currencySymbol)}</td>
                      <td className="px-3 py-2 text-right text-emerald-700 font-semibold">{formatMoney(h.cashReceived, settings.currencySymbol)}</td>
                      <td className="px-3 py-2 text-right">
                        {formatMoney((h.upiReceived || 0) + (h.cardReceived || 0) + (h.bankTransferReceived || 0), settings.currencySymbol)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold">{formatMoney(h.closingCashBalance, settings.currencySymbol)}</td>
                      <td className="px-3 py-2">{h.status} {h.closedByName ? `(${h.closedByName})` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
