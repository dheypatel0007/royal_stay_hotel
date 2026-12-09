const express = require('express');
const Room = require('../models/Room');
const Booking = require('../models/Booking');
const HousekeepingLog = require('../models/HousekeepingLog');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { findOverlappingBooking } = require('../utils/bookingMath');

const router = express.Router();

router.get('/', authenticate, async (req, res) => {
  try {
    const { floor, roomType, status, acType, housekeepingStatus, checkInDate, expectedCheckOutDate } = req.query;
    let rooms = await Room.find({}).sort({ floor: 1, roomNumber: 1 });

    if (floor) rooms = rooms.filter((r) => String(r.floor) === String(floor));
    if (roomType) rooms = rooms.filter((r) => r.roomType === roomType);
    if (status) rooms = rooms.filter((r) => r.status === status);
    if (acType) rooms = rooms.filter((r) => r.acType === acType);
    if (housekeepingStatus) rooms = rooms.filter((r) => r.housekeepingStatus === housekeepingStatus);

    const activeBookings = await Booking.find({ status: { $in: ['Reserved', 'Checked-In'] } }).populate('customerId', 'fullName mobile');
    const bookingMap = new Map(activeBookings.map((b) => [String(b._id), b]));

    const enriched = [];
    for (const r of rooms) {
      const plain = typeof r.toObject === 'function' ? r.toObject() : { ...r };
      let isAvailableForDates = r.housekeepingStatus !== 'Maintenance' && r.status !== 'Maintenance';

      if (checkInDate && expectedCheckOutDate) {
        const overlap = await findOverlappingBooking(r._id, checkInDate, expectedCheckOutDate);
        if (overlap) isAvailableForDates = false;
      }

      const activeBooking = r.currentBookingId ? bookingMap.get(String(r.currentBookingId)) : null;
      enriched.push({
        ...plain,
        floorName: plain.floorName || `Floor ${plain.floor || 1}`,
        isAvailableForDates,
        activeGuestName: activeBooking && activeBooking.customerId ? activeBooking.customerId.fullName : null,
        activeBookingCode: activeBooking ? activeBooking.bookingCode : null,
      });
    }

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const { roomNumber, floor = 1, floorName = 'Floor 1', roomType, acType, bedType, pricePerNight, maxGuests, amenities, notes } = req.body || {};
    if (!roomNumber || pricePerNight === undefined) {
      return res.status(400).json({ message: 'Room number and price per night are required.' });
    }
    const cleanNum = String(roomNumber).trim();
    const existing = await Room.findOne({ roomNumber: cleanNum });
    if (existing) {
      return res.status(409).json({ message: `Room ${cleanNum} already exists. Duplicate room numbers are not allowed.` });
    }

    const room = await Room.create({
      roomNumber: cleanNum,
      floor: Number(floor) || 1,
      floorName: String(floorName || `Floor ${Number(floor) || 1}`).trim(),
      roomType: roomType || 'Deluxe',
      acType: acType || 'AC',
      bedType: bedType || 'Queen',
      pricePerNight: Math.max(0, Number(pricePerNight)),
      maxGuests: Math.max(1, Number(maxGuests) || 2),
      status: 'Available',
      housekeepingStatus: 'Clean',
      amenities: Array.isArray(amenities) ? amenities : ['AC', 'TV', 'Wi-Fi'],
      notes: notes || '',
      isSampleData: false,
    });
    await logActivity(req, 'CREATE_ROOM', 'Room', room._id, `Added Room ${room.roomNumber} (${room.roomType})`);
    res.status(201).json(room);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/:id', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);
    if (!room) return res.status(404).json({ message: 'Room not found.' });

    if (req.body.roomNumber !== undefined) {
      const nextNum = String(req.body.roomNumber).trim();
      if (!nextNum) return res.status(400).json({ message: 'Room number cannot be empty.' });
      if (nextNum !== room.roomNumber) {
        const dup = await Room.findOne({ roomNumber: nextNum });
        if (dup && String(dup._id) !== String(room._id)) {
          return res.status(409).json({ message: `Room number ${nextNum} already exists.` });
        }
        room.roomNumber = nextNum;
      }
    }

    const fields = ['floor', 'floorName', 'roomType', 'acType', 'bedType', 'pricePerNight', 'maxGuests', 'status', 'housekeepingStatus', 'amenities', 'notes'];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        if (f === 'pricePerNight') room[f] = Math.max(0, Number(req.body[f]));
        else if (f === 'maxGuests' || f === 'floor') room[f] = Math.max(1, Number(req.body[f]));
        else room[f] = req.body[f];
      }
    }
    if (room.status === 'Maintenance') room.housekeepingStatus = 'Maintenance';
    else if (room.status === 'Available' && room.housekeepingStatus === 'Maintenance') room.housekeepingStatus = 'Clean';

    await room.save();
    await logActivity(req, 'UPDATE_ROOM', 'Room', room._id, `Admin updated Room ${room.roomNumber} (${room.roomType}, ₹${room.pricePerNight})`);
    res.json(room);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.patch('/:id/housekeeping', authenticate, authorize('ADMIN', 'HOUSEKEEPING', 'RECEPTIONIST'), async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);
    if (!room) return res.status(404).json({ message: 'Room not found.' });

    const { housekeepingStatus, notes } = req.body || {};
    if (!['Dirty', 'Cleaning', 'Clean', 'Maintenance'].includes(housekeepingStatus)) {
      return res.status(400).json({ message: 'Invalid housekeeping status.' });
    }

    const previousStatus = room.housekeepingStatus;
    room.housekeepingStatus = housekeepingStatus;

    if (housekeepingStatus === 'Maintenance') {
      if (room.status !== 'Occupied') {
        room.status = 'Maintenance';
      }
    } else if (housekeepingStatus === 'Dirty' || housekeepingStatus === 'Cleaning') {
      if (room.status !== 'Occupied' && room.status !== 'Reserved') {
        room.status = 'Cleaning';
      }
    } else if (housekeepingStatus === 'Clean') {
      if (room.status === 'Cleaning' || room.status === 'Maintenance') {
        room.status = 'Available';
      }
    }

    if (notes !== undefined) room.notes = notes;
    await room.save();

    await HousekeepingLog.create({
      roomId: room._id,
      roomNumber: room.roomNumber,
      previousStatus,
      newStatus: housekeepingStatus,
      notes: notes || '',
      updatedBy: req.user.id,
      updatedByName: req.user.name,
    });

    await logActivity(
      req,
      'HOUSEKEEPING_UPDATE',
      'Room',
      room._id,
      `Room ${room.roomNumber}: ${previousStatus} -> ${housekeepingStatus} (Room status: ${room.status})`
    );
    res.json(room);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/housekeeping/logs', authenticate, async (req, res) => {
  const logs = await HousekeepingLog.find({}).sort({ createdAt: -1 }).limit(100);
  res.json(logs);
});

module.exports = router;
