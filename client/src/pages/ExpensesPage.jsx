import React, { useEffect, useState, useCallback } from 'react';
import {
  Wallet,
  Plus,
  CalendarClock,
  FileDown,
  FileSpreadsheet,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  Edit3,
  Trash2,
  Eye,
  Repeat,
  Tag,
  X,
  Users,
  IndianRupee,
  Bell,
} from 'lucide-react';
import { apiFetch, formatDate, formatMoney, todayISO, resolveApiUrl } from '../lib/api';
import { exportMonthlyExpenses } from '../lib/supabaseExportService';
import { useAuth } from '../context/AuthContext';
import SearchBar from '../components/SearchBar';
import { DashboardSkeleton } from '../components/LoadingSkeleton';

const PAYMENT_METHODS = ['Cash', 'UPI', 'Bank Transfer', 'Card'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function ExpensesPage() {
  const { user, settings, showToast } = useAuth();
  const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);

  const nowISO = todayISO();
  const [selectedYear, setSelectedYear] = useState(Number(nowISO.slice(0, 4)));
  const [selectedMonth, setSelectedMonth] = useState(Number(nowISO.slice(5, 7)));
  const [tab, setTab] = useState('dashboard'); // 'dashboard' | 'monthly' | 'recurring' | 'pnl'

  const [categories, setCategories] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [monthly, setMonthly] = useState(null);
  const [recurringData, setRecurringData] = useState({ rules: [] });
  const [pnl, setPnl] = useState(null);
  const [loading, setLoading] = useState(true);

  const [catFilter, setCatFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [splitView, setSplitView] = useState('split'); // 'split' | 'all'

  // Add/Edit Expense Modal
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [expForm, setExpForm] = useState({
    title: '',
    category: 'Electricity Bill',
    amount: '',
    expenseDate: nowISO,
    paymentMethod: 'Cash',
    paymentStatus: 'Paid',
    paidByName: user?.name || '',
    vendorName: '',
    notes: '',
    isRecurring: false,
    dueDayOfMonth: '5',
  });
  const [receiptFile, setReceiptFile] = useState(null);
  const [savingExpense, setSavingExpense] = useState(false);

  // Add Recurring Rule Modal
  const [showRecurringModal, setShowRecurringModal] = useState(false);
  const [recForm, setRecForm] = useState({
    title: '',
    category: 'Electricity Bill',
    amount: '',
    dueDayOfMonth: '5',
    paymentMethod: 'Bank Transfer',
    vendorName: '',
    notes: '',
    reminderEnabled: true,
  });

  // Categories Manager Modal (Admin)
  const [showCatModal, setShowCatModal] = useState(false);
  const [catInput, setCatInput] = useState('');
  const [editableCats, setEditableCats] = useState([]);

  // Receipt Viewer Modal
  const [receiptViewer, setReceiptViewer] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const mParams = new URLSearchParams({
        year: String(selectedYear),
        month: String(selectedMonth),
      });
      if (catFilter) mParams.set('category', catFilter);
      if (statusFilter) mParams.set('paymentStatus', statusFilter);
      if (searchQuery.trim()) mParams.set('q', searchQuery.trim());

      const baseParams = `year=${selectedYear}&month=${selectedMonth}`;
      const [cats, dash, mon, rec, profitLoss] = await Promise.all([
        apiFetch('/api/expenses/categories'),
        apiFetch(`/api/expenses/dashboard?${baseParams}`),
        apiFetch(`/api/expenses/monthly?${mParams.toString()}`),
        apiFetch(`/api/expenses/recurring?${baseParams}`),
        apiFetch(`/api/expenses/profit-loss?${baseParams}`),
      ]);
      setCategories(cats);
      setDashboard(dash);
      setMonthly(mon);
      setRecurringData(rec);
      setPnl(profitLoss);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedYear, selectedMonth, catFilter, statusFilter, searchQuery, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function openAddExpense(presetCategory = '') {
    setEditingExpense(null);
    setReceiptFile(null);
    setExpForm({
      title: presetCategory === 'Employee Salary' ? 'Monthly Staff Salary' : '',
      category: presetCategory || categories[0] || 'Electricity Bill',
      amount: '',
      expenseDate: todayISO(),
      paymentMethod: presetCategory === 'Employee Salary' ? 'Bank Transfer' : 'Cash',
      paymentStatus: 'Paid',
      paidByName: user?.name || '',
      vendorName: '',
      notes: '',
      isRecurring: false,
      dueDayOfMonth: '5',
    });
    setShowExpenseModal(true);
  }

  function openEditExpense(exp) {
    setEditingExpense(exp);
    setReceiptFile(null);
    setExpForm({
      title: exp.title || '',
      category: exp.category || categories[0] || 'Other Expenses',
      amount: String(exp.amount ?? ''),
      expenseDate: exp.expenseDateISO || todayISO(),
      paymentMethod: exp.paymentMethod || 'Cash',
      paymentStatus: exp.paymentStatus || 'Paid',
      paidByName: exp.paidByName || exp.recordedByName || user?.name || '',
      vendorName: exp.vendorName || '',
      notes: exp.notes || '',
      isRecurring: Boolean(exp.isRecurring),
      dueDayOfMonth: '5',
    });
    setShowExpenseModal(true);
  }

  async function handleSaveExpense(e) {
    e.preventDefault();
    setSavingExpense(true);
    try {
      const fd = new FormData();
      fd.append('title', expForm.title.trim());
      fd.append('category', expForm.category);
      fd.append('amount', String(expForm.amount));
      fd.append('expenseDate', expForm.expenseDate);
      fd.append('paymentMethod', expForm.paymentMethod);
      fd.append('paymentStatus', expForm.paymentStatus);
      fd.append('paidByName', expForm.paidByName.trim());
      fd.append('vendorName', expForm.vendorName.trim());
      fd.append('notes', expForm.notes.trim());
      if (!editingExpense) {
        fd.append('isRecurring', String(Boolean(expForm.isRecurring)));
        fd.append('dueDayOfMonth', String(expForm.dueDayOfMonth || 5));
      }
      if (receiptFile) {
        fd.append('receipt', receiptFile);
      }

      if (editingExpense) {
        await apiFetch(`/api/expenses/${editingExpense._id}`, { method: 'PUT', body: fd });
        showToast('Expense updated successfully.');
      } else {
        await apiFetch('/api/expenses', { method: 'POST', body: fd });
        showToast('Expense recorded successfully.');
      }
      setShowExpenseModal(false);
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingExpense(false);
    }
  }

  async function handleTogglePaidStatus(exp) {
    const nextStatus = exp.paymentStatus === 'Paid' ? 'Unpaid' : 'Paid';
    try {
      await apiFetch(`/api/expenses/${exp._id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ paymentStatus: nextStatus }),
      });
      showToast(`${exp.expenseCode} marked as ${nextStatus}.`);
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDeleteExpense(exp) {
    if (!window.confirm(`Delete expense ${exp.expenseCode} ("${exp.title}")?`)) return;
    try {
      await apiFetch(`/api/expenses/${exp._id}`, { method: 'DELETE' });
      showToast(`Expense ${exp.expenseCode} deleted.`);
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleViewReceipt(exp) {
    try {
      const signed = await apiFetch(`/api/expenses/${exp._id}/receipt/signed-url`, {
        method: 'POST',
        body: JSON.stringify({ download: false }),
      });
      setReceiptViewer({ exp, url: resolveApiUrl(signed.url) });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleCreateRecurring(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/expenses/recurring', {
        method: 'POST',
        body: JSON.stringify({
          ...recForm,
          amount: Number(recForm.amount),
          dueDayOfMonth: Number(recForm.dueDayOfMonth) || 1,
        }),
      });
      showToast('Recurring monthly expense rule created.');
      setShowRecurringModal(false);
      setRecForm({
        title: '',
        category: categories[0] || 'Electricity Bill',
        amount: '',
        dueDayOfMonth: '5',
        paymentMethod: 'Bank Transfer',
        vendorName: '',
        notes: '',
        reminderEnabled: true,
      });
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleGenerateRecurringForMonth(rule) {
    try {
      await apiFetch(`/api/expenses/recurring/${rule._id}/generate`, {
        method: 'POST',
        body: JSON.stringify({ year: selectedYear, month: selectedMonth }),
      });
      showToast(`Generated Unpaid entry for "${rule.title}" (${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}).`);
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleGenerateAllDue() {
    try {
      const res = await apiFetch('/api/expenses/recurring/generate-due', {
        method: 'POST',
        body: JSON.stringify({ year: selectedYear, month: selectedMonth }),
      });
      showToast(
        res.createdCount > 0
          ? `Created ${res.createdCount} Unpaid recurring expense(s). Skipped ${res.skippedDuplicatesCount} existing.`
          : 'All active recurring expenses for this month are already recorded.'
      );
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDeleteRecurring(rule) {
    if (!window.confirm(`Delete recurring rule "${rule.title}"?`)) return;
    try {
      await apiFetch(`/api/expenses/recurring/${rule._id}`, { method: 'DELETE' });
      showToast('Recurring rule deleted.');
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleSaveCategories() {
    try {
      await apiFetch('/api/expenses/categories', {
        method: 'PUT',
        body: JSON.stringify({ categories: editableCats }),
      });
      showToast('Expense categories updated.');
      setShowCatModal(false);
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const sym = settings.currencySymbol || '₹';
  const k = dashboard?.kpis || {};
  const reminders = dashboard?.reminders || [];
  const monthSummary = monthly?.summary || {};
  const monthParams = `year=${selectedYear}&month=${selectedMonth}`;
  const currentYearNum = Number(nowISO.slice(0, 4));
  const yearOptions = Array.from({ length: 7 }, (_, i) => currentYearNum - 3 + i);

  function ExpenseTable({ rows, emptyMsg }) {
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="table-header">
            <tr>
              <th className="text-left px-3 py-2.5">Date</th>
              <th className="text-left px-3 py-2.5">Expense</th>
              <th className="text-left px-3 py-2.5">Category</th>
              <th className="text-left px-3 py-2.5">Vendor / Receiver</th>
              <th className="text-left px-3 py-2.5">Method</th>
              <th className="text-left px-3 py-2.5">Paid / Recorded By</th>
              <th className="text-right px-3 py-2.5">Amount</th>
              <th className="text-left px-3 py-2.5">Status</th>
              <th className="text-right px-3 py-2.5">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-6 text-center text-slate-400">{emptyMsg}</td>
              </tr>
            ) : (
              rows.map((e) => (
                <tr key={e._id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <div className="font-semibold">{formatDate(e.expenseDateISO)}</div>
                    <div className="text-[10px] font-mono text-slate-400">{e.expenseCode}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <span>{e.title}</span>
                      {e.isRecurring && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-royal-50 text-royal-800 border border-royal-100">
                          Recurring
                        </span>
                      )}
                    </div>
                    {e.notes && <div className="text-[11px] text-slate-500 truncate max-w-[220px]">{e.notes}</div>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap font-semibold text-royal-800">{e.category}</td>
                  <td className="px-3 py-2.5">{e.vendorName || '-'}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{e.paymentMethod}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{e.paidByName || e.recordedByName || '-'}</td>
                  <td className="px-3 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                    {formatMoney(e.amount, sym)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleTogglePaidStatus(e)}
                      title="Click to toggle Paid / Unpaid"
                      className={`px-2 py-0.5 rounded-full font-bold text-[10px] cursor-pointer ${
                        e.paymentStatus === 'Paid'
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                      }`}
                    >
                      {e.paymentStatus}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                    {e.receiptStorageReference && (
                      <button
                        type="button"
                        onClick={() => handleViewReceipt(e)}
                        title="View Receipt"
                        className="btn-secondary h-7 px-2 text-[11px]"
                      >
                        <Eye className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditExpense(e)}
                      title="Edit Expense"
                      className="btn-secondary h-7 px-2 text-[11px]"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(e)}
                        title="Delete Expense (Admin Only)"
                        className="btn-danger h-7 px-2 text-[11px]"
                      >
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
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-royal-800">Monthly Expense Management & P&amp;L</h1>
            <p className="text-xs text-slate-500">
              Track hotel expenses, employee salaries, recurring bills, encrypted receipts &amp; monthly operating balance.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => openAddExpense()} className="btn-primary h-9 px-3 text-xs">
            <Plus className="w-4 h-4" /> Add Expense
          </button>
          <button type="button" onClick={() => openAddExpense('Employee Salary')} className="btn-gold h-9 px-3 text-xs">
            <Users className="w-4 h-4" /> Record Salary
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setEditableCats([...categories]);
                setCatInput('');
                setShowCatModal(true);
              }}
              className="btn-secondary h-9 px-3 text-xs"
            >
              <Tag className="w-3.5 h-3.5" /> Categories
            </button>
          )}
        </div>
      </div>

      {/* Month/Year Picker & Navigation Tabs */}
      <div className="card-premium p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'dashboard', label: 'Expense Dashboard' },
            { key: 'monthly', label: 'Monthly Report' },
            { key: 'recurring', label: `Recurring (${recurringData.rules?.length || 0})` },
            { key: 'pnl', label: 'Profit & Loss' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={tab === t.key ? 'btn-royal h-8 px-3 text-xs' : 'btn-secondary h-8 px-3 text-xs'}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            className="input-field h-8 text-xs w-32"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
          >
            {MONTH_NAMES.map((m, idx) => (
              <option key={m} value={idx + 1}>{m}</option>
            ))}
          </select>
          <select
            className="input-field h-8 text-xs w-24"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => exportMonthlyExpenses(selectedYear, selectedMonth, 'pdf', settings.hotelName)}
            className="btn-primary h-8 px-2.5 text-xs"
          >
            <FileDown className="w-3.5 h-3.5" /> PDF
          </button>
          <button
            type="button"
            onClick={() => exportMonthlyExpenses(selectedYear, selectedMonth, 'excel', settings.hotelName)}
            className="btn-gold h-8 px-2.5 text-xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
          </button>
        </div>
      </div>

      {/* Monthly Recurring Reminders Banner */}
      {reminders.length > 0 && (
        <div className="card-premium p-4 bg-amber-50/70 border-amber-300 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Bell className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-bold text-amber-900">
                Monthly Recurring Reminders ({MONTH_NAMES[selectedMonth - 1]} {selectedYear}): {reminders.length} bill(s) need attention
              </div>
              <div className="text-amber-800 mt-0.5">
                {reminders.slice(0, 4).map((r) => `${r.title} (${formatMoney(r.amount, sym)} — ${r.expenseStatusThisMonth})`).join(' • ')}
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={handleGenerateAllDue} className="btn-gold h-8 px-3 text-xs">
              Generate Due Unpaid Entries
            </button>
            <button type="button" onClick={() => setTab('recurring')} className="btn-secondary h-8 px-3 text-xs">
              Manage Rules
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: EXPENSE DASHBOARD */}
      {loading && !dashboard && <DashboardSkeleton />}

      {(dashboard || !loading) && tab === 'dashboard' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            <div className="card-premium p-4">
              <div className="text-xs font-semibold text-slate-500">Today&apos;s Expenses</div>
              <div className="text-xl sm:text-2xl font-extrabold text-royal-800 mt-1">{formatMoney(k.todaysExpenses, sym)}</div>
            </div>
            <div className="card-premium p-4">
              <div className="text-xs font-semibold text-slate-500">{MONTH_NAMES[selectedMonth - 1]} Expenses</div>
              <div className="text-xl sm:text-2xl font-extrabold text-royal-800 mt-1">{formatMoney(k.thisMonthExpenses, sym)}</div>
            </div>
            <div className="card-premium p-4">
              <div className="text-xs font-semibold text-slate-500">Total This Year ({dashboard?.currentYear || selectedYear})</div>
              <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1">{formatMoney(k.thisYearExpenses, sym)}</div>
            </div>
            <div className="card-premium p-4">
              <div className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600" /> Pending Payments
              </div>
              <div className="text-xl sm:text-2xl font-extrabold text-amber-700 mt-1">{formatMoney(k.pendingPayments, sym)}</div>
              <div className="text-[11px] text-slate-400">{k.pendingCount || 0} unpaid bill(s)</div>
            </div>
            <div className="card-premium p-4 col-span-2 sm:col-span-1">
              <div className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-emerald-700" /> Employee Salaries
              </div>
              <div className="text-xl sm:text-2xl font-extrabold text-emerald-700 mt-1">{formatMoney(k.totalEmployeeSalaries, sym)}</div>
              <div className="text-[11px] text-slate-400">YTD: {formatMoney(k.totalEmployeeSalariesYear, sym)}</div>
            </div>
          </div>

          {/* Category-wise Expense Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 card-premium p-5 space-y-3">
              <h2 className="text-sm font-bold text-royal-800 uppercase tracking-wider">
                Category-Wise Summary ({MONTH_NAMES[selectedMonth - 1]} {selectedYear})
              </h2>
              {(dashboard?.categorySummary || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">No expenses recorded for this month yet.</p>
              ) : (
                <div className="space-y-3">
                  {(() => {
                    const maxCat = Math.max(1, ...dashboard.categorySummary.map((c) => c.totalAmount));
                    return dashboard.categorySummary.map((c) => (
                      <div key={c.category} className="space-y-1">
                        <div className="flex justify-between text-xs font-semibold">
                          <span>{c.category} ({c.count})</span>
                          <span className="text-royal-800">{formatMoney(c.totalAmount, sym)}</span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-royal-800 rounded-full" style={{ width: `${Math.round((c.totalAmount / maxCat) * 100)}%` }} />
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-500">
                          <span>Paid: {formatMoney(c.paidAmount, sym)}</span>
                          <span>Unpaid: {formatMoney(c.unpaidAmount, sym)}</span>
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 card-premium overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-bold text-royal-800 uppercase tracking-wider">Recent Expenses</h2>
                <button type="button" onClick={() => setTab('monthly')} className="text-xs font-bold text-royal-700 hover:underline">
                  Full Monthly Report &rarr;
                </button>
              </div>
              <ExpenseTable rows={dashboard?.recentExpenses || []} emptyMsg="No expenses recorded yet. Click 'Add Expense' above." />
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MONTHLY EXPENSE REPORT */}
      {tab === 'monthly' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 min-[400px]:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="card-premium p-4">
              <div className="text-xs text-slate-500 font-semibold">Total Monthly Expenses</div>
              <div className="text-2xl font-extrabold text-royal-800 mt-1">{formatMoney(monthSummary.totalMonthlyExpenses, sym)}</div>
              <div className="text-[11px] text-slate-400">{monthSummary.count || 0} entries</div>
            </div>
            <div className="card-premium p-4">
              <div className="text-xs text-slate-500 font-semibold">Paid Expenses</div>
              <div className="text-2xl font-extrabold text-emerald-700 mt-1">{formatMoney(monthSummary.paidTotal, sym)}</div>
              <div className="text-[11px] text-slate-400">{monthSummary.paidCount || 0} paid</div>
            </div>
            <div className="card-premium p-4">
              <div className="text-xs text-slate-500 font-semibold">Unpaid / Pending Expenses</div>
              <div className="text-2xl font-extrabold text-amber-700 mt-1">{formatMoney(monthSummary.unpaidTotal, sym)}</div>
              <div className="text-[11px] text-slate-400">{monthSummary.unpaidCount || 0} unpaid</div>
            </div>
            <div className="card-premium p-4">
              <div className="text-xs text-slate-500 font-semibold">Employee Salaries</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{formatMoney(monthSummary.salaryTotal, sym)}</div>
            </div>
          </div>

          <div className="card-premium p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="label-text">Category</label>
              <select className="input-field" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                <option value="">All Categories</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="label-text">Payment Status</label>
              <select className="input-field" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All Statuses</option>
                <option value="Paid">Paid Only</option>
                <option value="Unpaid">Unpaid Only</option>
              </select>
            </div>
            <div>
              <label className="label-text">Search</label>
              <SearchBar value={searchQuery} onChange={setSearchQuery} placeholder="Title, vendor, ID..." />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSplitView(splitView === 'split' ? 'all' : 'split')}
                className="btn-secondary flex-1 text-xs"
              >
                {splitView === 'split' ? 'Combined Table' : 'Split Paid / Unpaid'}
              </button>
            </div>
          </div>

          {loading ? (
            <div className="card-premium p-8 text-center text-xs text-slate-500">Loading monthly expenses...</div>
          ) : splitView === 'split' ? (
            <div className="space-y-4">
              <div className="card-premium overflow-hidden border-l-4 border-amber-500">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-amber-50/50">
                  <h3 className="text-sm font-bold text-amber-900">
                    Unpaid / Pending Expenses ({monthly?.unpaidExpenses?.length || 0}) — {formatMoney(monthSummary.unpaidTotal, sym)}
                  </h3>
                </div>
                <ExpenseTable rows={monthly?.unpaidExpenses || []} emptyMsg="No unpaid expenses for this month." />
              </div>

              <div className="card-premium overflow-hidden border-l-4 border-emerald-600">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-emerald-50/50">
                  <h3 className="text-sm font-bold text-emerald-900">
                    Paid Expenses ({monthly?.paidExpenses?.length || 0}) — {formatMoney(monthSummary.paidTotal, sym)}
                  </h3>
                </div>
                <ExpenseTable rows={monthly?.paidExpenses || []} emptyMsg="No paid expenses for this month." />
              </div>
            </div>
          ) : (
            <div className="card-premium overflow-hidden">
              <ExpenseTable rows={monthly?.expenses || []} emptyMsg="No expenses matching current filters." />
            </div>
          )}

          {/* Category Breakdown Table */}
          <div className="card-premium overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-bold text-sm text-royal-800">
              Category-Wise Breakdown — {monthly?.monthLabel}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="table-header">
                  <tr>
                    <th className="text-left px-4 py-2.5">Category</th>
                    <th className="text-right px-4 py-2.5">Entries</th>
                    <th className="text-right px-4 py-2.5">Paid</th>
                    <th className="text-right px-4 py-2.5">Unpaid</th>
                    <th className="text-right px-4 py-2.5">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(monthly?.categoryBreakdown || []).length === 0 ? (
                    <tr><td colSpan={5} className="p-5 text-center text-slate-400">No category data for selected month.</td></tr>
                  ) : (
                    monthly.categoryBreakdown.map((c) => (
                      <tr key={c.category}>
                        <td className="px-4 py-2.5 font-bold text-royal-800">{c.category}</td>
                        <td className="px-4 py-2.5 text-right">{c.count}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700 font-semibold">{formatMoney(c.paidAmount, sym)}</td>
                        <td className="px-4 py-2.5 text-right text-amber-700 font-semibold">{formatMoney(c.unpaidAmount, sym)}</td>
                        <td className="px-4 py-2.5 text-right font-extrabold">{formatMoney(c.totalAmount, sym)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RECURRING EXPENSES & REMINDERS */}
      {tab === 'recurring' && (
        <div className="space-y-4">
          <div className="card-premium p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-royal-800 flex items-center gap-2">
                <Repeat className="w-4 h-4 text-gold-600" />
                Recurring Monthly Expense Rules ({MONTH_NAMES[selectedMonth - 1]} {selectedYear})
              </h2>
              <p className="text-xs text-slate-500">
                Generated entries start as <b>Unpaid</b> (never auto-paid) and duplicates for the same month are blocked automatically.
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={handleGenerateAllDue} className="btn-gold h-9 px-3 text-xs">
                <CalendarClock className="w-4 h-4" /> Generate Due Entries ({MONTH_NAMES[selectedMonth - 1]})
              </button>
              <button type="button" onClick={() => setShowRecurringModal(true)} className="btn-primary h-9 px-3 text-xs">
                <Plus className="w-4 h-4" /> New Recurring Rule
              </button>
            </div>
          </div>

          <div className="card-premium overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="table-header">
                  <tr>
                    <th className="text-left px-4 py-2.5">Rule</th>
                    <th className="text-left px-4 py-2.5">Category</th>
                    <th className="text-left px-4 py-2.5">Vendor / Staff</th>
                    <th className="text-center px-4 py-2.5">Due Day</th>
                    <th className="text-right px-4 py-2.5">Amount</th>
                    <th className="text-left px-4 py-2.5">{MONTH_NAMES[selectedMonth - 1]} Status</th>
                    <th className="text-right px-4 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(recurringData.rules || []).length === 0 ? (
                    <tr><td colSpan={7} className="p-6 text-center text-slate-400">No recurring monthly expense rules configured yet.</td></tr>
                  ) : (
                    recurringData.rules.map((r) => (
                      <tr key={r._id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-slate-900">{r.title}</div>
                          <div className="text-[10px] font-mono text-slate-400">{r.ruleCode}</div>
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-royal-800">{r.category}</td>
                        <td className="px-4 py-2.5">{r.vendorName || '-'}</td>
                        <td className="px-4 py-2.5 text-center font-bold">Day {r.dueDayOfMonth}</td>
                        <td className="px-4 py-2.5 text-right font-extrabold">{formatMoney(r.amount, sym)}</td>
                        <td className="px-4 py-2.5">
                          {r.generatedThisMonth ? (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              r.expenseStatusThisMonth === 'Paid'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}>
                              Recorded ({r.expenseStatusThisMonth})
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                              Reminder: Not Created
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={r.generatedThisMonth}
                            onClick={() => handleGenerateRecurringForMonth(r)}
                            className="btn-gold h-7 px-2.5 text-[11px] disabled:opacity-40"
                          >
                            {r.generatedThisMonth ? 'Already Recorded' : 'Create Unpaid Entry'}
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRecurring(r)}
                              className="btn-danger h-7 px-2 text-[11px]"
                            >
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
          </div>
        </div>
      )}

      {/* TAB 4: PROFIT & LOSS */}
      {tab === 'pnl' && pnl && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="card-premium p-4 border-l-4 border-emerald-600">
              <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-600" /> Actual Revenue Received
              </div>
              <div className="text-2xl font-extrabold text-emerald-700 mt-1">
                {formatMoney(pnl.revenue.actualRevenueReceived, sym)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Gross: {formatMoney(pnl.revenue.grossReceivedPayments, sym)} &bull; Refunds: {formatMoney(pnl.revenue.totalRefunds, sym)}
              </div>
            </div>

            <div className="card-premium p-4 border-l-4 border-rose-600">
              <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <IndianRupee className="w-4 h-4 text-rose-600" /> Total Monthly Expenses
              </div>
              <div className="text-2xl font-extrabold text-rose-700 mt-1">
                {formatMoney(pnl.expenses.totalMonthlyExpenses, sym)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Paid: {formatMoney(pnl.expenses.paidExpensesTotal, sym)} &bull; Unpaid: {formatMoney(pnl.expenses.unpaidExpensesTotal, sym)}
              </div>
            </div>

            <div className={`card-premium p-4 border-l-4 ${pnl.netOperatingBalance >= 0 ? 'border-royal-800' : 'border-red-700'}`}>
              <div className="text-xs font-semibold text-slate-500">Net Operating Balance (Revenue - Expenses)</div>
              <div className={`text-2xl font-extrabold mt-1 ${pnl.netOperatingBalance >= 0 ? 'text-royal-800' : 'text-red-700'}`}>
                {pnl.netOperatingBalance < 0 ? '-' : ''}
                {formatMoney(Math.abs(pnl.netOperatingBalance), sym)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Completed Check-Outs: {pnl.revenue.completedBookingsCount} ({formatMoney(pnl.revenue.completedBookingsBilled, sym)})
              </div>
            </div>

            <div className="card-premium p-4 border-l-4 border-amber-500">
              <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-amber-600" /> Pending Customer Payments (Separate)
              </div>
              <div className="text-2xl font-extrabold text-amber-700 mt-1">
                {formatMoney(pnl.pendingCustomerPayments.monthPendingCustomerPayments, sym)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                All-Time Open Receivables: {formatMoney(pnl.pendingCustomerPayments.totalActivePendingReceivables, sym)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="card-premium p-5 space-y-3">
              <h3 className="text-sm font-bold text-royal-800 uppercase tracking-wider">
                Received Revenue Breakdown ({pnl.monthLabel})
              </h3>
              <p className="text-xs text-slate-500">
                Computed strictly from deduplicated completed payment transactions ({pnl.revenue.transactionCount} transactions). Pending customer balances are excluded from revenue.
              </p>
              <div className="divide-y divide-slate-100 text-xs">
                {(pnl.revenue.revenueByMethod || []).length === 0 ? (
                  <div className="py-6 text-center text-slate-400">No payments received in {pnl.monthLabel}.</div>
                ) : (
                  pnl.revenue.revenueByMethod.map((m) => (
                    <div key={m.method} className="py-2 flex justify-between font-semibold">
                      <span>{m.method}</span>
                      <span className="text-emerald-700 font-bold">{formatMoney(m.amount, sym)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="card-premium overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 font-bold text-sm text-amber-900 bg-amber-50/60">
                Pending Customer Payments ({pnl.pendingCustomerPayments.pendingBookings?.length || 0}) — Not Counted in Revenue
              </div>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-xs">
                  <thead className="table-header">
                    <tr>
                      <th className="text-left px-3 py-2">Booking</th>
                      <th className="text-left px-3 py-2">Guest</th>
                      <th className="text-left px-3 py-2">Room</th>
                      <th className="text-right px-3 py-2">Paid</th>
                      <th className="text-right px-3 py-2">Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(pnl.pendingCustomerPayments.pendingBookings || []).length === 0 ? (
                      <tr><td colSpan={5} className="p-5 text-center text-slate-400">No pending customer receivables for {pnl.monthLabel}.</td></tr>
                    ) : (
                      pnl.pendingCustomerPayments.pendingBookings.map((b) => (
                        <tr key={b.bookingId}>
                          <td className="px-3 py-2 font-bold text-royal-800">{b.bookingCode}</td>
                          <td className="px-3 py-2">{b.customerName}</td>
                          <td className="px-3 py-2">Rm {b.roomNumber}</td>
                          <td className="px-3 py-2 text-right">{formatMoney(b.paidAmount, sym)}</td>
                          <td className="px-3 py-2 text-right font-extrabold text-amber-700">{formatMoney(b.remainingAmount, sym)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT EXPENSE MODAL */}
      {showExpenseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-slate-200 my-auto overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white">
              <h3 className="font-bold">{editingExpense ? `Edit Expense (${editingExpense.expenseCode})` : 'Add New Hotel Expense'}</h3>
              <button type="button" onClick={() => setShowExpenseModal(false)}><X className="w-5 h-5" /></button>
            </div>

            <form onSubmit={handleSaveExpense} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="label-text">Expense Title *</label>
                  <input
                    required
                    className="input-field"
                    placeholder="e.g. December Electricity Bill"
                    value={expForm.title}
                    onChange={(e) => setExpForm({ ...expForm, title: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text">Expense Category *</label>
                  <select
                    required
                    className="input-field"
                    value={expForm.category}
                    onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                  >
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label-text">Amount ({sym}) *</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    className="input-field font-bold"
                    value={expForm.amount}
                    onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text">Expense Date (IST) *</label>
                  <input
                    type="date"
                    required
                    className="input-field"
                    value={expForm.expenseDate}
                    onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text">Payment Method *</label>
                  <select
                    className="input-field"
                    value={expForm.paymentMethod}
                    onChange={(e) => setExpForm({ ...expForm, paymentMethod: e.target.value })}
                  >
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label-text">Payment Status *</label>
                  <select
                    className="input-field"
                    value={expForm.paymentStatus}
                    onChange={(e) => setExpForm({ ...expForm, paymentStatus: e.target.value })}
                  >
                    <option value="Paid">Paid</option>
                    <option value="Unpaid">Unpaid</option>
                  </select>
                </div>
                <div>
                  <label className="label-text">
                    {expForm.category === 'Employee Salary' ? 'Employee / Receiver Name' : 'Vendor or Receiver Name'}
                  </label>
                  <input
                    className="input-field"
                    placeholder={expForm.category === 'Employee Salary' ? 'Staff member name' : 'Vendor / supplier / receiver'}
                    value={expForm.vendorName}
                    onChange={(e) => setExpForm({ ...expForm, vendorName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text">Paid By / Recorded By</label>
                  <input
                    className="input-field"
                    value={expForm.paidByName}
                    onChange={(e) => setExpForm({ ...expForm, paidByName: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label-text">Invoice / Receipt Upload (JPG, PNG, WEBP, PDF — Encrypted Vault)</label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    className="input-field py-1.5 text-xs"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                  />
                  {editingExpense?.receiptOriginalName && !receiptFile && (
                    <div className="text-[11px] text-slate-500 mt-1">Current receipt: {editingExpense.receiptOriginalName}</div>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="label-text">Notes / Description</label>
                  <textarea
                    rows={2}
                    className="input-field"
                    placeholder="Bill number, salary month, repair details, etc."
                    value={expForm.notes}
                    onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })}
                  />
                </div>
              </div>

              {!editingExpense && (
                <div className="p-3 rounded-xl bg-royal-50 border border-royal-100 flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs font-bold text-royal-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={expForm.isRecurring}
                      onChange={(e) => setExpForm({ ...expForm, isRecurring: e.target.checked })}
                    />
                    Make this a Recurring Monthly Expense (automatic monthly reminders, never auto-paid)
                  </label>
                  {expForm.isRecurring && (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-600">Due Day:</span>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        className="input-field w-20 h-8 text-xs"
                        value={expForm.dueDayOfMonth}
                        onChange={(e) => setExpForm({ ...expForm, dueDayOfMonth: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowExpenseModal(false)} className="btn-secondary">Cancel</button>
                <button type="submit" disabled={savingExpense} className="btn-primary">
                  {savingExpense ? 'Saving...' : editingExpense ? 'Save Changes' : 'Record Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NEW RECURRING RULE MODAL */}
      {showRecurringModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white">
              <h3 className="font-bold">New Recurring Monthly Expense Rule</h3>
              <button type="button" onClick={() => setShowRecurringModal(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateRecurring} className="p-4 sm:p-5 space-y-3.5">
              <div>
                <label className="label-text">Title *</label>
                <input required className="input-field" value={recForm.title} onChange={(e) => setRecForm({ ...recForm, title: e.target.value })} placeholder="e.g. Monthly Broadband Bill" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Category *</label>
                  <select className="input-field" value={recForm.category} onChange={(e) => setRecForm({ ...recForm, category: e.target.value })}>
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label-text">Expected Amount ({sym}) *</label>
                  <input type="number" min="1" required className="input-field font-bold" value={recForm.amount} onChange={(e) => setRecForm({ ...recForm, amount: e.target.value })} />
                </div>
                <div>
                  <label className="label-text">Due Day of Month (1–31)</label>
                  <input type="number" min="1" max="31" required className="input-field" value={recForm.dueDayOfMonth} onChange={(e) => setRecForm({ ...recForm, dueDayOfMonth: e.target.value })} />
                </div>
                <div>
                  <label className="label-text">Preferred Payment Method</label>
                  <select className="input-field" value={recForm.paymentMethod} onChange={(e) => setRecForm({ ...recForm, paymentMethod: e.target.value })}>
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="label-text">Vendor / Staff Name</label>
                <input className="input-field" value={recForm.vendorName} onChange={(e) => setRecForm({ ...recForm, vendorName: e.target.value })} />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={recForm.reminderEnabled} onChange={(e) => setRecForm({ ...recForm, reminderEnabled: e.target.checked })} />
                Show automatic monthly reminder until marked Paid
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowRecurringModal(false)} className="btn-secondary">Cancel</button>
                <button type="submit" className="btn-primary">Save Recurring Rule</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADMIN MANAGE EXPENSE CATEGORIES MODAL */}
      {showCatModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white">
              <h3 className="font-bold">Manage Expense Categories (Admin)</h3>
              <button type="button" onClick={() => setShowCatModal(false)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex gap-2">
                <input
                  className="input-field flex-1"
                  placeholder="Add category name..."
                  value={catInput}
                  onChange={(e) => setCatInput(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = catInput.trim();
                    if (!clean || editableCats.includes(clean)) return;
                    setEditableCats([...editableCats, clean]);
                    setCatInput('');
                  }}
                  className="btn-gold text-xs px-3"
                >
                  Add
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {editableCats.map((c) => (
                  <div key={c} className="px-3 py-2 flex items-center justify-between text-xs font-semibold">
                    <span>{c}</span>
                    {editableCats.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setEditableCats(editableCats.filter((x) => x !== c))}
                        className="text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowCatModal(false)} className="btn-secondary">Cancel</button>
                <button type="button" onClick={handleSaveCategories} className="btn-primary">Save Categories</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RECEIPT VIEWER MODAL */}
      {receiptViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 bg-royal-800 text-white">
              <div className="text-sm font-bold truncate">
                Receipt: {receiptViewer.exp.expenseCode} — {receiptViewer.exp.title}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={receiptViewer.url}
                  target="_blank"
                  rel="noreferrer"
                  download={receiptViewer.exp.receiptOriginalName || true}
                  className="btn-gold h-7 px-2.5 text-[11px]"
                >
                  Download
                </a>
                <button type="button" onClick={() => setReceiptViewer(null)}><X className="w-5 h-5" /></button>
              </div>
            </div>
            <div className="p-4 bg-slate-100 flex items-center justify-center max-h-[75vh] overflow-auto">
              {String(receiptViewer.exp.receiptMimeType || '').includes('pdf') ? (
                <iframe title="Expense Receipt PDF" src={receiptViewer.url} className="w-full h-[65vh] rounded-lg bg-white" />
              ) : (
                <img src={receiptViewer.url} alt="Expense Receipt" className="max-h-[68vh] rounded-lg shadow" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
