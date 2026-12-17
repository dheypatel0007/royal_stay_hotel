import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deterministicUuid } from './lib/uuidMap.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const EXPORT_BASE = path.join(ROOT, 'migration', 'mongodb-export');

function parseArgs(argv) {
  const args = { source: null, emitSql: null };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--source') args.source = argv[++i];
    else if (argv[i] === '--emit-sql') args.emitSql = argv[++i];
  }
  return args;
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (val instanceof Date) return `'${val.toISOString()}'::timestamptz`;
  if (typeof val === 'object') return `'${JSON.stringify(val).replace(/'/g, "''")}'::jsonb`;
  return `'${String(val).replace(/'/g, "''")}'`;
}

function sqlTextArray(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return `ARRAY[]::text[]`;
  return `ARRAY[${arr.map((x) => sqlLiteral(String(x))).join(', ')}]::text[]`;
}

function resolveSnapshotDir(explicitSource) {
  if (explicitSource) return path.resolve(explicitSource);
  const latestPath = path.join(EXPORT_BASE, 'LATEST_SNAPSHOT.json');
  if (!fs.existsSync(latestPath)) {
    throw new Error('No LATEST_SNAPSHOT.json found. Run export-and-backup.mjs first.');
  }
  const manifest = JSON.parse(fs.readFileSync(latestPath, 'utf8'));
  const snapRoot = path.join(ROOT, manifest.snapshotDir);
  const atlasDir = path.join(snapRoot, 'atlas');
  if (manifest.mongoAtlas?.success && fs.existsSync(atlasDir)) {
    return atlasDir;
  }
  return path.join(snapRoot, 'local-store');
}

function readCollection(dir, filename) {
  const full = path.join(dir, filename);
  if (!fs.existsSync(full)) return [];
  const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
  return Array.isArray(raw) ? raw : [];
}

