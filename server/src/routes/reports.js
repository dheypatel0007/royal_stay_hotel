const express = require('express');
const ExcelJS = require('exceljs');
const Booking = require('../models/Booking');
const Invoice = require('../models/Invoice');
const Transaction = require('../models/Transaction');
const CashRegister = require('../models/CashRegister');
const Expense = require('../models/Expense');
const HotelSettings = require('../models/HotelSettings');
const ActivityLog = require('../models/ActivityLog');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { toISTDateISO, formatISTDateDDMMYYYY, formatISTTime12h, formatISTDateTime } = require('../utils/istTime');
const { computeDailyRegisterTotals } = require('../utils/cashRegisterSync');
const { streamReceptionRegisterPdf } = require('../utils/pdfGenerator');

const router = express.Router();

function resolveRegisterDateRange({ range, date, startDate, endDate }) {
  const todayISO = toISTDateISO(new Date());
  const todayMs = new Date(`${todayISO}T00:00:00+05:30`).getTime();
  const dayMs = 86400000;

  if (date) {
    const d = toISTDateISO(date);
    return { from: d, to: d };
  }
  if (range === 'today') return { from: todayISO, to: todayISO };
  if (range === 'yesterday') {
    const y = toISTDateISO(new Date(todayMs - dayMs));
    return { from: y, to: y };
  }
  if (range === '7d') return { from: toISTDateISO(new Date(todayMs - 6 * dayMs)), to: todayISO };
  if (range === '30d') return { from: toISTDateISO(new Date(todayMs - 29 * dayMs)), to: todayISO };
  if (range === 'thisMonth') {
    return { from: `${todayISO.slice(0, 7)}-01`, to: todayISO };
  }
  if (range === 'lastMonth') {
    const [yStr, mStr] = todayISO.split('-');
    let y = Number(yStr);
    let m = Number(mStr) - 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
    const mm = String(m).padStart(2, '0');
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(lastDay).padStart(2, '0')}` };
  }
  if (range === 'custom' || startDate || endDate) {
    return {
      from: startDate ? toISTDateISO(startDate) : '',
      to: endDate ? toISTDateISO(endDate) : '',
    };
  }
  return { from: '', to: '' };
}

async function buildReceptionRegisterRows({ range, date, startDate, endDate, q, status }) {
  const [bookings, invoices] = await Promise.all([
    Booking.find({})
      .populate('customerId', 'fullName mobile idProofType address city')
      .sort({ checkInDate: -1, createdAt: -1 }),
    Invoice.find({}),
  ]);

  const invoiceByBooking = new Map();
  for (const inv of invoices) {
    invoiceByBooking.set(String(inv.bookingId), inv);
  }

  const { from, to } = resolveRegisterDateRange({ range, date, startDate, endDate });

  // Deduplicate strictly by booking _id
  const seen = new Set();
  let filtered = bookings.filter((b) => {
    const id = String(b._id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  if (from || to) {
    filtered = filtered.filter((b) => {
      const checkInK = toISTDateISO(b.actualCheckInAt || b.checkInDate);
      if (from && checkInK < from) return false;
      if (to && checkInK > to) return false;
      return true;
    });
  }

  if (status) {
    filtered = filtered.filter((b) => b.status === status);
  }

  if (q) {
    const term = String(q).trim().toLowerCase();
    filtered = filtered.filter((b) => {
      const c = b.customerId || {};
      const inv = invoiceByBooking.get(String(b._id));
      return (
        String(b.bookingCode || '').toLowerCase().includes(term) ||
        String(b.roomNumber || '').toLowerCase().includes(term) ||
        String(c.fullName || '').toLowerCase().includes(term) ||
        String(c.mobile || '').toLowerCase().includes(term) ||
        String(inv?.invoiceNumber || '').toLowerCase().includes(term)
      );
    });
  }

  return filtered.map((b, idx) => {
    const c = b.customerId || {};
    const inv = invoiceByBooking.get(String(b._id));
    const checkInSource = b.actualCheckInAt || b.checkInDate;
    const adults = Number(b.adults) || 1;
    const children = Number(b.children) || 0;
    return {
      serialNumber: idx + 1,
      bookingId: String(b._id),
      bookingCode: b.bookingCode,
      customerId: String(c._id || b.customerId || ''),
      customerName: c.fullName || '-',
      mobile: c.mobile || '-',
      idProofType: c.idProofType || '-',
      roomNumber: b.roomNumber,
      roomType: b.roomType,
      checkInDateRaw: checkInSource,
      checkInDateStr: formatISTDateDDMMYYYY(checkInSource),
      checkInTimeStr: b.actualCheckInAt ? formatISTTime12h(b.actualCheckInAt) : formatISTTime12h(b.checkInTimeStr),
      expectedCheckOutStr: `${formatISTDateDDMMYYYY(b.expectedCheckOutDate)} ${formatISTTime12h(b.expectedCheckOutTimeStr)}`.trim(),
      actualCheckOutStr: b.actualCheckOutAt ? formatISTDateTime(b.actualCheckOutAt) : '-',
      adults,
      children,
      guestsSummary: children > 0 ? `${adults}A + ${children}C` : `${adults}A`,
      bookingAmount: Number(b.totalAmount) || 0,
      advancePaid: Number(b.advanceAmount) || 0,
      paidAmount: Number(b.paidAmount) || 0,
      remainingAmount: Math.max(0, Number(b.remainingAmount) || 0),
      paymentStatus: b.paymentStatus,
      bookingStatus: b.status,
      invoiceId: inv ? String(inv._id) : '',
      invoiceNumber: inv ? inv.invoiceNumber : '-',
    };
  });
}

router.get('/reception-register', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const rows = await buildReceptionRegisterRows(req.query);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/reception-register/pdf', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const [rows, settings] = await Promise.all([
      buildReceptionRegisterRows(req.query),
      HotelSettings.findOne(),
    ]);
    const label =
      req.query.range && req.query.range !== 'all'
        ? req.query.range
        : req.query.date
        ? formatISTDateDDMMYYYY(req.query.date)
        : req.query.startDate
        ? `${formatISTDateDDMMYYYY(req.query.startDate)}_to_${req.query.endDate ? formatISTDateDDMMYYYY(req.query.endDate) : 'now'}`
        : 'All-Records';
    streamReceptionRegisterPdf(rows, label, settings, res);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/reception-register/excel', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const rows = await buildReceptionRegisterRows(req.query);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Reception Register');

    sheet.columns = [
      { header: 'S.No', key: 'serialNumber', width: 8 },
      { header: 'Booking ID', key: 'bookingCode', width: 20 },
      { header: 'Invoice No', key: 'invoiceNumber', width: 22 },
      { header: 'Customer Name', key: 'customerName', width: 24 },
      { header: 'Mobile Number', key: 'mobile', width: 16 },
      { header: 'ID Proof Type', key: 'idProofType', width: 18 },
      { header: 'Room No', key: 'roomNumber', width: 10 },
      { header: 'Check-In Date (IST)', key: 'checkInDateStr', width: 16 },
      { header: 'Check-In Time (IST)', key: 'checkInTimeStr', width: 16 },
      { header: 'Expected Check-Out', key: 'expectedCheckOutStr', width: 22 },
      { header: 'Actual Check-Out', key: 'actualCheckOutStr', width: 22 },
      { header: 'Guests', key: 'guestsSummary', width: 12 },
      { header: 'Total Amount', key: 'bookingAmount', width: 15 },
      { header: 'Advance Payment', key: 'advancePaid', width: 16 },
      { header: 'Total Paid', key: 'paidAmount', width: 14 },
      { header: 'Remaining Balance', key: 'remainingAmount', width: 16 },
      { header: 'Payment Status', key: 'paymentStatus', width: 15 },
      { header: 'Booking Status', key: 'bookingStatus', width: 15 },
    ];

    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2447' } };

    rows.forEach((r) => sheet.addRow(r));

    const label = req.query.range || req.query.date || 'all';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="reception-register-${label}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/cash-register', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const dateKey = req.query.date || toISTDateISO();
    const result = await computeDailyRegisterTotals(dateKey);
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/cash-register/opening', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const dateKey = (req.body && req.body.dateKey) || toISTDateISO();
    const openingCashBalance = Math.max(0, Number(req.body.openingCashBalance) || 0);
    const { register } = await computeDailyRegisterTotals(dateKey);
    if (register.status === 'Closed' && req.user.role !== 'ADMIN') {
      return res.status(403).json({ message: 'Cash register is closed for this date. Only Admin can reopen or adjust.' });
    }
    register.openingCashBalance = openingCashBalance;
    register.openedBy = req.user.id;
    register.openedByName = req.user.name;
    await register.save();
    const updated = await computeDailyRegisterTotals(dateKey);
    await logActivity(req, 'UPDATE_OPENING_CASH', 'CashRegister', register._id, `Opening cash for ${dateKey}: ₹${openingCashBalance}`);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/cash-register/expense', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const { dateKey = toISTDateISO(), title, amount, notes = '' } = req.body || {};
    if (!title || !amount || Number(amount) <= 0) {
      return res.status(400).json({ message: 'Expense title and positive amount are required.' });
    }
    const { register } = await computeDailyRegisterTotals(dateKey);
    if (register.status === 'Closed') {
      return res.status(400).json({ message: 'Cannot add expense to a closed cash register.' });
    }
    register.expenses = register.expenses || [];
    register.expenses.push({
      title: String(title).trim(),
      amount: Number(amount),
      notes,
      addedByName: req.user.name,
      addedAt: new Date(),
    });
    await register.save();
    const updated = await computeDailyRegisterTotals(dateKey);
    await logActivity(req, 'CASH_EXPENSE', 'CashRegister', register._id, `Expense "${title}" ₹${amount} on ${dateKey}`);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/cash-register/close', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const dateKey = (req.body && req.body.dateKey) || toISTDateISO();
    const { register } = await computeDailyRegisterTotals(dateKey);
    register.status = 'Closed';
    register.closedBy = req.user.id;
    register.closedByName = req.user.name;
    register.closedAt = new Date();
    if (req.body && req.body.notes !== undefined) register.notes = req.body.notes;
    await register.save();
    await logActivity(req, 'CLOSE_CASH_REGISTER', 'CashRegister', register._id, `Closed cash register for ${dateKey} (Closing Cash: ₹${register.closingCashBalance})`);
    res.json({ register });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/cash-register/history', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  const list = await CashRegister.find({}).sort({ dateKey: -1 }).limit(30);
  res.json(list);
});

router.get('/activity-logs', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  const logs = await ActivityLog.find({}).sort({ createdAt: -1 }).limit(200);
  res.json(logs);
});

router.get('/summary', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const { startDate = '', endDate = '' } = req.query;
    const [allBookings, allTxns, allRegisters, allExpenses, logs] = await Promise.all([
      Booking.find({}),
      Transaction.find({}),
      CashRegister.find({}),
      Expense.find({}),
      ActivityLog.find({}).sort({ createdAt: -1 }).limit(50),
    ]);

    const bookings = allBookings.filter((b) => {
      if (b.status === 'Cancelled') return false;
      const k = toISTDateISO(b.checkInDate);
      if (startDate && k < startDate) return false;
      if (endDate && k > endDate) return false;
      return true;
    });

    const seenTxn = new Set();
    const txns = allTxns.filter((t) => {
      const id = String(t._id);
      if (seenTxn.has(id)) return false;
      seenTxn.add(id);
      const k = toISTDateISO(t.paymentDate);
      if (startDate && k < startDate) return false;
      if (endDate && k > endDate) return false;
      return true;
    });

    const registers = allRegisters.filter((r) => {
      if (startDate && r.dateKey < startDate) return false;
      if (endDate && r.dateKey > endDate) return false;
      return true;
    });

    const expensesList = allExpenses.filter((e) => {
      if (startDate && e.expenseDateISO < startDate) return false;
      if (endDate && e.expenseDateISO > endDate) return false;
      return true;
    });

    const methodBreakdown = {};
    let grossCollected = 0;
    let totalRefunds = 0;
    for (const t of txns) {
      const amt = Number(t.amount) || 0;
      if (t.status === 'Refunded' || t.paymentType === 'Refund') {
        totalRefunds += amt;
      } else if (t.status === 'Completed') {
        grossCollected += amt;
        methodBreakdown[t.paymentMethod] = (methodBreakdown[t.paymentMethod] || 0) + amt;
      }
    }

    const roomCategoryStats = {};
    let totalBilled = 0;
    let totalPending = 0;
    let totalNights = 0;
    for (const b of bookings) {
      totalBilled += Number(b.totalAmount) || 0;
      totalPending += Math.max(0, Number(b.remainingAmount) || 0);
      totalNights += Number(b.nights) || 0;
      const cat = b.acType ? `${b.acType} Room` : (b.roomType || 'Standard Room');
      if (!roomCategoryStats[cat]) roomCategoryStats[cat] = { category: cat, bookings: 0, nights: 0, revenue: 0 };
      roomCategoryStats[cat].bookings += 1;
      roomCategoryStats[cat].nights += Number(b.nights) || 0;
      roomCategoryStats[cat].revenue += Number(b.totalAmount) || 0;
    }

    const registerExpenses = registers.reduce((s, r) => s + (Number(r.totalExpenses) || 0), 0);
    const moduleExpenses = expensesList.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const totalExpenses = registerExpenses + moduleExpenses;
    const netReceived = Math.max(0, grossCollected - totalRefunds);

    res.json({
      totals: {
        bookingsCount: bookings.length,
        totalNights,
        totalBilled,
        grossCollected,
        totalRefunds,
        totalExpenses,
        moduleExpenses,
        registerExpenses,
        netRevenue: netReceived - totalExpenses,
        totalPending,
      },
      methodBreakdown: Object.entries(methodBreakdown).map(([method, amount]) => ({ method, amount })),
      roomCategoryStats: Object.values(roomCategoryStats).sort((a, b) => b.revenue - a.revenue),
      recentLogs: logs,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
