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

const DEFAULT_EXPENSE_CATEGORIES = [
  'Electricity Bill',
  'Water Bill',
  'Grocery / Food',
  'Employee Salary',
  'Internet / Wi-Fi',
  'Laundry',
  'Cleaning Supplies',
  'Room Maintenance',
  'Repair Expenses',
  'Hotel Supplies',
  'Taxes and Government Charges',
  'Other Expenses',
];

const STANDARD_FACILITIES_NON_AC = ['Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom'];
const STANDARD_FACILITIES_AC = ['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom'];

const DEFAULT_12_ROOMS = [
  { roomNumber: '101', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'Non-AC', bedType: 'Double', pricePerNight: 1500, maxGuests: 2, amenities: STANDARD_FACILITIES_NON_AC },
  { roomNumber: '102', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'Non-AC', bedType: 'Double', pricePerNight: 1500, maxGuests: 2, amenities: STANDARD_FACILITIES_NON_AC },
  { roomNumber: '103', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
  { roomNumber: '104', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
  { roomNumber: '105', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
  { roomNumber: '106', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
  { roomNumber: '107', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
  { roomNumber: '108', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
  { roomNumber: '109', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
  { roomNumber: '110', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
  { roomNumber: '111', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
  { roomNumber: '112', floor: 1, floorName: 'Floor 1', roomType: 'Standard Room', acType: 'AC', bedType: 'Double', pricePerNight: 2000, maxGuests: 2, amenities: STANDARD_FACILITIES_AC },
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
      address: '',
      email: '',
      contact: '',
      checkInTime: '12:00',
      checkOutTime: '11:00',
      currencySymbol: '₹',
      acRoomPrice: 2000,
      nonAcRoomPrice: 1500,
      expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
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
  } else {
    let dirty = false;
    if (settings.acRoomPrice === undefined || settings.acRoomPrice === null) {
      settings.acRoomPrice = 2000;
      dirty = true;
    }
    if (settings.nonAcRoomPrice === undefined || settings.nonAcRoomPrice === null) {
      settings.nonAcRoomPrice = 1500;
      dirty = true;
    }
    if (!Array.isArray(settings.expenseCategories) || settings.expenseCategories.length === 0) {
      settings.expenseCategories = DEFAULT_EXPENSE_CATEGORIES;
      dirty = true;
    }
    if (dirty) await settings.save();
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

  // 4. Ensure exactly 12 identical Standard Rooms on Floor 1 (101 - 112), preserving live statuses & bookings
  const existingRooms = await Room.find({});
  if (existingRooms.length === 0) {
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
  } else {
    const byNum = new Map(existingRooms.map((r) => [String(r.roomNumber), r]));
    for (const def of DEFAULT_12_ROOMS) {
      const existing = byNum.get(def.roomNumber);
      if (!existing) {
        await Room.create({
          ...def,
          pricePerNight: def.acType === 'AC' ? Number(settings.acRoomPrice ?? 2000) : Number(settings.nonAcRoomPrice ?? 1500),
          status: 'Available',
          housekeepingStatus: 'Clean',
          currentBookingId: null,
          notes: '',
          isSampleData: false,
        });
      } else {
        const expectedAc = existing.acType === 'Non-AC' ? 'Non-AC' : 'AC';
        const expectedAmenities = expectedAc === 'AC' ? STANDARD_FACILITIES_AC : STANDARD_FACILITIES_NON_AC;
        const needsStandardize =
          existing.roomType !== 'Standard Room' ||
          existing.floor !== 1 ||
          existing.floorName !== 'Floor 1' ||
          existing.bedType !== 'Double' ||
          existing.maxGuests !== 2;
        if (needsStandardize) {
          existing.roomType = 'Standard Room';
          existing.floor = 1;
          existing.floorName = 'Floor 1';
          existing.bedType = 'Double';
          existing.maxGuests = 2;
          existing.amenities = expectedAmenities;
          await existing.save();
        }
      }
    }
  }
}

module.exports = {
  seedIfEmpty,
  cleanupSampleDataOnly,
  DEFAULT_12_ROOMS,
  DEFAULT_EXPENSE_CATEGORIES,
  STANDARD_FACILITIES_AC,
  STANDARD_FACILITIES_NON_AC,
};

if (require.main === module) {
  require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
  const { connectDatabase } = require('./db/connection');
  (async () => {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'true') {
      throw new Error('Refusing to run seed script in production without ALLOW_SEED=true.');
    }
    await connectDatabase();
    await seedIfEmpty();
    console.log('[Seed] Explicit development seed completed.');
    process.exit(0);
  })().catch((err) => {
    console.error('[Seed Error]', err.message);
    process.exit(1);
  });
}
