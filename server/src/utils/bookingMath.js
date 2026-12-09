const Booking = require('../models/Booking');
const ServiceCharge = require('../models/ServiceCharge');
const Transaction = require('../models/Transaction');
const HotelSettings = require('../models/HotelSettings');
const { toISTDateISO, toISTDayStartMs, parseISTDateTime } = require('./istTime');

function toDayStartMs(dateInput) {
  return toISTDayStartMs(dateInput);
}

function toDateKeyISO(dateInput = new Date()) {
  return toISTDateISO(dateInput);
}

function calculateNights(checkInDate, expectedCheckOutDate) {
  const start = toISTDayStartMs(checkInDate);
  const end = toISTDayStartMs(expectedCheckOutDate);
  const diffDays = Math.round((end - start) / (1000 * 60 * 60 * 24));
  return Math.max(1, diffDays);
}

/**
 * Validates booking dates/times in IST.
 * - Check-out date & time must be strictly after check-in date & time.
 * - Non-admin users cannot book past dates, or past check-in times on today's date.
 * - Admin historical bookings are allowed and flagged for audit logging.
 */
function validateBookingScheduleIST({
  checkInDate,
  expectedCheckOutDate,
  checkInTimeStr = '12:00',
  expectedCheckOutTimeStr = '11:00',
  userRole = 'RECEPTIONIST',
}) {
  const checkInISO = toISTDateISO(checkInDate);
  const checkOutISO = toISTDateISO(expectedCheckOutDate);
  if (!checkInISO || !checkOutISO) {
    return { valid: false, message: 'Valid check-in and expected check-out dates are required.' };
  }

  const checkInInstant = parseISTDateTime(checkInISO, checkInTimeStr);
  const checkOutInstant = parseISTDateTime(checkOutISO, expectedCheckOutTimeStr);
  if (!checkInInstant || !checkOutInstant) {
    return { valid: false, message: 'Invalid check-in or check-out date/time format.' };
  }

  if (checkOutInstant.getTime() <= checkInInstant.getTime()) {
    return {
      valid: false,
      message: 'Check-out date and time must be strictly later than check-in date and time.',
    };
  }

  const now = new Date();
  const todayISO = toISTDateISO(now);
  const twoMinutesGraceMs = 2 * 60 * 1000;
  const isHistorical = checkInISO < todayISO || (checkInISO === todayISO && checkInInstant.getTime() < now.getTime() - twoMinutesGraceMs);

  if (isHistorical && userRole !== 'ADMIN') {
    if (checkInISO < todayISO) {
      return {
        valid: false,
        message: 'Past dates cannot be selected for bookings. Only ADMIN can enter historical booking dates.',
      };
    }
    return {
      valid: false,
      message: 'Check-in time has already passed for today (IST). Select a current or future time, or contact ADMIN for historical entry.',
    };
  }

  return {
    valid: true,
    isHistorical,
    checkInInstant,
    checkOutInstant,
    checkInISO,
    checkOutISO,
  };
}

/**
 * Checks whether a room has any active (Reserved or Checked-In) booking overlapping [startDate, endDate).
 * Same-day check-out / check-in turnover is permitted.
 */
async function findOverlappingBooking(roomId, startDate, endDate, excludeBookingId = null) {
  const newStart = toISTDayStartMs(startDate);
  const newEnd = toISTDayStartMs(endDate) <= newStart ? newStart + 86400000 : toISTDayStartMs(endDate);

  const candidates = await Booking.find({
    roomId: String(roomId),
    status: { $in: ['Reserved', 'Checked-In'] },
  });

  for (const b of candidates) {
    if (excludeBookingId && String(b._id) === String(excludeBookingId)) continue;
    const bStart = toISTDayStartMs(b.checkInDate);
    const bEndRaw = toISTDayStartMs(b.expectedCheckOutDate);
    const bEnd = bEndRaw <= bStart ? bStart + 86400000 : bEndRaw;
    if (newStart < bEnd && newEnd > bStart) {
      return b;
    }
  }
  return null;
}

async function recalculateBookingFinancials(bookingId) {
  const booking = await Booking.findById(bookingId);
  if (!booking) return null;

  const [services, transactions, settings] = await Promise.all([
    ServiceCharge.find({ bookingId: String(bookingId) }),
    Transaction.find({ bookingId: String(bookingId) }),
    HotelSettings.findOne(),
  ]);

  const extraChargesTotal = services.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
  const roomCharges = Number(booking.roomCharges) || 0;
  const discount = Math.max(0, Number(booking.discount) || 0);
  const taxableSubtotal = Math.max(0, roomCharges + extraChargesTotal - discount);

  let taxAmount = 0;
  if (settings && settings.taxEnabled && Number(settings.taxRatePercent) > 0) {
    taxAmount = Math.round((taxableSubtotal * Number(settings.taxRatePercent)) / 100);
  }

  const totalAmount = taxableSubtotal + taxAmount;

  let completedPaid = 0;
  let refunded = 0;
  let advanceAmount = 0;
  for (const txn of transactions) {
    const amt = Number(txn.amount) || 0;
    if (txn.status === 'Completed' && txn.paymentType !== 'Refund') {
      completedPaid += amt;
      if (txn.paymentType === 'Advance') {
        advanceAmount += amt;
      }
    } else if (txn.status === 'Refunded' || txn.paymentType === 'Refund') {
      refunded += amt;
    }
  }

  const netPaid = Math.max(0, completedPaid - refunded);
  const remainingAmount = Math.max(0, totalAmount - netPaid);

  let paymentStatus = 'Unpaid';
  if (refunded > 0 && netPaid === 0 && completedPaid > 0) {
    paymentStatus = 'Refunded';
  } else if (netPaid >= totalAmount && totalAmount > 0) {
    paymentStatus = 'Paid';
  } else if (netPaid > 0) {
    paymentStatus = 'Partial';
  }

  booking.extraChargesTotal = extraChargesTotal;
  booking.taxAmount = taxAmount;
  booking.totalAmount = totalAmount;
  booking.advanceAmount = advanceAmount;
  booking.paidAmount = netPaid;
  booking.refundedAmount = refunded;
  booking.remainingAmount = remainingAmount;
  booking.paymentStatus = paymentStatus;

  await booking.save();
  return booking;
}

module.exports = {
  toDayStartMs,
  toDateKeyISO,
  calculateNights,
  validateBookingScheduleIST,
  findOverlappingBooking,
  recalculateBookingFinancials,
};
