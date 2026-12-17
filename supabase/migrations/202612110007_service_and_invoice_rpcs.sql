-- ROYAL STAY HOTEL: Service Charge, Invoice Generation & Admin Transaction Cleanup RPCs

CREATE OR REPLACE FUNCTION public.add_service_charge_tx(
  p_booking_id uuid,
  p_category text,
  p_description text,
  p_quantity integer DEFAULT 1,
  p_unit_price numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_name text;
  v_bk public.bookings%ROWTYPE;
  v_svc public.service_charges%ROWTYPE;
  v_qty integer := GREATEST(1, COALESCE(p_quantity, 1));
  v_price numeric(12,2) := GREATEST(0.00, COALESCE(p_unit_price, 0.00)::numeric(12,2));
  v_total numeric(12,2);
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;
  IF v_bk.status NOT IN ('Reserved', 'Approved', 'Checked-In') THEN
    RAISE EXCEPTION 'Cannot add charges in status %', v_bk.status;
  END IF;

  v_total := (v_qty * v_price)::numeric(12,2);
  INSERT INTO public.service_charges (
    booking_id, room_number, category, description, quantity, unit_price, total, added_by, added_by_name
  ) VALUES (
    v_bk.id, v_bk.room_number, p_category, trim(p_description), v_qty, v_price, v_total, v_uid, COALESCE(v_staff_name, 'Staff')
  )
  RETURNING * INTO v_svc;

  v_bk := private.recalculate_booking_financials(v_bk.id);
  RETURN jsonb_build_object('service', to_jsonb(v_svc), 'booking', to_jsonb(v_bk));
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_service_charge_tx(p_booking_id uuid, p_service_id uuid)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  DELETE FROM public.service_charges WHERE id = p_service_id AND booking_id = p_booking_id;
  RETURN private.recalculate_booking_financials(p_booking_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_invoice_from_booking_tx(p_booking_id uuid)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_name text;
  v_bk public.bookings%ROWTYPE;
  v_cust public.customers%ROWTYPE;
  v_settings public.hotel_settings%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_inv_num text;
  v_services jsonb;
  v_methods text[];
  v_refs text[];
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  v_bk := private.recalculate_booking_financials(p_booking_id);
  SELECT * INTO v_cust FROM public.customers WHERE id = v_bk.customer_id;
  SELECT * INTO v_settings FROM public.hotel_settings LIMIT 1;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'category', s.category, 'description', s.description, 'quantity', s.quantity, 'unit_price', s.unit_price, 'total', s.total
  ) ORDER BY s.created_at), '[]'::jsonb)
  INTO v_services
  FROM public.service_charges s WHERE s.booking_id = v_bk.id;

  SELECT
    COALESCE(array_agg(DISTINCT payment_method), '{}'),
    COALESCE(array_agg(reference_number) FILTER (WHERE reference_number <> ''), '{}')
  INTO v_methods, v_refs
  FROM public.transactions
  WHERE booking_id = v_bk.id AND status = 'Completed' AND payment_type <> 'Refund';

  SELECT invoice_number INTO v_inv_num FROM public.invoices WHERE booking_id = v_bk.id;
  IF v_inv_num IS NULL THEN
    v_inv_num := private.next_daily_code(COALESCE(NULLIF(trim(v_settings.invoice_prefix), ''), 'RSH-INV'), 'invoices', 'invoice_number');
  END IF;

  INSERT INTO public.invoices (
    invoice_number, booking_id, booking_code, customer_id,
    customer_snapshot, hotel_snapshot, room_number, room_type,
    check_in_at, check_out_at, nights, room_rate_per_night, room_charges,
    services, extra_charges_total, discount, tax_rate_percent, tax_amount, grand_total,
    advance_paid, total_paid, remaining_balance, payment_method_summary, transaction_references,
    issued_by, issued_by_name, issued_at
  ) VALUES (
    v_inv_num, v_bk.id, v_bk.booking_code, v_bk.customer_id,
    jsonb_build_object(
      'fullName', v_cust.full_name, 'mobile', v_cust.mobile, 'address', v_cust.address,
      'city', v_cust.city, 'state', v_cust.state, 'pinCode', v_cust.pin_code,
      'idProofType', v_cust.id_proof_type, 'idProofNumber', v_cust.id_proof_number_masked
    ),
    jsonb_build_object(
      'hotelName', v_settings.hotel_name, 'address', v_settings.address, 'email', v_settings.email,
      'contact', v_settings.contact, 'logoStoragePath', v_settings.logo_storage_path, 'gstNumber', v_settings.gst_number,
      'invoiceHeaderNote', v_settings.invoice_header_note, 'invoiceFooterNote', v_settings.invoice_footer_note,
      'invoiceTerms', v_settings.invoice_terms
    ),
    v_bk.room_number, v_bk.room_type, COALESCE(v_bk.actual_check_in_at, v_bk.check_in_date),
    COALESCE(v_bk.actual_check_out_at, v_bk.expected_check_out_date), v_bk.nights,
    v_bk.room_rate_per_night, v_bk.room_charges, v_services, v_bk.extra_charges_total,
    v_bk.discount, CASE WHEN v_settings.tax_enabled THEN v_settings.tax_rate_percent ELSE 0.00 END,
    v_bk.tax_amount, v_bk.total_amount, v_bk.advance_amount, v_bk.paid_amount, v_bk.remaining_amount,
    COALESCE(array_to_string(v_methods, ', '), ''), COALESCE(v_refs, '{}'),
    v_uid, COALESCE(v_staff_name, 'Staff'), now()
  )
  ON CONFLICT (booking_id) DO NOTHING
  RETURNING * INTO v_inv;

  IF NOT FOUND THEN
    SELECT * INTO v_inv FROM public.invoices WHERE booking_id = v_bk.id;
  END IF;

  RETURN v_inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_transaction_admin_tx(p_transaction_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_name text;
  v_txn public.transactions%ROWTYPE;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN']) THEN
    RAISE EXCEPTION 'Unauthorized: only ADMIN can delete transactions';
  END IF;
  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_txn FROM public.transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF v_txn.status = 'Completed'
    OR v_txn.payment_type = 'Refund'
    OR v_txn.payment_id IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM public.refunds r
      WHERE r.original_transaction_id = v_txn.id
        OR r.refund_transaction_id = v_txn.id
    )
    OR EXISTS (
      SELECT 1 FROM public.invoices i WHERE i.booking_id = v_txn.booking_id
    ) THEN
    RAISE EXCEPTION 'Ledger transactions tied to completed payments, refunds, or invoices cannot be deleted; issue an audited correction instead';
  END IF;

  DELETE FROM public.transactions WHERE id = v_txn.id;
  PERFORM private.recalculate_booking_financials(v_txn.booking_id);
  PERFORM private.sync_daily_cash_register((v_txn.payment_date AT TIME ZONE 'Asia/Kolkata')::date);

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Admin'), private.current_staff_role(), 'DELETE_TRANSACTION', 'Transaction', v_txn.id::text,
    'Deleted ' || v_txn.transaction_code || ' (₹' || v_txn.amount || ')');

  RETURN jsonb_build_object('deleted', true, 'transactionCode', v_txn.transaction_code);
