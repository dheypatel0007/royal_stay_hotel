const express = require('express');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const Customer = require('../models/Customer');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const Invoice = require('../models/Invoice');
const CashRegister = require('../models/CashRegister');
const Expense = require('../models/Expense');
const HotelSettings = require('../models/HotelSettings');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { formatISTDateDDMMYYYY, formatISTTime12h, formatISTDateTime, toISTDateISO } = require('../utils/istTime');

const router = express.Router();

function maskId(raw) {
  const s = String(raw || '').trim();
  if (!s) return '-';
  if (/^X{4}-X{4}-\d{4}$/i.test(s)) return s;
  if (s.length <= 4) return '*'.repeat(s.length);
  return `${s.slice(0, -4).replace(/[A-Za-z0-9]/g, 'X')}${s.slice(-4)}`;
}

function escapeCsvCell(v) {
  const s = String(v ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function buildDataset(dataset, { includeSensitive = false, userRole = 'RECEPTIONIST' }) {
  const allowUnmasked = includeSensitive && userRole === 'ADMIN';

  if (dataset === 'customers') {
    const customers = await Customer.find({}).sort({ createdAt: -1 });
    return {
      title: 'Customer Records',
      columns: [
        { header: 'Customer ID', key: 'customerCode', width: 18 },
        { header: 'Full Name', key: 'fullName', width: 22 },
        { header: 'Mobile', key: 'mobile', width: 15 },
        { header: 'Alt Mobile', key: 'alternateMobile', width: 15 },
        { header: 'Email', key: 'email', width: 22 },
        { header: 'Address', key: 'address', width: 26 },
        { header: 'City', key: 'city', width: 14 },
        { header: 'State', key: 'state', width: 14 },
        { header: 'ID Type', key: 'idProofType', width: 18 },
        { header: 'ID Number', key: 'idProofNumber', width: 18 },
        { header: 'Registered Date', key: 'registeredDate', width: 16 },
      ],
      rows: customers.map((c) => ({
        customerCode: c.customerCode || String(c._id).slice(-8),
        fullName: c.fullName,
        mobile: c.mobile,
        alternateMobile: c.alternateMobile || '-',
        email: c.email || '-',
        address: c.address,
        city: c.city,
        state: c.state,
        idProofType: c.idProofType,
        idProofNumber: allowUnmasked ? c.idProofNumber : maskId(c.idProofNumber),
        registeredDate: formatISTDateDDMMYYYY(c.createdAt),
      })),
    };
  }

  if (dataset === 'bookings' || dataset === 'reception-register') {
    const bookings = await Booking.find({})
      .populate('customerId', 'fullName mobile idProofType')
      .sort({ checkInDate: -1, createdAt: -1 });
    return {
      title: dataset === 'bookings' ? 'Booking Records' : 'Reception Register',
      columns: [
        { header: 'Booking ID', key: 'bookingCode', width: 20 },
        { header: 'Type', key: 'bookingType', width: 12 },
        { header: 'Guest Name', key: 'customerName', width: 22 },
        { header: 'Mobile', key: 'mobile', width: 15 },
        { header: 'ID Type', key: 'idProofType', width: 16 },
        { header: 'Room', key: 'roomNumber', width: 10 },
        { header: 'Check-In', key: 'checkIn', width: 20 },
        { header: 'Check-Out', key: 'checkOut', width: 20 },
        { header: 'Total Amount', key: 'totalAmount', width: 14 },
        { header: 'Paid', key: 'paidAmount', width: 12 },
        { header: 'Balance', key: 'remainingAmount', width: 12 },
        { header: 'Status', key: 'status', width: 14 },
      ],
      rows: bookings.map((b) => ({
        bookingCode: b.bookingCode,
        bookingType: b.bookingType,
        customerName: b.customerId?.fullName || '-',
        mobile: b.customerId?.mobile || '-',
        idProofType: b.customerId?.idProofType || '-',
        roomNumber: b.roomNumber,
        checkIn: `${formatISTDateDDMMYYYY(b.actualCheckInAt || b.checkInDate)} ${formatISTTime12h(b.actualCheckInAt || b.checkInTimeStr)}`,
        checkOut: b.actualCheckOutAt ? formatISTDateTime(b.actualCheckOutAt) : formatISTDateDDMMYYYY(b.expectedCheckOutDate),
        totalAmount: b.totalAmount,
        paidAmount: b.paidAmount,
        remainingAmount: b.remainingAmount,
        status: b.status,
      })),
    };
  }

  if (dataset === 'payments') {
    const txns = await Transaction.find({}).sort({ paymentDate: -1 });
    return {
      title: 'Payment Records',
      columns: [
        { header: 'Transaction ID', key: 'transactionCode', width: 20 },
        { header: 'Booking ID', key: 'bookingCode', width: 20 },
        { header: 'Customer Name', key: 'customerName', width: 22 },
        { header: 'Room', key: 'roomNumber', width: 10 },
        { header: 'Date & Time', key: 'dateTime', width: 20 },
        { header: 'Method', key: 'paymentMethod', width: 14 },
        { header: 'Ref No', key: 'referenceNumber', width: 16 },
        { header: 'Type', key: 'paymentType', width: 12 },
        { header: 'Amount', key: 'amount', width: 12 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Staff', key: 'handledByName', width: 18 },
      ],
      rows: txns.map((t) => ({
        transactionCode: t.transactionCode,
        bookingCode: t.bookingCode,
        customerName: t.customerName,
        roomNumber: t.roomNumber,
        dateTime: `${formatISTDateDDMMYYYY(t.paymentDate)} ${formatISTTime12h(t.paymentTimeStr || t.paymentDate)}`,
        paymentMethod: t.paymentMethod,
        referenceNumber: t.referenceNumber || '-',
        paymentType: t.paymentType,
        amount: t.amount,
        status: t.status,
        handledByName: t.handledByName || 'Staff',
      })),
    };
  }

  if (dataset === 'invoices') {
    const invoices = await Invoice.find({}).sort({ issuedAt: -1 });
    return {
      title: 'Invoice Records',
      columns: [
        { header: 'Invoice No', key: 'invoiceNumber', width: 22 },
        { header: 'Booking ID', key: 'bookingCode', width: 20 },
        { header: 'Guest Name', key: 'guestName', width: 22 },
        { header: 'Mobile', key: 'mobile', width: 15 },
        { header: 'Room', key: 'roomNumber', width: 10 },
        { header: 'Issued Date', key: 'issuedDate', width: 18 },
        { header: 'Grand Total', key: 'grandTotal', width: 14 },
        { header: 'Total Paid', key: 'totalPaid', width: 14 },
        { header: 'Balance', key: 'remainingBalance', width: 14 },
        { header: 'Payment Method', key: 'paymentMethodSummary', width: 18 },
      ],
      rows: invoices.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        bookingCode: inv.bookingCode,
        guestName: inv.customerSnapshot?.fullName || '-',
        mobile: inv.customerSnapshot?.mobile || '-',
        roomNumber: inv.roomNumber,
        issuedDate: formatISTDateTime(inv.issuedAt),
        grandTotal: inv.grandTotal,
        totalPaid: inv.totalPaid,
        remainingBalance: inv.remainingBalance,
        paymentMethodSummary: inv.paymentMethodSummary || '-',
      })),
    };
  }

  if (dataset === 'expenses') {
    const [expenseDocs, registers] = await Promise.all([
      Expense.find({}).sort({ expenseDateISO: -1, createdAt: -1 }),
      CashRegister.find({}).sort({ dateKey: -1 }),
    ]);
    const rows = expenseDocs.map((e) => ({
      expenseCode: e.expenseCode,
      date: formatISTDateDDMMYYYY(e.expenseDateISO),
      title: e.title,
      category: e.category,
      vendorName: e.vendorName || '-',
      paymentMethod: e.paymentMethod,
      paymentStatus: e.paymentStatus,
      amount: e.amount,
      paidByName: e.paidByName || e.recordedByName || 'Staff',
      notes: e.notes || '-',
    }));
    for (const r of registers) {
      for (const ex of r.expenses || []) {
        rows.push({
          expenseCode: 'CASH-REG',
          date: formatISTDateDDMMYYYY(r.dateKey),
          title: ex.title,
          category: 'Daily Petty Cash',
          vendorName: '-',
          paymentMethod: 'Cash',
          paymentStatus: 'Paid',
          amount: ex.amount,
          paidByName: ex.addedByName || 'Staff',
          notes: ex.notes || '-',
        });
      }
    }
    return {
      title: 'Expense Records',
      columns: [
        { header: 'Expense ID', key: 'expenseCode', width: 18 },
        { header: 'Date (IST)', key: 'date', width: 14 },
        { header: 'Expense Title', key: 'title', width: 26 },
        { header: 'Category', key: 'category', width: 24 },
        { header: 'Vendor / Receiver', key: 'vendorName', width: 22 },
        { header: 'Method', key: 'paymentMethod', width: 14 },
        { header: 'Status', key: 'paymentStatus', width: 12 },
        { header: 'Amount', key: 'amount', width: 14 },
        { header: 'Paid / Recorded By', key: 'paidByName', width: 20 },
        { header: 'Notes', key: 'notes', width: 26 },
      ],
      rows,
    };
  }

  return null;
}

