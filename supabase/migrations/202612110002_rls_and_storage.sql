-- ROYAL STAY HOTEL: Role-Based Row Level Security (RLS), Privileges, Storage & Realtime

-- 1. Security-Definer Role Helpers inside non-exposed `private` schema
CREATE OR REPLACE FUNCTION private.current_staff_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT sp.role
  FROM public.staff_profiles sp
  WHERE sp.id = (SELECT auth.uid())
    AND sp.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    WHERE sp.id = (SELECT auth.uid())
      AND sp.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.has_staff_role(allowed_roles text[])
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN false;
  END IF;
  SELECT sp.role INTO v_role
  FROM public.staff_profiles sp
  WHERE sp.id = (SELECT auth.uid())
    AND sp.is_active = true
  LIMIT 1;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;
  IF v_role = ANY(allowed_roles) THEN
    RETURN true;
  END IF;
  IF v_role = 'SUPER_ADMIN' AND ('ADMIN' = ANY(allowed_roles)) THEN
    RETURN true;
  END IF;
  RETURN false;
END;
$$;

REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;
REVOKE ALL ON FUNCTION private.current_staff_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_active_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_staff_role(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_staff_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_active_staff() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_staff_role(text[]) TO authenticated, service_role;

-- 2. Enable RLS on ALL public tables (including public-read CMS tables)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'staff_profiles', 'hotel_settings', 'public_hotel_info',
    'hotel_facilities', 'hotel_gallery', 'hotel_reviews',
    'room_types', 'rooms', 'room_images', 'room_blocks',
    'customers', 'customer_documents', 'bookings', 'booking_status_history',
    'service_charges', 'payments', 'transactions', 'refunds', 'invoices',
    'cash_registers', 'cash_register_expenses', 'recurring_expenses', 'expenses',
    'housekeeping_tasks', 'notifications', 'audit_logs', 'backup_records', 'id_migration_map'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END;
$$;

-- 3. Explicit Data API Privileges (Least Privilege)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT ON
  public.public_hotel_info,
  public.hotel_facilities,
  public.hotel_gallery,
  public.hotel_reviews,
  public.room_types,
  public.room_images
TO anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.public_hotel_info FROM authenticated;
REVOKE ALL ON public.id_migration_map FROM anon;

-- 4. RLS Policies

-- staff_profiles
DROP POLICY IF EXISTS staff_profiles_select ON public.staff_profiles;
CREATE POLICY staff_profiles_select ON public.staff_profiles
  FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (SELECT private.has_staff_role(ARRAY['ADMIN']))
  );

DROP POLICY IF EXISTS staff_profiles_insert ON public.staff_profiles;
CREATE POLICY staff_profiles_insert ON public.staff_profiles
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS staff_profiles_update ON public.staff_profiles;
CREATE POLICY staff_profiles_update ON public.staff_profiles
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

-- hotel_settings (staff only; public site reads public_hotel_info)
DROP POLICY IF EXISTS hotel_settings_select ON public.hotel_settings;
CREATE POLICY hotel_settings_select ON public.hotel_settings
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS hotel_settings_write ON public.hotel_settings;
CREATE POLICY hotel_settings_write ON public.hotel_settings
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

-- public_hotel_info
DROP POLICY IF EXISTS public_hotel_info_read ON public.public_hotel_info;
CREATE POLICY public_hotel_info_read ON public.public_hotel_info
  FOR SELECT TO anon, authenticated
  USING (true);

