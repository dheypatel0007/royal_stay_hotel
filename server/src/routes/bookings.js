const express = require('express');
const Booking = require('../models/Booking');
const Customer = require('../models/Customer');
const Room = require('../models/Room');
const Transaction = require('../models/Transaction');
const ServiceCharge = require('../models/ServiceCharge');
const Invoice = require('../models/Invoice');
const HotelSettings = require('../models/HotelSettings');
const HousekeepingLog = require('../models/HousekeepingLog');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { validateIdParams } = require('../middleware/security');
const {
  calculateNights,
  validateBookingScheduleIST,
  findOverlappingBooking,
  recalculateBookingFinancials,
} = require('../utils/bookingMath');
const { toISTDateISO, toISTTimeHHmm, parseISTDateTime } = require('../utils/istTime');
const { validateAndNormalizeIdProof } = require('../utils/idProofValidator');
const {
  generateBookingCode,
  generateTransactionCode,
  generateInvoiceNumber,
} = require('../utils/counters');
const { computeDailyRegisterTotals } = require('../utils/cashRegisterSync');

const router = express.Router();

router.get('/', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), async (req, res) => {
  try {
    const { status, q, date } = req.query;
    let bookings = await Booking.find({})
      .populate('customerId', 'fullName mobile idProofType address city state pinCode')
      .populate('roomId', 'roomNumber floor floorName roomType acType bedType pricePerNight status housekeepingStatus')
      .sort({ createdAt: -1 });

    if (status) {
      const statuses = String(status).split(',');
      bookings = bookings.filter((b) => statuses.includes(b.status));
    }
    if (date) {
      bookings = bookings.filter(
        (b) => toISTDateISO(b.checkInDate) === date || toISTDateISO(b.expectedCheckOutDate) === date
      );
    }
    if (q) {
      const term = String(q).trim().toLowerCase();
      bookings = bookings.filter((b) => {
        const c = b.customerId || {};
        return (
          String(b.bookingCode || '').toLowerCase().includes(term) ||
          String(b.roomNumber || '').toLowerCase().includes(term) ||
          String(c.fullName || '').toLowerCase().includes(term) ||
          String(c.mobile || '').toLowerCase().includes(term)
        );
      });
    }

    res.json(bookings);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/:id', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'), validateIdParams('id'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id)
      .populate('customerId', 'customerCode fullName mobile alternateMobile email address city state pinCode nationality idProofType')
      .populate('roomId');
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });

    const [services, transactions, invoice] = await Promise.all([
      ServiceCharge.find({ bookingId: String(booking._id) }).sort({ createdAt: 1 }),
      Transaction.find({ bookingId: String(booking._id) }).sort({ paymentDate: -1 }),
      Invoice.findOne({ bookingId: String(booking._id) }),
    ]);

    const plain = typeof booking.toObject === 'function' ? booking.toObject() : { ...booking };
    res.json({
      ...plain,
      services,
      transactions,
      invoice,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const {
      bookingType = 'Reservation',
      customerId,
      roomId,
      checkInDate,
      expectedCheckOutDate,
      checkInTimeStr,
      expectedCheckOutTimeStr,
      adults,
      children,
      roomRatePerNight,
      discount = 0,
      advanceAmount = 0,
      paymentMethod = 'Cash',
      referenceNumber = '',
      specialInstructions = '',
      idempotencyKey = '',
      historicalReason = '',
    } = req.body || {};

    if (!customerId || !roomId || !checkInDate || !expectedCheckOutDate) {
      return res.status(400).json({
        message: 'Customer, Room, Check-in date, and Expected check-out date are required.',
      });
    }

    const [customer, room, settings] = await Promise.all([
      Customer.findById(customerId),
      Room.findById(roomId),
      HotelSettings.findOne(),
    ]);

    if (!customer) return res.status(404).json({ message: 'Selected customer not found.' });
    if (!room) return res.status(404).json({ message: 'Selected room not found.' });

    // Enforce mandatory customer details and valid ID proof before allowing booking or walk-in check-in
    if (!customer.fullName || !customer.mobile || !customer.idProofType || !customer.idProofNumber) {
      return res.status(400).json({
        message: 'Customer Full Name, Mobile Number, ID Proof Type, and ID Proof Number are mandatory before booking or check-in.',
      });
    }
    if (!customer.idProofExceptionApproved) {
      const custIdCheck = validateAndNormalizeIdProof({
        idProofType: customer.idProofType,
        idProofNumber: customer.idProofNumber,
      });
      if (!custIdCheck.valid) {
        return res.status(400).json({
          message: `Guest ID proof is invalid (${custIdCheck.message}). Please update the customer ID record first.`,
        });
      }
    }

    const effectiveInTime =
      checkInTimeStr || (bookingType === 'Walk-In' ? toISTTimeHHmm(new Date()) : settings ? settings.checkInTime : '12:00');
    const effectiveOutTime = expectedCheckOutTimeStr || (settings ? settings.checkOutTime : '11:00');

    const scheduleCheck = validateBookingScheduleIST({
      checkInDate,
      expectedCheckOutDate,
      checkInTimeStr: effectiveInTime,
      expectedCheckOutTimeStr: effectiveOutTime,
      userRole: req.user.role,
    });

    if (!scheduleCheck.valid) {
      return res.status(400).json({ message: scheduleCheck.message });
    }

    if (room.status === 'Maintenance' || room.housekeepingStatus === 'Maintenance') {
      return res.status(400).json({ message: `Room ${room.roomNumber} is currently under Maintenance.` });
    }

    if (bookingType === 'Walk-In') {
      if (room.status !== 'Available' || room.housekeepingStatus !== 'Clean') {
        return res.status(400).json({
          message: `Room ${room.roomNumber} cannot be assigned for Walk-In (Status: ${room.status}, Housekeeping: ${room.housekeepingStatus}). Only Clean & Available rooms can be assigned.`,
        });
      }
    }

    const overlap = await findOverlappingBooking(room._id, scheduleCheck.checkInISO, scheduleCheck.checkOutISO);
    if (overlap) {
      return res.status(409).json({
        message: `Double-booking prevented: Room ${room.roomNumber} is already booked (${overlap.bookingCode}) for overlapping dates.`,
      });
    }

    const nights = calculateNights(scheduleCheck.checkInISO, scheduleCheck.checkOutISO);
    const rate =
      req.user.role === 'ADMIN' && roomRatePerNight !== undefined && roomRatePerNight !== ''
        ? Math.max(0, Number(roomRatePerNight))
        : Number(room.pricePerNight);
    const roomCharges = nights * rate;
    const cleanDiscount = Math.min(roomCharges, Math.max(0, Number(discount) || 0));
    const taxable = Math.max(0, roomCharges - cleanDiscount);
    const taxAmount =
      settings && settings.taxEnabled && Number(settings.taxRatePercent) > 0
        ? Math.round((taxable * Number(settings.taxRatePercent)) / 100)
        : 0;
    const totalAmount = taxable + taxAmount;
    const cleanAdvance = Math.max(0, Number(advanceAmount) || 0);

    const bookingCode = await generateBookingCode();
    const now = new Date();
    const isWalkIn = bookingType === 'Walk-In';

    const booking = await Booking.create({
      bookingCode,
      bookingType: isWalkIn ? 'Walk-In' : 'Reservation',
      customerId: customer._id,
      roomId: room._id,
      roomNumber: room.roomNumber,
      roomType: 'Standard Room',
      acType: room.acType || 'AC',
      checkInDate: scheduleCheck.checkInInstant,
      expectedCheckOutDate: scheduleCheck.checkOutInstant,
      actualCheckInAt: isWalkIn ? scheduleCheck.checkInInstant : null,
      checkInTimeStr: effectiveInTime,
      expectedCheckOutTimeStr: effectiveOutTime,
      adults: Math.max(1, Number(adults) || customer.adults || 1),
      children: Math.max(0, Number(children) ?? customer.children ?? 0),
      nights,
      roomRatePerNight: rate,
      roomCharges,
      extraChargesTotal: 0,
      discount: cleanDiscount,
      taxAmount,
      totalAmount,
      advanceAmount: cleanAdvance,
      paidAmount: cleanAdvance,
      remainingAmount: Math.max(0, totalAmount - cleanAdvance),
      paymentStatus: cleanAdvance >= totalAmount ? 'Paid' : cleanAdvance > 0 ? 'Partial' : 'Unpaid',
      status: isWalkIn ? 'Checked-In' : 'Reserved',
      specialInstructions,
      createdBy: req.user.id,
      checkedInBy: isWalkIn ? req.user.id : null,
      isSampleData: false,
    });

    if (cleanAdvance > 0) {
      const txnCode = await generateTransactionCode();
      await Transaction.create({
        transactionCode: txnCode,
        bookingId: booking._id,
        bookingCode: booking.bookingCode,
        customerId: customer._id,
        customerName: customer.fullName,
        roomNumber: room.roomNumber,
        paymentDate: now,
        paymentTimeStr: toISTTimeHHmm(now),
        amount: cleanAdvance,
        paymentType: 'Advance',
        paymentMethod,
        referenceNumber,
        idempotencyKey,
        status: 'Completed',
        notes: isWalkIn ? 'Walk-in advance payment' : 'Reservation advance payment',
        handledBy: req.user.id,
        handledByName: req.user.name,
        isSampleData: false,
      });
      await computeDailyRegisterTotals(toISTDateISO(now));
    }

    if (isWalkIn) {
      room.status = 'Occupied';
      room.currentBookingId = booking._id;
      await room.save();
      customer.totalVisits = (Number(customer.totalVisits) || 0) + 1;
      await customer.save();
    } else {
      const todayISO = toISTDateISO(now);
      if (scheduleCheck.checkInISO <= todayISO && room.status === 'Available') {
        room.status = 'Reserved';
        room.currentBookingId = booking._id;
        await room.save();
      }
    }

    if (scheduleCheck.isHistorical) {
      await logActivity(
        req,
        'ADMIN_HISTORICAL_BOOKING_OVERRIDE',
        'Booking',
        booking._id,
        `Admin entered historical ${booking.bookingCode} (${scheduleCheck.checkInISO} ${effectiveInTime} -> ${scheduleCheck.checkOutISO} ${effectiveOutTime}). Reason: ${historicalReason || 'Historical entry'}`
      );
    }

    await logActivity(
      req,
      isWalkIn ? 'WALK_IN_CHECKIN' : 'NEW_RESERVATION',
      'Booking',
      booking._id,
      `${booking.bookingCode} for ${customer.fullName} in Room ${room.roomNumber} (₹${totalAmount})`
    );

    const populated = await Booking.findById(booking._id).populate('customerId').populate('roomId');
    res.status(201).json(populated);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ADMIN Historical Date/Time Correction Endpoint (with Audit Log)
router.put('/:id/schedule', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });

    const { checkInDate, expectedCheckOutDate, checkInTimeStr, expectedCheckOutTimeStr, reason = '' } = req.body || {};
    const scheduleCheck = validateBookingScheduleIST({
      checkInDate: checkInDate || booking.checkInDate,
      expectedCheckOutDate: expectedCheckOutDate || booking.expectedCheckOutDate,
      checkInTimeStr: checkInTimeStr || booking.checkInTimeStr,
      expectedCheckOutTimeStr: expectedCheckOutTimeStr || booking.expectedCheckOutTimeStr,
      userRole: 'ADMIN',
    });

    if (!scheduleCheck.valid) {
      return res.status(400).json({ message: scheduleCheck.message });
    }

    const overlap = await findOverlappingBooking(
      booking.roomId,
      scheduleCheck.checkInISO,
      scheduleCheck.checkOutISO,
      booking._id
    );
    if (overlap) {
      return res.status(409).json({
        message: `Updated dates overlap with existing booking ${overlap.bookingCode} on Room ${booking.roomNumber}.`,
      });
    }

    const prevSummary = `${toISTDateISO(booking.checkInDate)} ${booking.checkInTimeStr} -> ${toISTDateISO(booking.expectedCheckOutDate)} ${booking.expectedCheckOutTimeStr}`;

    booking.checkInDate = scheduleCheck.checkInInstant;
    booking.expectedCheckOutDate = scheduleCheck.checkOutInstant;
    booking.checkInTimeStr = checkInTimeStr || booking.checkInTimeStr;
    booking.expectedCheckOutTimeStr = expectedCheckOutTimeStr || booking.expectedCheckOutTimeStr;
    if (booking.actualCheckInAt) {
      booking.actualCheckInAt = parseISTDateTime(scheduleCheck.checkInISO, booking.checkInTimeStr);
    }
    booking.nights = calculateNights(scheduleCheck.checkInISO, scheduleCheck.checkOutISO);
    booking.roomCharges = booking.nights * booking.roomRatePerNight;
    await booking.save();

    const recalculated = await recalculateBookingFinancials(booking._id);
    await logActivity(
      req,
      'ADMIN_HISTORICAL_BOOKING_CORRECTION',
      'Booking',
      booking._id,
      `Admin corrected schedule for ${booking.bookingCode}: [${prevSummary}] -> [${scheduleCheck.checkInISO} ${booking.checkInTimeStr} -> ${scheduleCheck.checkOutISO} ${booking.expectedCheckOutTimeStr}]. Reason: ${reason || 'Admin adjustment'}`
    );

    res.json(recalculated);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/:id/check-in', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (booking.status !== 'Reserved') {
      return res.status(400).json({ message: `Only Reserved bookings can be checked in (Current status: ${booking.status}).` });
    }

    const room = await Room.findById(booking.roomId);
    if (!room) return res.status(404).json({ message: 'Room not found.' });

    if (room.status === 'Occupied') {
      return res.status(409).json({ message: `Room ${room.roomNumber} is currently Occupied.` });
    }
    if (room.housekeepingStatus !== 'Clean') {
      return res.status(400).json({
        message: `Room ${room.roomNumber} housekeeping status is "${room.housekeepingStatus}". Housekeeping must mark it Clean before check-in.`,
      });
    }

    const now = new Date();
    booking.status = 'Checked-In';
    booking.actualCheckInAt = now;
    booking.checkInTimeStr = (req.body && req.body.checkInTimeStr) || toISTTimeHHmm(now);
    booking.checkedInBy = req.user.id;
    await booking.save();

    room.status = 'Occupied';
    room.currentBookingId = booking._id;
    await room.save();

    const customer = await Customer.findById(booking.customerId);
    if (customer) {
      customer.totalVisits = (Number(customer.totalVisits) || 0) + 1;
      await customer.save();
    }

    await logActivity(
      req,
      'CONFIRM_CHECK_IN',
      'Booking',
      booking._id,
      `Checked in ${booking.bookingCode} (Room ${room.roomNumber})`
    );

    const updated = await Booking.findById(booking._id).populate('customerId').populate('roomId');
    res.json(updated);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/:id/services', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (booking.status === 'Cancelled' || booking.status === 'Checked-Out') {
      return res.status(400).json({ message: 'Cannot add services to a Cancelled or Checked-Out booking.' });
    }

    const { category, description, quantity = 1, unitPrice } = req.body || {};
    if (!category || !description || unitPrice === undefined) {
      return res.status(400).json({ message: 'Category, description, and unitPrice are required.' });
    }
    const qty = Math.max(1, Number(quantity) || 1);
    const price = Math.max(0, Number(unitPrice) || 0);
    const total = qty * price;

    const svc = await ServiceCharge.create({
      bookingId: booking._id,
      roomNumber: booking.roomNumber,
      category,
      description: String(description).trim(),
      quantity: qty,
      unitPrice: price,
      total,
      addedBy: req.user.id,
      addedByName: req.user.name,
    });

    const updatedBooking = await recalculateBookingFinancials(booking._id);
    await logActivity(req, 'ADD_SERVICE_CHARGE', 'Booking', booking._id, `Added ${category}: ${description} (₹${total}) to ${booking.bookingCode}`);
    res.status(201).json({ service: svc, booking: updatedBooking });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.delete('/:id/services/:serviceId', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (booking.status === 'Checked-Out') {
      return res.status(400).json({ message: 'Cannot remove services after check-out.' });
    }
    await ServiceCharge.findByIdAndDelete(req.params.serviceId);
    const updatedBooking = await recalculateBookingFinancials(booking._id);
    res.json({ booking: updatedBooking });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/:id/check-out', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (booking.status !== 'Checked-In') {
      return res.status(400).json({ message: `Only Checked-In stays can be checked out (Current status: ${booking.status}).` });
    }

    const {
      discount,
      collectAmount = 0,
      paymentMethod = 'Cash',
      referenceNumber = '',
      paymentNotes = '',
      idempotencyKey = '',
    } = req.body || {};

    if (discount !== undefined) {
      booking.discount = Math.max(0, Number(discount) || 0);
      await booking.save();
    }

    await recalculateBookingFinancials(booking._id);

    const customer = await Customer.findById(booking.customerId);
    const now = new Date();
    const payAmt = Math.max(0, Number(collectAmount) || 0);

    if (payAmt > 0) {
      if (idempotencyKey) {
        const dup = await Transaction.findOne({ idempotencyKey });
        if (dup) {
          return res.status(409).json({ message: 'Duplicate payment detected (idempotency check).' });
        }
      }
      const txnCode = await generateTransactionCode();
      await Transaction.create({
        transactionCode: txnCode,
        bookingId: booking._id,
        bookingCode: booking.bookingCode,
        customerId: booking.customerId,
        customerName: customer ? customer.fullName : 'Guest',
        roomNumber: booking.roomNumber,
        paymentDate: now,
        paymentTimeStr: toISTTimeHHmm(now),
        amount: payAmt,
        paymentType: 'Final',
        paymentMethod,
        referenceNumber,
        idempotencyKey,
        status: 'Completed',
        notes: paymentNotes || 'Final settlement at check-out',
        handledBy: req.user.id,
        handledByName: req.user.name,
      });
      await computeDailyRegisterTotals(toISTDateISO(now));
    }

    const finalBooking = await recalculateBookingFinancials(booking._id);
    finalBooking.status = 'Checked-Out';
    finalBooking.actualCheckOutAt = now;
    finalBooking.checkedOutBy = req.user.id;
    await finalBooking.save();

    const room = await Room.findById(booking.roomId);
    if (room) {
      const prevHk = room.housekeepingStatus;
      room.status = 'Cleaning';
      room.housekeepingStatus = 'Dirty';
      room.currentBookingId = null;
      await room.save();

      await HousekeepingLog.create({
        roomId: room._id,
        roomNumber: room.roomNumber,
        previousStatus: prevHk,
        newStatus: 'Dirty',
        notes: `Check-out completed for ${booking.bookingCode}. Room requires cleaning.`,
        updatedBy: req.user.id,
        updatedByName: req.user.name,
      });
    }

    const [services, txns, settings] = await Promise.all([
      ServiceCharge.find({ bookingId: String(booking._id) }),
      Transaction.find({ bookingId: String(booking._id) }),
      HotelSettings.findOne(),
    ]);

    const invoiceNumber = await generateInvoiceNumber();
    const completedTxns = txns.filter((t) => t.status === 'Completed' && t.paymentType !== 'Refund');
    const methods = [...new Set(completedTxns.map((t) => t.paymentMethod))];
    const refs = completedTxns.map((t) => t.referenceNumber).filter(Boolean);

    let invoice = await Invoice.findOne({ bookingId: String(booking._id) });
    const invoicePayload = {
      invoiceNumber: invoice ? invoice.invoiceNumber : invoiceNumber,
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
        : { hotelName: 'ROYAL STAY HOTEL', address: '', email: '', contact: '' },
      roomNumber: finalBooking.roomNumber,
      roomType: finalBooking.roomType,
      checkInAt: finalBooking.actualCheckInAt || finalBooking.checkInDate,
      checkOutAt: now,
      nights: finalBooking.nights,
      roomRatePerNight: finalBooking.roomRatePerNight,
      roomCharges: finalBooking.roomCharges,
      services: services.map((s) => ({
        category: s.category,
        description: s.description,
        quantity: s.quantity,
        unitPrice: s.unitPrice,
        total: s.total,
      })),
      extraChargesTotal: finalBooking.extraChargesTotal,
      discount: finalBooking.discount,
      taxRatePercent: settings && settings.taxEnabled ? settings.taxRatePercent : 0,
      taxAmount: finalBooking.taxAmount,
      grandTotal: finalBooking.totalAmount,
      advancePaid: finalBooking.advanceAmount,
      totalPaid: finalBooking.paidAmount,
      remainingBalance: finalBooking.remainingAmount,
      paymentMethodSummary: methods.join(', ') || paymentMethod,
      transactionReferences: refs,
      issuedBy: req.user.id,
      issuedByName: req.user.name,
      issuedAt: now,
    };

    if (invoice) {
      Object.assign(invoice, invoicePayload);
      await invoice.save();
    } else {
      invoice = await Invoice.create(invoicePayload);
    }

    await logActivity(
      req,
      'CHECK_OUT_COMPLETED',
      'Booking',
      booking._id,
      `Checked out ${booking.bookingCode}, Room ${booking.roomNumber} -> Cleaning, Invoice ${invoice.invoiceNumber}`
    );

    res.json({ booking: finalBooking, invoice });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/:id/cancel', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (booking.status !== 'Reserved') {
      return res.status(400).json({ message: 'Only Reserved bookings can be cancelled.' });
    }
    booking.status = 'Cancelled';
    await booking.save();

    const room = await Room.findById(booking.roomId);
    if (room && String(room.currentBookingId) === String(booking._id)) {
      room.status = room.housekeepingStatus === 'Clean' ? 'Available' : 'Cleaning';
      room.currentBookingId = null;
      await room.save();
    }

    await logActivity(req, 'CANCEL_BOOKING', 'Booking', booking._id, `Cancelled reservation ${booking.bookingCode}`);
    res.json(booking);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Change Room without disconnecting customer ID proof or booking history
