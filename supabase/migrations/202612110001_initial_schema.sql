-- ROYAL STAY HOTEL: Initial Unified PostgreSQL Schema
-- Covers all 15 legacy MongoDB/local collections plus customer commercial website entities.
-- All currency columns use NUMERIC(12,2); primary keys are UUID; double-booking prevented via GiST exclusion.

CREATE SCHEMA IF NOT EXISTS private;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 1. Staff Profiles (linked 1:1 to auth.users; never stores passwords)
CREATE TABLE IF NOT EXISTS public.staff_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL UNIQUE,
  full_name text NOT NULL,
  email text UNIQUE,
  phone text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING')),
  role_title text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT false,
  last_login_at timestamptz,
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS staff_profiles_role_active_idx ON public.staff_profiles (role, is_active);

-- 2. Private Admin Hotel Settings (staff-only access via RLS)
CREATE TABLE IF NOT EXISTS public.hotel_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key boolean NOT NULL DEFAULT true UNIQUE,
  hotel_name text NOT NULL DEFAULT 'ROYAL STAY HOTEL',
  tagline text NOT NULL DEFAULT 'Your Comfort, Our Royal Hospitality.',
  about_summary text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  pin_code text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT 'India',
  map_embed_url text NOT NULL DEFAULT '',
  latitude numeric(10,7),
  longitude numeric(10,7),
  email text NOT NULL DEFAULT '',
  contact text NOT NULL DEFAULT '',
  whatsapp_number text NOT NULL DEFAULT '',
  logo_storage_path text NOT NULL DEFAULT '',
  hero_image_path text NOT NULL DEFAULT '',
  check_in_time text NOT NULL DEFAULT '12:00',
  check_out_time text NOT NULL DEFAULT '11:00',
  currency_symbol text NOT NULL DEFAULT '₹',
  currency_code text NOT NULL DEFAULT 'INR',
  ac_room_price numeric(12,2) NOT NULL DEFAULT 2000.00 CHECK (ac_room_price >= 0),
  non_ac_room_price numeric(12,2) NOT NULL DEFAULT 1500.00 CHECK (non_ac_room_price >= 0),
  expense_categories text[] NOT NULL DEFAULT ARRAY[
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
    'Other Expenses'
  ],
  tax_enabled boolean NOT NULL DEFAULT false,
  tax_rate_percent numeric(5,2) NOT NULL DEFAULT 12.00 CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
  gst_number text NOT NULL DEFAULT '',
  invoice_prefix text NOT NULL DEFAULT 'RSH-INV',
  invoice_header_note text NOT NULL DEFAULT 'Thank you for choosing ROYAL STAY HOTEL',
  invoice_footer_note text NOT NULL DEFAULT 'We hope you had a pleasant stay. Visit again!',
  invoice_terms text NOT NULL DEFAULT 'Check-out time is 11:00 AM. Please present valid government photo ID at check-in.',
  auto_confirm_online_bookings boolean NOT NULL DEFAULT false,
  online_booking_enabled boolean NOT NULL DEFAULT true,
  booking_policy text NOT NULL DEFAULT '',
  cancellation_policy text NOT NULL DEFAULT '',
  faqs jsonb NOT NULL DEFAULT '[]'::jsonb,
  auto_backup_enabled boolean NOT NULL DEFAULT true,
  backup_interval_hours integer NOT NULL DEFAULT 24,
  last_backup_at timestamptz,
  last_backup_status text NOT NULL DEFAULT 'Never Run',
  id_proof_retention_days integer NOT NULL DEFAULT 730,
  id_proof_auto_purge_enabled boolean NOT NULL DEFAULT false,
  id_proof_authorized_roles text[] NOT NULL DEFAULT ARRAY['ADMIN', 'RECEPTIONIST'],
  aadhaar_legal_authorization boolean NOT NULL DEFAULT false,
  aadhaar_authorization_note text NOT NULL DEFAULT '',
  legacy_mongo_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2b. Public-Safe Hotel Info Projection (synced from hotel_settings; safe for anon & customers)