-- hotel_facilities, hotel_gallery, hotel_reviews, room_types, room_images
DROP POLICY IF EXISTS hotel_facilities_read ON public.hotel_facilities;
CREATE POLICY hotel_facilities_read ON public.hotel_facilities
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR (SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_facilities_admin ON public.hotel_facilities;
CREATE POLICY hotel_facilities_admin ON public.hotel_facilities
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_gallery_read ON public.hotel_gallery;
CREATE POLICY hotel_gallery_read ON public.hotel_gallery
  FOR SELECT TO anon, authenticated
  USING (is_published = true OR (SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_gallery_admin ON public.hotel_gallery;
CREATE POLICY hotel_gallery_admin ON public.hotel_gallery
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_reviews_read ON public.hotel_reviews;
CREATE POLICY hotel_reviews_read ON public.hotel_reviews
  FOR SELECT TO anon, authenticated
  USING (is_published = true OR (SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_reviews_admin ON public.hotel_reviews;
CREATE POLICY hotel_reviews_admin ON public.hotel_reviews
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS room_types_read ON public.room_types;
CREATE POLICY room_types_read ON public.room_types
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'])));

DROP POLICY IF EXISTS room_types_admin ON public.room_types;
CREATE POLICY room_types_admin ON public.room_types
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS room_images_read ON public.room_images;
CREATE POLICY room_images_read ON public.room_images
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS room_images_admin ON public.room_images;
CREATE POLICY room_images_admin ON public.room_images
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

-- rooms & room_blocks (active staff only)
DROP POLICY IF EXISTS rooms_staff_select ON public.rooms;
CREATE POLICY rooms_staff_select ON public.rooms
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'])));

DROP POLICY IF EXISTS rooms_admin_write ON public.rooms;
CREATE POLICY rooms_admin_write ON public.rooms
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS rooms_staff_update ON public.rooms;
CREATE POLICY rooms_staff_update ON public.rooms
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPING'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPING'])));

DROP POLICY IF EXISTS room_blocks_select ON public.room_blocks;
CREATE POLICY room_blocks_select ON public.room_blocks
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPING'])));

DROP POLICY IF EXISTS room_blocks_write ON public.room_blocks;
CREATE POLICY room_blocks_write ON public.room_blocks
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

-- customers & customer_documents (strictly ADMIN & RECEPTIONIST)
DROP POLICY IF EXISTS customers_staff_select ON public.customers;
CREATE POLICY customers_staff_select ON public.customers
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

DROP POLICY IF EXISTS customers_staff_insert ON public.customers;
CREATE POLICY customers_staff_insert ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

DROP POLICY IF EXISTS customers_staff_update ON public.customers;
CREATE POLICY customers_staff_update ON public.customers
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

DROP POLICY IF EXISTS customer_documents_staff_select ON public.customer_documents;
CREATE POLICY customer_documents_staff_select ON public.customer_documents
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

DROP POLICY IF EXISTS customer_documents_staff_insert ON public.customer_documents;
CREATE POLICY customer_documents_staff_insert ON public.customer_documents
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

DROP POLICY IF EXISTS customer_documents_staff_update ON public.customer_documents;
CREATE POLICY customer_documents_staff_update ON public.customer_documents
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

DROP POLICY IF EXISTS customer_documents_admin_delete ON public.customer_documents;
CREATE POLICY customer_documents_admin_delete ON public.customer_documents
  FOR DELETE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

-- bookings & booking_status_history
DROP POLICY IF EXISTS bookings_select ON public.bookings;
CREATE POLICY bookings_select ON public.bookings
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))
    OR auth_user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS bookings_staff_write ON public.bookings;
CREATE POLICY bookings_staff_insert ON public.bookings
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

DROP POLICY IF EXISTS bookings_staff_update ON public.bookings;
CREATE POLICY bookings_staff_update ON public.bookings
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

DROP POLICY IF EXISTS booking_history_select ON public.booking_status_history;
CREATE POLICY booking_history_select ON public.booking_status_history
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND b.auth_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS booking_history_staff_insert ON public.booking_status_history;
CREATE POLICY booking_history_staff_insert ON public.booking_status_history
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

-- service_charges
DROP POLICY IF EXISTS service_charges_select ON public.service_charges;
CREATE POLICY service_charges_select ON public.service_charges
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND b.auth_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS service_charges_write ON public.service_charges;
CREATE POLICY service_charges_write ON public.service_charges
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

-- payments, transactions, refunds, invoices
DROP POLICY IF EXISTS payments_select ON public.payments;
CREATE POLICY payments_select ON public.payments
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND b.auth_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS payments_staff_write ON public.payments;
CREATE POLICY payments_staff_write ON public.payments
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS transactions_select ON public.transactions;
CREATE POLICY transactions_select ON public.transactions
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS transactions_insert_update ON public.transactions;
CREATE POLICY transactions_insert_update ON public.transactions
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS transactions_update ON public.transactions;
CREATE POLICY transactions_update ON public.transactions
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS transactions_delete ON public.transactions;
CREATE POLICY transactions_delete ON public.transactions
  FOR DELETE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS refunds_select ON public.refunds;
