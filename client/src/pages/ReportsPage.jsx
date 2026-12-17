import React, { useEffect, useState, useCallback } from 'react';
import { BarChart3, FileDown, FileSpreadsheet, IndianRupee, TrendingUp, AlertCircle } from 'lucide-react';
import { apiFetch, formatDateTime, formatMoney } from '../lib/api';
import { exportDatasetFromSupabase, exportReceptionRegister } from '../lib/supabaseExportService';
import { useAuth } from '../context/AuthContext';

const EXPORT_DATASETS = [
  { key: 'customers', label: 'Customer Records', adminOnly: true },
  { key: 'bookings', label: 'Booking Records', adminOnly: false },
  { key: 'reception-register', label: 'Reception Register', adminOnly: false },
  { key: 'payments', label: 'Payment Records', adminOnly: false },
  { key: 'invoices', label: 'Invoice Records', adminOnly: false },
  { key: 'expenses', label: 'Expense Records', adminOnly: false },
];

export default function ReportsPage() {
  const { user, settings, showToast } = useAuth();
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (startDate) p.set('startDate', startDate);
      if (endDate) p.set('endDate', endDate);
      const res = await apiFetch(`/api/reports/summary?${p.toString()}`);
      setSummary(res);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, showToast]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const t = summary?.totals || {};
  const methods = summary?.methodBreakdown || [];
  const categories = summary?.roomCategoryStats || [];
  const logs = summary?.recentLogs || [];
  const maxMethodVal = Math.max(1, ...methods.map((m) => m.amount));

  const queryStr = new URLSearchParams({
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
  }).toString();

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-royal-800">Financial & Operational Reports</h1>
            <p className="text-xs text-slate-500">Live revenue breakdown, room category performance, expenses, and audit logs.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => exportReceptionRegister(queryStr, 'pdf', settings.hotelName)} className="btn-primary h-9 px-3 text-xs">
            <FileDown className="w-4 h-4" /> Register PDF
          </button>
          <button type="button" onClick={() => exportReceptionRegister(queryStr, 'excel', settings.hotelName)} className="btn-gold h-9 px-3 text-xs">
            <FileSpreadsheet className="w-4 h-4" /> Register Excel
          </button>
        </div>
      </div>

      {/* Date Filter */}
      <div className="card-premium p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div>
          <label className="label-text">From Date (IST)</label>
          <input type="date" className="input-field" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div>
          <label className="label-text">To Date (IST)</label>
          <input type="date" className="input-field" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setStartDate('');
              setEndDate('');
            }}
            className="btn-secondary"
          >
            All Time
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-royal-700" /> Total Billed
          </div>
          <div className="text-2xl font-extrabold text-royal-800 mt-1">{formatMoney(t.totalBilled, settings.currencySymbol)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">{t.bookingsCount || 0} bookings &bull; {t.totalNights || 0} nights</div>
        </div>
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <IndianRupee className="w-4 h-4 text-emerald-600" /> Gross Collected
          </div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{formatMoney(t.grossCollected, settings.currencySymbol)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Refunds: {formatMoney(t.totalRefunds, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500">Net Revenue (After Expenses & Refunds)</div>
          <div className="text-2xl font-extrabold text-royal-800 mt-1">{formatMoney(t.netRevenue, settings.currencySymbol)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Expenses: {formatMoney(t.totalExpenses, settings.currencySymbol)}</div>
        </div>
        <div className="card-premium p-4">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 text-rose-600" /> Pending Receivables
          </div>
          <div className="text-2xl font-extrabold text-rose-700 mt-1">{formatMoney(t.totalPending, settings.currencySymbol)}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Revenue by Payment Method */}
        <div className="card-premium p-5 space-y-4">
          <h2 className="text-sm font-bold text-royal-800 uppercase tracking-wider">Collections by Payment Method</h2>
          {loading ? (
            <p className="text-xs text-slate-400 py-6 text-center">Loading...</p>
          ) : methods.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No collections recorded for this period.</p>
          ) : (
            <div className="space-y-3">
              {methods.map((m) => (
                <div key={m.method} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>{m.method}</span>
                    <span className="text-royal-800">{formatMoney(m.amount, settings.currencySymbol)}</span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-royal-800 rounded-full transition-all"
                      style={{ width: `${Math.round((m.amount / maxMethodVal) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Room Option Performance */}
        <div className="card-premium overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm text-royal-800 uppercase tracking-wider">
            Room Option Performance (AC vs Non-AC)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="table-header">
                <tr>
                  <th className="text-left px-4 py-2.5">Room Option</th>
                  <th className="text-right px-4 py-2.5">Bookings</th>
                  <th className="text-right px-4 py-2.5">Nights</th>
                  <th className="text-right px-4 py-2.5">Billed Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categories.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-400">No booking data yet.</td>
                  </tr>
                ) : (
                  categories.map((c) => (
                    <tr key={c.category}>
                      <td className="px-4 py-2.5 font-bold text-royal-800">{c.category}</td>
                      <td className="px-4 py-2.5 text-right">{c.bookings}</td>
                      <td className="px-4 py-2.5 text-right">{c.nights}</td>
                      <td className="px-4 py-2.5 text-right font-bold">{formatMoney(c.revenue, settings.currencySymbol)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Multi-Format Data Export Bar */}
      <div className="card-premium p-4 space-y-3">
        <div className="text-xs font-bold text-royal-800 uppercase tracking-wider">
          Export Reports (Excel, CSV &amp; PDF — ID Numbers Masked by Default)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {EXPORT_DATASETS.filter((d) => !d.adminOnly || ['SUPER_ADMIN', 'ADMIN'].includes(user?.role)).map((ds) => (
            <div key={ds.key} className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">{ds.label}</span>
              <div className="flex gap-1">
                <button type="button" onClick={() => exportDatasetFromSupabase(ds.key, 'excel', { hotelName: settings.hotelName })} className="btn-gold h-7 px-2 text-[11px]">Excel</button>
                <button type="button" onClick={() => exportDatasetFromSupabase(ds.key, 'csv', { hotelName: settings.hotelName })} className="btn-secondary h-7 px-2 text-[11px]">CSV</button>
                <button type="button" onClick={() => exportDatasetFromSupabase(ds.key, 'pdf', { hotelName: settings.hotelName })} className="btn-primary h-7 px-2 text-[11px]">PDF</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Staff Audit Trail */}
      <div className="card-premium overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm text-royal-800 uppercase tracking-wider">
          Recent System Audit Trail
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="table-header">
              <tr>
                <th className="text-left px-4 py-2.5">Action</th>
                <th className="text-left px-4 py-2.5">Details</th>
                <th className="text-left px-4 py-2.5">Staff Member</th>
                <th className="text-left px-4 py-2.5">Role</th>
                <th className="text-left px-4 py-2.5">Timestamp (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-400">No audit entries yet.</td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l._id}>
                    <td className="px-4 py-2.5 font-semibold text-royal-800">{l.action.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-2.5 text-slate-600">{l.details}</td>
                    <td className="px-4 py-2.5 font-medium">{l.userName}</td>
                    <td className="px-4 py-2.5 text-[11px]">{l.userRole}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDateTime(l.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