CREATE TABLE IF NOT EXISTS public.public_hotel_info (
  id uuid PRIMARY KEY,
  hotel_name text NOT NULL DEFAULT 'ROYAL STAY HOTEL',
  tagline text NOT NULL DEFAULT 'Your Comfort, Our Royal Hospitality.',
  about_summary text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  pin_code text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT 'India',
  map_embed_url text NOT NULL DEFAULT '',
  latitude numeric(10,7),
  longitude numeric(10,7),
  email text NOT NULL DEFAULT '',
  contact text NOT NULL DEFAULT '',
  whatsapp_number text NOT NULL DEFAULT '',
  logo_storage_path text NOT NULL DEFAULT '',
  hero_image_path text NOT NULL DEFAULT '',
  check_in_time text NOT NULL DEFAULT '12:00',
  check_out_time text NOT NULL DEFAULT '11:00',
  currency_symbol text NOT NULL DEFAULT '₹',
  currency_code text NOT NULL DEFAULT 'INR',
  ac_room_price numeric(12,2) NOT NULL DEFAULT 2000.00,
  non_ac_room_price numeric(12,2) NOT NULL DEFAULT 1500.00,
  tax_enabled boolean NOT NULL DEFAULT false,
  tax_rate_percent numeric(5,2) NOT NULL DEFAULT 12.00,
  online_booking_enabled boolean NOT NULL DEFAULT true,
  booking_policy text NOT NULL DEFAULT '',
  cancellation_policy text NOT NULL DEFAULT '',
  faqs jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION private.sync_public_hotel_info()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.public_hotel_info (
    id, hotel_name, tagline, about_summary, address, city, state, pin_code, country,
    map_embed_url, latitude, longitude, email, contact, whatsapp_number,
    logo_storage_path, hero_image_path, check_in_time, check_out_time,
    currency_symbol, currency_code, ac_room_price, non_ac_room_price,
    tax_enabled, tax_rate_percent, online_booking_enabled,
    booking_policy, cancellation_policy, faqs, updated_at
  ) VALUES (
    NEW.id, NEW.hotel_name, NEW.tagline, NEW.about_summary, NEW.address, NEW.city, NEW.state, NEW.pin_code, NEW.country,
    NEW.map_embed_url, NEW.latitude, NEW.longitude, NEW.email, NEW.contact, NEW.whatsapp_number,
    NEW.logo_storage_path, NEW.hero_image_path, NEW.check_in_time, NEW.check_out_time,
    NEW.currency_symbol, NEW.currency_code, NEW.ac_room_price, NEW.non_ac_room_price,
    NEW.tax_enabled, NEW.tax_rate_percent, NEW.online_booking_enabled,
    NEW.booking_policy, NEW.cancellation_policy, NEW.faqs, now()
  )
  ON CONFLICT (id) DO UPDATE SET
    hotel_name = EXCLUDED.hotel_name,
    tagline = EXCLUDED.tagline,
    about_summary = EXCLUDED.about_summary,
    address = EXCLUDED.address,
    city = EXCLUDED.city,
    state = EXCLUDED.state,
    pin_code = EXCLUDED.pin_code,
    country = EXCLUDED.country,
    map_embed_url = EXCLUDED.map_embed_url,
    latitude = EXCLUDED.latitude,
    longitude = EXCLUDED.longitude,
    email = EXCLUDED.email,
    contact = EXCLUDED.contact,
    whatsapp_number = EXCLUDED.whatsapp_number,
    logo_storage_path = EXCLUDED.logo_storage_path,
    hero_image_path = EXCLUDED.hero_image_path,
    check_in_time = EXCLUDED.check_in_time,
    check_out_time = EXCLUDED.check_out_time,
    currency_symbol = EXCLUDED.currency_symbol,
    currency_code = EXCLUDED.currency_code,
    ac_room_price = EXCLUDED.ac_room_price,
    non_ac_room_price = EXCLUDED.non_ac_room_price,
    tax_enabled = EXCLUDED.tax_enabled,
    tax_rate_percent = EXCLUDED.tax_rate_percent,
    online_booking_enabled = EXCLUDED.online_booking_enabled,
    booking_policy = EXCLUDED.booking_policy,
    cancellation_policy = EXCLUDED.cancellation_policy,
    faqs = EXCLUDED.faqs,
    updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_public_hotel_info ON public.hotel_settings;
CREATE TRIGGER trg_sync_public_hotel_info
  AFTER INSERT OR UPDATE ON public.hotel_settings
  FOR EACH ROW EXECUTE FUNCTION private.sync_public_hotel_info();

-- 3. Hotel Facilities & Gallery & Admin-Published Reviews (Website CMS)
CREATE TABLE IF NOT EXISTS public.hotel_facilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'General',
  description text NOT NULL DEFAULT '',
  icon_name text NOT NULL DEFAULT 'Sparkles',
  is_featured boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hotel_gallery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category text NOT NULL DEFAULT 'Lobby',
  caption text NOT NULL DEFAULT '',
  storage_bucket text NOT NULL DEFAULT 'hotel-gallery',
  storage_path text NOT NULL,
  display_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hotel_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_name text NOT NULL,
  stay_type text NOT NULL DEFAULT '',
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL,
  stay_date date,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Room Types & Rooms & Room Images & Maintenance Blocks
CREATE TABLE IF NOT EXISTS public.room_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  ac_type text NOT NULL UNIQUE CHECK (ac_type IN ('AC', 'Non-AC')),
  description text NOT NULL DEFAULT '',
  bed_type text NOT NULL DEFAULT 'Double',
  max_adults integer NOT NULL DEFAULT 2 CHECK (max_adults >= 1),
  max_children integer NOT NULL DEFAULT 1 CHECK (max_children >= 0),
  max_guests integer NOT NULL DEFAULT 2 CHECK (max_guests >= 1),
  base_price_per_night numeric(12,2) NOT NULL CHECK (base_price_per_night >= 0),
  amenities text[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type_id uuid NOT NULL REFERENCES public.room_types(id),
  room_number text NOT NULL UNIQUE,
  floor integer NOT NULL DEFAULT 1,
  floor_name text NOT NULL DEFAULT 'Floor 1',
  room_type text NOT NULL DEFAULT 'Standard Room',
  ac_type text NOT NULL DEFAULT 'AC' CHECK (ac_type IN ('AC', 'Non-AC')),
  bed_type text NOT NULL DEFAULT 'Double' CHECK (bed_type IN ('Single', 'Double', 'Queen', 'King', 'Twin')),
  price_per_night numeric(12,2) NOT NULL CHECK (price_per_night >= 0),
  max_guests integer NOT NULL DEFAULT 2 CHECK (max_guests >= 1),
  status text NOT NULL DEFAULT 'Available' CHECK (status IN ('Available', 'Occupied', 'Reserved', 'Cleaning', 'Maintenance')),
  housekeeping_status text NOT NULL DEFAULT 'Clean' CHECK (housekeeping_status IN ('Dirty', 'Cleaning', 'Clean', 'Maintenance')),
  current_booking_id uuid,
  amenities text[] NOT NULL DEFAULT ARRAY['Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom'],
  description text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rooms_room_type_id_idx ON public.rooms (room_type_id);
CREATE INDEX IF NOT EXISTS rooms_status_hk_idx ON public.rooms (status, housekeeping_status);

CREATE TABLE IF NOT EXISTS public.room_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type_id uuid REFERENCES public.room_types(id) ON DELETE CASCADE,
  room_id uuid REFERENCES public.rooms(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  storage_bucket text NOT NULL DEFAULT 'room-images',
  storage_path text NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS room_images_room_type_idx ON public.room_images (room_type_id);
CREATE INDEX IF NOT EXISTS room_images_room_id_idx ON public.room_images (room_id);

CREATE TABLE IF NOT EXISTS public.room_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  reason text NOT NULL,
  block_start timestamptz NOT NULL,
  block_end timestamptz NOT NULL,
  block_period tstzrange GENERATED ALWAYS AS (pg_catalog.tstzrange(block_start, block_end, '[)')) STORED,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (block_end > block_start)
);

CREATE INDEX IF NOT EXISTS room_blocks_room_id_idx ON public.room_blocks (room_id);
ALTER TABLE public.room_blocks
  DROP CONSTRAINT IF EXISTS room_blocks_no_overlap_excl;
ALTER TABLE public.room_blocks
  ADD CONSTRAINT room_blocks_no_overlap_excl
  EXCLUDE USING gist (room_id WITH =, block_period WITH &&)
  WHERE (is_active = true);

-- 5. Customers & Customer Documents
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  customer_code text UNIQUE,
  full_name text NOT NULL,
  mobile text NOT NULL,
  alternate_mobile text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  pin_code text NOT NULL DEFAULT '',
  nationality text NOT NULL DEFAULT 'Indian',
  id_proof_type text NOT NULL DEFAULT 'Aadhaar Card' CHECK (
    id_proof_type IN (
      'Aadhaar Card',
      'Masked Aadhaar',
      'Non-Masked Aadhaar',
      'PAN Card',
      'Passport',
      'Driving Licence',
      'Voter ID',
      'Other Government ID',
      'Other',
      'Pending Verification'
    )
  ),
  id_proof_number text NOT NULL DEFAULT '',
  id_proof_number_masked text NOT NULL DEFAULT '',
  id_proof_exception_approved boolean NOT NULL DEFAULT false,
  id_proof_exception_reason text NOT NULL DEFAULT '',
  id_proof_exception_approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  id_document_path text NOT NULL DEFAULT '',
  id_document_original_name text NOT NULL DEFAULT '',
  id_document_mime_type text NOT NULL DEFAULT '',
  consent_obtained boolean NOT NULL DEFAULT true,
  consent_purpose text NOT NULL DEFAULT 'Guest Identity Verification & Statutory Hotel Register',
  consent_recorded_at timestamptz NOT NULL DEFAULT now(),
  consent_recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  adults integer NOT NULL DEFAULT 1 CHECK (adults >= 1),
  children integer NOT NULL DEFAULT 0 CHECK (children >= 0),
  notes text NOT NULL DEFAULT '',
  total_visits integer NOT NULL DEFAULT 0,
  legacy_mongo_id text UNIQUE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customers_mobile_idx ON public.customers (mobile);
CREATE INDEX IF NOT EXISTS customers_full_name_idx ON public.customers (full_name);
CREATE INDEX IF NOT EXISTS customers_email_idx ON public.customers (email);

CREATE TABLE IF NOT EXISTS public.customer_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_code text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (
    document_type IN (
      'Aadhaar Card',
      'Masked Aadhaar',
      'Non-Masked Aadhaar',
      'PAN Card',
      'Passport',
      'Driving Licence',
      'Voter ID',
      'Other Government ID',
      'Masked Aadhaar Reference'
    )
  ),
  aadhaar_mask_status text NOT NULL DEFAULT 'Not Applicable' CHECK (aadhaar_mask_status IN ('Masked', 'Non-Masked', 'Not Applicable')),
  storage_bucket text NOT NULL DEFAULT 'documents',
  storage_path text NOT NULL,
  original_name text NOT NULL DEFAULT '',
  file_format text NOT NULL DEFAULT '',
  mime_type text NOT NULL DEFAULT '',
  size_bytes bigint NOT NULL DEFAULT 0,
  sha256_checksum text NOT NULL DEFAULT '',
  upload_date timestamptz NOT NULL DEFAULT now(),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_by_name text NOT NULL DEFAULT '',
  verification_status text NOT NULL DEFAULT 'Pending' CHECK (verification_status IN ('Pending', 'Verified', 'Rejected')),
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  consent_obtained boolean NOT NULL DEFAULT true,
  consent_purpose text NOT NULL DEFAULT 'Guest Identity Verification & Statutory Hotel Register',
  retention_until timestamptz,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  deleted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_by_name text NOT NULL DEFAULT '',
  deletion_reason text NOT NULL DEFAULT '',
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customer_documents_customer_active_idx ON public.customer_documents (customer_id, is_deleted, upload_date DESC);

-- 6. Unified Bookings + Status History
CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_code text NOT NULL UNIQUE,
  booking_source text NOT NULL DEFAULT 'Reception' CHECK (booking_source IN ('Reception', 'Walk-In', 'Online')),
  booking_type text NOT NULL DEFAULT 'Reservation' CHECK (booking_type IN ('Reservation', 'Walk-In', 'Online Request')),
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  room_type_id uuid REFERENCES public.room_types(id),
  room_id uuid REFERENCES public.rooms(id),
  room_number text NOT NULL DEFAULT '',
  room_type text NOT NULL DEFAULT 'Standard Room',
  ac_type text NOT NULL DEFAULT 'AC' CHECK (ac_type IN ('AC', 'Non-AC', '')),
  rooms_requested integer NOT NULL DEFAULT 1 CHECK (rooms_requested >= 1),
  booking_group_ref text NOT NULL DEFAULT '',
  check_in_date timestamptz NOT NULL,
  expected_check_out_date timestamptz NOT NULL,
  stay_period tstzrange GENERATED ALWAYS AS (pg_catalog.tstzrange(check_in_date, expected_check_out_date, '[)')) STORED,
  actual_check_in_at timestamptz,
  actual_check_out_at timestamptz,
  check_in_time_str text NOT NULL DEFAULT '12:00',
  expected_check_out_time_str text NOT NULL DEFAULT '11:00',
  adults integer NOT NULL DEFAULT 1 CHECK (adults >= 1),
  children integer NOT NULL DEFAULT 0 CHECK (children >= 0),
  nights integer NOT NULL DEFAULT 1 CHECK (nights >= 1),
  room_rate_per_night numeric(12,2) NOT NULL CHECK (room_rate_per_night >= 0),
  room_charges numeric(12,2) NOT NULL CHECK (room_charges >= 0),
  extra_charges_total numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (extra_charges_total >= 0),
  discount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (discount >= 0),
  tax_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
  total_amount numeric(12,2) NOT NULL CHECK (total_amount >= 0),
  advance_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (advance_amount >= 0),
  paid_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0),
  refunded_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (refunded_amount >= 0),
  remaining_amount numeric(12,2) NOT NULL DEFAULT 0.00,
  payment_status text NOT NULL DEFAULT 'Unpaid' CHECK (payment_status IN ('Unpaid', 'Partial', 'Paid', 'Refunded')),
  status text NOT NULL DEFAULT 'Reserved' CHECK (
    status IN ('Pending', 'Approved', 'Rejected', 'Reserved', 'Checked-In', 'Checked-Out', 'Cancelled', 'Cancellation Requested')
  ),
  guest_name_snapshot text NOT NULL DEFAULT '',
  guest_mobile_snapshot text NOT NULL DEFAULT '',
  guest_email_snapshot text NOT NULL DEFAULT '',
  special_instructions text NOT NULL DEFAULT '',
  cancellation_request_reason text NOT NULL DEFAULT '',
  rejection_reason text NOT NULL DEFAULT '',
  idempotency_key text UNIQUE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at timestamptz,
  checked_in_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  checked_out_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expected_check_out_date > check_in_date)
);

