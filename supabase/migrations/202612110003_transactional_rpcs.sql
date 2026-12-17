-- ROYAL STAY HOTEL: Transactional RPCs, Atomic Room Allocation & Financial Calculations
-- Every currency calculation uses exact NUMERIC(12,2); double-bookings prevented via FOR UPDATE + GiST exclusion.

-- 1. Sequence-safe IST Code Generator (advisory transaction lock prevents duplicate daily codes)
CREATE OR REPLACE FUNCTION private.next_daily_code(p_prefix text, p_table text, p_col text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_date_key text := to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD');
  v_base text := p_prefix || '-' || v_date_key || '-';
  v_max integer := 0;
  v_found text;
  v_suffix integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('rsh_code:' || p_table || ':' || v_base));
  FOR v_found IN EXECUTE format(
    'SELECT %I FROM public.%I WHERE %I LIKE $1',
    p_col, p_table, p_col
  ) USING v_base || '%'
  LOOP
    BEGIN
      v_suffix := COALESCE(NULLIF(substring(v_found FROM length(v_base) + 1), '')::integer, 0);
      IF v_suffix > v_max THEN
        v_max := v_suffix;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
  RETURN v_base || lpad((v_max + 1)::text, 4, '0');
END;
$$;

-- 2. Exact NUMERIC(12,2) Booking Financial Recalculation
CREATE OR REPLACE FUNCTION private.recalculate_booking_financials(p_booking_id uuid)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_bk public.bookings%ROWTYPE;
  v_extra numeric(12,2) := 0.00;
  v_tax_enabled boolean := false;
  v_tax_rate numeric(5,2) := 0.00;
  v_taxable numeric(12,2);
  v_tax numeric(12,2) := 0.00;
  v_total numeric(12,2);
  v_paid numeric(12,2) := 0.00;
  v_refunded numeric(12,2) := 0.00;
  v_advance numeric(12,2) := 0.00;
  v_net_paid numeric(12,2);
  v_remaining numeric(12,2);
  v_pay_status text := 'Unpaid';
BEGIN
  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  SELECT COALESCE(SUM(total), 0.00)::numeric(12,2)
  INTO v_extra
  FROM public.service_charges
  WHERE booking_id = p_booking_id;

  SELECT tax_enabled, tax_rate_percent
  INTO v_tax_enabled, v_tax_rate
  FROM public.hotel_settings
  LIMIT 1;

  v_taxable := GREATEST(0.00, COALESCE(v_bk.room_charges, 0.00) + v_extra - COALESCE(v_bk.discount, 0.00));
  IF COALESCE(v_tax_enabled, false) AND COALESCE(v_tax_rate, 0.00) > 0 THEN
    v_tax := round((v_taxable * v_tax_rate) / 100.00, 0)::numeric(12,2);
  END IF;
  v_total := (v_taxable + v_tax)::numeric(12,2);

  SELECT
    COALESCE(SUM(CASE WHEN status = 'Completed' AND payment_type <> 'Refund' THEN amount ELSE 0 END), 0.00)::numeric(12,2),
    COALESCE(SUM(CASE WHEN status = 'Refunded' OR payment_type = 'Refund' THEN amount ELSE 0 END), 0.00)::numeric(12,2),
    COALESCE(SUM(CASE WHEN status = 'Completed' AND payment_type = 'Advance' THEN amount ELSE 0 END), 0.00)::numeric(12,2)
  INTO v_paid, v_refunded, v_advance
  FROM public.transactions
  WHERE booking_id = p_booking_id;

  v_net_paid := GREATEST(0.00, v_paid - v_refunded);
  v_remaining := GREATEST(0.00, v_total - v_net_paid);

  IF v_refunded > 0 AND v_net_paid = 0 AND v_paid > 0 THEN
    v_pay_status := 'Refunded';
  ELSIF v_net_paid >= v_total AND v_total > 0 THEN
    v_pay_status := 'Paid';
  ELSIF v_net_paid > 0 THEN
    v_pay_status := 'Partial';
  END IF;

  UPDATE public.bookings
  SET extra_charges_total = v_extra,
      tax_amount = v_tax,
      total_amount = v_total,
      advance_amount = v_advance,
      paid_amount = v_net_paid,
      refunded_amount = v_refunded,
      remaining_amount = v_remaining,
      payment_status = v_pay_status
  WHERE id = p_booking_id
  RETURNING * INTO v_bk;

  RETURN v_bk;
END;
$$;

-- 3. Daily Cash Register Synchronization
CREATE OR REPLACE FUNCTION private.sync_daily_cash_register(p_date date)
RETURNS public.cash_registers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reg public.cash_registers%ROWTYPE;
  v_cash numeric(12,2) := 0.00;
  v_upi numeric(12,2) := 0.00;
  v_card numeric(12,2) := 0.00;
  v_bank numeric(12,2) := 0.00;
  v_ref numeric(12,2) := 0.00;
  v_prev_closing numeric(12,2) := 0.00;
  v_exp numeric(12,2) := 0.00;
BEGIN
  SELECT
    COALESCE(SUM(CASE WHEN status = 'Completed' AND payment_method = 'Cash' THEN amount ELSE 0 END), 0.00)::numeric(12,2),
    COALESCE(SUM(CASE WHEN status = 'Completed' AND payment_method IN ('UPI','Google Pay','PhonePe','Paytm') THEN amount ELSE 0 END), 0.00)::numeric(12,2),
    COALESCE(SUM(CASE WHEN status = 'Completed' AND payment_method IN ('Debit Card','Credit Card','Razorpay') THEN amount ELSE 0 END), 0.00)::numeric(12,2),
    COALESCE(SUM(CASE WHEN status = 'Completed' AND payment_method = 'Bank Transfer' THEN amount ELSE 0 END), 0.00)::numeric(12,2),
    COALESCE(SUM(CASE WHEN status = 'Refunded' OR payment_type = 'Refund' THEN amount ELSE 0 END), 0.00)::numeric(12,2)
  INTO v_cash, v_upi, v_card, v_bank, v_ref
  FROM public.transactions
  WHERE (payment_date AT TIME ZONE 'Asia/Kolkata')::date = p_date;

  SELECT * INTO v_reg FROM public.cash_registers WHERE date_key = p_date FOR UPDATE;
  IF NOT FOUND THEN
    SELECT COALESCE(closing_cash_balance, 0.00)
    INTO v_prev_closing
    FROM public.cash_registers
    WHERE date_key < p_date
    ORDER BY date_key DESC
    LIMIT 1;

    INSERT INTO public.cash_registers (
      date_key, opening_cash_balance, cash_received, upi_received, card_received,
      bank_transfer_received, refunds, total_expenses, closing_cash_balance,
      status, opened_by_name
    ) VALUES (
      p_date, COALESCE(v_prev_closing, 0.00), v_cash, v_upi, v_card,
      v_bank, v_ref, 0.00, GREATEST(0.00, COALESCE(v_prev_closing, 0.00) + v_cash - v_ref),
      'Open', 'System'
    )
    RETURNING * INTO v_reg;
  ELSE
    SELECT COALESCE(SUM(amount), 0.00)::numeric(12,2)
    INTO v_exp
    FROM public.cash_register_expenses
    WHERE cash_register_id = v_reg.id;

    UPDATE public.cash_registers
    SET cash_received = v_cash,
        upi_received = v_upi,
        card_received = v_card,
        bank_transfer_received = v_bank,
        refunds = v_ref,
        total_expenses = v_exp,
        closing_cash_balance = (opening_cash_balance + v_cash - v_ref - v_exp)
    WHERE id = v_reg.id
    RETURNING * INTO v_reg;
  END IF;

  RETURN v_reg;
END;
$$;