END;
$$;

REVOKE ALL ON FUNCTION public.add_service_charge_tx(uuid, text, text, integer, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_service_charge_tx(uuid, text, text, integer, numeric) TO authenticated;
REVOKE ALL ON FUNCTION public.remove_service_charge_tx(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_service_charge_tx(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.generate_invoice_from_booking_tx(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_invoice_from_booking_tx(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.delete_transaction_admin_tx(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_transaction_admin_tx(uuid) TO authenticated;

-- Fix public-read RLS policies so anon never triggers private.has_staff_role() initplan permission errors
DROP POLICY IF EXISTS hotel_facilities_read ON public.hotel_facilities;
CREATE POLICY hotel_facilities_read_anon ON public.hotel_facilities FOR SELECT TO anon USING (is_active = true);
CREATE POLICY hotel_facilities_read_auth ON public.hotel_facilities FOR SELECT TO authenticated USING (is_active = true OR (SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_gallery_read ON public.hotel_gallery;
CREATE POLICY hotel_gallery_read_anon ON public.hotel_gallery FOR SELECT TO anon USING (is_published = true);
CREATE POLICY hotel_gallery_read_auth ON public.hotel_gallery FOR SELECT TO authenticated USING (is_published = true OR (SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS hotel_reviews_read ON public.hotel_reviews;
CREATE POLICY hotel_reviews_read_anon ON public.hotel_reviews FOR SELECT TO anon USING (is_published = true);
CREATE POLICY hotel_reviews_read_auth ON public.hotel_reviews FOR SELECT TO authenticated USING (is_published = true OR (SELECT private.has_staff_role(ARRAY['ADMIN'])));

DROP POLICY IF EXISTS room_types_read ON public.room_types;
CREATE POLICY room_types_read_anon ON public.room_types FOR SELECT TO anon USING (is_active = true);
CREATE POLICY room_types_read_auth ON public.room_types FOR SELECT TO authenticated USING (is_active = true OR (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'])));