CREATE INDEX IF NOT EXISTS bookings_status_room_idx ON public.bookings (status, room_id);
CREATE INDEX IF NOT EXISTS bookings_customer_created_idx ON public.bookings (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bookings_auth_user_idx ON public.bookings (auth_user_id);
CREATE INDEX IF NOT EXISTS bookings_check_in_idx ON public.bookings (check_in_date DESC);

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_no_overlap_excl;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_no_overlap_excl
  EXCLUDE USING gist (room_id WITH =, stay_period WITH &&)
  WHERE (room_id IS NOT NULL AND status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested'));

ALTER TABLE public.rooms
  DROP CONSTRAINT IF EXISTS rooms_current_booking_fk;
ALTER TABLE public.rooms
  ADD CONSTRAINT rooms_current_booking_fk
  FOREIGN KEY (current_booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS rooms_current_booking_idx ON public.rooms (current_booking_id);

CREATE TABLE IF NOT EXISTS public.booking_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_by_name text NOT NULL DEFAULT 'System',
  actor_type text NOT NULL DEFAULT 'STAFF' CHECK (actor_type IN ('STAFF', 'CUSTOMER', 'SYSTEM')),
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS booking_status_history_booking_idx ON public.booking_status_history (booking_id, created_at DESC);

-- 7. Service Charges, Payments, Transactions, Refunds, Invoices
CREATE TABLE IF NOT EXISTS public.service_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  room_number text NOT NULL,
  category text NOT NULL CHECK (category IN ('Food', 'Laundry', 'Room Service', 'Extra Bed', 'Late Checkout', 'Other Charges')),
  description text NOT NULL,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  total numeric(12,2) NOT NULL CHECK (total >= 0),
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  added_by_name text NOT NULL DEFAULT '',
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS service_charges_booking_idx ON public.service_charges (booking_id);

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  provider text NOT NULL DEFAULT 'manual' CHECK (provider IN ('manual', 'razorpay')),
  provider_order_id text UNIQUE,
  provider_payment_id text UNIQUE,
  provider_signature text NOT NULL DEFAULT '',
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'pending', 'captured', 'failed', 'refunded')),
  idempotency_key text UNIQUE,
  verified_at timestamptz,
  failure_reason text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payments_booking_idx ON public.payments (booking_id);
CREATE INDEX IF NOT EXISTS payments_customer_idx ON public.payments (customer_id);

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_code text NOT NULL UNIQUE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  booking_code text NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  customer_name text NOT NULL,
  room_number text NOT NULL DEFAULT '',
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  payment_date timestamptz NOT NULL DEFAULT now(),
  payment_time_str text NOT NULL DEFAULT '',
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  payment_type text NOT NULL DEFAULT 'Partial' CHECK (payment_type IN ('Advance', 'Partial', 'Final', 'Additional', 'Refund')),
  payment_method text NOT NULL CHECK (payment_method IN ('Cash', 'UPI', 'Google Pay', 'PhonePe', 'Paytm', 'Debit Card', 'Credit Card', 'Bank Transfer', 'Razorpay')),
  reference_number text NOT NULL DEFAULT '',
  idempotency_key text UNIQUE,
  status text NOT NULL DEFAULT 'Completed' CHECK (status IN ('Completed', 'Refunded', 'Pending', 'Cancelled')),
  notes text NOT NULL DEFAULT '',
  handled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  handled_by_name text NOT NULL DEFAULT '',
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS transactions_booking_date_idx ON public.transactions (booking_id, payment_date DESC);
CREATE INDEX IF NOT EXISTS transactions_customer_idx ON public.transactions (customer_id);
CREATE INDEX IF NOT EXISTS transactions_date_status_idx ON public.transactions (payment_date DESC, status);

CREATE TABLE IF NOT EXISTS public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_code text NOT NULL UNIQUE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  original_transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  refund_transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL,
  provider_refund_id text NOT NULL DEFAULT '',
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Completed' CHECK (status IN ('Pending', 'Completed', 'Failed')),
  processed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  processed_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS refunds_booking_idx ON public.refunds (booking_id);
CREATE INDEX IF NOT EXISTS refunds_orig_txn_idx ON public.refunds (original_transaction_id);

CREATE TABLE IF NOT EXISTS public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL UNIQUE,
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  booking_code text NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  customer_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  hotel_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  room_number text NOT NULL,
  room_type text NOT NULL,
  check_in_at timestamptz NOT NULL,
  check_out_at timestamptz NOT NULL,
  nights integer NOT NULL,
  room_rate_per_night numeric(12,2) NOT NULL,
  room_charges numeric(12,2) NOT NULL,
  services jsonb NOT NULL DEFAULT '[]'::jsonb,
  extra_charges_total numeric(12,2) NOT NULL DEFAULT 0.00,
  discount numeric(12,2) NOT NULL DEFAULT 0.00,
  tax_rate_percent numeric(5,2) NOT NULL DEFAULT 0.00,
  tax_amount numeric(12,2) NOT NULL DEFAULT 0.00,
  grand_total numeric(12,2) NOT NULL,
  advance_paid numeric(12,2) NOT NULL DEFAULT 0.00,
  total_paid numeric(12,2) NOT NULL DEFAULT 0.00,
  remaining_balance numeric(12,2) NOT NULL DEFAULT 0.00,
  payment_method_summary text NOT NULL DEFAULT '',
  transaction_references text[] NOT NULL DEFAULT '{}',
  pdf_storage_path text NOT NULL DEFAULT '',
  issued_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  issued_by_name text NOT NULL DEFAULT '',
  issued_at timestamptz NOT NULL DEFAULT now(),
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS invoices_customer_idx ON public.invoices (customer_id);
CREATE INDEX IF NOT EXISTS invoices_issued_at_idx ON public.invoices (issued_at DESC);

-- 8. Cash Registers, Expenses, Recurring Expenses
CREATE TABLE IF NOT EXISTS public.cash_registers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  date_key date NOT NULL UNIQUE,
  opening_cash_balance numeric(12,2) NOT NULL DEFAULT 0.00,
  cash_received numeric(12,2) NOT NULL DEFAULT 0.00,
  upi_received numeric(12,2) NOT NULL DEFAULT 0.00,
  card_received numeric(12,2) NOT NULL DEFAULT 0.00,
  bank_transfer_received numeric(12,2) NOT NULL DEFAULT 0.00,
  refunds numeric(12,2) NOT NULL DEFAULT 0.00,
  total_expenses numeric(12,2) NOT NULL DEFAULT 0.00,
  closing_cash_balance numeric(12,2) NOT NULL DEFAULT 0.00,
  status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Closed')),
  opened_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  opened_by_name text NOT NULL DEFAULT '',
  closed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  closed_by_name text NOT NULL DEFAULT '',
  closed_at timestamptz,
  notes text NOT NULL DEFAULT '',
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cash_register_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_register_id uuid NOT NULL REFERENCES public.cash_registers(id) ON DELETE CASCADE,
  title text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  notes text NOT NULL DEFAULT '',
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  added_by_name text NOT NULL DEFAULT '',
  added_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cash_register_expenses_reg_idx ON public.cash_register_expenses (cash_register_id);

CREATE TABLE IF NOT EXISTS public.recurring_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_code text NOT NULL UNIQUE,
  title text NOT NULL,
  category text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  due_day_of_month integer NOT NULL DEFAULT 1 CHECK (due_day_of_month BETWEEN 1 AND 31),
  payment_method text NOT NULL DEFAULT 'Bank Transfer' CHECK (payment_method IN ('Cash', 'UPI', 'Bank Transfer', 'Card')),
  vendor_name text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  reminder_enabled boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  last_generated_month text NOT NULL DEFAULT '',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_name text NOT NULL DEFAULT '',
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_code text NOT NULL UNIQUE,
  title text NOT NULL,
  category text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  expense_date timestamptz NOT NULL,
  expense_date_iso date NOT NULL,
  month_key text NOT NULL,
  payment_method text NOT NULL DEFAULT 'Cash' CHECK (payment_method IN ('Cash', 'UPI', 'Bank Transfer', 'Card')),
  payment_status text NOT NULL DEFAULT 'Paid' CHECK (payment_status IN ('Paid', 'Unpaid')),
  paid_at timestamptz,
  paid_by_name text NOT NULL DEFAULT '',
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_by_name text NOT NULL DEFAULT '',
  vendor_name text NOT NULL DEFAULT '',
  receipt_storage_bucket text NOT NULL DEFAULT 'expense-receipts',
  receipt_storage_path text NOT NULL DEFAULT '',
  receipt_original_name text NOT NULL DEFAULT '',
  receipt_mime_type text NOT NULL DEFAULT '',
  receipt_size_bytes bigint NOT NULL DEFAULT 0,
  notes text NOT NULL DEFAULT '',
  is_recurring boolean NOT NULL DEFAULT false,
  recurring_rule_id uuid REFERENCES public.recurring_expenses(id) ON DELETE SET NULL,
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS expenses_month_date_idx ON public.expenses (month_key, expense_date_iso DESC);
CREATE INDEX IF NOT EXISTS expenses_cat_status_idx ON public.expenses (category, payment_status);
CREATE INDEX IF NOT EXISTS expenses_recurring_month_idx ON public.expenses (recurring_rule_id, month_key);

-- 9. Housekeeping Tasks, Notifications, Audit Logs, Backups, ID Mapping
CREATE TABLE IF NOT EXISTS public.housekeeping_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  room_number text NOT NULL,
  previous_status text NOT NULL DEFAULT '',
  new_status text NOT NULL CHECK (new_status IN ('Dirty', 'Cleaning', 'Clean', 'Maintenance')),
  notes text NOT NULL DEFAULT '',
  assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by_name text NOT NULL DEFAULT '',
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS housekeeping_tasks_room_idx ON public.housekeeping_tasks (room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience text NOT NULL CHECK (audience IN ('STAFF', 'ADMIN', 'RECEPTIONIST', 'HOUSEKEEPING', 'ACCOUNTANT', 'CUSTOMER')),
  recipient_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_audience_idx ON public.notifications (audience, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON public.notifications (recipient_user_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_name text NOT NULL DEFAULT 'System',
  user_role text NOT NULL DEFAULT 'SYSTEM',
  action text NOT NULL,
  entity_type text NOT NULL DEFAULT '',
  entity_id text NOT NULL DEFAULT '',
  details text NOT NULL DEFAULT '',
  ip_address text NOT NULL DEFAULT '',
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_action_idx ON public.audit_logs (action);

CREATE TABLE IF NOT EXISTS public.backup_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  backup_code text NOT NULL UNIQUE,
  trigger_type text NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('daily_auto', 'manual', 'pre_restore', 'cli', 'migration_archive')),
  status text NOT NULL DEFAULT 'Success' CHECK (status IN ('Success', 'Failed')),
  file_name text NOT NULL,
  storage_path text NOT NULL DEFAULT '',
  size_bytes bigint NOT NULL DEFAULT 0,
  checksum_sha256 text NOT NULL DEFAULT '',
  counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_name text NOT NULL DEFAULT 'System',
  error_message text NOT NULL DEFAULT '',
  legacy_mongo_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.id_migration_map (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_name text NOT NULL,
  mongo_id text NOT NULL,
  pg_table text NOT NULL,
  pg_id uuid NOT NULL,
  migrated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (collection_name, mongo_id)
);

-- Attach updated_at triggers
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'staff_profiles', 'hotel_settings', 'hotel_facilities', 'hotel_gallery', 'hotel_reviews',
    'room_types', 'rooms', 'room_blocks', 'customers', 'customer_documents',
    'bookings', 'service_charges', 'payments', 'transactions', 'refunds',
    'invoices', 'cash_registers', 'recurring_expenses', 'expenses'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();', t, t);
  END LOOP;
END;
$$;
