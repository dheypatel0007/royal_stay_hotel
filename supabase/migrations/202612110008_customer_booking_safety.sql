-- Validate guest capacity for multi-room public searches and booking requests.
-- Replaces existing RPCs without changing their signatures or table structure.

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
  v_adults integer := COALESCE(p_adults, 1);
  v_children integer := COALESCE(p_children, 0);
BEGIN
  IF p_check_in IS NULL OR p_check_out IS NULL OR p_check_out <= p_check_in THEN
    RAISE EXCEPTION 'Check-out date must be after check-in date';
  END IF;
  IF v_adults NOT BETWEEN 1 AND 6 OR v_children NOT BETWEEN 0 AND 4 THEN
    RAISE EXCEPTION 'Guest count is outside the supported range';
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
    GREATEST(
      0,
      COUNT(r.id) - COALESCE(pending.pending_count, 0)
    ) AS available_count,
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
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(COALESCE(b.rooms_requested, 1)), 0)::bigint AS pending_count
    FROM public.bookings b
    WHERE b.room_type_id = rt.id
      AND b.status = 'Pending'
      AND b.room_id IS NULL
      AND b.stay_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)')
  ) pending ON true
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
  GROUP BY rt.id, pending.pending_count
  HAVING GREATEST(0, COUNT(r.id) - COALESCE(pending.pending_count, 0)) >= GREATEST(
    1,
    CEIL(v_adults::numeric / rt.max_adults)::integer,
    CASE
      WHEN v_children = 0 THEN 1
      WHEN rt.max_children > 0 THEN CEIL(v_children::numeric / rt.max_children)::integer
      ELSE 2147483647
    END,
    CEIL((v_adults + v_children)::numeric / rt.max_guests)::integer
  )
  ORDER BY rt.base_price_per_night ASC;
END;
$$;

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
  v_rooms_requested integer := COALESCE((p_payload->>'rooms_requested')::integer, 1);
  v_adults integer := COALESCE((p_payload->>'adults')::integer, 1);
  v_children integer := COALESCE((p_payload->>'children')::integer, 0);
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
  v_pending_count integer := 0;
  i integer;
BEGIN
  IF v_idem_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('rsh_booking_idem:' || v_idem_key));
    SELECT * INTO v_existing
    FROM public.bookings
    WHERE idempotency_key = v_idem_key
    LIMIT 1;
    IF FOUND THEN
      IF v_existing.booking_group_ref <> '' THEN
        SELECT COALESCE(array_agg(b.booking_code ORDER BY b.created_at), ARRAY[v_existing.booking_code])
        INTO v_created_codes
        FROM public.bookings b
        WHERE b.booking_group_ref = v_existing.booking_group_ref;
      ELSE
        v_created_codes := ARRAY[v_existing.booking_code];
      END IF;
      RETURN jsonb_build_object(
        'booking_code', v_existing.booking_code,
        'booking_codes', v_created_codes,
        'status', v_existing.status,
        'total_amount', v_existing.total_amount * cardinality(v_created_codes),
        'nights', v_existing.nights,
        'room_type_name', v_existing.room_type,
        'ac_type', v_existing.ac_type,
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
  IF v_rooms_requested NOT BETWEEN 1 AND 4 THEN
    RAISE EXCEPTION 'Select between 1 and 4 rooms';
  END IF;
  IF v_adults NOT BETWEEN 1 AND 6 OR v_children NOT BETWEEN 0 AND 4 THEN
    RAISE EXCEPTION 'Guest count is outside the supported range';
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
  IF v_adults > (v_rt.max_adults * v_rooms_requested)
    OR v_children > (v_rt.max_children * v_rooms_requested)
    OR (v_adults + v_children) > (v_rt.max_guests * v_rooms_requested) THEN
    RAISE EXCEPTION 'The selected room count cannot accommodate this guest group';
  END IF;

  v_nights := GREATEST(1, (v_check_out - v_check_in));
  v_in_ts := ((v_check_in::text || ' ' || COALESCE(v_settings.check_in_time, '12:00'))::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_out_ts := ((v_check_out::text || ' ' || COALESCE(v_settings.check_out_time, '11:00'))::timestamp AT TIME ZONE 'Asia/Kolkata');
  PERFORM pg_advisory_xact_lock(hashtext('rsh_inventory:' || v_rt.id::text));

  SELECT COALESCE(SUM(COALESCE(b.rooms_requested, 1)), 0)::integer
  INTO v_pending_count
  FROM public.bookings b
  WHERE b.room_type_id = v_rt.id
    AND b.status = 'Pending'
    AND b.room_id IS NULL
    AND b.stay_period && pg_catalog.tstzrange(v_in_ts, v_out_ts, '[)');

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
    LIMIT v_rooms_requested + v_pending_count
  ) INTO v_avail_rooms;

  IF COALESCE(array_length(v_avail_rooms, 1), 0) < (v_rooms_requested + v_pending_count) THEN
    RAISE EXCEPTION 'Only % room(s) currently available for the chosen dates',
      GREATEST(0, COALESCE(array_length(v_avail_rooms, 1), 0) - v_pending_count);
  END IF;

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
    v_group_ref := 'GRP-' || substr(replace(extensions.gen_random_uuid()::text, '-', ''), 1, 16);
  END IF;

  FOR i IN 1..v_rooms_requested LOOP
    SELECT * INTO v_assigned_room FROM public.rooms WHERE id = v_avail_rooms[i];
    v_code := private.next_daily_code('BK', 'bookings', 'booking_code');

    INSERT INTO public.bookings (
      booking_code, booking_source, booking_type, customer_id, auth_user_id,
      room_type_id, room_id, room_number, room_type, ac_type, rooms_requested, booking_group_ref,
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
