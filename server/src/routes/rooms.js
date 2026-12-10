const express = require('express');
const Room = require('../models/Room');
const Booking = require('../models/Booking');
const HotelSettings = require('../models/HotelSettings');
const HousekeepingLog = require('../models/HousekeepingLog');
const { authenticate, authorize, logActivity } = require('../middleware/auth');
const { findOverlappingBooking } = require('../utils/bookingMath');
const { STANDARD_FACILITIES_AC, STANDARD_FACILITIES_NON_AC } = require('../seed');

const router = express.Router();

router.get('/', authenticate, authorize('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'), async (req, res) => {
  try {
    const { floor, status, acType, housekeepingStatus, checkInDate, expectedCheckOutDate } = req.query;
    let rooms = await Room.find({}).sort({ floor: 1, roomNumber: 1 });

    if (floor) rooms = rooms.filter((r) => String(r.floor) === String(floor));
    if (status) rooms = rooms.filter((r) => r.status === status);
    if (acType) rooms = rooms.filter((r) => r.acType === acType);
    if (housekeepingStatus) rooms = rooms.filter((r) => r.housekeepingStatus === housekeepingStatus);

    const activeBookings = await Booking.find({ status: { $in: ['Reserved', 'Checked-In'] } })
      .populate('customerId', 'fullName mobile')
      .sort({ checkInDate: 1 });
    const bookingMap = new Map(activeBookings.map((b) => [String(b._id), b]));
    const firstBookingByRoom = new Map();
    for (const b of activeBookings) {
      const rid = String(b.roomId?._id || b.roomId || '');
      if (!rid) continue;
      if (b.status === 'Checked-In' || !firstBookingByRoom.has(rid)) {
        firstBookingByRoom.set(rid, b);
      }
    }

    const enriched = [];
    for (const r of rooms) {
      const plain = typeof r.toObject === 'function' ? r.toObject() : { ...r };
      let isAvailableForDates = r.housekeepingStatus !== 'Maintenance' && r.status !== 'Maintenance';

      if (checkInDate && expectedCheckOutDate) {
        const overlap = await findOverlappingBooking(r._id, checkInDate, expectedCheckOutDate);
        if (overlap) isAvailableForDates = false;
      }

      const activeBooking =
        (r.currentBookingId ? bookingMap.get(String(r.currentBookingId)) : null) ||
        firstBookingByRoom.get(String(r._id)) ||
        null;

      const hideGuestPII = req.user.role === 'HOUSEKEEPING';
      enriched.push({
        ...plain,
        roomType: 'Standard Room',
        floor: 1,
        floorName: 'Floor 1',
        bedType: 'Double',
        maxGuests: 2,
        isAvailableForDates,
        activeGuestName: hideGuestPII ? null : activeBooking && activeBooking.customerId ? activeBooking.customerId.fullName : null,
        activeBookingCode: hideGuestPII ? null : activeBooking ? activeBooking.bookingCode : null,
        activeBookingStatus: activeBooking ? activeBooking.status : null,
        activeCheckInDate: activeBooking ? (activeBooking.actualCheckInAt || activeBooking.checkInDate) : null,
        activeCheckOutDate: activeBooking ? activeBooking.expectedCheckOutDate : null,
      });
    }

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Admin updates global AC / Non-AC nightly pricing across all matching rooms
router.patch('/pricing', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const { acRoomPrice, nonAcRoomPrice } = req.body || {};
    let settings = await HotelSettings.findOne();
    if (!settings) settings = await HotelSettings.create({});

    if (acRoomPrice !== undefined) {
      const n = Number(acRoomPrice);
      if (!Number.isFinite(n) || n < 0) return res.status(400).json({ message: 'AC room price must be zero or positive.' });
      settings.acRoomPrice = n;
    }
    if (nonAcRoomPrice !== undefined) {
      const n = Number(nonAcRoomPrice);
      if (!Number.isFinite(n) || n < 0) return res.status(400).json({ message: 'Non-AC room price must be zero or positive.' });
      settings.nonAcRoomPrice = n;
    }
    await settings.save();

    const rooms = await Room.find({});
    for (const r of rooms) {
      r.pricePerNight = r.acType === 'Non-AC' ? Number(settings.nonAcRoomPrice) : Number(settings.acRoomPrice);
      await r.save();
    }

    await logActivity(
      req,
      'UPDATE_ROOM_PRICING',
      'HotelSettings',
      settings._id,
      `Updated room pricing: AC ₹${settings.acRoomPrice}/night, Non-AC ₹${settings.nonAcRoomPrice}/night`
    );

    res.json({
      acRoomPrice: settings.acRoomPrice,
      nonAcRoomPrice: settings.nonAcRoomPrice,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const existingCount = await Room.countDocuments({});
    if (existingCount >= 12) {
      return res.status(400).json({ message: 'ROYAL STAY HOTEL has a fixed layout of 12 identical standard rooms (101–112) on Floor 1.' });
    }
    const { roomNumber, acType = 'AC', pricePerNight, notes } = req.body || {};
    if (!roomNumber || pricePerNight === undefined) {
      return res.status(400).json({ message: 'Room number and price per night are required.' });
    }
    const cleanNum = String(roomNumber).trim();
    const existing = await Room.findOne({ roomNumber: cleanNum });
    if (existing) {
      return res.status(409).json({ message: `Room ${cleanNum} already exists. Duplicate room numbers are not allowed.` });
    }
    const safeAc = acType === 'Non-AC' ? 'Non-AC' : 'AC';
    const room = await Room.create({
      roomNumber: cleanNum,
      floor: 1,
      floorName: 'Floor 1',
      roomType: 'Standard Room',
      acType: safeAc,
      bedType: 'Double',
      pricePerNight: Math.max(0, Number(pricePerNight)),
      maxGuests: 2,
      status: 'Available',
      housekeepingStatus: 'Clean',
      amenities: safeAc === 'AC' ? STANDARD_FACILITIES_AC : STANDARD_FACILITIES_NON_AC,
      notes: notes || '',
      isSampleData: false,
    });
    await logActivity(req, 'CREATE_ROOM', 'Room', room._id, `Added Room ${room.roomNumber} (${room.acType})`);
    res.status(201).json(room);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/:id', authenticate, authorize('ADMIN'), async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);
    if (!room) return res.status(404).json({ message: 'Room not found.' });

    const settings = await HotelSettings.findOne();
    const prevAc = room.acType;

    if (req.body.acType !== undefined) {
      if (!['AC', 'Non-AC'].includes(req.body.acType)) {
        return res.status(400).json({ message: 'AC option must be AC or Non-AC.' });
      }
      room.acType = req.body.acType;
      room.amenities = room.acType === 'AC' ? STANDARD_FACILITIES_AC : STANDARD_FACILITIES_NON_AC;
    }

    if (req.body.pricePerNight !== undefined && req.body.pricePerNight !== '') {
      const p = Number(req.body.pricePerNight);
      if (!Number.isFinite(p) || p < 0) return res.status(400).json({ message: 'Room price must be zero or positive.' });
      // If acType changed and price matches previous default, update to new acType's configured price
      if (req.body.acType && req.body.acType !== prevAc && req.body.syncPriceWithAcType !== false) {
        room.pricePerNight =
          room.acType === 'Non-AC'
            ? Number(settings?.nonAcRoomPrice ?? p)
            : Number(settings?.acRoomPrice ?? p);
      } else {
        room.pricePerNight = p;
      }
    } else if (req.body.acType && req.body.acType !== prevAc) {
      room.pricePerNight =
        room.acType === 'Non-AC'
          ? Number(settings?.nonAcRoomPrice ?? 1500)
          : Number(settings?.acRoomPrice ?? 2000);
    }

    if (req.body.status !== undefined) {
      if (!['Available', 'Occupied', 'Reserved', 'Cleaning', 'Maintenance'].includes(req.body.status)) {
        return res.status(400).json({ message: 'Invalid room status.' });
      }
      room.status = req.body.status;
    }
    if (req.body.housekeepingStatus !== undefined) {
      if (!['Dirty', 'Cleaning', 'Clean', 'Maintenance'].includes(req.body.housekeepingStatus)) {
        return res.status(400).json({ message: 'Invalid housekeeping status.' });
      }
      room.housekeepingStatus = req.body.housekeepingStatus;
    }
    if (req.body.notes !== undefined) {
      room.notes = String(req.body.notes || '');
    }

    room.roomType = 'Standard Room';
    room.floor = 1;
    room.floorName = 'Floor 1';
    room.bedType = 'Double';
    room.maxGuests = 2;

    if (room.status === 'Maintenance') room.housekeepingStatus = 'Maintenance';
    else if (room.status === 'Available' && room.housekeepingStatus === 'Maintenance') room.housekeepingStatus = 'Clean';

    await room.save();
    await logActivity(req, 'UPDATE_ROOM', 'Room', room._id, `Admin updated Room ${room.roomNumber} (${room.acType} Room, ₹${room.pricePerNight}, ${room.status})`);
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
