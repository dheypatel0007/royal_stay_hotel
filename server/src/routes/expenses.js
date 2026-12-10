const express = require('express');
const path = require('path');
const multer = require('multer');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const Expense = require('../models/Expense');
const RecurringExpense = require('../models/RecurringExpense');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const HotelSettings = require('../models/HotelSettings');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { toISTDateISO, formatISTDateDDMMYYYY, formatISTDateTime, parseISTDateTime } = require('../utils/istTime');
const { generateExpenseCode, generateRecurringExpenseCode } = require('../utils/counters');
const { signTemporaryToken, verifyTemporaryToken } = require('../utils/cryptoVault');
const { putEncryptedObject, getDecryptedObject, deleteEncryptedObject } = require('../utils/objectStorage');
const { DEFAULT_EXPENSE_CATEGORIES } = require('../seed');

const router = express.Router();

const uploadReceipt = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    if (/^(image\/(png|jpe?g|webp)|application\/pdf)$/i.test(file.mimetype)) cb(null, true);
    else cb(new Error('Permitted receipt formats: JPG, JPEG, PNG, WEBP, PDF (max 10 MB).'));
  },
});

const ALLOWED_PAYMENT_METHODS = ['Cash', 'UPI', 'Bank Transfer', 'Card'];
const ALLOWED_PAYMENT_STATUS = ['Paid', 'Unpaid'];