-- 4. PUBLIC RPC: Check Live Room Type Availability (no PII or room-level guest info exposed)
CREATE OR REPLACE FUNCTION public.get_available_room_options(
  p_check_in date,
  p_check_out date,
  p_adults integer DEFAULT 1,
  p_children integer DEFAULT 0
)
RETURNS TABLE (
  room_type_id uuid,
  code text,
  name text,
  ac_type text,
  description text,
  bed_type text,
  max_adults integer,
  max_children integer,
  max_guests integer,
  price_per_night numeric(12,2),
  amenities text[],
  available_count bigint,
  nights integer,
  estimated_room_charges numeric(12,2),
  estimated_tax numeric(12,2),
  estimated_total numeric(12,2),
  primary_image_path text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_nights integer;
  v_in_ts timestamptz;
  v_out_ts timestamptz;
  v_tax_enabled boolean := false;
  v_tax_rate numeric(5,2) := 0.00;
  v_in_time text := '12:00';
  v_out_time text := '11:00';
BEGIN
  IF p_check_in IS NULL OR p_check_out IS NULL OR p_check_out <= p_check_in THEN
    RAISE EXCEPTION 'Check-out date must be after check-in date';
  END IF;

  v_nights := GREATEST(1, (p_check_out - p_check_in));

  SELECT check_in_time, check_out_time, tax_enabled, tax_rate_percent
  INTO v_in_time, v_out_time, v_tax_enabled, v_tax_rate
  FROM public.hotel_settings
  LIMIT 1;

  v_in_ts := ((p_check_in::text || ' ' || COALESCE(v_in_time, '12:00'))::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_out_ts := ((p_check_out::text || ' ' || COALESCE(v_out_time, '11:00'))::timestamp AT TIME ZONE 'Asia/Kolkata');

  RETURN QUERY
  SELECT
    rt.id,
    rt.code,
    rt.name,
    rt.ac_type,
    rt.description,
    rt.bed_type,
    rt.max_adults,
    rt.max_children,
    rt.max_guests,
    rt.base_price_per_night,
    rt.amenities,
    COUNT(r.id) AS available_count,
    v_nights,
    (rt.base_price_per_night * v_nights)::numeric(12,2) AS estimated_room_charges,
    CASE WHEN v_tax_enabled AND v_tax_rate > 0
      THEN round(((rt.base_price_per_night * v_nights) * v_tax_rate) / 100.00, 0)::numeric(12,2)
      ELSE 0.00::numeric(12,2)
    END AS estimated_tax,
    ((rt.base_price_per_night * v_nights) +
      CASE WHEN v_tax_enabled AND v_tax_rate > 0
        THEN round(((rt.base_price_per_night * v_nights) * v_tax_rate) / 100.00, 0)::numeric(12,2)
        ELSE 0.00::numeric(12,2)
      END
    )::numeric(12,2) AS estimated_total,
    COALESCE(
      (SELECT ri.storage_path FROM public.room_images ri WHERE ri.room_type_id = rt.id ORDER BY ri.is_primary DESC, ri.display_order ASC LIMIT 1),
      ''
    ) AS primary_image_path
  FROM public.room_types rt
  LEFT JOIN public.rooms r ON r.room_type_id = rt.id
    AND r.is_active = true
    AND r.status <> 'Maintenance'
    AND r.housekeeping_status <> 'Maintenance'
    AND NOT EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.room_id = r.id
        AND b.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
        AND b.stay_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.room_blocks rb
      WHERE rb.room_id = r.id
        AND rb.is_active = true
        AND rb.block_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)')
    )
  WHERE rt.is_active = true
    AND rt.max_guests >= GREATEST(1, COALESCE(p_adults, 1))
  GROUP BY rt.id
  ORDER BY rt.base_price_per_night ASC;
END;
$$;

