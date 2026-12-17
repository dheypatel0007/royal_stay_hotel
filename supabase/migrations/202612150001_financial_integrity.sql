-- Preserve financial and audit records when a booking is removed.
ALTER TABLE public.booking_status_history
  DROP CONSTRAINT IF EXISTS booking_status_history_booking_id_fkey,
  ADD CONSTRAINT booking_status_history_booking_id_fkey
    FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;

ALTER TABLE public.service_charges
  DROP CONSTRAINT IF EXISTS service_charges_booking_id_fkey,
  ADD CONSTRAINT service_charges_booking_id_fkey
    FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_booking_id_fkey,
  ADD CONSTRAINT payments_booking_id_fkey
    FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_booking_id_fkey,
  ADD CONSTRAINT transactions_booking_id_fkey
    FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;

ALTER TABLE public.refunds
  DROP CONSTRAINT IF EXISTS refunds_booking_id_fkey,
  ADD CONSTRAINT refunds_booking_id_fkey
    FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;

ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_booking_id_fkey,
  ADD CONSTRAINT invoices_booking_id_fkey
    FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE RESTRICT;

-- Ledger writes remain available through the existing security-definer RPCs.
REVOKE INSERT, UPDATE, DELETE ON
  public.service_charges,
  public.payments,
  public.transactions,
  public.refunds,
  public.invoices
FROM authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS payments_one_active_razorpay_order_per_booking_idx
  ON public.payments (booking_id)
  WHERE provider = 'razorpay' AND status IN ('created', 'pending');

DROP POLICY IF EXISTS service_charges_del ON public.service_charges;
DROP POLICY IF EXISTS payments_staff_del ON public.payments;
DROP POLICY IF EXISTS transactions_delete ON public.transactions;
DROP POLICY IF EXISTS refunds_del ON public.refunds;
DROP POLICY IF EXISTS invoices_del ON public.invoices;

