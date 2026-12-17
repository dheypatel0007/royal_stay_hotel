import { apiFetch } from './api';
import {
  downloadCsvTable,
  downloadExcelXml,
  openPrintableReportWindow,
} from './exportUtils';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export async function exportDatasetFromSupabase(datasetKey, format, { includeSensitive = false, hotelName = 'ROYAL STAY HOTEL' } = {}) {
  let title = datasetKey;
  let headers = [];
  let rows = [];

  if (datasetKey === 'customers') {
    const list = await apiFetch('/api/customers');
    title = 'Customer Records';
    headers = ['Code', 'Full Name', 'Mobile', 'Email', 'ID Proof Type', 'ID Number', 'Visits'];
    rows = list.map((c) => [
      c.customerCode || '-',
      c.fullName,
      c.mobile,
      c.email || '-',
      c.idProofType,
      includeSensitive ? c.idProofNumber : (c.idProofNumberMasked || c.idProofNumber || '-'),
      c.totalVisits ?? 0,
    ]);
  } else if (datasetKey === 'bookings') {
    const list = await apiFetch('/api/bookings');
    title = 'Booking Records';
    headers = ['Booking Code', 'Source', 'Guest', 'Mobile', 'Room', 'AC/Non-AC', 'Nights', 'Total', 'Paid', 'Pending', 'Status'];
    rows = list.map((b) => [
      b.bookingCode,
      b.bookingSource,
      b.guestNameSnapshot || b.customerId?.fullName || '-',
      b.guestMobileSnapshot || b.customerId?.mobile || '-',
      b.roomNumber || 'Unassigned',
      b.acType || '-',
      b.nights,
      Number(b.totalAmount || 0),
      Number(b.paidAmount || 0),
      Number(b.remainingAmount || 0),
      b.status,
    ]);
  } else if (datasetKey === 'reception-register') {
    const list = await apiFetch('/api/reports/reception-register');
    title = 'Reception Register';
    headers = ['S.No', 'Booking Code', 'Invoice', 'Guest', 'Mobile', 'ID Type', 'Room', 'Check-In', 'Expected Out', 'Total', 'Paid', 'Balance', 'Status'];
    rows = list.map((r) => [
      r.serialNumber,
      r.bookingCode,
      r.invoiceNumber,
      r.customerName,
      r.mobile,
      r.idProofType,
      r.roomNumber,
      r.checkInDateStr,
      r.expectedCheckOutStr,
      Number(r.bookingAmount || 0),
      Number(r.paidAmount || 0),
      Number(r.remainingAmount || 0),
      r.bookingStatus,
    ]);
  } else if (datasetKey === 'payments') {
    const res = await apiFetch('/api/transactions');
    title = 'Payment Records';
    headers = ['Txn Code', 'Booking', 'Guest', 'Room', 'Amount', 'Type', 'Method', 'Reference', 'Status', 'Handled By'];
    rows = (res.transactions || []).map((t) => [
      t.transactionCode,
      t.bookingCode,
      t.customerName,
      t.roomNumber || '-',
      Number(t.amount || 0),
      t.paymentType,
      t.paymentMethod,
      t.referenceNumber || '-',
      t.status,
      t.handledByName || '-',
    ]);
  } else if (datasetKey === 'invoices') {
    const list = await apiFetch('/api/invoices');
    title = 'Invoice Records';
    headers = ['Invoice No', 'Booking Code', 'Guest', 'Room', 'Nights', 'Grand Total', 'Paid', 'Balance', 'Payment Methods'];
    rows = list.map((i) => [
      i.invoiceNumber,
      i.bookingCode,
      i.customerSnapshot?.fullName || '-',
      i.roomNumber,
      i.nights,
      Number(i.grandTotal || 0),
      Number(i.totalPaid || 0),
      Number(i.remainingBalance || 0),
      i.paymentMethodSummary || '-',
    ]);
  } else if (datasetKey === 'expenses') {
    const now = new Date();
    const res = await apiFetch(`/api/expenses/monthly?year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
    title = `Expenses (${res.monthLabel})`;
    headers = ['Code', 'Date', 'Title', 'Category', 'Vendor', 'Method', 'Amount', 'Status', 'Recorded By'];
    rows = (res.expenses || []).map((e) => [
      e.expenseCode,
      e.expenseDateISO,
      e.title,
      e.category,
      e.vendorName || '-',
      e.paymentMethod,
      Number(e.amount || 0),
      e.paymentStatus,
      e.paidByName || e.recordedByName || '-',
    ]);
  }

  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    downloadCsvTable(`royal-stay-${datasetKey}-${stamp}.csv`, headers, rows);
  } else if (format === 'excel') {
    downloadExcelXml(`royal-stay-${datasetKey}-${stamp}.xls`, title, headers, rows);
  } else {
    openPrintableReportWindow({ title, hotelName, columns: headers, rows });
  }
}

export async function exportMonthlyExpenses(year, month, format, hotelName = 'ROYAL STAY HOTEL') {
  const res = await apiFetch(`/api/expenses/monthly?year=${year}&month=${month}`);
  const headers = ['Code', 'Date', 'Title', 'Category', 'Vendor', 'Method', 'Amount (INR)', 'Status', 'Paid/Recorded By'];
  const rows = (res.expenses || []).map((e) => [
    e.expenseCode,
    e.expenseDateISO,
    e.title,
    e.category,
    e.vendorName || '-',
    e.paymentMethod,
    Number(e.amount || 0),
    e.paymentStatus,
    e.paidByName || e.recordedByName || '-',
  ]);
  const title = `Monthly Expense Report — ${MONTH_NAMES[month - 1]} ${year}`;
  if (format === 'excel') {
    downloadExcelXml(`expenses-${year}-${String(month).padStart(2, '0')}.xls`, `${MONTH_NAMES[month - 1]} ${year}`, headers, rows);
  } else {
    const s = res.summary || {};
    openPrintableReportWindow({
      title,
      hotelName,
      columns: headers,
      rows,
      summaryRows: [
        ['Total Monthly Expenses', `INR ${Number(s.totalMonthlyExpenses || 0).toLocaleString('en-IN')}`],
        ['Paid', `INR ${Number(s.paidTotal || 0).toLocaleString('en-IN')}`],
        ['Unpaid', `INR ${Number(s.unpaidTotal || 0).toLocaleString('en-IN')}`],
      ],
    });
  }
}

export async function exportReceptionRegister(queryStr, format, hotelName = 'ROYAL STAY HOTEL') {
  const rowsData = await apiFetch(`/api/reports/reception-register${queryStr ? `?${queryStr}` : ''}`);
  const headers = ['S.No', 'Booking', 'Invoice', 'Guest', 'Mobile', 'ID Proof', 'Room', 'Check-In', 'Expected Out', 'Total', 'Paid', 'Balance', 'Status'];
  const rows = rowsData.map((r) => [
    r.serialNumber,
    r.bookingCode,
    r.invoiceNumber,
    r.customerName,
    r.mobile,
    r.idProofType,
    r.roomNumber,
    r.checkInDateStr,
    r.expectedCheckOutStr,
    Number(r.bookingAmount || 0),
    Number(r.paidAmount || 0),
    Number(r.remainingAmount || 0),
    r.bookingStatus,
  ]);
  if (format === 'excel') {
    downloadExcelXml(`reception-register-${new Date().toISOString().slice(0, 10)}.xls`, 'Reception Register', headers, rows);
  } else {
    openPrintableReportWindow({
      title: 'Daily Reception Register',
      hotelName,
      columns: headers,
      rows,
    });
  }
}