-- 5. PUBLIC RPC: Submit Online Booking Request (Server calculates pricing & checks occupancy/availability)
CREATE OR REPLACE FUNCTION public.submit_online_booking_request(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_check_in date := (p_payload->>'check_in_date')::date;
  v_check_out date := (p_payload->>'check_out_date')::date;
  v_room_type_id uuid := (p_payload->>'room_type_id')::uuid;
  v_rooms_requested integer := GREATEST(1, COALESCE((p_payload->>'rooms_requested')::integer, 1));
  v_adults integer := GREATEST(1, COALESCE((p_payload->>'adults')::integer, 1));
  v_children integer := GREATEST(0, COALESCE((p_payload->>'children')::integer, 0));
  v_full_name text := trim(COALESCE(p_payload->>'full_name', ''));
  v_mobile text := trim(COALESCE(p_payload->>'mobile', ''));
  v_email text := lower(trim(COALESCE(p_payload->>'email', '')));
  v_notes text := trim(COALESCE(p_payload->>'special_requests', ''));
  v_idem_key text := NULLIF(trim(COALESCE(p_payload->>'idempotency_key', '')), '');
  v_caller_uid uuid := (SELECT auth.uid());

  v_settings public.hotel_settings%ROWTYPE;
  v_rt public.room_types%ROWTYPE;
  v_in_ts timestamptz;
  v_out_ts timestamptz;
  v_nights integer;
  v_avail_rooms uuid[];
  v_cust_id uuid;
  v_cust_code text;
  v_existing public.bookings%ROWTYPE;
  v_group_ref text := '';
  v_created_codes text[] := '{}';
  v_first_booking public.bookings%ROWTYPE;
  v_init_status text;
  v_rate numeric(12,2);
  v_charges numeric(12,2);
  v_tax numeric(12,2) := 0.00;
  v_total numeric(12,2);
  v_code text;
  v_assigned_room public.rooms%ROWTYPE;
  i integer;
BEGIN
  IF v_idem_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.bookings WHERE idempotency_key = v_idem_key LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'booking_code', v_existing.booking_code,
        'status', v_existing.status,
        'total_amount', v_existing.total_amount,
        'nights', v_existing.nights,
        'duplicate', true
      );
    END IF;
  END IF;

  IF v_check_in IS NULL OR v_check_out IS NULL OR v_check_out <= v_check_in THEN
    RAISE EXCEPTION 'Check-out date must be after check-in date';
  END IF;
  IF v_check_in < (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RAISE EXCEPTION 'Check-in date cannot be in the past';
  END IF;
  IF length(v_full_name) < 2 THEN
    RAISE EXCEPTION 'Full name is required';
  END IF;
  IF regexp_replace(v_mobile, '[^0-9]', '', 'g') !~ '^\d{10,13}$' THEN
    RAISE EXCEPTION 'Valid 10 to 13 digit mobile number is required';
  END IF;

  SELECT * INTO v_settings FROM public.hotel_settings LIMIT 1;
  IF NOT COALESCE(v_settings.online_booking_enabled, false) THEN
    RAISE EXCEPTION 'Online booking is currently disabled by hotel administration';
  END IF;

  SELECT * INTO v_rt FROM public.room_types WHERE id = v_room_type_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected room option is unavailable';
  END IF;

  IF v_adults > (v_rt.max_guests * v_rooms_requested) THEN
    RAISE EXCEPTION 'Adult count exceeds maximum occupancy for the selected number of rooms';
  END IF;

  v_nights := GREATEST(1, (v_check_out - v_check_in));
  v_in_ts := ((v_check_in::text || ' ' || COALESCE(v_settings.check_in_time, '12:00'))::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_out_ts := ((v_check_out::text || ' ' || COALESCE(v_settings.check_out_time, '11:00'))::timestamp AT TIME ZONE 'Asia/Kolkata');

  -- Lock candidate available rooms in room_number order
  SELECT ARRAY(
    SELECT r.id
    FROM public.rooms r
    WHERE r.room_type_id = v_rt.id
      AND r.is_active = true
      AND r.status <> 'Maintenance'
      AND r.housekeeping_status <> 'Maintenance'
      AND NOT EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.room_id = r.id
          AND b.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
          AND b.stay_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)')
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.room_blocks rb
        WHERE rb.room_id = r.id
          AND rb.is_active = true
          AND rb.block_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)')
      )
    ORDER BY r.room_number ASC
    FOR UPDATE
    LIMIT v_rooms_requested
  ) INTO v_avail_rooms;

  IF COALESCE(array_length(v_avail_rooms, 1), 0) < v_rooms_requested THEN
    RAISE EXCEPTION 'Only % room(s) currently available for the chosen dates', COALESCE(array_length(v_avail_rooms, 1), 0);
  END IF;

  -- Upsert / match customer safely
  IF v_caller_uid IS NOT NULL THEN
    SELECT id INTO v_cust_id FROM public.customers WHERE auth_user_id = v_caller_uid LIMIT 1;
  END IF;
  IF v_cust_id IS NULL THEN
    v_cust_code := private.next_daily_code('CUST', 'customers', 'customer_code');
    INSERT INTO public.customers (
      auth_user_id, customer_code, full_name, mobile, email,
      nationality, id_proof_type, adults, children, consent_obtained
    ) VALUES (
      v_caller_uid, v_cust_code, v_full_name, v_mobile, v_email,
      'Indian', 'Pending Verification', v_adults, v_children, true
    )
    RETURNING id INTO v_cust_id;
  END IF;

  v_rate := v_rt.base_price_per_night;
  v_charges := (v_rate * v_nights)::numeric(12,2);
  IF COALESCE(v_settings.tax_enabled, false) AND COALESCE(v_settings.tax_rate_percent, 0.00) > 0 THEN
    v_tax := round((v_charges * v_settings.tax_rate_percent) / 100.00, 0)::numeric(12,2);
  END IF;
  v_total := (v_charges + v_tax)::numeric(12,2);
  v_init_status := CASE WHEN COALESCE(v_settings.auto_confirm_online_bookings, false) THEN 'Approved' ELSE 'Pending' END;
  IF v_rooms_requested > 1 THEN
    v_group_ref := 'GRP-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDDHH24MISS');
  END IF;

  FOR i IN 1..v_rooms_requested LOOP
    SELECT * INTO v_assigned_room FROM public.rooms WHERE id = v_avail_rooms[i];
    v_code := private.next_daily_code('BK', 'bookings', 'booking_code');

    INSERT INTO public.bookings (
      booking_code, booking_source, booking_type, customer_id, auth_user_id,
      room_type_id,
      room_id,
      room_number,
      room_type, ac_type, rooms_requested, booking_group_ref,
      check_in_date, expected_check_out_date, check_in_time_str, expected_check_out_time_str,
      adults, children, nights, room_rate_per_night, room_charges,
      tax_amount, total_amount, remaining_amount, payment_status, status,
      guest_name_snapshot, guest_mobile_snapshot, guest_email_snapshot,
      special_instructions, idempotency_key
    ) VALUES (
      v_code, 'Online', 'Online Request', v_cust_id, v_caller_uid,
      v_rt.id,
      CASE WHEN v_init_status = 'Approved' THEN v_assigned_room.id ELSE NULL END,
      CASE WHEN v_init_status = 'Approved' THEN v_assigned_room.room_number ELSE '' END,
      v_rt.name, v_rt.ac_type, 1, v_group_ref,
      v_in_ts, v_out_ts, COALESCE(v_settings.check_in_time, '12:00'), COALESCE(v_settings.check_out_time, '11:00'),
      v_adults, v_children, v_nights, v_rate, v_charges,
      v_tax, v_total, v_total, 'Unpaid', v_init_status,
      v_full_name, v_mobile, v_email,
      v_notes,
      CASE WHEN i = 1 THEN v_idem_key ELSE NULL END
    )
    RETURNING * INTO v_existing;

    IF i = 1 THEN
      v_first_booking := v_existing;
    END IF;
    v_created_codes := array_append(v_created_codes, v_existing.booking_code);

    IF v_init_status = 'Approved' AND v_check_in <= (now() AT TIME ZONE 'Asia/Kolkata')::date AND v_assigned_room.status = 'Available' THEN
      UPDATE public.rooms SET status = 'Reserved', current_booking_id = v_existing.id WHERE id = v_assigned_room.id;
    END IF;

    INSERT INTO public.booking_status_history (booking_id, from_status, to_status, changed_by, changed_by_name, actor_type, reason)
    VALUES (v_existing.id, NULL, v_init_status, v_caller_uid, v_full_name, 'CUSTOMER', 'Online booking request submitted');

    INSERT INTO public.notifications (audience, customer_id, booking_id, event_type, title, message)
    VALUES (
      'RECEPTIONIST',
      v_cust_id,
      v_existing.id,
      'ONLINE_BOOKING_REQUEST',
      'New Online Booking Request: ' || v_existing.booking_code,
      v_full_name || ' requested ' || v_rt.name || ' for ' || v_nights || ' night(s).'
    );
  END LOOP;

  RETURN jsonb_build_object(
    'booking_id', v_first_booking.id,
    'booking_code', v_first_booking.booking_code,
    'booking_codes', v_created_codes,
    'status', v_first_booking.status,
    'nights', v_nights,
    'total_amount', (v_total * v_rooms_requested),
    'room_type_name', v_rt.name,
    'ac_type', v_rt.ac_type
  );
END;
$$;

-- 6. PUBLIC RPC: Secure Booking Tracking (requires BOTH booking code AND verified mobile/email)
CREATE OR REPLACE FUNCTION public.track_booking_secure(p_booking_code text, p_contact text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_booking_code, '')));
  v_contact_raw text := trim(COALESCE(p_contact, ''));
  v_contact_digits text := regexp_replace(v_contact_raw, '[^0-9]', '', 'g');
  v_contact_email text := lower(v_contact_raw);
  v_bk public.bookings%ROWTYPE;
  v_history jsonb;
BEGIN
  IF v_code = '' OR v_contact_raw = '' THEN
    RAISE EXCEPTION 'Both booking reference and mobile number or email are required';
  END IF;

  SELECT * INTO v_bk
  FROM public.bookings
  WHERE upper(booking_code) = v_code
    AND (
      (length(v_contact_digits) >= 10 AND right(regexp_replace(guest_mobile_snapshot, '[^0-9]', '', 'g'), 10) = right(v_contact_digits, 10))
      OR (guest_email_snapshot <> '' AND lower(guest_email_snapshot) = v_contact_email)
    )
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No booking matches that reference and contact information';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'to_status', h.to_status,
    'reason', h.reason,
    'created_at', h.created_at
  ) ORDER BY h.created_at DESC), '[]'::jsonb)
  INTO v_history
  FROM public.booking_status_history h
  WHERE h.booking_id = v_bk.id;

  RETURN jsonb_build_object(
    'id', v_bk.id,
    'booking_code', v_bk.booking_code,
    'status', v_bk.status,
    'booking_source', v_bk.booking_source,
    'room_type', v_bk.room_type,
    'ac_type', v_bk.ac_type,
    'room_number', CASE WHEN v_bk.status IN ('Approved','Reserved','Checked-In','Checked-Out') THEN v_bk.room_number ELSE '' END,
    'check_in_date', v_bk.check_in_date,
    'expected_check_out_date', v_bk.expected_check_out_date,
    'nights', v_bk.nights,
    'adults', v_bk.adults,
    'children', v_bk.children,
    'room_rate_per_night', v_bk.room_rate_per_night,
    'room_charges', v_bk.room_charges,
    'tax_amount', v_bk.tax_amount,
    'total_amount', v_bk.total_amount,
    'paid_amount', v_bk.paid_amount,
    'remaining_amount', v_bk.remaining_amount,
    'payment_status', v_bk.payment_status,
    'guest_name', v_bk.guest_name_snapshot,
    'rejection_reason', v_bk.rejection_reason,
    'special_instructions', v_bk.special_instructions,
    'history', v_history
  );
END;
$$;