router.post('/:id/change-room', authenticate, authorize('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (!['Reserved', 'Checked-In'].includes(booking.status)) {
      return res.status(400).json({ message: 'Room can only be changed for Reserved or Checked-In stays.' });
    }
    const { newRoomId } = req.body || {};
    if (!newRoomId) return res.status(400).json({ message: 'New room ID is required.' });

    const newRoom = await Room.findById(newRoomId);
    if (!newRoom) return res.status(404).json({ message: 'Target room not found.' });
    if (newRoom.status !== 'Available' || newRoom.housekeepingStatus !== 'Clean') {
      return res.status(400).json({ message: `Room ${newRoom.roomNumber} must be Clean & Available.` });
    }

    const overlap = await findOverlappingBooking(newRoom._id, booking.checkInDate, booking.expectedCheckOutDate, booking._id);
    if (overlap) {
      return res.status(409).json({ message: `Room ${newRoom.roomNumber} has an overlapping booking (${overlap.bookingCode}).` });
    }

    const oldRoom = await Room.findById(booking.roomId);
    const oldRoomNumber = booking.roomNumber;

    if (oldRoom && String(oldRoom.currentBookingId) === String(booking._id)) {
      oldRoom.status = booking.status === 'Checked-In' ? 'Cleaning' : 'Available';
      if (booking.status === 'Checked-In') oldRoom.housekeepingStatus = 'Dirty';
      oldRoom.currentBookingId = null;
      await oldRoom.save();
    }

    newRoom.status = booking.status === 'Checked-In' ? 'Occupied' : 'Reserved';
    newRoom.currentBookingId = booking._id;
    await newRoom.save();

    booking.roomId = newRoom._id;
    booking.roomNumber = newRoom.roomNumber;
    booking.roomType = 'Standard Room';
    booking.acType = newRoom.acType || 'AC';
    await booking.save();

    await logActivity(req, 'CHANGE_ROOM', 'Booking', booking._id, `Changed ${booking.bookingCode} from Room ${oldRoomNumber} to Room ${newRoom.roomNumber}`);
    res.json(booking);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