CREATE POLICY refunds_select ON public.refunds
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS refunds_write ON public.refunds;
CREATE POLICY refunds_write ON public.refunds
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS invoices_select ON public.invoices;
CREATE POLICY invoices_select ON public.invoices
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND b.auth_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS invoices_write ON public.invoices;
CREATE POLICY invoices_write ON public.invoices
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));

-- cash_registers & cash_register_expenses
DROP POLICY IF EXISTS cash_registers_rw ON public.cash_registers;
CREATE POLICY cash_registers_rw ON public.cash_registers
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS cash_reg_exp_rw ON public.cash_register_expenses;
CREATE POLICY cash_reg_exp_rw ON public.cash_register_expenses
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));

-- expenses & recurring_expenses (ADMIN & ACCOUNTANT only; DELETE ADMIN only)
DROP POLICY IF EXISTS expenses_select ON public.expenses;
CREATE POLICY expenses_select ON public.expenses
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS expenses_ins ON public.expenses;
CREATE POLICY expenses_ins ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS expenses_upd ON public.expenses;
CREATE POLICY expenses_upd ON public.expenses
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS expenses_del ON public.expenses;
CREATE POLICY expenses_del ON public.expenses
  FOR DELETE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS recurring_exp_sel ON public.recurring_expenses;
CREATE POLICY recurring_exp_sel ON public.recurring_expenses
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS recurring_exp_ins ON public.recurring_expenses;
CREATE POLICY recurring_exp_ins ON public.recurring_expenses
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS recurring_exp_upd ON public.recurring_expenses;
CREATE POLICY recurring_exp_upd ON public.recurring_expenses
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS recurring_exp_del ON public.recurring_expenses;
CREATE POLICY recurring_exp_del ON public.recurring_expenses
  FOR DELETE TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

-- housekeeping_tasks
DROP POLICY IF EXISTS hk_select ON public.housekeeping_tasks;
CREATE POLICY hk_select ON public.housekeeping_tasks
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPING'])));

DROP POLICY IF EXISTS hk_insert ON public.housekeeping_tasks;
CREATE POLICY hk_insert ON public.housekeeping_tasks
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPING'])));

-- notifications
DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated
  USING (
    recipient_user_id = (SELECT auth.uid())
    OR (audience = 'STAFF' AND (SELECT private.is_active_staff()))
    OR (audience IN ('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING') AND (SELECT private.has_staff_role(ARRAY[audience])))
  );

DROP POLICY IF EXISTS notifications_update_read ON public.notifications;
CREATE POLICY notifications_update_read ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    recipient_user_id = (SELECT auth.uid())
    OR (audience = 'STAFF' AND (SELECT private.is_active_staff()))
    OR (audience IN ('ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING') AND (SELECT private.has_staff_role(ARRAY[audience])))
  )
  WITH CHECK (
    recipient_user_id = (SELECT auth.uid())
    OR (SELECT private.is_active_staff())
  );

-- audit_logs, backup_records, id_migration_map
DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));

DROP POLICY IF EXISTS audit_logs_staff_insert ON public.audit_logs;
CREATE POLICY audit_logs_staff_insert ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_active_staff()));

DROP POLICY IF EXISTS backup_records_admin ON public.backup_records;
CREATE POLICY backup_records_admin ON public.backup_records
  FOR ALL TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])))
  WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS id_migration_map_admin ON public.id_migration_map;
CREATE POLICY id_migration_map_admin ON public.id_migration_map
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