-- 7. PUBLIC / CUSTOMER RPC: Request Booking Cancellation (verified reference + contact or auth owner)
CREATE OR REPLACE FUNCTION public.request_booking_cancellation(
  p_booking_code text,
  p_contact text DEFAULT '',
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_booking_code, '')));
  v_digits text := regexp_replace(COALESCE(p_contact, ''), '[^0-9]', '', 'g');
  v_email text := lower(trim(COALESCE(p_contact, '')));
  v_uid uuid := (SELECT auth.uid());
  v_bk public.bookings%ROWTYPE;
  v_next text;
BEGIN
  SELECT * INTO v_bk
  FROM public.bookings
  WHERE upper(booking_code) = v_code
    AND (
      (v_uid IS NOT NULL AND auth_user_id = v_uid)
      OR (length(v_digits) >= 10 AND right(regexp_replace(guest_mobile_snapshot, '[^0-9]', '', 'g'), 10) = right(v_digits, 10))
      OR (guest_email_snapshot <> '' AND lower(guest_email_snapshot) = v_email)
    )
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Matching booking not found or contact verification failed';
  END IF;

  IF v_bk.status NOT IN ('Pending', 'Approved', 'Reserved') THEN
    RAISE EXCEPTION 'Cancellation cannot be requested in status: %', v_bk.status;
  END IF;

  v_next := CASE WHEN v_bk.status = 'Pending' THEN 'Cancelled' ELSE 'Cancellation Requested' END;

  UPDATE public.bookings
  SET status = v_next,
      cancellation_request_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Guest requested cancellation')
  WHERE id = v_bk.id;

  INSERT INTO public.booking_status_history (booking_id, from_status, to_status, changed_by, changed_by_name, actor_type, reason)
  VALUES (v_bk.id, v_bk.status, v_next, v_uid, v_bk.guest_name_snapshot, 'CUSTOMER', COALESCE(NULLIF(trim(p_reason), ''), 'Customer cancellation request'));

  INSERT INTO public.notifications (audience, customer_id, booking_id, event_type, title, message)
  VALUES (
    'RECEPTIONIST',
    v_bk.customer_id,
    v_bk.id,
    'CANCELLATION_REQUEST',
    CASE WHEN v_next = 'Cancelled' THEN 'Pending Request Cancelled: ' ELSE 'Cancellation Requested: ' END || v_bk.booking_code,
    COALESCE(NULLIF(trim(p_reason), ''), 'Guest submitted cancellation request')
  );

  RETURN jsonb_build_object('booking_code', v_bk.booking_code, 'status', v_next);
END;
$$;

-- 8. STAFF RPC: Approve / Reject Online Booking Request or Approve Cancellation
CREATE OR REPLACE FUNCTION public.review_online_booking_tx(
  p_booking_id uuid,
  p_action text,
  p_room_id uuid DEFAULT NULL,
  p_reason text DEFAULT ''
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_name text;
  v_bk public.bookings%ROWTYPE;
  v_room public.rooms%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_in_date date;
  v_prev_status text;
  v_pending_count integer := 0;
  v_free_count integer := 0;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized: only ADMIN or RECEPTIONIST can review bookings';
  END IF;

  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;
  IF v_bk.room_type_id IS NULL THEN
    RAISE EXCEPTION 'Booking is missing its room type';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('rsh_inventory:' || v_bk.room_type_id::text));

  IF p_action = 'approve' THEN
    IF v_bk.status <> 'Pending' THEN
      RAISE EXCEPTION 'Only Pending booking requests can be approved (current: %)', v_bk.status;
    END IF;

    SELECT count(*)::integer INTO v_free_count
    FROM public.rooms r
    WHERE r.room_type_id = v_bk.room_type_id
      AND r.is_active = true
      AND r.status <> 'Maintenance'
      AND r.housekeeping_status <> 'Maintenance'
      AND NOT EXISTS (
        SELECT 1 FROM public.bookings b2
        WHERE b2.room_id = r.id
          AND b2.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
          AND b2.stay_period && v_bk.stay_period
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.room_blocks rb
        WHERE rb.room_id = r.id
          AND rb.is_active = true
          AND rb.block_period && v_bk.stay_period
      );

    SELECT COALESCE(SUM(COALESCE(b2.rooms_requested, 1)), 0)::integer
    INTO v_pending_count
    FROM public.bookings b2
    WHERE b2.room_type_id = v_bk.room_type_id
      AND b2.id <> v_bk.id
      AND b2.status = 'Pending'
      AND b2.room_id IS NULL
      AND b2.stay_period && v_bk.stay_period;

    IF v_free_count <= v_pending_count THEN
      RAISE EXCEPTION 'Other pending requests already hold the remaining room inventory for these dates';
    END IF;

    IF p_room_id IS NOT NULL THEN
      SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
    ELSE
      SELECT r.* INTO v_room
      FROM public.rooms r
      WHERE r.room_type_id = v_bk.room_type_id
        AND r.is_active = true
        AND r.status <> 'Maintenance'
        AND r.housekeeping_status <> 'Maintenance'
        AND NOT EXISTS (
          SELECT 1 FROM public.bookings b2
          WHERE b2.room_id = r.id
            AND b2.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
            AND b2.stay_period && v_bk.stay_period
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.room_blocks rb
          WHERE rb.room_id = r.id
            AND rb.is_active = true
            AND rb.block_period && v_bk.stay_period
        )
      ORDER BY r.room_number ASC
      FOR UPDATE
      LIMIT 1;
    END IF;

    IF NOT FOUND OR v_room.id IS NULL THEN
      RAISE EXCEPTION 'No clean, unblocked room is available for the requested dates';
    END IF;
    IF NOT v_room.is_active THEN
      RAISE EXCEPTION 'Selected room is inactive';
    END IF;
    IF v_room.room_type_id <> v_bk.room_type_id THEN
      RAISE EXCEPTION 'Selected room type does not match the booking room type';
    END IF;
    IF v_room.status = 'Maintenance' OR v_room.housekeeping_status = 'Maintenance' THEN
      RAISE EXCEPTION 'Room % is under Maintenance', v_room.room_number;
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.bookings b2
      WHERE b2.room_id = v_room.id
        AND b2.id <> v_bk.id
        AND b2.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
        AND b2.stay_period && v_bk.stay_period
    ) OR EXISTS (
      SELECT 1 FROM public.room_blocks rb
      WHERE rb.room_id = v_room.id
        AND rb.is_active = true
        AND rb.block_period && v_bk.stay_period
    ) THEN
      RAISE EXCEPTION 'Room % has an overlapping booking or maintenance block', v_room.room_number;
    END IF;

    UPDATE public.bookings
    SET room_id = v_room.id,
        room_number = v_room.room_number,
        ac_type = v_room.ac_type,
        status = 'Reserved',
        approved_by = v_uid,
        approved_at = now()
    WHERE id = v_bk.id
    RETURNING * INTO v_bk;

    v_in_date := (v_bk.check_in_date AT TIME ZONE 'Asia/Kolkata')::date;
    IF v_in_date <= v_today AND v_room.status = 'Available' THEN
      UPDATE public.rooms SET status = 'Reserved', current_booking_id = v_bk.id WHERE id = v_room.id;
    END IF;

    INSERT INTO public.booking_status_history (booking_id, from_status, to_status, changed_by, changed_by_name, actor_type, reason)
    VALUES (v_bk.id, 'Pending', 'Reserved', v_uid, COALESCE(v_staff_name, 'Staff'), 'STAFF', 'Approved and assigned Room ' || v_room.room_number);

    IF v_bk.auth_user_id IS NOT NULL THEN
      INSERT INTO public.notifications (audience, recipient_user_id, customer_id, booking_id, event_type, title, message)
      VALUES ('CUSTOMER', v_bk.auth_user_id, v_bk.customer_id, v_bk.id, 'BOOKING_APPROVED',
        'Booking Approved: ' || v_bk.booking_code,
        'Your reservation is confirmed for Room ' || v_room.room_number || '.');
    END IF;

    INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
    VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'APPROVE_ONLINE_BOOKING', 'Booking', v_bk.id::text,
      'Approved ' || v_bk.booking_code || ' -> Room ' || v_room.room_number);

  ELSIF p_action = 'reject' THEN
    IF v_bk.status NOT IN ('Pending', 'Approved', 'Reserved') THEN
      RAISE EXCEPTION 'Cannot reject booking in status %', v_bk.status;
    END IF;

    v_prev_status := v_bk.status;
    UPDATE public.bookings
    SET status = 'Rejected',
        rejection_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Room unavailable for selected dates'),
        rejected_by = v_uid,
        rejected_at = now()
    WHERE id = v_bk.id
    RETURNING * INTO v_bk;

    UPDATE public.rooms
    SET status = CASE WHEN housekeeping_status = 'Clean' THEN 'Available' ELSE 'Cleaning' END,
        current_booking_id = NULL
    WHERE current_booking_id = v_bk.id;

    INSERT INTO public.booking_status_history (booking_id, from_status, to_status, changed_by, changed_by_name, actor_type, reason)
    VALUES (v_bk.id, v_prev_status, 'Rejected', v_uid, COALESCE(v_staff_name, 'Staff'), 'STAFF', v_bk.rejection_reason);

    IF v_bk.auth_user_id IS NOT NULL THEN
      INSERT INTO public.notifications (audience, recipient_user_id, customer_id, booking_id, event_type, title, message)
      VALUES ('CUSTOMER', v_bk.auth_user_id, v_bk.customer_id, v_bk.id, 'BOOKING_REJECTED',
        'Booking Update: ' || v_bk.booking_code,
        v_bk.rejection_reason);
    END IF;

    INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
    VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'REJECT_ONLINE_BOOKING', 'Booking', v_bk.id::text,
      'Rejected ' || v_bk.booking_code || ': ' || v_bk.rejection_reason);

  ELSIF p_action = 'approve_cancellation' THEN
    IF v_bk.status NOT IN ('Pending', 'Approved', 'Reserved', 'Cancellation Requested') THEN
      RAISE EXCEPTION 'Only non-checked-in bookings can be cancelled';
    END IF;

    v_prev_status := v_bk.status;
    UPDATE public.bookings
    SET status = 'Cancelled'
    WHERE id = v_bk.id
    RETURNING * INTO v_bk;

    UPDATE public.rooms
    SET status = CASE WHEN housekeeping_status = 'Clean' THEN 'Available' ELSE 'Cleaning' END,
        current_booking_id = NULL
    WHERE current_booking_id = v_bk.id;

    INSERT INTO public.booking_status_history (booking_id, from_status, to_status, changed_by, changed_by_name, actor_type, reason)
    VALUES (v_bk.id, v_prev_status, 'Cancelled', v_uid, COALESCE(v_staff_name, 'Staff'), 'STAFF', COALESCE(NULLIF(trim(p_reason), ''), 'Cancelled by reception'));

    INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
    VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'CANCEL_BOOKING', 'Booking', v_bk.id::text,
      'Cancelled booking ' || v_bk.booking_code);
  ELSE
    RAISE EXCEPTION 'Unsupported action: %', p_action;
  END IF;

  RETURN v_bk;
