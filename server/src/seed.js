const bcrypt = require('bcryptjs');
const User = require('./models/User');
const HotelSettings = require('./models/HotelSettings');
const Room = require('./models/Room');
const Customer = require('./models/Customer');
const Booking = require('./models/Booking');
const Transaction = require('./models/Transaction');
const ServiceCharge = require('./models/ServiceCharge');
const Invoice = require('./models/Invoice');
const HousekeepingLog = require('./models/HousekeepingLog');
const CashRegister = require('./models/CashRegister');
const ActivityLog = require('./models/ActivityLog');

const DEFAULT_12_ROOMS = [
  { roomNumber: '101', floor: 1, floorName: 'Floor 1', roomType: 'Standard', acType: 'Non-AC', bedType: 'Double', pricePerNight: 1500, maxGuests: 2, amenities: ['TV', 'Hot Water', 'Wi-Fi'] },
  { roomNumber: '102', floor: 1, floorName: 'Floor 1', roomType: 'Standard', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: ['AC', 'TV', 'Hot Water', 'Wi-Fi'] },
  { roomNumber: '103', floor: 1, floorName: 'Floor 1', roomType: 'Deluxe', acType: 'AC', bedType: 'Queen', pricePerNight: 2500, maxGuests: 3, amenities: ['AC', 'Smart TV', 'Wi-Fi', 'Mini Fridge'] },
  { roomNumber: '104', floor: 1, floorName: 'Floor 1', roomType: 'Deluxe', acType: 'AC', bedType: 'Queen', pricePerNight: 2500, maxGuests: 3, amenities: ['AC', 'Smart TV', 'Wi-Fi', 'Mini Fridge'] },
  { roomNumber: '105', floor: 1, floorName: 'Floor 1', roomType: 'Deluxe', acType: 'AC', bedType: 'Queen', pricePerNight: 2800, maxGuests: 3, amenities: ['AC', 'Smart TV', 'Wi-Fi', 'Tea/Coffee Maker'] },
  { roomNumber: '106', floor: 1, floorName: 'Floor 1', roomType: 'Deluxe', acType: 'AC', bedType: 'Queen', pricePerNight: 2800, maxGuests: 3, amenities: ['AC', 'Smart TV', 'Wi-Fi', 'Tea/Coffee Maker'] },
  { roomNumber: '107', floor: 1, floorName: 'Floor 1', roomType: 'Super Deluxe', acType: 'AC', bedType: 'King', pricePerNight: 3500, maxGuests: 3, amenities: ['AC', 'Smart TV', 'Wi-Fi', 'Mini Fridge', 'Balcony'] },
  { roomNumber: '108', floor: 1, floorName: 'Floor 1', roomType: 'Super Deluxe', acType: 'AC', bedType: 'King', pricePerNight: 3500, maxGuests: 3, amenities: ['AC', 'Smart TV', 'Wi-Fi', 'Mini Fridge', 'Balcony'] },
  { roomNumber: '109', floor: 1, floorName: 'Floor 1', roomType: 'Family Room', acType: 'AC', bedType: 'Twin', pricePerNight: 4000, maxGuests: 4, amenities: ['AC', 'Smart TV', 'Wi-Fi', 'Extra Seating'] },
  { roomNumber: '110', floor: 1, floorName: 'Floor 1', roomType: 'Family Room', acType: 'AC', bedType: 'Twin', pricePerNight: 4000, maxGuests: 4, amenities: ['AC', 'Smart TV', 'Wi-Fi', 'Sofa Bed'] },
  { roomNumber: '111', floor: 1, floorName: 'Floor 1', roomType: 'Executive Suite', acType: 'AC', bedType: 'King', pricePerNight: 5000, maxGuests: 4, amenities: ['AC', 'Living Area', 'Smart TV', 'Wi-Fi', 'Bathtub'] },
  { roomNumber: '112', floor: 1, floorName: 'Floor 1', roomType: 'Royal Suite', acType: 'AC', bedType: 'King', pricePerNight: 6500, maxGuests: 4, amenities: ['AC', 'Jacuzzi', 'Dining Area', 'Smart TV', 'Wi-Fi'] },
];

