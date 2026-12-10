const express = require('express');
const Room = require('../models/Room');
const Customer = require('../models/Customer');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const ActivityLog = require('../models/ActivityLog');
const { authenticate, authorize, isRoleAuthorized } = require('../middleware/auth');
const { toISTDateISO } = require('../utils/istTime');

const router = express.Router();

router.get('/', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'), async (req, res) => {
  try {
    const [rooms, customersCount, bookings, transactions, activityLogs] = await Promise.all([
      Room.find({}).sort({ floor: 1, roomNumber: 1 }),
      Customer.countDocuments({}),
      Booking.find({}).populate('customerId', 'fullName mobile').sort({ createdAt: -1 }),
      Transaction.find({}).sort({ paymentDate: -1, createdAt: -1 }),
      ActivityLog.find({}).sort({ createdAt: -1 }),
    ]);

    const todayKey = toISTDateISO(new Date());

    const totalRooms = rooms.length;
    const availableRooms = rooms.filter((r) => r.status === 'Available' && r.housekeepingStatus === 'Clean').length;
    const occupiedRooms = rooms.filter((r) => r.status === 'Occupied').length;
    const reservedRooms = rooms.filter((r) => r.status === 'Reserved').length;
    const cleaningRooms = rooms.filter(
      (r) => r.status === 'Cleaning' || r.housekeepingStatus === 'Dirty' || r.housekeepingStatus === 'Cleaning'
    ).length;
    const maintenanceRooms = rooms.filter(
      (r) => r.status === 'Maintenance' || r.housekeepingStatus === 'Maintenance'
    ).length;

    const nonCancelledBookings = bookings.filter((b) => b.status !== 'Cancelled');

    const todaysArrivals = nonCancelledBookings.filter((b) => {
      const scheduledToday = toISTDateISO(b.checkInDate) === todayKey;
      const actualToday = b.actualCheckInAt ? toISTDateISO(b.actualCheckInAt) === todayKey : false;
      return scheduledToday || actualToday;
    });

    const todaysDepartures = nonCancelledBookings.filter((b) => {
      const expectedToday = b.status === 'Checked-In' && toISTDateISO(b.expectedCheckOutDate) === todayKey;
      const actualToday = b.actualCheckOutAt ? toISTDateISO(b.actualCheckOutAt) === todayKey : false;
      return expectedToday || actualToday;
    });

    let todaysCollections = 0;
    for (const t of transactions) {
      if (toISTDateISO(t.paymentDate) !== todayKey) continue;
      if (t.status === 'Completed' && t.paymentType !== 'Refund') {
        todaysCollections += Number(t.amount) || 0;
      } else if (t.status === 'Refunded' || t.paymentType === 'Refund') {
        todaysCollections -= Number(t.amount) || 0;
      }
    }
    todaysCollections = Math.max(0, todaysCollections);

    const pendingPayments = nonCancelledBookings.reduce(
      (sum, b) => sum + Math.max(0, Number(b.remainingAmount) || 0),
      0
    );

    const canSeeFinance = isRoleAuthorized(req.user.role, ['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']);
    const canSeeBookings = isRoleAuthorized(req.user.role, ['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']);

    res.json({
      stats: {
        totalRooms,
        availableRooms,
        occupiedRooms,
        reservedRooms,
        cleaningRooms,
        maintenanceRooms,
        totalCustomers: customersCount,
        totalBookings: nonCancelledBookings.length,
        todaysCheckIns: todaysArrivals.length,
        todaysCheckOuts: todaysDepartures.length,
        todaysCollections: canSeeFinance ? todaysCollections : 0,
        pendingPayments: canSeeFinance ? pendingPayments : 0,
      },
      rooms,
      todaysArrivals: canSeeBookings ? todaysArrivals.slice(0, 8) : [],
      todaysDepartures: canSeeBookings ? todaysDepartures.slice(0, 8) : [],
      recentBookings: canSeeBookings ? nonCancelledBookings.slice(0, 6) : [],
      recentTransactions: canSeeFinance ? transactions.slice(0, 6) : [],
      recentActivity: activityLogs.slice(0, 10),
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
