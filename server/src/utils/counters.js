const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const Invoice = require('../models/Invoice');
const Customer = require('../models/Customer');
const CustomerDocument = require('../models/CustomerDocument');
const Expense = require('../models/Expense');
const RecurringExpense = require('../models/RecurringExpense');
const HotelSettings = require('../models/HotelSettings');
const { toISTDateISO } = require('./istTime');

function formatDateKey(date = new Date()) {
  return toISTDateISO(date).replace(/-/g, '');
}

async function generateUniqueCode(Model, field, prefix) {
  const datePart = formatDateKey();
  const basePrefix = `${prefix}-${datePart}-`;
  const existing = await Model.find({ [field]: { $regex: `^${basePrefix}` } });
  let maxSeq = 0;
  for (const doc of existing) {
    const val = String(doc[field] || '');
    const seqPart = Number(val.slice(basePrefix.length));
    if (!Number.isNaN(seqPart) && seqPart > maxSeq) {
      maxSeq = seqPart;
    }
  }
  return `${basePrefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

async function generateCustomerCode() {
  return generateUniqueCode(Customer, 'customerCode', 'CUST');
}

async function generateDocumentCode() {
  return generateUniqueCode(CustomerDocument, 'documentCode', 'DOC');
}

async function generateBookingCode() {
  return generateUniqueCode(Booking, 'bookingCode', 'BK');
}

async function generateTransactionCode() {
  return generateUniqueCode(Transaction, 'transactionCode', 'TXN');
}

async function generateInvoiceNumber() {
  const settings = await HotelSettings.findOne();
  const prefix = settings && settings.invoicePrefix ? settings.invoicePrefix.trim() : 'RSH-INV';
  return generateUniqueCode(Invoice, 'invoiceNumber', prefix);
}

async function generateExpenseCode() {
  return generateUniqueCode(Expense, 'expenseCode', 'EXP');
}

async function generateRecurringExpenseCode() {
  return generateUniqueCode(RecurringExpense, 'ruleCode', 'REC');
}

module.exports = {
  formatDateKey,
  generateCustomerCode,
  generateDocumentCode,
  generateBookingCode,
  generateTransactionCode,
  generateInvoiceNumber,
  generateExpenseCode,
  generateRecurringExpenseCode,
};