router.get('/:dataset/:format', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const { dataset, format } = req.params;
    const includeSensitive = req.query.includeSensitive === 'true';

    if (!['customers', 'bookings', 'reception-register', 'payments', 'invoices', 'expenses'].includes(dataset)) {
      return res.status(400).json({ message: 'Unknown export dataset.' });
    }
    if (!['excel', 'csv', 'pdf'].includes(format)) {
      return res.status(400).json({ message: 'Format must be excel, csv, or pdf.' });
    }
    if (req.user.role === 'ACCOUNTANT' && dataset === 'customers') {
      return res.status(403).json({ message: 'Only ADMIN can export full Customer Records.' });
    }
    if (includeSensitive && req.user.role !== 'ADMIN') {
      return res.status(403).json({ message: 'Only ADMIN can export unmasked sensitive fields.' });
    }

    const built = await buildDataset(dataset, { includeSensitive, userRole: req.user.role });
    const dateStamp = toISTDateISO(new Date());

    await logActivity(
      req,
      includeSensitive ? 'EXPORT_SENSITIVE_DATA' : 'EXPORT_DATA',
      'Export',
      dataset,
      `Exported ${built.rows.length} ${dataset} rows as ${format.toUpperCase()}${includeSensitive ? ' (sensitive unmasked)' : ''}`
    );

    if (format === 'csv') {
      const headerLine = built.columns.map((c) => escapeCsvCell(c.header)).join(',');
      const lines = built.rows.map((r) => built.columns.map((c) => escapeCsvCell(r[c.key])).join(','));
      const csv = [headerLine, ...lines].join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="royal-stay-${dataset}-${dateStamp}.csv"`);
      return res.send(csv);
    }

    if (format === 'excel') {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet(built.title);
      sheet.columns = built.columns;
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2447' } };
      built.rows.forEach((r) => sheet.addRow(r));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="royal-stay-${dataset}-${dateStamp}.xlsx"`);
      await workbook.xlsx.write(res);
      return res.end();
    }

    // PDF export
    const settings = await HotelSettings.findOne();
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="royal-stay-${dataset}-${dateStamp}.pdf"`);
    doc.pipe(res);

    doc.rect(0, 0, doc.page.width, 56).fill('#0F2447');
    doc.rect(0, 56, doc.page.width, 3).fill('#C59B27');
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(`${(settings && settings.hotelName) || 'ROYAL STAY HOTEL'} — ${built.title.toUpperCase()}`, 30, 16);
    doc
      .fillColor('#E2E8F0')
      .font('Helvetica')
      .fontSize(9)
      .text(`Rows: ${built.rows.length}   |   Generated (IST): ${formatISTDateTime(new Date())}`, 30, 36);

    const cols = built.columns.slice(0, 10); // fit landscape width cleanly
    const colW = Math.floor(782 / cols.length);
    let y = 72;

    function drawHeader() {
      doc.rect(30, y, 782, 20).fill('#0F2447');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
      cols.forEach((c, i) => doc.text(c.header, 32 + i * colW, y + 6, { width: colW - 4, ellipsis: true }));
      y += 20;
    }
    drawHeader();

    built.rows.forEach((r, idx) => {
      if (y > 540) {
        doc.addPage();
        y = 30;
        drawHeader();
      }
      const bg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      doc.rect(30, y, 782, 18).fillAndStroke(bg, '#E2E8F0');
      doc.fillColor('#1E293B').font('Helvetica').fontSize(7.2);
      cols.forEach((c, i) => {
        doc.text(String(r[c.key] ?? '-'), 32 + i * colW, y + 5, { width: colW - 4, ellipsis: true });
      });
      y += 18;
    });

    doc.end();
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