-- 5. Storage Buckets & Object Policies
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('hotel-assets', 'hotel-assets', true, 5242880, ARRAY['image/png','image/jpeg','image/webp']),
  ('hotel-gallery', 'hotel-gallery', true, 10485760, ARRAY['image/png','image/jpeg','image/webp']),
  ('room-images', 'room-images', true, 10485760, ARRAY['image/png','image/jpeg','image/webp']),
  ('documents', 'documents', false, 10485760, ARRAY['image/png','image/jpeg','image/webp','image/heic','image/heif','application/pdf']),
  ('invoices', 'invoices', false, 10485760, ARRAY['application/pdf']),
  ('expense-receipts', 'expense-receipts', false, 10485760, ARRAY['image/png','image/jpeg','image/webp','application/pdf'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public buckets: anyone can view; ADMIN can upload/update/delete (INSERT+SELECT+UPDATE required for upserts)
DROP POLICY IF EXISTS public_assets_read ON storage.objects;
CREATE POLICY public_assets_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id IN ('hotel-assets', 'hotel-gallery', 'room-images'));

DROP POLICY IF EXISTS public_assets_admin_insert ON storage.objects;
CREATE POLICY public_assets_admin_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('hotel-assets', 'hotel-gallery', 'room-images')
    AND (SELECT private.has_staff_role(ARRAY['ADMIN']))
  );

DROP POLICY IF EXISTS public_assets_admin_update ON storage.objects;
CREATE POLICY public_assets_admin_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('hotel-assets', 'hotel-gallery', 'room-images')
    AND (SELECT private.has_staff_role(ARRAY['ADMIN']))
  )
  WITH CHECK (
    bucket_id IN ('hotel-assets', 'hotel-gallery', 'room-images')
    AND (SELECT private.has_staff_role(ARRAY['ADMIN']))
  );

DROP POLICY IF EXISTS public_assets_admin_delete ON storage.objects;
CREATE POLICY public_assets_admin_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id IN ('hotel-assets', 'hotel-gallery', 'room-images')
    AND (SELECT private.has_staff_role(ARRAY['ADMIN']))
  );

-- Private bucket: documents (ADMIN & RECEPTIONIST upload/view/replace; ADMIN delete)
DROP POLICY IF EXISTS private_docs_staff_read ON storage.objects;
CREATE POLICY private_docs_staff_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']))
  );

DROP POLICY IF EXISTS private_docs_staff_insert ON storage.objects;
CREATE POLICY private_docs_staff_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']))
  );

DROP POLICY IF EXISTS private_docs_staff_update ON storage.objects;
CREATE POLICY private_docs_staff_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'documents'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']))
  )
  WITH CHECK (
    bucket_id = 'documents'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']))
  );

DROP POLICY IF EXISTS private_docs_admin_delete ON storage.objects;
CREATE POLICY private_docs_admin_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'documents'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN']))
  );

-- Private bucket: invoices (ADMIN, RECEPTIONIST, ACCOUNTANT)
DROP POLICY IF EXISTS private_invoices_staff_read ON storage.objects;
CREATE POLICY private_invoices_staff_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'invoices'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))
  );

DROP POLICY IF EXISTS private_invoices_staff_insert ON storage.objects;
CREATE POLICY private_invoices_staff_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'invoices'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))
  );

DROP POLICY IF EXISTS private_invoices_staff_update ON storage.objects;
CREATE POLICY private_invoices_staff_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'invoices'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))
  )
  WITH CHECK (
    bucket_id = 'invoices'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))
  );

-- Private bucket: expense-receipts (ADMIN & ACCOUNTANT)
DROP POLICY IF EXISTS private_receipts_read ON storage.objects;
CREATE POLICY private_receipts_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'expense-receipts'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT']))
  );

DROP POLICY IF EXISTS private_receipts_insert ON storage.objects;
CREATE POLICY private_receipts_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'expense-receipts'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT']))
  );

DROP POLICY IF EXISTS private_receipts_update ON storage.objects;
CREATE POLICY private_receipts_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'expense-receipts'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT']))
  )
  WITH CHECK (
    bucket_id = 'expense-receipts'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT']))
  );

DROP POLICY IF EXISTS private_receipts_delete ON storage.objects;
CREATE POLICY private_receipts_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'expense-receipts'
    AND (SELECT private.has_staff_role(ARRAY['ADMIN']))
  );

-- 6. Enable Supabase Realtime on live hospitality tables
DO $$
DECLARE
  rt_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH rt_tbl IN ARRAY ARRAY['bookings', 'rooms', 'housekeeping_tasks', 'transactions', 'notifications', 'public_hotel_info']
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = rt_tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', rt_tbl);
      END IF;
    END LOOP;
  END IF;
END;
$$;
