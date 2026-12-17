-- Generated Idempotent Supabase Data Migration Script
-- Source: migration\mongodb-export\backup-2026-12-11T08-24-24-696Z\local-store
BEGIN;

INSERT INTO public.hotel_settings (
  singleton_key, hotel_name, address, email, contact, logo_storage_path,
  check_in_time, check_out_time, currency_symbol, ac_room_price, non_ac_room_price,
  expense_categories, tax_enabled, tax_rate_percent, gst_number,
  invoice_prefix, invoice_header_note, invoice_footer_note, invoice_terms,
  auto_backup_enabled, backup_interval_hours, last_backup_at, last_backup_status,
  id_proof_retention_days, id_proof_auto_purge_enabled, id_proof_authorized_roles,
  aadhaar_legal_authorization, aadhaar_authorization_note, legacy_mongo_id, created_at, updated_at
) VALUES (
  true, 'ROYAL STAY HOTEL', '',
  '', '', '',
  '12:00', '11:00',
  '₹', 2400.00, 1600.00,
  ARRAY['Electricity Bill', 'Water Bill', 'Employee Salary', 'Internet / Wi-Fi', 'Other Expenses', 'Grocery / Food', 'Laundry', 'Cleaning Supplies', 'Room Maintenance', 'Repair Expenses', 'Hotel Supplies', 'Taxes and Government Charges']::text[], false, 12.00,
  '', 'RSH-INV',
  'Thank you for choosing ROYAL STAY HOTEL', 'We hope you had a pleasant stay. Visit again!', 'Check-out time is 11:00 AM. Please present valid government photo ID at check-in.',
  true, 24,
  '2026-12-10T07:50:51.175Z'::timestamptz,
  'Success',
  730, false,
  ARRAY['ADMIN', 'RECEPTIONIST']::text[],
  false, '',
  'ec7bdf6b31576b24a4a7042a',
  '2026-12-10T05:59:59.524Z'::timestamptz,
  '2026-12-10T07:50:51.200Z'::timestamptz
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

UPDATE public.room_types SET base_price_per_night = 2400.00 WHERE ac_type = 'AC';
UPDATE public.room_types SET base_price_per_night = 1600.00 WHERE ac_type = 'Non-AC';


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  '41837cf3-ef28-5670-b6dd-d497a6d8166a'::uuid,
  rt.id,
  '101',
  1,
  'Floor 1',
  'Standard Room',
  'Non-AC',
  'Double',
  1600.00,
  2,
  'Available',
  'Clean',
  ARRAY['Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  'd32fe1110f52bda85d238201',
  '2026-12-10T05:59:59.707Z'::timestamptz,
  '2026-12-10T06:00:04.220Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'Non-AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  '9dbcc0f1-2316-5ecb-9caf-c74a71e6826f'::uuid,
  rt.id,
  '102',
  1,
  'Floor 1',
  'Standard Room',
  'Non-AC',
  'Double',
  1600.00,
  2,
  'Available',
  'Clean',
  ARRAY['Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  '695295acedc4948d48e6d4f4',
  '2026-12-10T05:59:59.712Z'::timestamptz,
  '2026-12-10T06:00:04.356Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'Non-AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  '512b49cb-5e04-500d-9d4c-801c964883dc'::uuid,
  rt.id,
  '103',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  'e5081849a875a2126e265a7b',
  '2026-12-10T05:59:59.720Z'::timestamptz,
  '2026-12-10T06:00:04.485Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  'ae2430b4-be44-5272-8fc7-c5539f337cbf'::uuid,
  rt.id,
  '104',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  'a0bbf06a3fe030d8750f6f19',
  '2026-12-10T05:59:59.725Z'::timestamptz,
  '2026-12-10T06:00:04.624Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  '76521bbc-8cb1-5702-b6d0-3639371e5467'::uuid,
  rt.id,
  '105',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  'c3c2af20f0deb31cc44cb6c4',
  '2026-12-10T05:59:59.730Z'::timestamptz,
  '2026-12-10T06:00:04.757Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  'ccbfaea5-3cce-5943-845d-dc1aaa16aa72'::uuid,
  rt.id,
  '106',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  '020ad2a25ceac4d980d59ee6',
  '2026-12-10T05:59:59.739Z'::timestamptz,
  '2026-12-10T06:00:04.899Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  '77aff8b9-ac91-5cb0-9fa1-48c898a553f8'::uuid,
  rt.id,
  '107',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  'c905a97fdadb04681fbcee6e',
  '2026-12-10T05:59:59.744Z'::timestamptz,
  '2026-12-10T06:00:05.032Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  '340e7edd-a154-5cd4-a11e-b611366f554a'::uuid,
  rt.id,
  '108',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  '2f770c49ad09a3fd40bb9fdb',
  '2026-12-10T05:59:59.751Z'::timestamptz,
  '2026-12-10T06:00:05.179Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  'd4f7356e-511d-5120-b59a-70f4f4568c23'::uuid,
  rt.id,
  '109',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  'e273001d691796c10cabef8d',
  '2026-12-10T05:59:59.756Z'::timestamptz,
  '2026-12-10T06:00:05.335Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  'e994b75e-9597-596c-974d-5ba769d3e5d2'::uuid,
  rt.id,
  '110',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  'a9385293a007b74eeb6859ac',
  '2026-12-10T05:59:59.762Z'::timestamptz,
  '2026-12-10T06:00:05.481Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  '6769b660-c064-50bc-9221-ca8baa367a65'::uuid,
  rt.id,
  '111',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  '42f01c9cd181c224a6a950ac',
  '2026-12-10T05:59:59.771Z'::timestamptz,
  '2026-12-10T06:00:05.620Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.rooms (
  id, room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type,
  price_per_night, max_guests, status, housekeeping_status, amenities, notes,
  legacy_mongo_id, created_at, updated_at
)
SELECT
  '1f10be8f-a25f-50eb-850f-bc9c62f65a30'::uuid,
  rt.id,
  '112',
  1,
  'Floor 1',
  'Standard Room',
  'AC',
  'Double',
  2400.00,
  2,
  'Available',
  'Clean',
  ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']::text[],
  '',
  'fc648016c72d61dad448818e',
  '2026-12-10T05:59:59.776Z'::timestamptz,
  '2026-12-10T06:00:05.763Z'::timestamptz
FROM public.room_types rt WHERE rt.ac_type = 'AC'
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


INSERT INTO public.backup_records (
  id, backup_code, trigger_type, status, file_name, storage_path, size_bytes,
  checksum_sha256, counts, created_by_name, error_message, legacy_mongo_id, created_at
) VALUES (
  'a54ca9d4-054c-582c-bc1b-ea7ae54fd66f'::uuid, 'BKP-20261210-131953', 'pre-update',
  'Success', 'BKP-20261210-131953-pre-update.rshbak.enc', 'C:\Users\patel\OneDrive\Desktop\royal_stay_hotel\server\private_backups\BKP-20261210-131953-pre-update.rshbak.enc',
  767, '204a59756ab9f4eaf2102d5d9ef4494bc4a8942416bc8ea6ca68a17943b73556', '{"hotelSettings":1,"vaultFiles":0}'::jsonb,
  'System Scheduler', '',
  '32e613519c1b935376b6f68e', '2026-12-10T07:49:53.442Z'::timestamptz
) ON CONFLICT (backup_code) DO NOTHING;


INSERT INTO public.backup_records (
  id, backup_code, trigger_type, status, file_name, storage_path, size_bytes,
  checksum_sha256, counts, created_by_name, error_message, legacy_mongo_id, created_at
) VALUES (
  '58a1fca4-2d77-5628-b149-d2f604ff0b21'::uuid, 'BKP-20261210-132051', 'pre-update-atlas',
  'Success', 'BKP-20261210-132051-pre-update-atlas.rshbak.enc', 'C:\Users\patel\OneDrive\Desktop\royal_stay_hotel\server\private_backups\BKP-20261210-132051-pre-update-atlas.rshbak.enc',
  767, 'cec7ec8674d720a36fac98509f23f103e464ba669617b10343f4e3bf32f8976e', '{"hotelSettings":1,"vaultFiles":0}'::jsonb,
  'System Scheduler', '',
  '8a42c8e6b2357846fc28143b', '2026-12-10T07:50:51.192Z'::timestamptz
) ON CONFLICT (backup_code) DO NOTHING;


INSERT INTO public.audit_logs (
  id, user_name, user_role, action, entity_type, entity_id, details, ip_address, legacy_mongo_id, created_at
) VALUES (
  '4cabb21f-5646-5193-9471-472c81b98f4d'::uuid, 'Hotel Administrator', 'ADMIN',
  'STAFF_LOGIN', 'User', '4117297cd2c8cf21b82db22d',
  'Hotel Administrator (ADMIN) logged in', '', '5fc39c8c2f8e682d1b06a267',
  '2026-12-10T06:39:31.860Z'::timestamptz
) ON CONFLICT (legacy_mongo_id) DO NOTHING;


INSERT INTO public.audit_logs (
  id, user_name, user_role, action, entity_type, entity_id, details, ip_address, legacy_mongo_id, created_at
) VALUES (
  '065c9fc2-7cf8-589e-97cd-c926a5811b22'::uuid, 'Hotel Administrator', 'ADMIN',
  'STAFF_LOGIN', 'User', '4117297cd2c8cf21b82db22d',
  'Hotel Administrator (ADMIN) logged in', '', 'ef75d18d8b9817c5ee5d2390',
  '2026-12-10T08:07:40.189Z'::timestamptz
) ON CONFLICT (legacy_mongo_id) DO NOTHING;


INSERT INTO public.audit_logs (
  id, user_name, user_role, action, entity_type, entity_id, details, ip_address, legacy_mongo_id, created_at
) VALUES (
  'df5e5bf2-b3a9-505f-bb19-9550b15d0195'::uuid, 'Hotel Administrator', 'ADMIN',
  'STAFF_LOGOUT', 'User', '4117297cd2c8cf21b82db22d',
  'Hotel Administrator (ADMIN) logged out', '', '0164d3a5639024153391aae5',
  '2026-12-10T08:17:38.703Z'::timestamptz
) ON CONFLICT (legacy_mongo_id) DO NOTHING;


INSERT INTO public.audit_logs (
  id, user_name, user_role, action, entity_type, entity_id, details, ip_address, legacy_mongo_id, created_at
) VALUES (
  'db60849b-d0b6-5341-b837-7ca074a4b0c5'::uuid, 'Hotel Administrator', 'ADMIN',
  'STAFF_LOGIN', 'User', '4117297cd2c8cf21b82db22d',
  'Hotel Administrator (ADMIN) logged in', '', '4a790c31b752cc26c93a12ed',
  '2026-12-10T08:17:46.070Z'::timestamptz
) ON CONFLICT (legacy_mongo_id) DO NOTHING;


INSERT INTO public.id_migration_map (collection_name, mongo_id, pg_table, pg_id)
VALUES
  ('hotelSettings', 'ec7bdf6b31576b24a4a7042a', 'hotel_settings', (SELECT id FROM public.hotel_settings WHERE singleton_key = true LIMIT 1)),
  ('rooms', 'd32fe1110f52bda85d238201', 'rooms', '41837cf3-ef28-5670-b6dd-d497a6d8166a'::uuid),
  ('rooms', '695295acedc4948d48e6d4f4', 'rooms', '9dbcc0f1-2316-5ecb-9caf-c74a71e6826f'::uuid),
  ('rooms', 'e5081849a875a2126e265a7b', 'rooms', '512b49cb-5e04-500d-9d4c-801c964883dc'::uuid),
  ('rooms', 'a0bbf06a3fe030d8750f6f19', 'rooms', 'ae2430b4-be44-5272-8fc7-c5539f337cbf'::uuid),
  ('rooms', 'c3c2af20f0deb31cc44cb6c4', 'rooms', '76521bbc-8cb1-5702-b6d0-3639371e5467'::uuid),
  ('rooms', '020ad2a25ceac4d980d59ee6', 'rooms', 'ccbfaea5-3cce-5943-845d-dc1aaa16aa72'::uuid),
  ('rooms', 'c905a97fdadb04681fbcee6e', 'rooms', '77aff8b9-ac91-5cb0-9fa1-48c898a553f8'::uuid),
  ('rooms', '2f770c49ad09a3fd40bb9fdb', 'rooms', '340e7edd-a154-5cd4-a11e-b611366f554a'::uuid),
  ('rooms', 'e273001d691796c10cabef8d', 'rooms', 'd4f7356e-511d-5120-b59a-70f4f4568c23'::uuid),
  ('rooms', 'a9385293a007b74eeb6859ac', 'rooms', 'e994b75e-9597-596c-974d-5ba769d3e5d2'::uuid),
  ('rooms', '42f01c9cd181c224a6a950ac', 'rooms', '6769b660-c064-50bc-9221-ca8baa367a65'::uuid),
  ('rooms', 'fc648016c72d61dad448818e', 'rooms', '1f10be8f-a25f-50eb-850f-bc9c62f65a30'::uuid),
  ('backups', '32e613519c1b935376b6f68e', 'backup_records', 'a54ca9d4-054c-582c-bc1b-ea7ae54fd66f'::uuid),
  ('backups', '8a42c8e6b2357846fc28143b', 'backup_records', '58a1fca4-2d77-5628-b149-d2f604ff0b21'::uuid),
  ('activityLogs', '5fc39c8c2f8e682d1b06a267', 'audit_logs', '4cabb21f-5646-5193-9471-472c81b98f4d'::uuid),
  ('activityLogs', 'ef75d18d8b9817c5ee5d2390', 'audit_logs', '065c9fc2-7cf8-589e-97cd-c926a5811b22'::uuid),
  ('activityLogs', '0164d3a5639024153391aae5', 'audit_logs', 'df5e5bf2-b3a9-505f-bb19-9550b15d0195'::uuid),
  ('activityLogs', '4a790c31b752cc26c93a12ed', 'audit_logs', 'db60849b-d0b6-5341-b837-7ca074a4b0c5'::uuid)
ON CONFLICT (collection_name, mongo_id) DO UPDATE SET pg_id = EXCLUDED.pg_id;

COMMIT;