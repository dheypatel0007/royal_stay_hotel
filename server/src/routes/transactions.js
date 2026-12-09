const express = require('express');
const Transaction = require('../models/Transaction');
const Booking = require('../models/Booking');
const Customer = require('../models/Customer');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { generateTransactionCode } = require('../utils/counters');
const { recalculateBookingFinancials } = require('../utils/bookingMath');
const { toISTDateISO, toISTTimeHHmm } = require('../utils/istTime');
const { computeDailyRegisterTotals } = require('../utils/cashRegisterSync');

const router = express.Router();

router.get('/', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const { bookingId, method, status, q, date } = req.query;
    let txns = await Transaction.find({}).sort({ paymentDate: -1, createdAt: -1 });

    if (bookingId) txns = txns.filter((t) => String(t.bookingId) === String(bookingId));
    if (method) txns = txns.filter((t) => t.paymentMethod === method);
    if (status) txns = txns.filter((t) => t.status === status);
    if (date) txns = txns.filter((t) => toISTDateISO(t.paymentDate) === date);
    if (q) {
      const term = String(q).trim().toLowerCase();
      txns = txns.filter(
        (t) =>
          String(t.transactionCode || '').toLowerCase().includes(term) ||
          String(t.bookingCode || '').toLowerCase().includes(term) ||
          String(t.customerName || '').toLowerCase().includes(term) ||
          String(t.roomNumber || '').toLowerCase().includes(term) ||
          String(t.referenceNumber || '').toLowerCase().includes(term)
      );
    }

    const bookings = await Booking.find({});
    const activeBookings = bookings.filter((b) => b.status !== 'Cancelled');
    const summary = {
      totalBilled: activeBookings.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0),
      totalPaid: txns
        .filter((t) => t.status === 'Completed' && t.paymentType !== 'Refund')
        .reduce((s, t) => s + (Number(t.amount) || 0), 0),
      pendingAmount: activeBookings.reduce((s, b) => s + Math.max(0, Number(b.remainingAmount) || 0), 0),
      refunds: txns
        .filter((t) => t.status === 'Refunded' || t.paymentType === 'Refund')
        .reduce((s, t) => s + (Number(t.amount) || 0), 0),
    };

    res.json({ transactions: txns, summary });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const {
      bookingId,
      amount,
      paymentType = 'Partial',
      paymentMethod,
      referenceNumber = '',
      notes = '',
      idempotencyKey = '',
    } = req.body || {};

    if (!bookingId || !amount || Number(amount) <= 0 || !paymentMethod) {
      return res.status(400).json({ message: 'Booking, positive amount, and payment method are required.' });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (booking.status === 'Cancelled') {
      return res.status(400).json({ message: 'Cannot record payment for a cancelled booking.' });
    }

    if (idempotencyKey) {
      const existingKey = await Transaction.findOne({ idempotencyKey });
      if (existingKey) {
        return res.status(409).json({ message: 'Duplicate transaction prevented (already submitted).' });
      }
    }

    const recentSame = await Transaction.find({ bookingId: String(bookingId) });
    const nowMs = Date.now();
    const duplicate = recentSame.find((t) => {
      const createdMs = new Date(t.createdAt || t.paymentDate).getTime();
      const withinWindow = Math.abs(nowMs - createdMs) < 60 * 1000;
      return (
        withinWindow &&
        Number(t.amount) === Number(amount) &&
        t.paymentMethod === paymentMethod &&
        String(t.referenceNumber || '') === String(referenceNumber || '') &&
        t.paymentType === paymentType
      );
    });
    if (duplicate) {
      return res.status(409).json({
        message: `Possible duplicate transaction blocked (${duplicate.transactionCode} for ₹${amount} was just recorded).`,
      });
    }

    const customer = await Customer.findById(booking.customerId);
    const now = new Date();
    const transactionCode = await generateTransactionCode();

    const txn = await Transaction.create({
      transactionCode,
      bookingId: booking._id,
      bookingCode: booking.bookingCode,
      customerId: booking.customerId,
      customerName: customer ? customer.fullName : 'Guest',
      roomNumber: booking.roomNumber,
      paymentDate: now,
      paymentTimeStr: toISTTimeHHmm(now),
      amount: Number(amount),
      paymentType,
      paymentMethod,
      referenceNumber: String(referenceNumber || '').trim(),
      idempotencyKey,
      status: paymentType === 'Refund' ? 'Refunded' : 'Completed',
      notes,
      handledBy: req.user.id,
      handledByName: req.user.name,
    });

    const updatedBooking = await recalculateBookingFinancials(booking._id);
    await computeDailyRegisterTotals(toISTDateISO(now));

    await logActivity(
      req,
      paymentType === 'Refund' ? 'RECORD_REFUND' : 'COLLECT_PAYMENT',
      'Transaction',
      txn._id,
      `${txn.transactionCode}: ₹${txn.amount} via ${paymentMethod} for ${booking.bookingCode}`
    );

    res.status(201).json({ transaction: txn, booking: updatedBooking });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/:id/refund', authenticate, authorize('ADMIN', 'ACCOUNTANT'), async (req, res) => {
  try {
    const orig = await Transaction.findById(req.params.id);
    if (!orig) return res.status(404).json({ message: 'Transaction not found.' });
    if (orig.status === 'Refunded' || orig.paymentType === 'Refund') {
      return res.status(400).json({ message: 'Transaction is already refunded.' });
    }

    const now = new Date();
    const refundTxn = await Transaction.create({
      transactionCode: await generateTransactionCode(),
      bookingId: orig.bookingId,
      bookingCode: orig.bookingCode,
      customerId: orig.customerId,
      customerName: orig.customerName,
      roomNumber: orig.roomNumber,
      paymentDate: now,
      paymentTimeStr: toISTTimeHHmm(now),
      amount: Number((req.body && req.body.amount) || orig.amount),
      paymentType: 'Refund',
      paymentMethod: orig.paymentMethod,
      referenceNumber: (req.body && req.body.referenceNumber) || orig.referenceNumber,
      status: 'Refunded',
      notes: (req.body && req.body.notes) || `Refund against ${orig.transactionCode}`,
      handledBy: req.user.id,
      handledByName: req.user.name,
    });

    const updatedBooking = await recalculateBookingFinancials(orig.bookingId);
    await computeDailyRegisterTotals(toISTDateISO(now));
    await logActivity(req, 'REFUND_TRANSACTION', 'Transaction', refundTxn._id, `Refunded ₹${refundTxn.amount} for ${orig.transactionCode}`);

    res.status(201).json({ refund: refundTxn, booking: updatedBooking });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Only ADMIN can delete financial records
router.delete('/:id', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const txn = await Transaction.findById(req.params.id);
    if (!txn) return res.status(404).json({ message: 'Transaction not found.' });
    const bookingId = txn.bookingId;
    const paymentDate = txn.paymentDate;
    await Transaction.findByIdAndDelete(req.params.id);
    await recalculateBookingFinancials(bookingId);
    await computeDailyRegisterTotals(toISTDateISO(paymentDate));
    await logActivity(req, 'DELETE_TRANSACTION', 'Transaction', req.params.id, `Deleted transaction ${txn.transactionCode}`);
    res.json({ message: 'Transaction deleted.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