END;
$$;

-- 9. STAFF RPC: Receptionist / Walk-In Booking Creation
CREATE OR REPLACE FUNCTION public.create_reception_booking_tx(p_payload jsonb)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_role text := private.current_staff_role();
  v_staff_name text;
  v_type text := COALESCE(NULLIF(p_payload->>'booking_type', ''), 'Reservation');
  v_customer_id uuid := (p_payload->>'customer_id')::uuid;
  v_room_id uuid := (p_payload->>'room_id')::uuid;
  v_check_in_iso date := (p_payload->>'check_in_date')::date;
  v_check_out_iso date := (p_payload->>'expected_check_out_date')::date;
  v_in_time text := COALESCE(NULLIF(p_payload->>'check_in_time_str', ''), '12:00');
  v_out_time text := COALESCE(NULLIF(p_payload->>'expected_check_out_time_str', ''), '11:00');
  v_adults integer := GREATEST(1, COALESCE((p_payload->>'adults')::integer, 1));
  v_children integer := GREATEST(0, COALESCE((p_payload->>'children')::integer, 0));
  v_discount numeric(12,2) := GREATEST(0.00, COALESCE((p_payload->>'discount')::numeric, 0.00));
  v_advance numeric(12,2) := GREATEST(0.00, COALESCE((p_payload->>'advance_amount')::numeric, 0.00));
  v_method text := COALESCE(NULLIF(p_payload->>'payment_method', ''), 'Cash');
  v_ref text := COALESCE(p_payload->>'reference_number', '');
  v_notes text := COALESCE(p_payload->>'special_instructions', '');
  v_idem text := NULLIF(trim(COALESCE(p_payload->>'idempotency_key', '')), '');
  v_override_rate numeric(12,2) := NULLIF(p_payload->>'room_rate_per_night', '')::numeric;

  v_cust public.customers%ROWTYPE;
  v_room public.rooms%ROWTYPE;
  v_room_type_id uuid;
  v_settings public.hotel_settings%ROWTYPE;
  v_in_ts timestamptz;
  v_out_ts timestamptz;
  v_pending_count integer := 0;
  v_free_count integer := 0;
  v_nights integer;
  v_rate numeric(12,2);
  v_room_charges numeric(12,2);
  v_clean_disc numeric(12,2);
  v_tax numeric(12,2) := 0.00;
  v_total numeric(12,2);
  v_bk public.bookings%ROWTYPE;
  v_is_walkin boolean := (v_type = 'Walk-In');
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_bk_code text;
  v_txn_code text;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF v_idem IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('rsh_booking_idem:' || v_idem));
    SELECT * INTO v_bk FROM public.bookings WHERE idempotency_key = v_idem LIMIT 1;
    IF FOUND THEN RETURN v_bk; END IF;
  END IF;

  SELECT room_type_id INTO v_room_type_id
  FROM public.rooms
  WHERE id = v_room_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('rsh_inventory:' || v_room_type_id::text));

  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_cust FROM public.customers WHERE id = v_customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Customer not found'; END IF;
  IF trim(v_cust.full_name) = '' OR trim(v_cust.mobile) = '' OR trim(v_cust.id_proof_type) = '' OR trim(v_cust.id_proof_number) = '' THEN
    RAISE EXCEPTION 'Customer name, mobile, and ID proof are mandatory before booking';
  END IF;

  SELECT * INTO v_room FROM public.rooms WHERE id = v_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF v_room.room_type_id <> v_room_type_id THEN
    RAISE EXCEPTION 'Room type changed while creating the booking; retry the request';
  END IF;
  SELECT * INTO v_settings FROM public.hotel_settings LIMIT 1;

  v_in_ts := ((v_check_in_iso::text || ' ' || v_in_time)::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_out_ts := ((v_check_out_iso::text || ' ' || v_out_time)::timestamp AT TIME ZONE 'Asia/Kolkata');
  IF v_out_ts <= v_in_ts THEN
    RAISE EXCEPTION 'Check-out date and time must be strictly after check-in';
  END IF;
  IF (v_check_in_iso < v_today) AND NOT private.has_staff_role(ARRAY['ADMIN']) THEN
    RAISE EXCEPTION 'Past dates cannot be selected by non-admin staff';
  END IF;

  SELECT count(*)::integer INTO v_free_count
  FROM public.rooms r
  WHERE r.room_type_id = v_room.room_type_id
    AND r.is_active = true
    AND r.status <> 'Maintenance'
    AND r.housekeeping_status <> 'Maintenance'
    AND NOT EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.room_id = r.id
        AND b.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
        AND b.stay_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.room_blocks rb
      WHERE rb.room_id = r.id
        AND rb.is_active = true
        AND rb.block_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)')
    );

  SELECT COALESCE(SUM(COALESCE(b.rooms_requested, 1)), 0)::integer
  INTO v_pending_count
  FROM public.bookings b
  WHERE b.room_type_id = v_room.room_type_id
    AND b.status = 'Pending'
    AND b.room_id IS NULL
    AND b.stay_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)');

  IF v_free_count <= v_pending_count THEN
    RAISE EXCEPTION 'Pending online requests hold the remaining room inventory for these dates';
  END IF;

  IF v_room.status = 'Maintenance' OR v_room.housekeeping_status = 'Maintenance' THEN
    RAISE EXCEPTION 'Room % is under Maintenance', v_room.room_number;
  END IF;
  IF v_is_walkin AND (v_room.status <> 'Available' OR v_room.housekeeping_status <> 'Clean') THEN
    RAISE EXCEPTION 'Room % must be Available & Clean for Walk-In', v_room.room_number;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.room_id = v_room.id
      AND b.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
      AND b.stay_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)')
  ) OR EXISTS (
    SELECT 1 FROM public.room_blocks rb
    WHERE rb.room_id = v_room.id
      AND rb.is_active = true
      AND rb.block_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)')
  ) THEN
    RAISE EXCEPTION 'Double-booking prevented: Room % overlaps an existing booking or maintenance block', v_room.room_number;
  END IF;

  v_nights := GREATEST(1, (v_check_out_iso - v_check_in_iso));
  v_rate := CASE
    WHEN private.has_staff_role(ARRAY['ADMIN']) AND v_override_rate IS NOT NULL THEN GREATEST(0.00, v_override_rate)
    ELSE v_room.price_per_night
  END;
  v_room_charges := (v_rate * v_nights)::numeric(12,2);
  v_clean_disc := LEAST(v_room_charges, v_discount);
  IF COALESCE(v_settings.tax_enabled, false) AND COALESCE(v_settings.tax_rate_percent, 0.00) > 0 THEN
    v_tax := round(((v_room_charges - v_clean_disc) * v_settings.tax_rate_percent) / 100.00, 0)::numeric(12,2);
  END IF;
  v_total := ((v_room_charges - v_clean_disc) + v_tax)::numeric(12,2);

  v_bk_code := private.next_daily_code('BK', 'bookings', 'booking_code');

  INSERT INTO public.bookings (
    booking_code, booking_source, booking_type, customer_id, auth_user_id,
    room_type_id, room_id, room_number, room_type, ac_type,
    check_in_date, expected_check_out_date, actual_check_in_at,
    check_in_time_str, expected_check_out_time_str,
    adults, children, nights, room_rate_per_night, room_charges,
    discount, tax_amount, total_amount, advance_amount, paid_amount,
    remaining_amount, payment_status, status,
    guest_name_snapshot, guest_mobile_snapshot, guest_email_snapshot,
    special_instructions, idempotency_key, created_by, checked_in_by
  ) VALUES (
    v_bk_code,
    CASE WHEN v_is_walkin THEN 'Walk-In' ELSE 'Reception' END,
    CASE WHEN v_is_walkin THEN 'Walk-In' ELSE 'Reservation' END,
    v_cust.id, v_cust.auth_user_id,
    v_room.room_type_id, v_room.id, v_room.room_number, 'Standard Room', v_room.ac_type,
    v_in_ts, v_out_ts, CASE WHEN v_is_walkin THEN v_in_ts ELSE NULL END,
    v_in_time, v_out_time,
    v_adults, v_children, v_nights, v_rate, v_room_charges,
    v_clean_disc, v_tax, v_total, v_advance, v_advance,
    GREATEST(0.00, v_total - v_advance),
    CASE WHEN v_advance >= v_total AND v_total > 0 THEN 'Paid' WHEN v_advance > 0 THEN 'Partial' ELSE 'Unpaid' END,
    CASE WHEN v_is_walkin THEN 'Checked-In' ELSE 'Reserved' END,
    v_cust.full_name, v_cust.mobile, v_cust.email,
    v_notes, v_idem, v_uid, CASE WHEN v_is_walkin THEN v_uid ELSE NULL END
  )
  RETURNING * INTO v_bk;

  IF v_advance > 0 THEN
    v_txn_code := private.next_daily_code('TXN', 'transactions', 'transaction_code');
    INSERT INTO public.transactions (
      transaction_code, booking_id, booking_code, customer_id, customer_name,
      room_number, payment_date, payment_time_str, amount, payment_type,
      payment_method, reference_number, status, notes, handled_by, handled_by_name
    ) VALUES (
      v_txn_code, v_bk.id, v_bk.booking_code, v_cust.id, v_cust.full_name,
      v_room.room_number, now(), to_char(now() AT TIME ZONE 'Asia/Kolkata', 'HH24:MI'),
      v_advance, 'Advance', v_method, v_ref, 'Completed',
      CASE WHEN v_is_walkin THEN 'Walk-in advance payment' ELSE 'Reservation advance payment' END,
      v_uid, COALESCE(v_staff_name, 'Staff')
    );
    PERFORM private.sync_daily_cash_register(v_today);
  END IF;

  IF v_is_walkin THEN
    UPDATE public.rooms SET status = 'Occupied', current_booking_id = v_bk.id WHERE id = v_room.id;
    UPDATE public.customers SET total_visits = total_visits + 1 WHERE id = v_cust.id;
  ELSIF v_check_in_iso <= v_today AND v_room.status = 'Available' THEN
    UPDATE public.rooms SET status = 'Reserved', current_booking_id = v_bk.id WHERE id = v_room.id;
  END IF;

  INSERT INTO public.booking_status_history (booking_id, from_status, to_status, changed_by, changed_by_name, actor_type, reason)
  VALUES (v_bk.id, NULL, v_bk.status, v_uid, COALESCE(v_staff_name, 'Staff'), 'STAFF',
    CASE WHEN v_is_walkin THEN 'Walk-in check-in created' ELSE 'Reservation created at desk' END);

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), v_role,
    CASE WHEN v_is_walkin THEN 'WALK_IN_CHECKIN' ELSE 'NEW_RESERVATION' END,
    'Booking', v_bk.id::text, v_bk.booking_code || ' for ' || v_cust.full_name || ' in Room ' || v_room.room_number);

  RETURN v_bk;