ALTER TABLE public.service_charges
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS service_charges_booking_idempotency_uidx
  ON public.service_charges (booking_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.invoice_credit_notes (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  credit_note_number text NOT NULL UNIQUE,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  refund_id uuid NOT NULL UNIQUE REFERENCES public.refunds(id) ON DELETE RESTRICT,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  issued_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  issued_by_name text NOT NULL DEFAULT '',
  issued_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.invoice_credit_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_credit_notes FROM anon, authenticated;
GRANT SELECT ON public.invoice_credit_notes TO authenticated;
CREATE POLICY invoice_credit_notes_staff_select ON public.invoice_credit_notes
  FOR SELECT TO authenticated
  USING ((SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'])));

CREATE OR REPLACE FUNCTION private.sync_invoice_credit_notes(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_refund public.refunds%ROWTYPE;
  v_credited numeric(12,2);
  v_credit_note_id uuid;
  v_issuer_role text;
BEGIN
  SELECT * INTO v_invoice
  FROM public.invoices
  WHERE booking_id = p_booking_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  FOR v_refund IN
    SELECT r.*
    FROM public.refunds r
    WHERE r.booking_id = p_booking_id
      AND r.status = 'Completed'
      AND NOT EXISTS (
        SELECT 1 FROM public.invoice_credit_notes cn WHERE cn.refund_id = r.id
      )
    ORDER BY r.created_at, r.id
    FOR UPDATE
  LOOP
    SELECT COALESCE(sum(cn.amount), 0)::numeric(12,2)
    INTO v_credited
    FROM public.invoice_credit_notes cn
    WHERE cn.invoice_id = v_invoice.id;

    IF v_credited + v_refund.amount > v_invoice.grand_total THEN
      RAISE EXCEPTION 'Refund total would exceed the issued invoice amount; resolve the invoice balance before refunding';
    END IF;

    INSERT INTO public.invoice_credit_notes (
      credit_note_number, invoice_id, booking_id, refund_id, amount,
      reason, issued_by, issued_by_name
    ) VALUES (
      'CN-' || upper(substr(replace(extensions.gen_random_uuid()::text, '-', ''), 1, 32)),
      v_invoice.id,
      p_booking_id,
      v_refund.id,
      v_refund.amount,
      COALESCE(NULLIF(trim(v_refund.reason), ''), 'Credit for refund ' || v_refund.refund_code),
      v_refund.processed_by,
      v_refund.processed_by_name
    )
    RETURNING id INTO v_credit_note_id;

    SELECT role INTO v_issuer_role
    FROM public.staff_profiles
    WHERE id = v_refund.processed_by;

    INSERT INTO public.audit_logs (
      user_id, user_name, user_role, action, entity_type, entity_id, details
    ) VALUES (
      v_refund.processed_by,
      COALESCE(NULLIF(v_refund.processed_by_name, ''), 'System'),
      COALESCE(v_issuer_role, 'SYSTEM'),
      'ISSUE_INVOICE_CREDIT_NOTE',
      'Invoice Credit Note',
      v_credit_note_id::text,
      'Issued credit note for refund ' || v_refund.refund_code || ' against invoice ' || v_invoice.invoice_number
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_invoice_credit_notes(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.sync_invoice_credit_notes_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.sync_invoice_credit_notes(NEW.booking_id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_invoice_credit_notes_trigger() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_invoice_credit_notes_after_invoice
  AFTER INSERT ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION private.sync_invoice_credit_notes_trigger();

DROP FUNCTION public.add_service_charge_tx(uuid, text, text, integer, numeric);

CREATE OR REPLACE FUNCTION public.add_service_charge_tx(
  p_booking_id uuid,
  p_category text,
  p_description text,
  p_quantity integer DEFAULT 1,
  p_unit_price numeric DEFAULT 0,
  p_idempotency_key text DEFAULT NULL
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
  v_qty integer := COALESCE(p_quantity, 1);
  v_price numeric(12,2) := COALESCE(p_unit_price, 0)::numeric(12,2);
  v_key text := NULLIF(trim(p_idempotency_key), '');
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF v_key IS NULL OR length(v_key) > 128 THEN
    RAISE EXCEPTION 'A valid idempotency key is required';
  END IF;

  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;

  SELECT * INTO v_svc FROM public.service_charges
  WHERE booking_id = p_booking_id AND idempotency_key = v_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'service', to_jsonb(v_svc),
      'booking', to_jsonb(v_bk),
      'duplicate', true
    );
  END IF;

  IF EXISTS (SELECT 1 FROM public.invoices i WHERE i.booking_id = v_bk.id) THEN
    RAISE EXCEPTION 'Issued invoice is immutable; additional charges are not permitted';
  END IF;
  IF v_bk.status NOT IN ('Reserved', 'Approved', 'Checked-In') THEN
    RAISE EXCEPTION 'Cannot add charges in status %', v_bk.status;
  END IF;
  IF v_qty NOT BETWEEN 1 AND 100 OR v_price < 0 OR v_price::text = 'NaN' THEN
    RAISE EXCEPTION 'Charge quantity or price is invalid';
  END IF;
  IF NULLIF(trim(p_description), '') IS NULL THEN
    RAISE EXCEPTION 'Charge description is required';
  END IF;

  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  INSERT INTO public.service_charges (
    booking_id, room_number, category, description, quantity, unit_price,
    total, added_by, added_by_name, idempotency_key
  ) VALUES (
    v_bk.id, v_bk.room_number, p_category, trim(p_description), v_qty,
    v_price, (v_qty * v_price)::numeric(12,2), v_uid,
    COALESCE(v_staff_name, 'Staff'), v_key
  )
  RETURNING * INTO v_svc;

  v_bk := private.recalculate_booking_financials(v_bk.id);
  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (
    v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(),
    'ADD_SERVICE_CHARGE', 'Service Charge', v_svc.id::text,
    'Added ' || v_svc.category || ' service charge (' || v_svc.description ||
      ', ₹' || v_svc.total || ') to ' || v_bk.booking_code
  );

  RETURN jsonb_build_object('service', to_jsonb(v_svc), 'booking', to_jsonb(v_bk), 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.add_service_charge_tx(uuid, text, text, integer, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_service_charge_tx(uuid, text, text, integer, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_refund_tx(
  p_original_transaction_id uuid,
  p_amount numeric DEFAULT NULL,
  p_reason text DEFAULT '',
  p_reference_number text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_name text;
  v_orig public.transactions%ROWTYPE;
  v_refund_amt numeric(12,2);
  v_refunded_so_far numeric(12,2);
  v_txn_code text;
  v_ref_code text;
  v_txn public.transactions%ROWTYPE;
  v_ref public.refunds%ROWTYPE;
  v_bk public.bookings%ROWTYPE;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'ACCOUNTANT']) THEN
    RAISE EXCEPTION 'Unauthorized: only ADMIN or ACCOUNTANT can issue refunds';
  END IF;
  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_orig FROM public.transactions WHERE id = p_original_transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Original transaction not found'; END IF;
  IF v_orig.status = 'Refunded' OR v_orig.payment_type = 'Refund' THEN
    RAISE EXCEPTION 'Transaction already refunded';
  END IF;
  IF v_orig.status <> 'Completed' THEN
    RAISE EXCEPTION 'Only completed payments can be refunded';
  END IF;

  v_refund_amt := COALESCE(NULLIF(p_amount, 0), v_orig.amount)::numeric(12,2);
  IF v_refund_amt <= 0 THEN
    RAISE EXCEPTION 'Invalid refund amount';
  END IF;

  SELECT COALESCE(SUM(amount), 0.00)::numeric(12,2)
  INTO v_refunded_so_far
  FROM public.refunds
  WHERE original_transaction_id = v_orig.id
    AND status = 'Completed';

  IF v_refunded_so_far + v_refund_amt > v_orig.amount THEN
    RAISE EXCEPTION 'Cumulative refunds cannot exceed the original transaction amount';
  END IF;

  v_txn_code := private.next_daily_code('TXN', 'transactions', 'transaction_code');
  INSERT INTO public.transactions (
    transaction_code, booking_id, booking_code, customer_id, customer_name,
    room_number, payment_date, payment_time_str, amount, payment_type,
    payment_method, reference_number, status, notes, handled_by, handled_by_name
  ) VALUES (
    v_txn_code, v_orig.booking_id, v_orig.booking_code, v_orig.customer_id, v_orig.customer_name,
    v_orig.room_number, now(), to_char(now() AT TIME ZONE 'Asia/Kolkata', 'HH24:MI'),
    v_refund_amt, 'Refund', v_orig.payment_method, COALESCE(NULLIF(p_reference_number, ''), v_orig.reference_number),
    'Refunded', COALESCE(NULLIF(p_reason, ''), 'Refund against ' || v_orig.transaction_code), v_uid, COALESCE(v_staff_name, 'Staff')
  )
  RETURNING * INTO v_txn;

  v_ref_code := private.next_daily_code('REF', 'refunds', 'refund_code');
  INSERT INTO public.refunds (
    refund_code, booking_id, original_transaction_id, refund_transaction_id,
    payment_id, amount, payment_method, reason, status, processed_by, processed_by_name
  ) VALUES (
    v_ref_code, v_orig.booking_id, v_orig.id, v_txn.id,
    v_orig.payment_id, v_refund_amt, v_orig.payment_method, COALESCE(p_reason, ''), 'Completed',
    v_uid, COALESCE(v_staff_name, 'Staff')
  )
  RETURNING * INTO v_ref;

  v_bk := private.recalculate_booking_financials(v_orig.booking_id);
  PERFORM private.sync_invoice_credit_notes(v_orig.booking_id);
  PERFORM private.sync_daily_cash_register((now() AT TIME ZONE 'Asia/Kolkata')::date);

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'REFUND_TRANSACTION', 'Refund', v_ref.id::text,
    'Refunded ₹' || v_refund_amt || ' against ' || v_orig.transaction_code);

  RETURN jsonb_build_object('refund', to_jsonb(v_ref), 'transaction', to_jsonb(v_txn), 'booking', to_jsonb(v_bk));
END;
$$;

REVOKE ALL ON FUNCTION public.record_refund_tx(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_refund_tx(uuid, numeric, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.finalize_gateway_payment_tx(
  p_payment_id uuid,
  p_provider_payment_id text,
  p_signature text,
  p_order_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay public.payments%ROWTYPE;
  v_bk public.bookings%ROWTYPE;
  v_cust public.customers%ROWTYPE;
  v_txn_code text;
  v_txn public.transactions%ROWTYPE;
  v_provider_payment_id text := btrim(p_provider_payment_id);
  v_signature text := btrim(p_signature);
  v_order_id text := btrim(p_order_id);
BEGIN
  IF v_provider_payment_id IS NULL OR v_provider_payment_id = ''
    OR v_signature IS NULL OR v_signature = ''
    OR v_order_id IS NULL OR v_order_id = '' THEN
    RAISE EXCEPTION 'Payment callback fields must be non-empty';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found';
  END IF;
  IF v_pay.provider <> 'razorpay' THEN
    RAISE EXCEPTION 'Payment provider is not Razorpay';
  END IF;
  IF v_pay.provider_order_id IS DISTINCT FROM v_order_id THEN
    RAISE EXCEPTION 'Payment order does not match the stored order';
  END IF;
  IF v_pay.status = 'captured' THEN
    IF v_pay.provider_payment_id IS DISTINCT FROM v_provider_payment_id
      OR v_pay.provider_signature IS DISTINCT FROM v_signature THEN
      RAISE EXCEPTION 'Captured payment callback does not match the stored payment';
    END IF;
    RETURN jsonb_build_object('verified', true, 'duplicate', true);
  END IF;
  IF v_pay.status NOT IN ('created', 'pending') THEN
    RAISE EXCEPTION 'Payment cannot be finalized from status %', v_pay.status;
  END IF;

  UPDATE public.payments
  SET provider_payment_id = v_provider_payment_id,
      provider_signature = v_signature,
      status = 'captured',
      verified_at = now()
  WHERE id = v_pay.id;

  SELECT * INTO v_bk FROM public.bookings WHERE id = v_pay.booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found for payment';
  END IF;
  IF v_pay.amount <= 0 OR v_pay.currency <> 'INR' THEN
    RAISE EXCEPTION 'Payment amount or currency is invalid';
  END IF;
  IF v_bk.status NOT IN ('Approved', 'Reserved', 'Checked-In', 'Checked-Out') THEN
    RAISE EXCEPTION 'Booking is not eligible for online payment';
  END IF;
  IF v_pay.amount > GREATEST(COALESCE(v_bk.remaining_amount, 0), 0) THEN
    RAISE EXCEPTION 'Payment exceeds the outstanding booking balance';
  END IF;
  SELECT * INTO v_cust FROM public.customers WHERE id = v_bk.customer_id;

  v_txn_code := private.next_daily_code('TXN', 'transactions', 'transaction_code');
  INSERT INTO public.transactions (
    transaction_code, booking_id, booking_code, customer_id, customer_name, room_number,
    payment_id, payment_date, payment_time_str, amount, payment_type, payment_method,
    reference_number, idempotency_key, status, notes, handled_by_name
  ) VALUES (
    v_txn_code, v_bk.id, v_bk.booking_code, v_bk.customer_id,
    COALESCE(v_cust.full_name, v_bk.guest_name_snapshot), v_bk.room_number,
    v_pay.id, now(), to_char(now() AT TIME ZONE 'Asia/Kolkata', 'HH24:MI'),
    v_pay.amount,
    CASE WHEN COALESCE(v_bk.paid_amount, 0) = 0 THEN 'Advance' ELSE 'Final' END,
    'Razorpay', v_provider_payment_id, 'rzp-pay-' || v_provider_payment_id,
    'Completed', 'Verified Razorpay payment (' || v_order_id || ')', 'Razorpay Checkout'
  )
  RETURNING * INTO v_txn;

  v_bk := private.recalculate_booking_financials(v_bk.id);
  PERFORM private.sync_daily_cash_register((now() AT TIME ZONE 'Asia/Kolkata')::date);

  INSERT INTO public.notifications (audience, customer_id, booking_id, event_type, title, message)
  VALUES ('RECEPTIONIST', v_bk.customer_id, v_bk.id, 'PAYMENT_CAPTURED',
    'Online Payment Received: ' || v_bk.booking_code,
    '₹' || v_pay.amount || ' captured via Razorpay (' || v_txn.transaction_code || ').');

  RETURN jsonb_build_object(
    'verified', true,
    'transactionCode', v_txn.transaction_code,
    'bookingCode', v_bk.booking_code,
    'paymentStatus', v_bk.payment_status,
    'remainingAmount', v_bk.remaining_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_gateway_payment_tx(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_gateway_payment_tx(uuid, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.remove_service_charge_tx(p_booking_id uuid, p_service_id uuid)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_name text;
  v_bk public.bookings%ROWTYPE;
  v_service public.service_charges%ROWTYPE;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.invoices i WHERE i.booking_id = v_bk.id) THEN
    RAISE EXCEPTION 'Issued invoice is immutable; record a refund to issue an auditable credit note';
  END IF;

  DELETE FROM public.service_charges
  WHERE id = p_service_id AND booking_id = p_booking_id
  RETURNING * INTO v_service;
  IF NOT FOUND THEN RAISE EXCEPTION 'Service charge not found'; END IF;

  v_bk := private.recalculate_booking_financials(p_booking_id);

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(),
    'REMOVE_SERVICE_CHARGE', 'Service Charge', v_service.id::text,
    'Removed ' || v_service.category || ' service charge (' || v_service.description ||
      ', ₹' || v_service.total || ') from ' || v_bk.booking_code);

  RETURN v_bk;
END;
$$;

REVOKE ALL ON FUNCTION public.remove_service_charge_tx(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_service_charge_tx(uuid, uuid) TO authenticated;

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
  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;
  IF v_bk.status <> 'Checked-Out' THEN
    RAISE EXCEPTION 'An invoice can be issued only after check-out is complete';
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE booking_id = v_bk.id FOR UPDATE;
  IF FOUND THEN
    RETURN v_inv;
  END IF;

  v_bk := private.recalculate_booking_financials(v_bk.id);
  SELECT * INTO v_settings FROM public.hotel_settings LIMIT 1;
  SELECT private.next_daily_code(
    COALESCE(NULLIF(trim(v_settings.invoice_prefix), ''), 'RSH-INV'),
    'invoices',
    'invoice_number'
  ) INTO v_inv_num;

  SELECT * INTO v_cust FROM public.customers WHERE id = v_bk.customer_id;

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

REVOKE ALL ON FUNCTION public.generate_invoice_from_booking_tx(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_invoice_from_booking_tx(uuid) TO authenticated;
