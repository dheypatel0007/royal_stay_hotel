const express = require('express');
const Invoice = require('../models/Invoice');
const Booking = require('../models/Booking');
const Customer = require('../models/Customer');
const ServiceCharge = require('../models/ServiceCharge');
const Transaction = require('../models/Transaction');
const HotelSettings = require('../models/HotelSettings');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { generateInvoiceNumber } = require('../utils/counters');
const { recalculateBookingFinancials } = require('../utils/bookingMath');
const { streamInvoicePdf } = require('../utils/pdfGenerator');

const router = express.Router();

router.get('/', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const { q, includeSample } = req.query;
    const filter = includeSample === 'false' ? { isSampleData: { $ne: true } } : {};
    let invoices = await Invoice.find(filter).sort({ issuedAt: -1, createdAt: -1 });
    if (q) {
      const term = String(q).trim().toLowerCase();
      invoices = invoices.filter(
        (inv) =>
          String(inv.invoiceNumber || '').toLowerCase().includes(term) ||
          String(inv.bookingCode || '').toLowerCase().includes(term) ||
          String(inv.roomNumber || '').toLowerCase().includes(term) ||
          String((inv.customerSnapshot && inv.customerSnapshot.fullName) || '').toLowerCase().includes(term) ||
          String((inv.customerSnapshot && inv.customerSnapshot.mobile) || '').toLowerCase().includes(term)
      );
    }
    res.json(invoices);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/:id', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) return res.status(404).json({ message: 'Invoice not found.' });
  res.json(invoice);
});

router.get('/:id/pdf', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ message: 'Invoice not found.' });
    streamInvoicePdf(invoice, res);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/from-booking/:bookingId', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const booking = await recalculateBookingFinancials(req.params.bookingId);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });

    const [customer, services, txns, settings] = await Promise.all([
      Customer.findById(booking.customerId),
      ServiceCharge.find({ bookingId: String(booking._id) }),
      Transaction.find({ bookingId: String(booking._id) }),
      HotelSettings.findOne(),
    ]);

    const completedTxns = txns.filter((t) => t.status === 'Completed' && t.paymentType !== 'Refund');
    const methods = [...new Set(completedTxns.map((t) => t.paymentMethod))];
    const refs = completedTxns.map((t) => t.referenceNumber).filter(Boolean);

    let invoice = await Invoice.findOne({ bookingId: String(booking._id) });
    const payload = {
      invoiceNumber: invoice ? invoice.invoiceNumber : await generateInvoiceNumber(),
      bookingId: booking._id,
      bookingCode: booking.bookingCode,
      customerId: booking.customerId,
      customerSnapshot: customer
        ? {
            fullName: customer.fullName,
            mobile: customer.mobile,
            address: customer.address,
            city: customer.city,
            state: customer.state,
            pinCode: customer.pinCode,
            idProofType: customer.idProofType,
            idProofNumber: customer.idProofNumber,
          }
        : {},
      hotelSnapshot: settings
        ? {
            hotelName: settings.hotelName,
            address: settings.address,
            email: settings.email,
            contact: settings.contact,
            logoPath: settings.logoPath,
            gstNumber: settings.gstNumber,
            invoiceHeaderNote: settings.invoiceHeaderNote,
            invoiceFooterNote: settings.invoiceFooterNote,
            invoiceTerms: settings.invoiceTerms,
          }
        : { hotelName: 'ROYAL STAY HOTEL', address: 'DUMMY', email: 'DUMMY', contact: 'DUMMY' },
      roomNumber: booking.roomNumber,
      roomType: booking.roomType,
      checkInAt: booking.actualCheckInAt || booking.checkInDate,
      checkOutAt: booking.actualCheckOutAt || booking.expectedCheckOutDate,
      nights: booking.nights,
      roomRatePerNight: booking.roomRatePerNight,
      roomCharges: booking.roomCharges,
      services: services.map((s) => ({
        category: s.category,
        description: s.description,
        quantity: s.quantity,
        unitPrice: s.unitPrice,
        total: s.total,
      })),
      extraChargesTotal: booking.extraChargesTotal,
      discount: booking.discount,
      taxRatePercent: settings && settings.taxEnabled ? settings.taxRatePercent : 0,
      taxAmount: booking.taxAmount,
      grandTotal: booking.totalAmount,
      advancePaid: booking.advanceAmount,
      totalPaid: booking.paidAmount,
      remainingBalance: booking.remainingAmount,
      paymentMethodSummary: methods.join(', ') || 'Pending',
      transactionReferences: refs,
      issuedBy: req.user.id,
      issuedByName: req.user.name,
      issuedAt: new Date(),
    };

    if (invoice) {
      Object.assign(invoice, payload);
      await invoice.save();
    } else {
      invoice = await Invoice.create(payload);
    }

    await logActivity(req, 'GENERATE_INVOICE', 'Invoice', invoice._id, `Generated invoice ${invoice.invoiceNumber} for ${booking.bookingCode}`);
    res.json(invoice);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