function resolveMonthKey(year, month) {
  const todayISO = toISTDateISO(new Date());
  const y = Number(year) || Number(todayISO.slice(0, 4));
  const m = Number(month) || Number(todayISO.slice(5, 7));
  const safeY = Math.min(2100, Math.max(2000, y));
  const safeM = Math.min(12, Math.max(1, m));
  return `${safeY}-${String(safeM).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey) {
  const [y, m] = String(monthKey).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, 15));
  return dt.toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

async function getExpenseCategoriesList() {
  const settings = await HotelSettings.findOne();
  const list = settings && Array.isArray(settings.expenseCategories) && settings.expenseCategories.length > 0
    ? settings.expenseCategories
    : DEFAULT_EXPENSE_CATEGORIES;
  return list;
}

function buildCategoryBreakdown(expenses) {
  const map = new Map();
  for (const ex of expenses) {
    const cat = ex.category || 'Other Expenses';
    if (!map.has(cat)) {
      map.set(cat, { category: cat, totalAmount: 0, paidAmount: 0, unpaidAmount: 0, count: 0 });
    }
    const row = map.get(cat);
    const amt = Number(ex.amount) || 0;
    row.totalAmount += amt;
    row.count += 1;
    if (ex.paymentStatus === 'Paid') row.paidAmount += amt;
    else row.unpaidAmount += amt;
  }
  return Array.from(map.values()).sort((a, b) => b.totalAmount - a.totalAmount);
}

async function buildMonthlyExpenseReport({ year, month, category = '', paymentStatus = '', q = '' }) {
  const monthKey = resolveMonthKey(year, month);
  const allMonth = await Expense.find({ monthKey }).sort({ expenseDateISO: -1, createdAt: -1 });

  let filtered = allMonth;
  if (category) filtered = filtered.filter((e) => e.category === category);
  if (paymentStatus) filtered = filtered.filter((e) => e.paymentStatus === paymentStatus);
  if (q) {
    const term = String(q).trim().toLowerCase();
    filtered = filtered.filter((e) =>
      String(e.expenseCode || '').toLowerCase().includes(term) ||
      String(e.title || '').toLowerCase().includes(term) ||
      String(e.category || '').toLowerCase().includes(term) ||
      String(e.vendorName || '').toLowerCase().includes(term) ||
      String(e.paidByName || '').toLowerCase().includes(term) ||
      String(e.notes || '').toLowerCase().includes(term)
    );
  }

  const paidExpenses = filtered.filter((e) => e.paymentStatus === 'Paid');
  const unpaidExpenses = filtered.filter((e) => e.paymentStatus !== 'Paid');
  const totalMonthlyExpenses = filtered.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const paidTotal = paidExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const unpaidTotal = unpaidExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const salaryTotal = filtered
    .filter((e) => e.category === 'Employee Salary')
    .reduce((s, e) => s + (Number(e.amount) || 0), 0);

  return {
    monthKey,
    monthLabel: formatMonthLabel(monthKey),
    summary: {
      totalMonthlyExpenses,
      paidTotal,
      unpaidTotal,
      salaryTotal,
      count: filtered.length,
      paidCount: paidExpenses.length,
      unpaidCount: unpaidExpenses.length,
    },
    categoryBreakdown: buildCategoryBreakdown(filtered),
    expenses: filtered,
    paidExpenses,
    unpaidExpenses,
  };
}

async function computeRecurringReminders(monthKey) {
  const todayISO = toISTDateISO(new Date());
  const currentMonthKey = todayISO.slice(0, 7);
  const currentDay = Number(todayISO.slice(8, 10));
  const targetMonth = monthKey || currentMonthKey;

  const [rules, monthExpenses] = await Promise.all([
    RecurringExpense.find({ isActive: true }).sort({ dueDayOfMonth: 1, createdAt: -1 }),
    Expense.find({ monthKey: targetMonth }),
  ]);

  const byRule = new Map();
  for (const ex of monthExpenses) {
    if (ex.recurringRuleId) {
      byRule.set(String(ex.recurringRuleId), ex);
    }
  }

  return rules.map((r) => {
    const plain = typeof r.toObject === 'function' ? r.toObject() : { ...r };
    const existing = byRule.get(String(r._id)) || null;
    const isPastOrDueDay = targetMonth < currentMonthKey || (targetMonth === currentMonthKey && currentDay >= (Number(r.dueDayOfMonth) || 1));
    const needsEntry = !existing;
    const needsPayment = existing ? existing.paymentStatus !== 'Paid' : true;
    const isDueReminder = Boolean(r.reminderEnabled) && ((needsEntry && isPastOrDueDay) || (existing && existing.paymentStatus === 'Unpaid'));

    return {
      ...plain,
      monthKey: targetMonth,
      generatedThisMonth: Boolean(existing),
      generatedExpenseId: existing ? String(existing._id) : null,
      generatedExpenseCode: existing ? existing.expenseCode : null,
      expenseStatusThisMonth: existing ? existing.paymentStatus : 'Not Created',
      isDueReminder,
      needsEntry,
      needsPayment,
    };
  });
}

// Get expense categories
router.get('/categories', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const categories = await getExpenseCategoriesList();
    res.json(categories);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Admin updates expense categories
router.put('/categories', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const { categories } = req.body || {};
    if (!Array.isArray(categories) || categories.length === 0) {
      return res.status(400).json({ message: 'At least one expense category is required.' });
    }
    const cleaned = Array.from(
      new Set(
        categories
          .map((c) => String(c || '').trim())
          .filter(Boolean)
      )
    );
    if (cleaned.length === 0) {
      return res.status(400).json({ message: 'Category names cannot be empty.' });
    }

    let settings = await HotelSettings.findOne();
    if (!settings) settings = await HotelSettings.create({});
    settings.expenseCategories = cleaned;
    await settings.save();

    await logActivity(req, 'UPDATE_EXPENSE_CATEGORIES', 'HotelSettings', settings._id, `Updated ${cleaned.length} expense categories`);
    res.json(cleaned);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Expense dashboard metrics
router.get('/dashboard', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const todayISO = toISTDateISO(new Date());
    const currentYear = todayISO.slice(0, 4);
    const selectedMonthKey = resolveMonthKey(req.query.year, req.query.month);

    const [allExpenses, reminders] = await Promise.all([
      Expense.find({}).sort({ expenseDateISO: -1, createdAt: -1 }),
      computeRecurringReminders(selectedMonthKey),
    ]);

    const todaysExpenses = allExpenses
      .filter((e) => e.expenseDateISO === todayISO)
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const monthExpenses = allExpenses.filter((e) => e.monthKey === selectedMonthKey);
    const thisMonthExpenses = monthExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const yearExpenses = allExpenses.filter((e) => String(e.expenseDateISO || '').startsWith(currentYear));
    const thisYearExpenses = yearExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const allUnpaid = allExpenses.filter((e) => e.paymentStatus !== 'Paid');
    const pendingPayments = allUnpaid.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const monthPendingPayments = monthExpenses
      .filter((e) => e.paymentStatus !== 'Paid')
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const totalEmployeeSalariesMonth = monthExpenses
      .filter((e) => e.category === 'Employee Salary')
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const totalEmployeeSalariesYear = yearExpenses
      .filter((e) => e.category === 'Employee Salary')
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);

    res.json({
      todayISO,
      selectedMonthKey,
      selectedMonthLabel: formatMonthLabel(selectedMonthKey),
      currentYear,
      kpis: {
        todaysExpenses,
        thisMonthExpenses,
        thisYearExpenses,
        pendingPayments,
        pendingCount: allUnpaid.length,
        monthPendingPayments,
        totalEmployeeSalaries: totalEmployeeSalariesMonth,
        totalEmployeeSalariesYear,
      },
      categorySummary: buildCategoryBreakdown(monthExpenses),
      reminders: reminders.filter((r) => r.isDueReminder || r.needsEntry),
      recentExpenses: allExpenses.slice(0, 10),
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Monthly expense report
router.get('/monthly', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const report = await buildMonthlyExpenseReport(req.query);
    res.json(report);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Export monthly expense report to Excel
router.get('/monthly/excel', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const report = await buildMonthlyExpenseReport(req.query);
    const workbook = new ExcelJS.Workbook();

    const summarySheet = workbook.addWorksheet('Monthly Summary');
    summarySheet.columns = [
      { header: 'Metric', key: 'metric', width: 32 },
      { header: 'Value', key: 'value', width: 24 },
    ];
    summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    summarySheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2447' } };
    summarySheet.addRows([
      { metric: 'Period', value: report.monthLabel },
      { metric: 'Total Monthly Expenses (INR)', value: report.summary.totalMonthlyExpenses },
      { metric: 'Paid Expenses (INR)', value: report.summary.paidTotal },
      { metric: 'Unpaid / Pending Expenses (INR)', value: report.summary.unpaidTotal },
      { metric: 'Employee Salaries (INR)', value: report.summary.salaryTotal },
      { metric: 'Total Expense Entries', value: report.summary.count },
    ]);

    const catSheet = workbook.addWorksheet('Category Breakdown');
    catSheet.columns = [
      { header: 'Category', key: 'category', width: 28 },
      { header: 'Entries', key: 'count', width: 12 },
      { header: 'Paid (INR)', key: 'paidAmount', width: 16 },
      { header: 'Unpaid (INR)', key: 'unpaidAmount', width: 16 },
      { header: 'Total (INR)', key: 'totalAmount', width: 16 },
    ];
    catSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    catSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2447' } };
    report.categoryBreakdown.forEach((c) => catSheet.addRow(c));

    const detailSheet = workbook.addWorksheet('Expenses');
    detailSheet.columns = [
      { header: 'Expense ID', key: 'expenseCode', width: 18 },
      { header: 'Date (IST)', key: 'dateStr', width: 14 },
      { header: 'Title', key: 'title', width: 26 },
      { header: 'Category', key: 'category', width: 24 },
      { header: 'Vendor / Receiver', key: 'vendorName', width: 22 },
      { header: 'Amount (INR)', key: 'amount', width: 14 },
      { header: 'Payment Method', key: 'paymentMethod', width: 16 },
      { header: 'Status', key: 'paymentStatus', width: 12 },
      { header: 'Paid / Recorded By', key: 'paidByName', width: 20 },
      { header: 'Notes', key: 'notes', width: 28 },
    ];
    detailSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    detailSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2447' } };
    report.expenses.forEach((e) => {
      detailSheet.addRow({
        expenseCode: e.expenseCode,
        dateStr: formatISTDateDDMMYYYY(e.expenseDateISO),
        title: e.title,
        category: e.category,
        vendorName: e.vendorName || '-',
        amount: Number(e.amount) || 0,
        paymentMethod: e.paymentMethod,
        paymentStatus: e.paymentStatus,
        paidByName: e.paidByName || e.recordedByName || '-',
        notes: e.notes || '-',
      });
    });

    await logActivity(req, 'EXPORT_MONTHLY_EXPENSES_EXCEL', 'Expense', report.monthKey, `Exported ${report.expenses.length} expenses for ${report.monthLabel} to Excel`);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="royal-stay-expenses-${report.monthKey}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Export monthly expense report to PDF
router.get('/monthly/pdf', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const [report, settings] = await Promise.all([
      buildMonthlyExpenseReport(req.query),
      HotelSettings.findOne(),
    ]);

    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="royal-stay-expenses-${report.monthKey}.pdf"`);
    doc.pipe(res);

    doc.rect(0, 0, doc.page.width, 62).fill('#0F2447');
    doc.rect(0, 62, doc.page.width, 3).fill('#C59B27');
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(`${(settings && settings.hotelName) || 'ROYAL STAY HOTEL'} — MONTHLY EXPENSE REPORT`, 30, 16);
    doc
      .fillColor('#E2E8F0')
      .font('Helvetica')
      .fontSize(9.5)
      .text(
        `Month: ${report.monthLabel}   |   Entries: ${report.summary.count}   |   Total: Rs. ${report.summary.totalMonthlyExpenses.toLocaleString('en-IN')}   |   Paid: Rs. ${report.summary.paidTotal.toLocaleString('en-IN')}   |   Unpaid: Rs. ${report.summary.unpaidTotal.toLocaleString('en-IN')}   |   Generated: ${formatISTDateTime(new Date())}`,
        30,
        38
      );

    let y = 78;
    const cols = [
      { label: 'ID', key: 'expenseCode', w: 92 },
      { label: 'Date', key: 'dateStr', w: 62 },
      { label: 'Expense Title', key: 'title', w: 138 },
      { label: 'Category', key: 'category', w: 112 },
      { label: 'Vendor / Receiver', key: 'vendorName', w: 108 },
      { label: 'Method', key: 'paymentMethod', w: 72 },
      { label: 'Status', key: 'paymentStatus', w: 52 },
      { label: 'Amount', key: 'amountStr', w: 68 },
      { label: 'Paid/Rec By', key: 'paidByName', w: 78 },
    ];

    function drawHeader() {
      doc.rect(30, y, 782, 20).fill('#0F2447');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
      let x = 32;
      cols.forEach((c) => {
        doc.text(c.label, x, y + 6, { width: c.w - 4, ellipsis: true });
        x += c.w;
      });
      y += 20;
    }

    drawHeader();

    report.expenses.forEach((e, idx) => {
      if (y > 540) {
        doc.addPage();
        y = 30;
        drawHeader();
      }
      const bg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      doc.rect(30, y, 782, 18).fillAndStroke(bg, '#E2E8F0');
      doc.fillColor('#1E293B').font('Helvetica').fontSize(7.3);
      const rowData = {
        expenseCode: e.expenseCode,
        dateStr: formatISTDateDDMMYYYY(e.expenseDateISO),
        title: e.title,
        category: e.category,
        vendorName: e.vendorName || '-',
        paymentMethod: e.paymentMethod,
        paymentStatus: e.paymentStatus,
        amountStr: `Rs. ${(Number(e.amount) || 0).toLocaleString('en-IN')}`,
        paidByName: e.paidByName || e.recordedByName || '-',
      };
      let x = 32;
      cols.forEach((c) => {
        doc.text(String(rowData[c.key] ?? '-'), x, y + 5, { width: c.w - 4, ellipsis: true });
        x += c.w;
      });
      y += 18;
    });

    await logActivity(req, 'EXPORT_MONTHLY_EXPENSES_PDF', 'Expense', report.monthKey, `Exported ${report.expenses.length} expenses for ${report.monthLabel} to PDF`);
    doc.end();
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Monthly Profit & Loss (deduplicated transactions + separated pending customer receivables)
router.get('/profit-loss', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const monthKey = resolveMonthKey(req.query.year, req.query.month);
    const [allBookings, allTxns, monthExpenses] = await Promise.all([
      Booking.find({}).populate('customerId', 'fullName mobile'),
      Transaction.find({}),
      Expense.find({ monthKey }),
    ]);

    // Strictly deduplicate transactions by _id so the same transaction is never counted twice
    const uniqueTxns = [];
    const seenTxnIds = new Set();
    for (const t of allTxns) {
      const id = String(t._id);
      if (seenTxnIds.has(id)) continue;
      seenTxnIds.add(id);
      uniqueTxns.push(t);
    }

    let grossReceivedPayments = 0;
    let totalRefunds = 0;
    const revenueByMethod = {};
    const monthTxns = [];

    for (const t of uniqueTxns) {
      const dateKey = toISTDateISO(t.paymentDate);
      if (!dateKey.startsWith(monthKey)) continue;
      monthTxns.push(t);
      const amt = Number(t.amount) || 0;
      if (t.status === 'Refunded' || t.paymentType === 'Refund') {
        totalRefunds += amt;
      } else if (t.status === 'Completed') {
        grossReceivedPayments += amt;
        revenueByMethod[t.paymentMethod] = (revenueByMethod[t.paymentMethod] || 0) + amt;
      }
    }

    const actualRevenueReceived = Math.max(0, grossReceivedPayments - totalRefunds);

    // Strictly deduplicate bookings by _id
    const uniqueBookings = [];
    const seenBookingIds = new Set();
    for (const b of allBookings) {
      const id = String(b._id);
      if (seenBookingIds.has(id)) continue;
      seenBookingIds.add(id);
      uniqueBookings.push(b);
    }

    let completedBookingsCount = 0;
    let completedBookingsBilled = 0;
    let monthPendingCustomerPayments = 0;
    let totalActivePendingReceivables = 0;
    const pendingCustomerBookings = [];

    for (const b of uniqueBookings) {
      if (b.status === 'Cancelled') continue;
      const rem = Math.max(0, Number(b.remainingAmount) || 0);
      const checkOutKey = toISTDateISO(b.actualCheckOutAt || b.expectedCheckOutDate);
      const checkInKey = toISTDateISO(b.actualCheckInAt || b.checkInDate);

      if (b.status === 'Checked-Out' && checkOutKey.startsWith(monthKey)) {
        completedBookingsCount += 1;
        completedBookingsBilled += Number(b.totalAmount) || 0;
      }

      if (rem > 0) {
        totalActivePendingReceivables += rem;
        if (checkInKey.startsWith(monthKey) || checkOutKey.startsWith(monthKey)) {
          monthPendingCustomerPayments += rem;
          pendingCustomerBookings.push({
            bookingId: String(b._id),
            bookingCode: b.bookingCode,
            customerName: b.customerId?.fullName || '-',
            roomNumber: b.roomNumber,
            status: b.status,
            totalAmount: Number(b.totalAmount) || 0,
            paidAmount: Number(b.paidAmount) || 0,
            remainingAmount: rem,
          });
        }
      }
    }

    const totalMonthlyExpenses = monthExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const paidExpensesTotal = monthExpenses
      .filter((e) => e.paymentStatus === 'Paid')
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const unpaidExpensesTotal = monthExpenses
      .filter((e) => e.paymentStatus !== 'Paid')
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const netOperatingBalance = actualRevenueReceived - totalMonthlyExpenses;
    const cashOperatingSurplus = actualRevenueReceived - paidExpensesTotal;

    res.json({
      monthKey,
      monthLabel: formatMonthLabel(monthKey),
      revenue: {
        actualRevenueReceived,
        grossReceivedPayments,
        totalRefunds,
        transactionCount: monthTxns.length,
        completedBookingsCount,
        completedBookingsBilled,
        revenueByMethod: Object.entries(revenueByMethod).map(([method, amount]) => ({ method, amount })),
      },
      pendingCustomerPayments: {
        monthPendingCustomerPayments,
        totalActivePendingReceivables,
        pendingBookings: pendingCustomerBookings,
      },
      expenses: {
        totalMonthlyExpenses,
        paidExpensesTotal,
        unpaidExpensesTotal,
        expenseCount: monthExpenses.length,
        categoryBreakdown: buildCategoryBreakdown(monthExpenses),
      },
      netOperatingBalance,
      cashOperatingSurplus,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Recurring expense rules & reminders
router.get('/recurring', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const monthKey = resolveMonthKey(req.query.year, req.query.month);
    const list = await computeRecurringReminders(monthKey);
    res.json({ monthKey, monthLabel: formatMonthLabel(monthKey), rules: list });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/recurring', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const {
      title,
      category,
      amount,
      dueDayOfMonth = 1,
      paymentMethod = 'Bank Transfer',
      vendorName = '',
      notes = '',
      reminderEnabled = true,
    } = req.body || {};

    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Recurring expense title is required.' });
    }
    if (!category || !String(category).trim()) {
      return res.status(400).json({ message: 'Recurring expense category is required.' });
    }
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      return res.status(400).json({ message: 'Amount must be greater than zero.' });
    }
    if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({ message: 'Invalid payment method.' });
    }
    const safeDay = Math.min(31, Math.max(1, Number(dueDayOfMonth) || 1));

    const ruleCode = await generateRecurringExpenseCode();
    const rule = await RecurringExpense.create({
      ruleCode,
      title: String(title).trim(),
      category: String(category).trim(),
      amount: numAmt,
      dueDayOfMonth: safeDay,
      paymentMethod,
      vendorName: String(vendorName || '').trim(),
      notes: String(notes || '').trim(),
      reminderEnabled: Boolean(reminderEnabled),
      isActive: true,
      createdBy: req.user.id,
      createdByName: req.user.name,
    });

    await logActivity(req, 'CREATE_RECURRING_EXPENSE', 'RecurringExpense', rule._id, `Created recurring expense "${rule.title}" (${rule.category}) ₹${rule.amount}`);
    res.status(201).json(rule);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/recurring/:id', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const rule = await RecurringExpense.findById(req.params.id);
    if (!rule) return res.status(404).json({ message: 'Recurring expense rule not found.' });

    const { title, category, amount, dueDayOfMonth, paymentMethod, vendorName, notes, reminderEnabled, isActive } = req.body || {};
    if (title !== undefined) {
      if (!String(title).trim()) return res.status(400).json({ message: 'Title cannot be empty.' });
      rule.title = String(title).trim();
    }
    if (category !== undefined) rule.category = String(category).trim();
    if (amount !== undefined) {
      const n = Number(amount);
      if (!Number.isFinite(n) || n <= 0) return res.status(400).json({ message: 'Amount must be greater than zero.' });
      rule.amount = n;
    }
    if (dueDayOfMonth !== undefined) rule.dueDayOfMonth = Math.min(31, Math.max(1, Number(dueDayOfMonth) || 1));
    if (paymentMethod !== undefined) {
      if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) return res.status(400).json({ message: 'Invalid payment method.' });
      rule.paymentMethod = paymentMethod;
    }
    if (vendorName !== undefined) rule.vendorName = String(vendorName).trim();
    if (notes !== undefined) rule.notes = String(notes).trim();
    if (reminderEnabled !== undefined) rule.reminderEnabled = Boolean(reminderEnabled);
    if (isActive !== undefined) rule.isActive = Boolean(isActive);

    await rule.save();
    await logActivity(req, 'UPDATE_RECURRING_EXPENSE', 'RecurringExpense', rule._id, `Updated recurring rule ${rule.ruleCode}`);
    res.json(rule);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.delete('/recurring/:id', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const rule = await RecurringExpense.findByIdAndDelete(req.params.id);
    if (!rule) return res.status(404).json({ message: 'Recurring expense rule not found.' });
    await logActivity(req, 'DELETE_RECURRING_EXPENSE', 'RecurringExpense', req.params.id, `Deleted recurring rule ${rule.title}`);
    res.json({ message: `Recurring expense "${rule.title}" deleted.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

async function createExpenseFromRecurringRule(rule, monthKey, user) {
  const existing = await Expense.findOne({ recurringRuleId: String(rule._id), monthKey });
  if (existing) {
    return { created: false, duplicate: true, expense: existing };
  }

  const [y, m] = monthKey.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = Math.min(lastDay, Math.max(1, Number(rule.dueDayOfMonth) || 1));
  const expenseDateISO = `${monthKey}-${String(day).padStart(2, '0')}`;
  const expenseDate = parseISTDateTime(expenseDateISO, '10:00') || new Date(`${expenseDateISO}T10:00:00+05:30`);

  const expenseCode = await generateExpenseCode();
  const created = await Expense.create({
    expenseCode,
    title: rule.title,
    category: rule.category,
    amount: Number(rule.amount),
    expenseDate,
    expenseDateISO,
    monthKey,
    paymentMethod: rule.paymentMethod || 'Bank Transfer',
    // Never automatically mark recurring expense as Paid
    paymentStatus: 'Unpaid',
    paidAt: null,
    paidByName: user.name,
    recordedBy: user.id,
    recordedByName: user.name,
    vendorName: rule.vendorName || '',
    notes: rule.notes ? `${rule.notes} (Monthly recurring)` : 'Monthly recurring expense reminder',
    isRecurring: true,
    recurringRuleId: String(rule._id),
    isSampleData: false,
  });

  rule.lastGeneratedMonth = monthKey;
  await rule.save();

  return { created: true, duplicate: false, expense: created };
}

router.post('/recurring/:id/generate', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const rule = await RecurringExpense.findById(req.params.id);
    if (!rule) return res.status(404).json({ message: 'Recurring expense rule not found.' });

    const monthKey = resolveMonthKey(req.body?.year, req.body?.month);
    const result = await createExpenseFromRecurringRule(rule, monthKey, req.user);
    if (result.duplicate) {
      return res.status(409).json({
        message: `Duplicate prevented: "${rule.title}" is already recorded for ${formatMonthLabel(monthKey)} (${result.expense.expenseCode}).`,
        expense: result.expense,
      });
    }

    await logActivity(req, 'GENERATE_RECURRING_EXPENSE', 'Expense', result.expense._id, `Generated Unpaid recurring expense ${result.expense.expenseCode} for ${monthKey}`);
    res.status(201).json(result.expense);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/recurring/generate-due', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const monthKey = resolveMonthKey(req.body?.year, req.body?.month);
    const rules = await RecurringExpense.find({ isActive: true });
    const created = [];
    const skippedDuplicates = [];

    for (const rule of rules) {
      const outcome = await createExpenseFromRecurringRule(rule, monthKey, req.user);
      if (outcome.created) created.push(outcome.expense);
      else skippedDuplicates.push(rule.title);
    }

    if (created.length > 0) {
      await logActivity(req, 'GENERATE_DUE_RECURRING_EXPENSES', 'Expense', monthKey, `Generated ${created.length} Unpaid recurring expenses for ${monthKey}`);
    }

    res.json({
      monthKey,
      createdCount: created.length,
      skippedDuplicatesCount: skippedDuplicates.length,
      created,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// List expenses
router.get('/', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const { year, month, category = '', paymentStatus = '', q = '' } = req.query;
    let list = await Expense.find({}).sort({ expenseDateISO: -1, createdAt: -1 });
    if (year && month) {
      const mk = resolveMonthKey(year, month);
      list = list.filter((e) => e.monthKey === mk);
    } else if (year) {
      list = list.filter((e) => String(e.expenseDateISO || '').startsWith(String(year)));
    }
    if (category) list = list.filter((e) => e.category === category);
    if (paymentStatus) list = list.filter((e) => e.paymentStatus === paymentStatus);
    if (q) {
      const term = String(q).trim().toLowerCase();
      list = list.filter((e) =>
        String(e.expenseCode || '').toLowerCase().includes(term) ||
        String(e.title || '').toLowerCase().includes(term) ||
        String(e.category || '').toLowerCase().includes(term) ||
        String(e.vendorName || '').toLowerCase().includes(term)
      );
    }
    res.json(list);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Create expense (with optional receipt upload & optional recurring rule creation)
router.post('/', authenticate, authorize('ADMIN', 'ACCOUNTANT'), uploadReceipt.single('receipt'), async (req, res) => {
  try {
    const {
      title,
      category,
      amount,
      expenseDate,
      paymentMethod = 'Cash',
      paymentStatus = 'Paid',
      paidByName = '',
      vendorName = '',
      notes = '',
      isRecurring = false,
      dueDayOfMonth = '',
    } = req.body || {};

    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Expense title is required.' });
    }
    if (!category || !String(category).trim()) {
      return res.status(400).json({ message: 'Expense category is required.' });
    }
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      return res.status(400).json({ message: 'Expense amount must be greater than zero.' });
    }
    if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({ message: 'Payment method must be Cash, UPI, Bank Transfer, or Card.' });
    }
    if (!ALLOWED_PAYMENT_STATUS.includes(paymentStatus)) {
      return res.status(400).json({ message: 'Payment status must be Paid or Unpaid.' });
    }

    const expenseDateISO = toISTDateISO(expenseDate || new Date());
    if (!expenseDateISO) {
      return res.status(400).json({ message: 'Valid expense date is required.' });
    }
    const monthKey = expenseDateISO.slice(0, 7);
    const parsedDate = parseISTDateTime(expenseDateISO, '12:00') || new Date(`${expenseDateISO}T12:00:00+05:30`);

    let receiptMeta = {
      receiptStorageProvider: '',
      receiptStorageReference: '',
      receiptOriginalName: '',
      receiptMimeType: '',
      receiptSizeBytes: 0,
    };

    if (req.file) {
      const ext = path.extname(req.file.originalname) || '.bin';
      const objectKey = `expense-receipt-${Date.now()}${ext}`;
      const stored = await putEncryptedObject(objectKey, req.file.buffer);
      receiptMeta = {
        receiptStorageProvider: stored.storageProvider,
        receiptStorageReference: stored.storageReference,
        receiptOriginalName: req.file.originalname,
        receiptMimeType: req.file.mimetype,
        receiptSizeBytes: req.file.size || req.file.buffer.length,
      };
    }

    const makeRecurring = isRecurring === true || isRecurring === 'true';
    let recurringRuleId = '';
    if (makeRecurring) {
      const dayNum = Math.min(31, Math.max(1, Number(dueDayOfMonth) || Number(expenseDateISO.slice(8, 10)) || 1));
      const existingRule = await RecurringExpense.findOne({
        title: String(title).trim(),
        category: String(category).trim(),
        isActive: true,
      });
      if (existingRule) {
        const dup = await Expense.findOne({ recurringRuleId: String(existingRule._id), monthKey });
        if (dup) {
          return res.status(409).json({
            message: `Duplicate recurring expense prevented: "${existingRule.title}" already has an entry for ${formatMonthLabel(monthKey)} (${dup.expenseCode}).`,
          });
        }
        recurringRuleId = String(existingRule._id);
        existingRule.lastGeneratedMonth = monthKey;
        await existingRule.save();
      } else {
        const ruleCode = await generateRecurringExpenseCode();
        const createdRule = await RecurringExpense.create({
          ruleCode,
          title: String(title).trim(),
          category: String(category).trim(),
          amount: numAmount,
          dueDayOfMonth: dayNum,
          paymentMethod,
          vendorName: String(vendorName || '').trim(),
          notes: String(notes || '').trim(),
          reminderEnabled: true,
          isActive: true,
          lastGeneratedMonth: monthKey,
          createdBy: req.user.id,
          createdByName: req.user.name,
        });
        recurringRuleId = String(createdRule._id);
      }
    }

    const expenseCode = await generateExpenseCode();
    const expense = await Expense.create({
      expenseCode,
      title: String(title).trim(),
      category: String(category).trim(),
      amount: numAmount,
      expenseDate: parsedDate,
      expenseDateISO,
      monthKey,
      paymentMethod,
      paymentStatus,
      paidAt: paymentStatus === 'Paid' ? new Date() : null,
      paidByName: String(paidByName || req.user.name).trim(),
      recordedBy: req.user.id,
      recordedByName: req.user.name,
      vendorName: String(vendorName || '').trim(),
      ...receiptMeta,
      notes: String(notes || '').trim(),
      isRecurring: makeRecurring,
      recurringRuleId,
      isSampleData: false,
    });

    await logActivity(req, 'CREATE_EXPENSE', 'Expense', expense._id, `Recorded ${expense.expenseCode}: ${expense.title} (${expense.category}) ₹${expense.amount} [${expense.paymentStatus}]`);
    res.status(201).json(expense);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Edit expense
router.put('/:id', authenticate, authorize('ADMIN', 'ACCOUNTANT'), uploadReceipt.single('receipt'), async (req, res) => {
  try {
    const expense = await Expense.findById(req.params.id);
    if (!expense) return res.status(404).json({ message: 'Expense not found.' });

    const { title, category, amount, expenseDate, paymentMethod, paymentStatus, paidByName, vendorName, notes } = req.body || {};
    if (title !== undefined) {
      if (!String(title).trim()) return res.status(400).json({ message: 'Expense title cannot be empty.' });
      expense.title = String(title).trim();
    }
    if (category !== undefined) {
      if (!String(category).trim()) return res.status(400).json({ message: 'Expense category cannot be empty.' });
      expense.category = String(category).trim();
    }
    if (amount !== undefined) {
      const n = Number(amount);
      if (!Number.isFinite(n) || n <= 0) return res.status(400).json({ message: 'Amount must be greater than zero.' });
      expense.amount = n;
    }
    if (expenseDate !== undefined) {
      const iso = toISTDateISO(expenseDate);
      if (!iso) return res.status(400).json({ message: 'Invalid expense date.' });
      expense.expenseDateISO = iso;
      expense.monthKey = iso.slice(0, 7);
      expense.expenseDate = parseISTDateTime(iso, '12:00') || new Date(`${iso}T12:00:00+05:30`);
    }
    if (paymentMethod !== undefined) {
      if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) return res.status(400).json({ message: 'Invalid payment method.' });
      expense.paymentMethod = paymentMethod;
    }
    if (paymentStatus !== undefined) {
      if (!ALLOWED_PAYMENT_STATUS.includes(paymentStatus)) return res.status(400).json({ message: 'Invalid payment status.' });
      expense.paymentStatus = paymentStatus;
      expense.paidAt = paymentStatus === 'Paid' ? expense.paidAt || new Date() : null;
    }
    if (paidByName !== undefined) expense.paidByName = String(paidByName).trim();
    if (vendorName !== undefined) expense.vendorName = String(vendorName).trim();
    if (notes !== undefined) expense.notes = String(notes).trim();

    if (req.file) {
      if (expense.receiptStorageReference) {
        await deleteEncryptedObject(expense.receiptStorageProvider, expense.receiptStorageReference);
      }
      const ext = path.extname(req.file.originalname) || '.bin';
      const objectKey = `expense-receipt-${Date.now()}${ext}`;
      const stored = await putEncryptedObject(objectKey, req.file.buffer);
      expense.receiptStorageProvider = stored.storageProvider;
      expense.receiptStorageReference = stored.storageReference;
      expense.receiptOriginalName = req.file.originalname;
      expense.receiptMimeType = req.file.mimetype;
      expense.receiptSizeBytes = req.file.size || req.file.buffer.length;
    }

    await expense.save();
    await logActivity(req, 'UPDATE_EXPENSE', 'Expense', expense._id, `Updated ${expense.expenseCode}: ${expense.title} ₹${expense.amount} (${expense.paymentStatus})`);
    res.json(expense);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Mark expense Paid / Unpaid
router.patch('/:id/status', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const expense = await Expense.findById(req.params.id);
    if (!expense) return res.status(404).json({ message: 'Expense not found.' });

    const { paymentStatus, paymentMethod, paidByName } = req.body || {};
    if (!ALLOWED_PAYMENT_STATUS.includes(paymentStatus)) {
      return res.status(400).json({ message: 'Payment status must be Paid or Unpaid.' });
    }
    expense.paymentStatus = paymentStatus;
    expense.paidAt = paymentStatus === 'Paid' ? new Date() : null;
    if (paymentMethod && ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) {
      expense.paymentMethod = paymentMethod;
    }
    if (paidByName !== undefined && String(paidByName).trim()) {
      expense.paidByName = String(paidByName).trim();
    }
    await expense.save();

    await logActivity(req, 'EXPENSE_PAYMENT_STATUS', 'Expense', expense._id, `Marked ${expense.expenseCode} as ${paymentStatus}`);
    res.json(expense);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Delete expense (ADMIN only)
router.delete('/:id', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const expense = await Expense.findById(req.params.id);
    if (!expense) return res.status(404).json({ message: 'Expense not found.' });

    if (expense.receiptStorageReference) {
      await deleteEncryptedObject(expense.receiptStorageProvider, expense.receiptStorageReference);
    }
    await Expense.findByIdAndDelete(expense._id);
    await logActivity(req, 'DELETE_EXPENSE', 'Expense', expense._id, `Deleted expense ${expense.expenseCode} (${expense.title}) ₹${expense.amount}`);
    res.json({ message: `Expense ${expense.expenseCode} deleted.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Signed temporary URL for viewing/downloading an encrypted expense receipt
router.post('/:id/receipt/signed-url', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const expense = await Expense.findById(req.params.id);
    if (!expense || !expense.receiptStorageReference) {
      return res.status(404).json({ message: 'No receipt uploaded for this expense.' });
    }
    const download = Boolean(req.body && req.body.download);
    const sig = signTemporaryToken(
      {
        expenseId: String(expense._id),
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
        download,
      },
      120
    );
    res.json({
      url: `/api/expenses/${expense._id}/receipt/stream?sig=${encodeURIComponent(sig)}`,
      expiresInSeconds: 120,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Stream decrypted receipt via signed temporary token
router.get('/:id/receipt/stream', async (req, res) => {
  try {
    const payload = verifyTemporaryToken(req.query.sig);
    if (!payload || String(payload.expenseId) !== String(req.params.id)) {
      return res.status(401).json({ message: 'Invalid or expired temporary receipt link.' });
    }
    const expense = await Expense.findById(req.params.id);
    if (!expense || !expense.receiptStorageReference) {
      return res.status(404).json({ message: 'Receipt not found.' });
    }
    const plainBuffer = await getDecryptedObject(expense.receiptStorageProvider, expense.receiptStorageReference);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (expense.receiptMimeType) res.setHeader('Content-Type', expense.receiptMimeType);
    const disposition = payload.download ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="${expense.receiptOriginalName || expense.expenseCode}"`);
    res.send(plainBuffer);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Direct authenticated receipt download/view
router.get('/:id/receipt', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const expense = await Expense.findById(req.params.id);
    if (!expense || !expense.receiptStorageReference) {
      return res.status(404).json({ message: 'No receipt uploaded for this expense.' });
    }
    const plainBuffer = await getDecryptedObject(expense.receiptStorageProvider, expense.receiptStorageReference);
    res.setHeader('Cache-Control', 'no-store');
    if (expense.receiptMimeType) res.setHeader('Content-Type', expense.receiptMimeType);
    const disposition = req.query.download === 'true' ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="${expense.receiptOriginalName || expense.expenseCode}"`);
    res.send(plainBuffer);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