END;
$$;

-- 10. STAFF RPC: Check-In Reserved/Approved Booking
CREATE OR REPLACE FUNCTION public.check_in_booking_tx(p_booking_id uuid, p_check_in_time_str text DEFAULT NULL)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_name text;
  v_bk public.bookings%ROWTYPE;
  v_room public.rooms%ROWTYPE;
  v_in_time text;
  v_prev_status text;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;
  IF v_bk.status NOT IN ('Reserved', 'Approved') THEN
    RAISE EXCEPTION 'Only Reserved or Approved bookings can be checked in (current: %)', v_bk.status;
  END IF;
  v_prev_status := v_bk.status;

  SELECT * INTO v_room FROM public.rooms WHERE id = v_bk.room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assigned room not found'; END IF;
  IF v_room.status = 'Occupied' THEN
    RAISE EXCEPTION 'Room % is currently Occupied', v_room.room_number;
  END IF;
  IF v_room.housekeeping_status <> 'Clean' THEN
    RAISE EXCEPTION 'Room % housekeeping status is "%". Must be Clean before check-in.', v_room.room_number, v_room.housekeeping_status;
  END IF;

  v_in_time := COALESCE(NULLIF(trim(p_check_in_time_str), ''), to_char(now() AT TIME ZONE 'Asia/Kolkata', 'HH24:MI'));

  UPDATE public.bookings
  SET status = 'Checked-In',
      actual_check_in_at = now(),
      check_in_time_str = v_in_time,
      checked_in_by = v_uid
  WHERE id = v_bk.id
  RETURNING * INTO v_bk;

  UPDATE public.rooms SET status = 'Occupied', current_booking_id = v_bk.id WHERE id = v_room.id;
  UPDATE public.customers SET total_visits = total_visits + 1 WHERE id = v_bk.customer_id;

  INSERT INTO public.booking_status_history (booking_id, from_status, to_status, changed_by, changed_by_name, actor_type, reason)
  VALUES (v_bk.id, v_prev_status, 'Checked-In', v_uid, COALESCE(v_staff_name, 'Staff'), 'STAFF', 'Checked into Room ' || v_room.room_number);

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'CONFIRM_CHECK_IN', 'Booking', v_bk.id::text,
    'Checked in ' || v_bk.booking_code || ' (Room ' || v_room.room_number || ')');

  RETURN v_bk;
