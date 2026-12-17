-- ROYAL STAY HOTEL: Eliminate multiple_permissive_policies & unindexed_foreign_keys advisor warnings

-- 1. Split FOR ALL write policies into FOR INSERT / FOR UPDATE / FOR DELETE (no duplicate SELECT overlap)
DROP POLICY IF EXISTS hotel_settings_write ON public.hotel_settings;
CREATE POLICY hotel_settings_insert ON public.hotel_settings FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY hotel_settings_update ON public.hotel_settings FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY hotel_settings_delete ON public.hotel_settings FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_facilities_admin ON public.hotel_facilities;
CREATE POLICY hotel_facilities_ins ON public.hotel_facilities FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY hotel_facilities_upd ON public.hotel_facilities FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY hotel_facilities_del ON public.hotel_facilities FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_gallery_admin ON public.hotel_gallery;
CREATE POLICY hotel_gallery_ins ON public.hotel_gallery FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY hotel_gallery_upd ON public.hotel_gallery FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY hotel_gallery_del ON public.hotel_gallery FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_reviews_admin ON public.hotel_reviews;
CREATE POLICY hotel_reviews_ins ON public.hotel_reviews FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY hotel_reviews_upd ON public.hotel_reviews FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY hotel_reviews_del ON public.hotel_reviews FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS room_types_admin ON public.room_types;
CREATE POLICY room_types_ins ON public.room_types FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY room_types_upd ON public.room_types FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY room_types_del ON public.room_types FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS room_images_admin ON public.room_images;
CREATE POLICY room_images_ins ON public.room_images FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY room_images_upd ON public.room_images FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY room_images_del ON public.room_images FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS room_blocks_write ON public.room_blocks;
CREATE POLICY room_blocks_ins ON public.room_blocks FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY room_blocks_upd ON public.room_blocks FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN'])));
CREATE POLICY room_blocks_del ON public.room_blocks FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS service_charges_write ON public.service_charges;
CREATE POLICY service_charges_ins ON public.service_charges FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));
CREATE POLICY service_charges_upd ON public.service_charges FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));
CREATE POLICY service_charges_del ON public.service_charges FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])));

DROP POLICY IF EXISTS payments_staff_write ON public.payments;
CREATE POLICY payments_staff_ins ON public.payments FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));
CREATE POLICY payments_staff_upd ON public.payments FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));
CREATE POLICY payments_staff_del ON public.payments FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS refunds_write ON public.refunds;
CREATE POLICY refunds_ins ON public.refunds FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));
CREATE POLICY refunds_upd ON public.refunds FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT'])));
CREATE POLICY refunds_del ON public.refunds FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS invoices_write ON public.invoices;
CREATE POLICY invoices_ins ON public.invoices FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));
CREATE POLICY invoices_upd ON public.invoices FOR UPDATE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']))) WITH CHECK ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));
CREATE POLICY invoices_del ON public.invoices FOR DELETE TO authenticated USING ((SELECT private.has_staff_role(ARRAY['ADMIN'])));

-- 2. Covering Foreign Key Indexes
CREATE INDEX IF NOT EXISTS audit_logs_user_id_idx ON public.audit_logs (user_id);
CREATE INDEX IF NOT EXISTS backup_records_created_by_idx ON public.backup_records (created_by);
CREATE INDEX IF NOT EXISTS booking_status_history_changed_by_idx ON public.booking_status_history (changed_by);
CREATE INDEX IF NOT EXISTS bookings_approved_by_idx ON public.bookings (approved_by);
CREATE INDEX IF NOT EXISTS bookings_checked_in_by_idx ON public.bookings (checked_in_by);
CREATE INDEX IF NOT EXISTS bookings_checked_out_by_idx ON public.bookings (checked_out_by);
CREATE INDEX IF NOT EXISTS bookings_created_by_idx ON public.bookings (created_by);
CREATE INDEX IF NOT EXISTS bookings_rejected_by_idx ON public.bookings (rejected_by);
CREATE INDEX IF NOT EXISTS bookings_room_type_id_idx ON public.bookings (room_type_id);
CREATE INDEX IF NOT EXISTS cash_register_expenses_added_by_idx ON public.cash_register_expenses (added_by);
CREATE INDEX IF NOT EXISTS cash_registers_closed_by_idx ON public.cash_registers (closed_by);
CREATE INDEX IF NOT EXISTS cash_registers_opened_by_idx ON public.cash_registers (opened_by);
CREATE INDEX IF NOT EXISTS customer_documents_deleted_by_idx ON public.customer_documents (deleted_by);
CREATE INDEX IF NOT EXISTS customer_documents_uploaded_by_idx ON public.customer_documents (uploaded_by);
CREATE INDEX IF NOT EXISTS customer_documents_verified_by_idx ON public.customer_documents (verified_by);
CREATE INDEX IF NOT EXISTS customers_consent_recorded_by_idx ON public.customers (consent_recorded_by);
CREATE INDEX IF NOT EXISTS customers_created_by_idx ON public.customers (created_by);
CREATE INDEX IF NOT EXISTS customers_id_proof_exception_by_idx ON public.customers (id_proof_exception_approved_by);
CREATE INDEX IF NOT EXISTS expenses_recorded_by_idx ON public.expenses (recorded_by);
CREATE INDEX IF NOT EXISTS housekeeping_tasks_assigned_to_idx ON public.housekeeping_tasks (assigned_to);
CREATE INDEX IF NOT EXISTS housekeeping_tasks_updated_by_idx ON public.housekeeping_tasks (updated_by);
CREATE INDEX IF NOT EXISTS invoices_issued_by_idx ON public.invoices (issued_by);
CREATE INDEX IF NOT EXISTS notifications_booking_id_idx ON public.notifications (booking_id);
CREATE INDEX IF NOT EXISTS notifications_customer_id_idx ON public.notifications (customer_id);
CREATE INDEX IF NOT EXISTS recurring_expenses_created_by_idx ON public.recurring_expenses (created_by);
CREATE INDEX IF NOT EXISTS refunds_payment_id_idx ON public.refunds (payment_id);
CREATE INDEX IF NOT EXISTS refunds_processed_by_idx ON public.refunds (processed_by);
CREATE INDEX IF NOT EXISTS refunds_refund_txn_id_idx ON public.refunds (refund_transaction_id);
CREATE INDEX IF NOT EXISTS room_blocks_created_by_idx ON public.room_blocks (created_by);
CREATE INDEX IF NOT EXISTS service_charges_added_by_idx ON public.service_charges (added_by);
CREATE INDEX IF NOT EXISTS transactions_handled_by_idx ON public.transactions (handled_by);
CREATE INDEX IF NOT EXISTS transactions_payment_id_idx ON public.transactions (payment_id);

-- 3. Preserve legacy backup triggerType labels cleanly
ALTER TABLE public.backup_records DROP CONSTRAINT IF EXISTS backup_records_trigger_type_check;
ALTER TABLE public.backup_records ADD CONSTRAINT backup_records_trigger_type_check
  CHECK (trigger_type IN ('daily_auto', 'manual', 'pre_restore', 'cli', 'migration_archive', 'pre-update', 'pre-update-atlas'));
