const express = require('express');
const Customer = require('../models/Customer');
const Booking = require('../models/Booking');
const Room = require('../models/Room');
const Invoice = require('../models/Invoice');
const Transaction = require('../models/Transaction');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    if (!q) {
      return res.json({ customers: [], bookings: [], rooms: [], invoices: [], transactions: [] });
    }

    const [allCustomers, allBookings, allRooms, allInvoices, allTxns] = await Promise.all([
      Customer.find({}).sort({ createdAt: -1 }),
      Booking.find({}).populate('customerId', 'fullName mobile').sort({ createdAt: -1 }),
      Room.find({}).sort({ roomNumber: 1 }),
      Invoice.find({}).sort({ issuedAt: -1 }),
      Transaction.find({}).sort({ paymentDate: -1 }),
    ]);

    const canSeeCustomers = ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'].includes(req.user.role);
    const customers = canSeeCustomers
      ? allCustomers
          .filter(
            (c) =>
              String(c.fullName || '').toLowerCase().includes(q) ||
              String(c.mobile || '').toLowerCase().includes(q) ||
              String(c.alternateMobile || '').toLowerCase().includes(q)
          )
          .slice(0, 8)
          .map((c) => ({
            _id: c._id,
            fullName: c.fullName,
            mobile: c.mobile,
            idProofType: c.idProofType,
            city: c.city,
          }))
      : [];

    const bookings = allBookings
      .filter((b) => {
        const c = b.customerId || {};
        return (
          String(b.bookingCode || '').toLowerCase().includes(q) ||
          String(b.roomNumber || '').toLowerCase().includes(q) ||
          String(c.fullName || '').toLowerCase().includes(q) ||
          String(c.mobile || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 8);

    const rooms = allRooms
      .filter(
        (r) =>
          String(r.roomNumber || '').toLowerCase().includes(q) ||
          String(r.acType || '').toLowerCase().includes(q) ||
          String(r.roomType || '').toLowerCase().includes(q)
      )
      .slice(0, 8);

    const invoices = allInvoices
      .filter(
        (inv) =>
          String(inv.invoiceNumber || '').toLowerCase().includes(q) ||
          String(inv.bookingCode || '').toLowerCase().includes(q) ||
          String(inv.roomNumber || '').toLowerCase().includes(q) ||
          String(inv.customerSnapshot?.fullName || '').toLowerCase().includes(q) ||
          String(inv.customerSnapshot?.mobile || '').toLowerCase().includes(q)
      )
      .slice(0, 8);

    const transactions = allTxns
      .filter(
        (t) =>
          String(t.transactionCode || '').toLowerCase().includes(q) ||
          String(t.bookingCode || '').toLowerCase().includes(q) ||
          String(t.customerName || '').toLowerCase().includes(q) ||
          String(t.roomNumber || '').toLowerCase().includes(q) ||
          String(t.referenceNumber || '').toLowerCase().includes(q)
      )
      .slice(0, 8);

    res.json({ customers, bookings, rooms, invoices, transactions });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