END;
$$;

-- 11. STAFF RPC: Check-Out + Final Settlement + Room Dirty + Invoice Generation
CREATE OR REPLACE FUNCTION public.check_out_booking_tx(
  p_booking_id uuid,
  p_discount numeric DEFAULT NULL,
  p_collect_amount numeric DEFAULT 0,
  p_payment_method text DEFAULT 'Cash',
  p_reference_number text DEFAULT '',
  p_notes text DEFAULT '',
  p_idempotency_key text DEFAULT ''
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
  v_room public.rooms%ROWTYPE;
  v_cust public.customers%ROWTYPE;
  v_settings public.hotel_settings%ROWTYPE;
  v_pay numeric(12,2) := GREATEST(0.00, COALESCE(p_collect_amount, 0.00)::numeric(12,2));
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_txn_code text;
  v_inv_num text;
  v_inv public.invoices%ROWTYPE;
  v_services jsonb;
  v_methods text[];
  v_refs text[];
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;
  IF v_bk.status <> 'Checked-In' THEN
    RAISE EXCEPTION 'Only Checked-In bookings can be checked out (current: %)', v_bk.status;
  END IF;

  IF p_discount IS NOT NULL THEN
    UPDATE public.bookings SET discount = GREATEST(0.00, p_discount::numeric(12,2)) WHERE id = v_bk.id;
  END IF;

  IF v_pay > 0 THEN
    IF v_idem IS NOT NULL AND EXISTS (SELECT 1 FROM public.transactions WHERE idempotency_key = v_idem) THEN
      RAISE EXCEPTION 'Duplicate payment detected (idempotency check)';
    END IF;
    SELECT * INTO v_cust FROM public.customers WHERE id = v_bk.customer_id;
    v_txn_code := private.next_daily_code('TXN', 'transactions', 'transaction_code');
    INSERT INTO public.transactions (
      transaction_code, booking_id, booking_code, customer_id, customer_name,
      room_number, payment_date, payment_time_str, amount, payment_type,
      payment_method, reference_number, idempotency_key, status, notes, handled_by, handled_by_name
    ) VALUES (
      v_txn_code, v_bk.id, v_bk.booking_code, v_bk.customer_id, COALESCE(v_cust.full_name, v_bk.guest_name_snapshot),
      v_bk.room_number, now(), to_char(now() AT TIME ZONE 'Asia/Kolkata', 'HH24:MI'),
      v_pay, 'Final', p_payment_method, COALESCE(p_reference_number, ''), v_idem, 'Completed',
      COALESCE(NULLIF(p_notes, ''), 'Final settlement at check-out'), v_uid, COALESCE(v_staff_name, 'Staff')
    );
    PERFORM private.sync_daily_cash_register((now() AT TIME ZONE 'Asia/Kolkata')::date);
  END IF;

  v_bk := private.recalculate_booking_financials(v_bk.id);

  UPDATE public.bookings
  SET status = 'Checked-Out',
      actual_check_out_at = now(),
      checked_out_by = v_uid
  WHERE id = v_bk.id
  RETURNING * INTO v_bk;

  SELECT * INTO v_room FROM public.rooms WHERE id = v_bk.room_id FOR UPDATE;
  IF FOUND THEN
    INSERT INTO public.housekeeping_tasks (room_id, room_number, previous_status, new_status, notes, updated_by, updated_by_name)
    VALUES (v_room.id, v_room.room_number, v_room.housekeeping_status, 'Dirty',
      'Check-out completed for ' || v_bk.booking_code || '. Room requires cleaning.', v_uid, COALESCE(v_staff_name, 'Staff'));

    UPDATE public.rooms
    SET status = 'Cleaning',
        housekeeping_status = 'Dirty',
        current_booking_id = NULL
    WHERE id = v_room.id;
  END IF;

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
    customer_snapshot, hotel_snapshot,
    room_number, room_type, check_in_at, check_out_at, nights,
    room_rate_per_night, room_charges, services, extra_charges_total,
    discount, tax_rate_percent, tax_amount, grand_total,
    advance_paid, total_paid, remaining_balance,
    payment_method_summary, transaction_references, issued_by, issued_by_name, issued_at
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
    v_bk.room_number, v_bk.room_type, COALESCE(v_bk.actual_check_in_at, v_bk.check_in_date), now(), v_bk.nights,
    v_bk.room_rate_per_night, v_bk.room_charges, v_services, v_bk.extra_charges_total,
    v_bk.discount, CASE WHEN v_settings.tax_enabled THEN v_settings.tax_rate_percent ELSE 0.00 END, v_bk.tax_amount, v_bk.total_amount,
    v_bk.advance_amount, v_bk.paid_amount, v_bk.remaining_amount,
    COALESCE(array_to_string(v_methods, ', '), p_payment_method), COALESCE(v_refs, '{}'),
    v_uid, COALESCE(v_staff_name, 'Staff'), now()
  )
  ON CONFLICT (booking_id) DO NOTHING
  RETURNING * INTO v_inv;

  IF NOT FOUND THEN
    SELECT * INTO v_inv FROM public.invoices WHERE booking_id = v_bk.id;
  END IF;

  INSERT INTO public.booking_status_history (booking_id, from_status, to_status, changed_by, changed_by_name, actor_type, reason)
  VALUES (v_bk.id, 'Checked-In', 'Checked-Out', v_uid, COALESCE(v_staff_name, 'Staff'), 'STAFF', 'Check-out completed, invoice ' || v_inv.invoice_number);

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'CHECK_OUT_COMPLETED', 'Booking', v_bk.id::text,
    'Checked out ' || v_bk.booking_code || ', Room ' || v_bk.room_number || ' -> Cleaning, Invoice ' || v_inv.invoice_number);

  RETURN jsonb_build_object('booking', to_jsonb(v_bk), 'invoice', to_jsonb(v_inv));
END;
$$;

-- 12. STAFF RPC: Atomic Room Change
CREATE OR REPLACE FUNCTION public.change_booking_room_tx(p_booking_id uuid, p_new_room_id uuid)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_name text;
  v_bk public.bookings%ROWTYPE;
  v_old_room public.rooms%ROWTYPE;
  v_new_room public.rooms%ROWTYPE;
  v_old_num text;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;
  IF v_bk.status NOT IN ('Reserved', 'Approved', 'Checked-In') THEN
    RAISE EXCEPTION 'Room can only be changed for active stays';
  END IF;

  SELECT * INTO v_new_room FROM public.rooms WHERE id = p_new_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Target room not found'; END IF;
  IF v_new_room.status <> 'Available' OR v_new_room.housekeeping_status <> 'Clean' THEN
    RAISE EXCEPTION 'Room % must be Available & Clean', v_new_room.room_number;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.bookings b2
    WHERE b2.room_id = v_new_room.id AND b2.id <> v_bk.id
      AND b2.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
      AND b2.stay_period && v_bk.stay_period
  ) OR EXISTS (
    SELECT 1 FROM public.room_blocks rb
    WHERE rb.room_id = v_new_room.id AND rb.is_active = true AND rb.block_period && v_bk.stay_period
  ) THEN
    RAISE EXCEPTION 'Room % has an overlapping booking or maintenance block', v_new_room.room_number;
  END IF;

  v_old_num := v_bk.room_number;
  IF v_bk.room_id IS NOT NULL THEN
    SELECT * INTO v_old_room FROM public.rooms WHERE id = v_bk.room_id FOR UPDATE;
    IF FOUND AND v_old_room.current_booking_id = v_bk.id THEN
      UPDATE public.rooms
      SET status = CASE WHEN v_bk.status = 'Checked-In' THEN 'Cleaning' ELSE 'Available' END,
          housekeeping_status = CASE WHEN v_bk.status = 'Checked-In' THEN 'Dirty' ELSE housekeeping_status END,
          current_booking_id = NULL
      WHERE id = v_old_room.id;
    END IF;
  END IF;

  UPDATE public.rooms
  SET status = CASE WHEN v_bk.status = 'Checked-In' THEN 'Occupied' ELSE 'Reserved' END,
      current_booking_id = v_bk.id
  WHERE id = v_new_room.id;

  UPDATE public.bookings
  SET room_id = v_new_room.id,
      room_number = v_new_room.room_number,
      ac_type = v_new_room.ac_type,
      room_type_id = v_new_room.room_type_id
  WHERE id = v_bk.id
  RETURNING * INTO v_bk;

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'CHANGE_ROOM', 'Booking', v_bk.id::text,
    'Changed ' || v_bk.booking_code || ' from Room ' || COALESCE(v_old_num, '-') || ' to Room ' || v_new_room.room_number);

  RETURN v_bk;