async function cleanupSampleDataOnly() {
  await Promise.all([
    Customer.deleteMany({ isSampleData: true }),
    Booking.deleteMany({ isSampleData: true }),
    Transaction.deleteMany({ isSampleData: true }),
    Invoice.deleteMany({ isSampleData: true }),
    ServiceCharge.deleteMany({ isSampleData: true }),
    HousekeepingLog.deleteMany({ isSampleData: true }),
    CashRegister.deleteMany({ isSampleData: true }),
    ActivityLog.deleteMany({ isSampleData: true }),
  ]);

  const allRooms = await Room.find({});
  const hasRealRooms = allRooms.some((r) => !r.isSampleData);
  const validNums = new Set(DEFAULT_12_ROOMS.map((r) => r.roomNumber));

  if (!hasRealRooms && allRooms.some((r) => r.isSampleData)) {
    await Room.deleteMany({ isSampleData: true });
  } else {
    for (const r of allRooms) {
      if (r.isSampleData && !validNums.has(r.roomNumber)) {
        await Room.findByIdAndDelete(r._id);
      }
    }
  }
}

let seedingPromise = null;

async function seedIfEmpty() {
  if (seedingPromise) return seedingPromise;
  seedingPromise = _runSeedIfEmpty().finally(() => {
    seedingPromise = null;
  });
  return seedingPromise;
}

async function _runSeedIfEmpty() {
  // 1. Ensure Hotel Settings
  let settings = await HotelSettings.findOne();
  if (!settings) {
    settings = await HotelSettings.create({
      hotelName: 'ROYAL STAY HOTEL',
      address: 'DUMMY',
      email: 'DUMMY',
      contact: 'DUMMY',
      checkInTime: '12:00',
      checkOutTime: '11:00',
      currencySymbol: '₹',
      taxEnabled: false,
      taxRatePercent: 12,
      invoicePrefix: 'RSH-INV',
      invoiceHeaderNote: 'Thank you for choosing ROYAL STAY HOTEL',
      invoiceFooterNote: 'We hope you had a pleasant stay. Visit again!',
      invoiceTerms: 'Check-out time is 11:00 AM. Please present valid government photo ID at check-in.',
      autoBackupEnabled: true,
      idProofRetentionDays: 730,
      idProofAutoPurgeEnabled: false,
      idProofAuthorizedRoles: ['ADMIN', 'RECEPTIONIST'],
    });
  }

  // 2. Initial Staff Accounts — ONLY created when no users exist yet (never recreated/overwritten)
  const existingUsers = await User.countDocuments();
  if (existingUsers === 0) {
    const defaultHash = await bcrypt.hash('admin123', 10);
    const initialAccounts = [
      {
        name: 'Hotel Administrator',
        username: 'admin',
        email: '',
        passwordHash: defaultHash,
        role: 'ADMIN',
        roleTitle: 'Super Admin',
        phone: '',
        isActive: true,
        mustChangePassword: false,
      },
      {
        name: 'Front Desk Receptionist',
        username: 'reception',
        email: '',
        passwordHash: defaultHash,
        role: 'RECEPTIONIST',
        roleTitle: 'Receptionist',
        phone: '',
        isActive: true,
        mustChangePassword: false,
      },
      {
        name: 'Housekeeping Staff',
        username: 'housekeep',
        email: '',
        passwordHash: defaultHash,
        role: 'HOUSEKEEPING',
        roleTitle: 'Housekeeping',
        phone: '',
        isActive: true,
        mustChangePassword: false,
      },
      {
        name: 'Hotel Accountant',
        username: 'account',
        email: '',
        passwordHash: defaultHash,
        role: 'ACCOUNTANT',
        roleTitle: 'Accountant',
        phone: '',
        isActive: true,
        mustChangePassword: false,
      },
    ];
    await User.insertMany(initialAccounts);
  }

  // 3. Remove any legacy sample records
  await cleanupSampleDataOnly();

  // 4. Ensure exactly 12 default Floor 1 rooms (101 - 112) when room inventory is empty
  const existingRooms = await Room.countDocuments();
  if (existingRooms === 0) {
    await Room.insertMany(
      DEFAULT_12_ROOMS.map((r) => ({
        ...r,
        status: 'Available',
        housekeepingStatus: 'Clean',
        currentBookingId: null,
        notes: '',
        isSampleData: false,
      }))
    );
  }
}

module.exports = { seedIfEmpty, cleanupSampleDataOnly, DEFAULT_12_ROOMS };