function buildSqlBatch(sourceDir) {
  const hotelSettings = readCollection(sourceDir, 'hotelSettings.json');
  const rooms = readCollection(sourceDir, 'rooms.json');
  const customers = readCollection(sourceDir, 'customers.json');
  const customerDocuments = readCollection(sourceDir, 'customerDocuments.json');
  const bookings = readCollection(sourceDir, 'bookings.json');
  const services = readCollection(sourceDir, 'services.json');
  const transactions = readCollection(sourceDir, 'transactions.json');
  const invoices = readCollection(sourceDir, 'invoices.json');
  const cashRegisters = readCollection(sourceDir, 'cashRegisters.json');
  const recurringExpenses = readCollection(sourceDir, 'recurringExpenses.json');
  const expenses = readCollection(sourceDir, 'expenses.json');
  const housekeeping = readCollection(sourceDir, 'housekeeping.json');
  const backups = readCollection(sourceDir, 'backups.json');
  const activityLogs = readCollection(sourceDir, 'activityLogs.json');

  const lines = [];
  const mapRows = [];
  const addMap = (collectionName, mongoId, pgTable, pgId) => {
    if (!mongoId || !pgId) return;
    mapRows.push(`(${sqlLiteral(collectionName)}, ${sqlLiteral(String(mongoId))}, ${sqlLiteral(pgTable)}, ${sqlLiteral(pgId)}::uuid)`);
  };

  lines.push('-- Generated Idempotent Supabase Data Migration Script');
  lines.push(`-- Source: ${path.relative(ROOT, sourceDir)}`);
  lines.push('BEGIN;');

  // 1. Hotel Settings + synchronize room_types base prices
  if (hotelSettings.length > 0) {
    const hs = hotelSettings[0];
    const hsUuid = deterministicUuid('hotelSettings', hs._id || 'singleton');
    const defaultCategories = [
      'Electricity Bill', 'Water Bill', 'Grocery / Food', 'Employee Salary',
      'Internet / Wi-Fi', 'Laundry', 'Cleaning Supplies', 'Room Maintenance',
      'Repair Expenses', 'Hotel Supplies', 'Taxes and Government Charges', 'Other Expenses',
    ];
    const mergedCategories = Array.from(new Set([...(Array.isArray(hs.expenseCategories) ? hs.expenseCategories : []), ...defaultCategories]));
    lines.push(`
INSERT INTO public.hotel_settings (
  singleton_key, hotel_name, address, email, contact, logo_storage_path,
  check_in_time, check_out_time, currency_symbol, ac_room_price, non_ac_room_price,
  expense_categories, tax_enabled, tax_rate_percent, gst_number,
  invoice_prefix, invoice_header_note, invoice_footer_note, invoice_terms,
  auto_backup_enabled, backup_interval_hours, last_backup_at, last_backup_status,
  id_proof_retention_days, id_proof_auto_purge_enabled, id_proof_authorized_roles,
  aadhaar_legal_authorization, aadhaar_authorization_note, legacy_mongo_id, created_at, updated_at
) VALUES (
  true, ${sqlLiteral(hs.hotelName || 'ROYAL STAY HOTEL')}, ${sqlLiteral(hs.address || '')},
  ${sqlLiteral(hs.email || '')}, ${sqlLiteral(hs.contact || '')}, ${sqlLiteral(hs.logoPath || '')},
  ${sqlLiteral(hs.checkInTime || '12:00')}, ${sqlLiteral(hs.checkOutTime || '11:00')},
  ${sqlLiteral(hs.currencySymbol || '₹')}, ${Number(hs.acRoomPrice ?? 2400).toFixed(2)}, ${Number(hs.nonAcRoomPrice ?? 1600).toFixed(2)},
  ${sqlTextArray(mergedCategories)}, ${Boolean(hs.taxEnabled)}, ${Number(hs.taxRatePercent ?? 12).toFixed(2)},
  ${sqlLiteral(hs.gstNumber || '')}, ${sqlLiteral(hs.invoicePrefix || 'RSH-INV')},
  ${sqlLiteral(hs.invoiceHeaderNote || '')}, ${sqlLiteral(hs.invoiceFooterNote || '')}, ${sqlLiteral(hs.invoiceTerms || '')},
  ${hs.autoBackupEnabled !== false}, ${Number(hs.backupIntervalHours ?? 24)},
  ${hs.lastBackupAt ? `${sqlLiteral(hs.lastBackupAt)}::timestamptz` : 'NULL'},
  ${sqlLiteral(hs.lastBackupStatus || 'Never Run')},
  ${Number(hs.idProofRetentionDays ?? 730)}, ${Boolean(hs.idProofAutoPurgeEnabled)},
  ${sqlTextArray(hs.idProofAuthorizedRoles || ['ADMIN', 'RECEPTIONIST'])},
  ${Boolean(hs.aadhaarLegalAuthorization)}, ${sqlLiteral(hs.aadhaarAuthorizationNote || '')},
  ${sqlLiteral(hs._id ? String(hs._id) : null)},
  ${sqlLiteral(hs.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(hs.updatedAt || new Date().toISOString())}::timestamptz
)
ON CONFLICT (singleton_key) DO UPDATE SET
  hotel_name = EXCLUDED.hotel_name,
  address = EXCLUDED.address,
  email = EXCLUDED.email,
  contact = EXCLUDED.contact,
  ac_room_price = EXCLUDED.ac_room_price,
  non_ac_room_price = EXCLUDED.non_ac_room_price,
  expense_categories = EXCLUDED.expense_categories,
  tax_enabled = EXCLUDED.tax_enabled,
  tax_rate_percent = EXCLUDED.tax_rate_percent,
  gst_number = EXCLUDED.gst_number,
  invoice_prefix = EXCLUDED.invoice_prefix,
  invoice_header_note = EXCLUDED.invoice_header_note,
  invoice_footer_note = EXCLUDED.invoice_footer_note,
  invoice_terms = EXCLUDED.invoice_terms,
  auto_backup_enabled = EXCLUDED.auto_backup_enabled,
  backup_interval_hours = EXCLUDED.backup_interval_hours,
  last_backup_at = EXCLUDED.last_backup_at,
  last_backup_status = EXCLUDED.last_backup_status,
  id_proof_retention_days = EXCLUDED.id_proof_retention_days,
  id_proof_auto_purge_enabled = EXCLUDED.id_proof_auto_purge_enabled,
  id_proof_authorized_roles = EXCLUDED.id_proof_authorized_roles,
  aadhaar_legal_authorization = EXCLUDED.aadhaar_legal_authorization,
  aadhaar_authorization_note = EXCLUDED.aadhaar_authorization_note,
  legacy_mongo_id = COALESCE(EXCLUDED.legacy_mongo_id, public.hotel_settings.legacy_mongo_id);

UPDATE public.room_types SET base_price_per_night = ${Number(hs.acRoomPrice ?? 2400).toFixed(2)} WHERE ac_type = 'AC';
UPDATE public.room_types SET base_price_per_night = ${Number(hs.nonAcRoomPrice ?? 1600).toFixed(2)} WHERE ac_type = 'Non-AC';
`);
    if (hs._id) addMap('hotelSettings', hs._id, 'hotel_settings', hsUuid);
  }

  // 2. Rooms (preserving exact prices, AC/Non-AC config, and legacy_mongo_id)
  for (const r of rooms) {
    const rId = deterministicUuid('rooms', r._id || r.roomNumber);
    const acType = r.acType === 'Non-AC' ? 'Non-AC' : 'AC';
    lines.push(`
INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  ${sqlLiteral(rId)}::uuid,
  rt.id,
  ${sqlLiteral(r.roomNumber)},
  ${Number(r.floor ?? 1)},
  ${sqlLiteral(r.floorName || 'Floor 1')},
  ${sqlLiteral(r.roomType || 'Standard Room')},
  ${sqlLiteral(acType)},
  ${sqlLiteral(r.bedType || 'Double')},
  ${Number(r.pricePerNight ?? (acType === 'AC' ? 2400 : 1600)).toFixed(2)},
  ${Number(r.maxGuests ?? 2)},
  ${sqlLiteral(r.status || 'Available')},
  ${sqlLiteral(r.housekeepingStatus || 'Clean')},
  ${sqlTextArray(r.amenities || ['Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom'])},
  ${sqlLiteral(r.notes || '')},
  ${sqlLiteral(r._id ? String(r._id) : null)},
  ${sqlLiteral(r.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(r.updatedAt || new Date().toISOString())}::timestamptz
FROM public.room_types rt WHERE rt.ac_type = ${sqlLiteral(acType)}
ON CONFLICT (room_number) DO UPDATE SET
  room_type_id = EXCLUDED.room_type_id,
  ac_type = EXCLUDED.ac_type,
  price_per_night = EXCLUDED.price_per_night,
  max_guests = EXCLUDED.max_guests,
  status = EXCLUDED.status,
  housekeeping_status = EXCLUDED.housekeeping_status,
  amenities = EXCLUDED.amenities,
  notes = EXCLUDED.notes,
  legacy_mongo_id = COALESCE(EXCLUDED.legacy_mongo_id, public.rooms.legacy_mongo_id);
`);
    if (r._id) addMap('rooms', r._id, 'rooms', rId);
  }

  // 3. Customers
  for (const c of customers) {
    const cId = deterministicUuid('customers', c._id);
    lines.push(`
INSERT INTO public.customers (
  id, full_name, mobile, alternate_mobile, email, address, city, state, pin_code,
  nationality, id_proof_type, id_proof_number, id_proof_number_masked,
  adults, children, notes, total_visits, legacy_mongo_id, created_at, updated_at
) VALUES (
  ${sqlLiteral(cId)}::uuid, ${sqlLiteral(c.fullName)}, ${sqlLiteral(c.mobile)},
  ${sqlLiteral(c.alternateMobile || '')}, ${sqlLiteral(c.email || '')},
  ${sqlLiteral(c.address || '')}, ${sqlLiteral(c.city || '')}, ${sqlLiteral(c.state || '')}, ${sqlLiteral(c.pinCode || '')},
  ${sqlLiteral(c.nationality || 'Indian')}, ${sqlLiteral(c.idProofType || 'Aadhaar Card')},
  ${sqlLiteral(c.idProofNumber || '')}, ${sqlLiteral(c.idProofNumberMasked || c.idProofNumber || '')},
  ${Number(c.adults ?? 1)}, ${Number(c.children ?? 0)}, ${sqlLiteral(c.notes || '')}, ${Number(c.totalVisits ?? 0)},
  ${sqlLiteral(String(c._id))},
  ${sqlLiteral(c.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(c.updatedAt || new Date().toISOString())}::timestamptz
)
ON CONFLICT (legacy_mongo_id) DO NOTHING;
`);
    addMap('customers', c._id, 'customers', cId);
  }

  // 4. Customer Documents
  for (const d of customerDocuments) {
    const dId = deterministicUuid('customerDocuments', d._id);
    const cId = deterministicUuid('customers', d.customer);
    lines.push(`
INSERT INTO public.customer_documents (
  id, document_code, customer_id, document_type, aadhaar_mask_status,
  storage_bucket, storage_path, original_name, file_format, mime_type, size_bytes,
  sha256_checksum, upload_date, uploaded_by_name, verification_status,
  is_deleted, legacy_mongo_id, created_at, updated_at
)
SELECT
  ${sqlLiteral(dId)}::uuid, ${sqlLiteral(d.documentCode || `DOC-${d._id}`)}, c.id,
  ${sqlLiteral(d.documentType || 'Other Government ID')},
  ${sqlLiteral(d.aadhaarMaskStatus || 'Not Applicable')},
  'documents', ${sqlLiteral(d.storagePath || d.fileName || `legacy/${d._id}`)},
  ${sqlLiteral(d.originalName || '')}, ${sqlLiteral(d.fileFormat || '')},
  ${sqlLiteral(d.mimeType || '')}, ${Number(d.sizeBytes ?? 0)},
  ${sqlLiteral(d.sha256Checksum || '')}, ${sqlLiteral(d.uploadDate || d.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(d.uploadedByName || 'Legacy Staff')}, ${sqlLiteral(d.verificationStatus || 'Verified')},
  ${Boolean(d.isDeleted)}, ${sqlLiteral(String(d._id))},
  ${sqlLiteral(d.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(d.updatedAt || new Date().toISOString())}::timestamptz
FROM public.customers c WHERE c.id = ${sqlLiteral(cId)}::uuid
ON CONFLICT (document_code) DO NOTHING;
`);
    addMap('customerDocuments', d._id, 'customer_documents', dId);
  }

  // 5. Bookings
  for (const b of bookings) {
    const bId = deterministicUuid('bookings', b._id);
    const cId = deterministicUuid('customers', b.customer);
    lines.push(`
INSERT INTO public.bookings (
  id, booking_code, booking_source, booking_type, customer_id, room_id, room_type_id,
  room_number, room_type, ac_type, check_in_date, expected_check_out_date,
  actual_check_in_at, actual_check_out_at, check_in_time_str, expected_check_out_time_str,
  adults, children, nights, room_rate_per_night, room_charges, extra_charges_total,
  discount, tax_amount, total_amount, advance_amount, paid_amount, remaining_amount,
  payment_status, status, guest_name_snapshot, guest_mobile_snapshot, guest_email_snapshot,
  special_instructions, legacy_mongo_id, created_at, updated_at
)
SELECT
  ${sqlLiteral(bId)}::uuid, ${sqlLiteral(b.bookingCode)}, 'Reception', ${sqlLiteral(b.bookingType || 'Reservation')},
  c.id, r.id, r.room_type_id,
  ${sqlLiteral(b.roomNumber || '')}, ${sqlLiteral(b.roomType || 'Standard Room')}, ${sqlLiteral(b.acType || 'AC')},
  ${sqlLiteral(b.checkInDate)}::timestamptz, ${sqlLiteral(b.expectedCheckOutDate)}::timestamptz,
  ${b.actualCheckInAt ? `${sqlLiteral(b.actualCheckInAt)}::timestamptz` : 'NULL'},
  ${b.actualCheckOutAt ? `${sqlLiteral(b.actualCheckOutAt)}::timestamptz` : 'NULL'},
  ${sqlLiteral(b.checkInTime || '12:00')}, ${sqlLiteral(b.expectedCheckOutTime || '11:00')},
  ${Number(b.adults ?? 1)}, ${Number(b.children ?? 0)}, ${Math.max(1, Number(b.nights ?? 1))},
  ${Number(b.roomRatePerNight ?? 0).toFixed(2)}, ${Number(b.roomCharges ?? 0).toFixed(2)}, ${Number(b.extraChargesTotal ?? 0).toFixed(2)},
  ${Number(b.discount ?? 0).toFixed(2)}, ${Number(b.taxAmount ?? 0).toFixed(2)}, ${Number(b.totalAmount ?? 0).toFixed(2)},
  ${Number(b.advanceAmount ?? 0).toFixed(2)}, ${Number(b.paidAmount ?? 0).toFixed(2)}, ${Number(b.remainingAmount ?? 0).toFixed(2)},
  ${sqlLiteral(b.paymentStatus || 'Unpaid')}, ${sqlLiteral(b.status || 'Reserved')},
  COALESCE(c.full_name, ''), COALESCE(c.mobile, ''), COALESCE(c.email, ''),
  ${sqlLiteral(b.specialInstructions || '')}, ${sqlLiteral(String(b._id))},
  ${sqlLiteral(b.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(b.updatedAt || new Date().toISOString())}::timestamptz
FROM public.customers c
LEFT JOIN public.rooms r ON r.room_number = ${sqlLiteral(b.roomNumber || '')}
WHERE c.id = ${sqlLiteral(cId)}::uuid
ON CONFLICT (booking_code) DO NOTHING;
`);
    addMap('bookings', b._id, 'bookings', bId);
  }

  // 6. Service Charges
  for (const s of services) {
    const sId = deterministicUuid('serviceCharges', s._id);
    const bId = deterministicUuid('bookings', s.booking);
    lines.push(`
INSERT INTO public.service_charges (
  id, booking_id, room_number, category, description, quantity, unit_price, total, added_by_name, legacy_mongo_id, created_at, updated_at
)
SELECT ${sqlLiteral(sId)}::uuid, b.id, ${sqlLiteral(s.roomNumber || b?.roomNumber || '')},
  ${sqlLiteral(s.category || 'Other Charges')}, ${sqlLiteral(s.description || '')},
  ${Math.max(1, Number(s.quantity ?? 1))}, ${Number(s.unitPrice ?? 0).toFixed(2)}, ${Number(s.total ?? 0).toFixed(2)},
  ${sqlLiteral(s.addedByName || 'Staff')}, ${sqlLiteral(String(s._id))},
  ${sqlLiteral(s.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(s.updatedAt || new Date().toISOString())}::timestamptz
FROM public.bookings b WHERE b.id = ${sqlLiteral(bId)}::uuid
ON CONFLICT (legacy_mongo_id) DO NOTHING;
`);
    addMap('serviceCharges', s._id, 'service_charges', sId);
  }

  // 7. Transactions
  for (const t of transactions) {
    const tId = deterministicUuid('transactions', t._id);
    const bId = deterministicUuid('bookings', t.booking);
    const cId = deterministicUuid('customers', t.customer);
    lines.push(`
INSERT INTO public.transactions (
  id, transaction_code, booking_id, booking_code, customer_id, customer_name, room_number,
  payment_date, payment_time_str, amount, payment_type, payment_method, reference_number,
  status, notes, handled_by_name, legacy_mongo_id, created_at, updated_at
)
SELECT ${sqlLiteral(tId)}::uuid, ${sqlLiteral(t.transactionId)}, b.id, ${sqlLiteral(t.bookingCode || '')},
  c.id, ${sqlLiteral(t.customerName || '')}, ${sqlLiteral(t.roomNumber || '')},
  ${sqlLiteral(t.paymentDate || t.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(t.paymentTime || '')}, ${Number(t.amount ?? 0).toFixed(2)},
  ${sqlLiteral(t.paymentType || 'Partial')}, ${sqlLiteral(t.paymentMethod || 'Cash')},
  ${sqlLiteral(t.referenceNumber || '')}, ${sqlLiteral(t.status || 'Completed')},
  ${sqlLiteral(t.notes || '')}, ${sqlLiteral(t.handledByName || 'Staff')}, ${sqlLiteral(String(t._id))},
  ${sqlLiteral(t.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(t.updatedAt || new Date().toISOString())}::timestamptz
FROM public.bookings b JOIN public.customers c ON c.id = ${sqlLiteral(cId)}::uuid
WHERE b.id = ${sqlLiteral(bId)}::uuid
ON CONFLICT (transaction_code) DO NOTHING;
`);
    addMap('transactions', t._id, 'transactions', tId);
  }

  // 8. Invoices
  for (const inv of invoices) {
    const iId = deterministicUuid('invoices', inv._id);
    const bId = deterministicUuid('bookings', inv.booking);
    const cId = deterministicUuid('customers', inv.customer);
    lines.push(`
INSERT INTO public.invoices (
  id, invoice_number, booking_id, booking_code, customer_id, customer_snapshot, hotel_snapshot,
  room_number, room_type, check_in_at, check_out_at, nights, room_rate_per_night, room_charges,
  services, extra_charges_total, discount, tax_rate_percent, tax_amount, grand_total,
  advance_paid, total_paid, remaining_balance, payment_method_summary, transaction_references,
  issued_by_name, issued_at, legacy_mongo_id, created_at, updated_at
)
SELECT ${sqlLiteral(iId)}::uuid, ${sqlLiteral(inv.invoiceNumber)}, b.id, ${sqlLiteral(inv.bookingCode || '')}, c.id,
  ${sqlLiteral(inv.customerSnapshot || {})}, ${sqlLiteral(inv.hotelSnapshot || {})},
  ${sqlLiteral(inv.roomNumber || '')}, ${sqlLiteral(inv.roomType || 'Standard Room')},
  ${sqlLiteral(inv.checkInAt)}::timestamptz, ${sqlLiteral(inv.checkOutAt)}::timestamptz,
  ${Number(inv.nights ?? 1)}, ${Number(inv.roomRatePerNight ?? 0).toFixed(2)}, ${Number(inv.roomCharges ?? 0).toFixed(2)},
  ${sqlLiteral(inv.services || [])}, ${Number(inv.extraChargesTotal ?? 0).toFixed(2)},
  ${Number(inv.discount ?? 0).toFixed(2)}, ${Number(inv.taxRatePercent ?? 0).toFixed(2)}, ${Number(inv.taxAmount ?? 0).toFixed(2)},
  ${Number(inv.grandTotal ?? 0).toFixed(2)}, ${Number(inv.advancePaid ?? 0).toFixed(2)}, ${Number(inv.totalPaid ?? 0).toFixed(2)},
  ${Number(inv.remainingBalance ?? 0).toFixed(2)}, ${sqlLiteral(inv.paymentMethodSummary || '')},
  ${sqlTextArray(inv.transactionRefs || [])}, ${sqlLiteral(inv.issuedByName || 'Staff')},
  ${sqlLiteral(inv.issuedAt || inv.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(String(inv._id))},
  ${sqlLiteral(inv.createdAt || new Date().toISOString())}::timestamptz,
  ${sqlLiteral(inv.updatedAt || new Date().toISOString())}::timestamptz
FROM public.bookings b JOIN public.customers c ON c.id = ${sqlLiteral(cId)}::uuid
WHERE b.id = ${sqlLiteral(bId)}::uuid
ON CONFLICT (invoice_number) DO NOTHING;
`);
    addMap('invoices', inv._id, 'invoices', iId);
  }

  // 9. Cash Registers, Recurring Expenses, Expenses, Housekeeping, Backups, Audit Logs
  for (const cr of cashRegisters) {
    const crId = deterministicUuid('cashRegisters', cr._id);
    lines.push(`
INSERT INTO public.cash_registers (
  id, date_key, opening_cash_balance, cash_received, upi_received, card_received,
  bank_transfer_received, refunds, total_expenses, closing_cash_balance, status,
  opened_by_name, closed_by_name, closed_at, notes, legacy_mongo_id, created_at, updated_at
) VALUES (
  ${sqlLiteral(crId)}::uuid, ${sqlLiteral(cr.dateKey)}::date,
  ${Number(cr.openingCashBalance ?? 0).toFixed(2)}, ${Number(cr.cashReceived ?? 0).toFixed(2)},
  ${Number(cr.upiReceived ?? 0).toFixed(2)}, ${Number(cr.cardReceived ?? 0).toFixed(2)},
  ${Number(cr.bankTransferReceived ?? 0).toFixed(2)}, ${Number(cr.refunds ?? 0).toFixed(2)},
  ${Number(cr.totalExpenses ?? 0).toFixed(2)}, ${Number(cr.closingCashBalance ?? 0).toFixed(2)},
  ${sqlLiteral(cr.status || 'Open')}, ${sqlLiteral(cr.openedByName || '')}, ${sqlLiteral(cr.closedByName || '')},
  ${cr.closedAt ? `${sqlLiteral(cr.closedAt)}::timestamptz` : 'NULL'}, ${sqlLiteral(cr.notes || '')},
  ${sqlLiteral(String(cr._id))}, ${sqlLiteral(cr.createdAt || new Date().toISOString())}::timestamptz, ${sqlLiteral(cr.updatedAt || new Date().toISOString())}::timestamptz
) ON CONFLICT (date_key) DO NOTHING;
`);
    addMap('cashRegisters', cr._id, 'cash_registers', crId);
  }

  for (const re of recurringExpenses) {
    const reId = deterministicUuid('recurringExpenses', re._id);
    lines.push(`
INSERT INTO public.recurring_expenses (
  id, rule_code, title, category, amount, due_day_of_month, payment_method,
  vendor_name, notes, reminder_enabled, is_active, last_generated_month,
  created_by_name, legacy_mongo_id, created_at, updated_at
) VALUES (
  ${sqlLiteral(reId)}::uuid, ${sqlLiteral(re.ruleCode || `REC-${re._id}`)}, ${sqlLiteral(re.title)},
  ${sqlLiteral(re.category)}, ${Number(re.amount ?? 0).toFixed(2)}, ${Number(re.dueDayOfMonth ?? 1)},
  ${sqlLiteral(re.paymentMethod || 'Bank Transfer')}, ${sqlLiteral(re.vendorName || '')}, ${sqlLiteral(re.notes || '')},
  ${re.reminderEnabled !== false}, ${re.isActive !== false}, ${sqlLiteral(re.lastGeneratedMonth || '')},
  ${sqlLiteral(re.createdByName || 'Staff')}, ${sqlLiteral(String(re._id))},
  ${sqlLiteral(re.createdAt || new Date().toISOString())}::timestamptz, ${sqlLiteral(re.updatedAt || new Date().toISOString())}::timestamptz
) ON CONFLICT (rule_code) DO NOTHING;
`);
    addMap('recurringExpenses', re._id, 'recurring_expenses', reId);
  }

  for (const ex of expenses) {
    const exId = deterministicUuid('expenses', ex._id);
    const ruleId = ex.recurringRuleId ? deterministicUuid('recurringExpenses', ex.recurringRuleId) : null;
    lines.push(`
INSERT INTO public.expenses (
  id, expense_code, title, category, amount, expense_date, expense_date_iso, month_key,
  payment_method, payment_status, paid_at, paid_by_name, recorded_by_name, vendor_name,
  receipt_original_name, receipt_mime_type, receipt_size_bytes, notes, is_recurring,
  recurring_rule_id, legacy_mongo_id, created_at, updated_at
) VALUES (
  ${sqlLiteral(exId)}::uuid, ${sqlLiteral(ex.expenseCode || `EXP-${ex._id}`)}, ${sqlLiteral(ex.title)},
  ${sqlLiteral(ex.category)}, ${Number(ex.amount ?? 0).toFixed(2)},
  ${sqlLiteral(ex.expenseDate || ex.createdAt)}::timestamptz,
  ${sqlLiteral((ex.expenseDateIso || String(ex.expenseDate).slice(0, 10)))}::date,
  ${sqlLiteral(ex.monthKey)}, ${sqlLiteral(ex.paymentMethod || 'Cash')}, ${sqlLiteral(ex.paymentStatus || 'Paid')},
  ${ex.paidAt ? `${sqlLiteral(ex.paidAt)}::timestamptz` : 'NULL'}, ${sqlLiteral(ex.paidByName || '')},
  ${sqlLiteral(ex.recordedByName || 'Staff')}, ${sqlLiteral(ex.vendorName || '')},
  ${sqlLiteral(ex.receiptOriginalName || '')}, ${sqlLiteral(ex.receiptMimeType || '')}, ${Number(ex.receiptSizeBytes ?? 0)},
  ${sqlLiteral(ex.notes || '')}, ${Boolean(ex.isRecurring)},
  ${ruleId ? `${sqlLiteral(ruleId)}::uuid` : 'NULL'}, ${sqlLiteral(String(ex._id))},
  ${sqlLiteral(ex.createdAt || new Date().toISOString())}::timestamptz, ${sqlLiteral(ex.updatedAt || new Date().toISOString())}::timestamptz
) ON CONFLICT (expense_code) DO NOTHING;
`);
    addMap('expenses', ex._id, 'expenses', exId);
  }

  for (const hk of housekeeping) {
    const hkId = deterministicUuid('housekeepingLogs', hk._id);
    lines.push(`
INSERT INTO public.housekeeping_tasks (
  id, room_id, room_number, previous_status, new_status, notes, updated_by_name, legacy_mongo_id, created_at
)
SELECT ${sqlLiteral(hkId)}::uuid, r.id, ${sqlLiteral(hk.roomNumber)},
  ${sqlLiteral(hk.previousStatus || '')}, ${sqlLiteral(hk.newStatus || 'Clean')},
  ${sqlLiteral(hk.notes || '')}, ${sqlLiteral(hk.updatedByName || 'Staff')}, ${sqlLiteral(String(hk._id))},
  ${sqlLiteral(hk.createdAt || new Date().toISOString())}::timestamptz
FROM public.rooms r WHERE r.room_number = ${sqlLiteral(hk.roomNumber)}
ON CONFLICT (legacy_mongo_id) DO NOTHING;
`);
    addMap('housekeepingLogs', hk._id, 'housekeeping_tasks', hkId);
  }

  for (const bkp of backups) {
    const bkpId = deterministicUuid('backups', bkp._id);
    lines.push(`
INSERT INTO public.backup_records (
  id, backup_code, trigger_type, status, file_name, storage_path, size_bytes,
  checksum_sha256, counts, created_by_name, error_message, legacy_mongo_id, created_at
) VALUES (
  ${sqlLiteral(bkpId)}::uuid, ${sqlLiteral(bkp.backupCode)}, ${sqlLiteral(bkp.triggerType || 'manual')},
  ${sqlLiteral(bkp.status || 'Success')}, ${sqlLiteral(bkp.fileName)}, ${sqlLiteral(bkp.primaryPath || '')},
  ${Number(bkp.sizeBytes ?? 0)}, ${sqlLiteral(bkp.checksumSha256 || '')}, ${sqlLiteral(bkp.counts || {})},
  ${sqlLiteral(bkp.createdByName || 'System')}, ${sqlLiteral(bkp.errorMessage || '')},
  ${sqlLiteral(String(bkp._id))}, ${sqlLiteral(bkp.createdAt || new Date().toISOString())}::timestamptz
) ON CONFLICT (backup_code) DO NOTHING;
`);
    addMap('backups', bkp._id, 'backup_records', bkpId);
  }

  for (const al of activityLogs) {
    const alId = deterministicUuid('activityLogs', al._id);
    lines.push(`
INSERT INTO public.audit_logs (
  id, user_name, user_role, action, entity_type, entity_id, details, ip_address, legacy_mongo_id, created_at
) VALUES (
  ${sqlLiteral(alId)}::uuid, ${sqlLiteral(al.userName || 'System')}, ${sqlLiteral(al.userRole || 'SYSTEM')},
  ${sqlLiteral(al.action || 'EVENT')}, ${sqlLiteral(al.entityType || '')}, ${sqlLiteral(String(al.entityId || ''))},
  ${sqlLiteral(al.details || '')}, ${sqlLiteral(al.ipAddress || '')}, ${sqlLiteral(String(al._id))},
  ${sqlLiteral(al.createdAt || new Date().toISOString())}::timestamptz
) ON CONFLICT (legacy_mongo_id) DO NOTHING;
`);
    addMap('activityLogs', al._id, 'audit_logs', alId);
  }

  if (mapRows.length > 0) {
    lines.push(`
INSERT INTO public.id_migration_map (collection_name, mongo_id, pg_table, pg_id)
VALUES
  ${mapRows.join(',\n  ')}
ON CONFLICT (collection_name, mongo_id) DO UPDATE SET pg_id = EXCLUDED.pg_id;
`);
  }

  lines.push('COMMIT;');
  return {
    sql: lines.join('\n'),
    sourceCounts: {
      hotelSettings: hotelSettings.length,
      rooms: rooms.length,
      customers: customers.length,
      customerDocuments: customerDocuments.length,
      bookings: bookings.length,
      services: services.length,
      transactions: transactions.length,
      invoices: invoices.length,
      cashRegisters: cashRegisters.length,
      recurringExpenses: recurringExpenses.length,
      expenses: expenses.length,
      housekeeping: housekeeping.length,
      backups: backups.length,
      activityLogs: activityLogs.length,
    },
  };
}

function main() {
  const args = parseArgs(process.argv);
  const sourceDir = resolveSnapshotDir(args.source);
  const { sql, sourceCounts } = buildSqlBatch(sourceDir);

  if (args.emitSql) {
    const outPath = path.resolve(args.emitSql);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, sql, 'utf8');
    console.log(JSON.stringify({ mode: 'emit-sql', sourceDir: path.relative(ROOT, sourceDir), outPath: path.relative(ROOT, outPath), sourceCounts }, null, 2));
  } else {
    console.log(JSON.stringify({ mode: 'dry-run', sourceDir: path.relative(ROOT, sourceDir), sourceCounts, sqlBytes: sql.length }, null, 2));
  }
}

main();