END;
$$;

-- 13. STAFF RPC: Record Payment & Refund Transactions
CREATE OR REPLACE FUNCTION public.record_payment_tx(
  p_booking_id uuid,
  p_amount numeric,
  p_payment_type text DEFAULT 'Partial',
  p_payment_method text DEFAULT 'Cash',
  p_reference_number text DEFAULT '',
  p_notes text DEFAULT '',
  p_idempotency_key text DEFAULT ''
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
  v_cust public.customers%ROWTYPE;
  v_amt numeric(12,2) := p_amount::numeric(12,2);
  v_idem text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_code text;
  v_txn public.transactions%ROWTYPE;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Positive payment amount is required'; END IF;

  IF v_idem IS NOT NULL AND EXISTS (SELECT 1 FROM public.transactions WHERE idempotency_key = v_idem) THEN
    RAISE EXCEPTION 'Duplicate payment prevented';
  END IF;

  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_bk FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;
  IF v_bk.status IN ('Cancelled', 'Rejected') THEN
    RAISE EXCEPTION 'Cannot record payment for cancelled/rejected booking';
  END IF;
  SELECT * INTO v_cust FROM public.customers WHERE id = v_bk.customer_id;

  v_code := private.next_daily_code('TXN', 'transactions', 'transaction_code');
  INSERT INTO public.transactions (
    transaction_code, booking_id, booking_code, customer_id, customer_name,
    room_number, payment_date, payment_time_str, amount, payment_type,
    payment_method, reference_number, idempotency_key, status, notes, handled_by, handled_by_name
  ) VALUES (
    v_code, v_bk.id, v_bk.booking_code, v_bk.customer_id, COALESCE(v_cust.full_name, v_bk.guest_name_snapshot),
    v_bk.room_number, now(), to_char(now() AT TIME ZONE 'Asia/Kolkata', 'HH24:MI'),
    v_amt, p_payment_type, p_payment_method, COALESCE(p_reference_number, ''), v_idem,
    CASE WHEN p_payment_type = 'Refund' THEN 'Refunded' ELSE 'Completed' END,
    COALESCE(p_notes, ''), v_uid, COALESCE(v_staff_name, 'Staff')
  )
  RETURNING * INTO v_txn;

  v_bk := private.recalculate_booking_financials(v_bk.id);
  PERFORM private.sync_daily_cash_register((now() AT TIME ZONE 'Asia/Kolkata')::date);

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'COLLECT_PAYMENT', 'Transaction', v_txn.id::text,
    v_txn.transaction_code || ': ₹' || v_amt || ' via ' || p_payment_method || ' for ' || v_bk.booking_code);

  RETURN jsonb_build_object('transaction', to_jsonb(v_txn), 'booking', to_jsonb(v_bk));
END;
$$;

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

  v_refund_amt := COALESCE(NULLIF(p_amount, 0), v_orig.amount)::numeric(12,2);
  IF v_refund_amt <= 0 OR v_refund_amt > v_orig.amount THEN
    RAISE EXCEPTION 'Invalid refund amount';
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
  PERFORM private.sync_daily_cash_register((now() AT TIME ZONE 'Asia/Kolkata')::date);

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'REFUND_TRANSACTION', 'Refund', v_ref.id::text,
    'Refunded ₹' || v_refund_amt || ' against ' || v_orig.transaction_code);

  RETURN jsonb_build_object('refund', to_jsonb(v_ref), 'transaction', to_jsonb(v_txn), 'booking', to_jsonb(v_bk));
END;
$$;

-- 14. STAFF RPC: Housekeeping Status Update
CREATE OR REPLACE FUNCTION public.update_room_housekeeping_tx(
  p_room_id uuid,
  p_new_status text,
  p_notes text DEFAULT ''
)
RETURNS public.rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_name text;
  v_room public.rooms%ROWTYPE;
  v_prev_hk text;
  v_next_room_status text;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPING']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_new_status NOT IN ('Dirty', 'Cleaning', 'Clean', 'Maintenance') THEN
    RAISE EXCEPTION 'Invalid housekeeping status';
  END IF;

  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found'; END IF;

  v_prev_hk := v_room.housekeeping_status;
  v_next_room_status := v_room.status;
  IF p_new_status = 'Maintenance' THEN
    v_next_room_status := 'Maintenance';
  ELSIF p_new_status = 'Clean' AND v_room.status IN ('Cleaning', 'Maintenance') THEN
    v_next_room_status := 'Available';
  ELSIF p_new_status IN ('Dirty', 'Cleaning') AND v_room.status = 'Available' THEN
    v_next_room_status := 'Cleaning';
  END IF;

  UPDATE public.rooms
  SET housekeeping_status = p_new_status,
      status = v_next_room_status,
      notes = CASE WHEN trim(COALESCE(p_notes, '')) <> '' THEN p_notes ELSE notes END
  WHERE id = v_room.id
  RETURNING * INTO v_room;

  INSERT INTO public.housekeeping_tasks (room_id, room_number, previous_status, new_status, notes, updated_by, updated_by_name)
  VALUES (v_room.id, v_room.room_number, v_prev_hk, p_new_status, COALESCE(p_notes, ''), v_uid, COALESCE(v_staff_name, 'Staff'));

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (v_uid, COALESCE(v_staff_name, 'Staff'), private.current_staff_role(), 'HOUSEKEEPING_UPDATE', 'Room', v_room.id::text,
    'Room ' || v_room.room_number || ': ' || v_prev_hk || ' -> ' || p_new_status);

  RETURN v_room;
END;
$$;

-- 15. Explicit RPC Execution Grants
REVOKE ALL ON FUNCTION private.next_daily_code(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.recalculate_booking_financials(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sync_daily_cash_register(date) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.get_available_room_options(date, date, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_available_room_options(date, date, integer, integer) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_online_booking_request(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_online_booking_request(jsonb) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.track_booking_secure(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_booking_secure(text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.request_booking_cancellation(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_booking_cancellation(text, text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.review_online_booking_tx(uuid, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_online_booking_tx(uuid, text, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.create_reception_booking_tx(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_reception_booking_tx(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.check_in_booking_tx(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_in_booking_tx(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.check_out_booking_tx(uuid, numeric, numeric, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_out_booking_tx(uuid, numeric, numeric, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.change_booking_room_tx(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_booking_room_tx(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.record_payment_tx(uuid, numeric, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_payment_tx(uuid, numeric, text, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.record_refund_tx(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_refund_tx(uuid, numeric, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_room_housekeeping_tx(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_room_housekeeping_tx(uuid, text, text) TO authenticated;
