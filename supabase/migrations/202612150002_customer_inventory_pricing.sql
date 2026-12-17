-- Keep online booking closed until hotel configuration and safety checks are complete.
ALTER TABLE public.hotel_settings
  ALTER COLUMN online_booking_enabled SET DEFAULT false;

ALTER TABLE public.public_hotel_info
  ALTER COLUMN online_booking_enabled SET DEFAULT false;

-- A room's room_type_id must agree with the room type stored on its booking.
CREATE UNIQUE INDEX IF NOT EXISTS rooms_id_room_type_id_uidx
  ON public.rooms (id, room_type_id);

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_room_type_required_check
  CHECK (room_id IS NULL OR room_type_id IS NOT NULL) NOT VALID;

ALTER TABLE public.bookings
  VALIDATE CONSTRAINT bookings_room_type_required_check;

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_room_type_matches_room_fk
  FOREIGN KEY (room_id, room_type_id)
  REFERENCES public.rooms (id, room_type_id)
  ON DELETE RESTRICT
  NOT VALID;

ALTER TABLE public.bookings
  VALIDATE CONSTRAINT bookings_room_type_matches_room_fk;

CREATE OR REPLACE FUNCTION private.guard_customer_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST'])) THEN
    RETURN NEW;
  END IF;

  IF v_uid IS NOT NULL
    AND OLD.auth_user_id IS NULL
    AND NEW.auth_user_id = v_uid
    AND (to_jsonb(NEW) - ARRAY['auth_user_id']) IS NOT DISTINCT FROM
        (to_jsonb(OLD) - ARRAY['auth_user_id']) THEN
    RETURN NEW;
  END IF;

  IF v_uid IS NULL OR OLD.auth_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Customers may update only their own profile';
  END IF;

  IF (to_jsonb(NEW) - ARRAY[
    'full_name', 'mobile', 'alternate_mobile', 'email', 'address',
    'city', 'state', 'pin_code', 'nationality', 'adults', 'children'
  ]) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY[
    'full_name', 'mobile', 'alternate_mobile', 'email', 'address',
    'city', 'state', 'pin_code', 'nationality', 'adults', 'children'
  ]) THEN
    RAISE EXCEPTION 'Customer profile updates may change only contact and guest-count fields';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_customer_self_update ON public.customers;
CREATE TRIGGER trg_guard_customer_self_update
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION private.guard_customer_self_update();
REVOKE ALL ON FUNCTION private.guard_customer_self_update() FROM PUBLIC, anon, authenticated;

REVOKE UPDATE ON public.customers FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_customer_profile_tx(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_customer public.customers%ROWTYPE;
  v_allowed text[] := ARRAY[
    'full_name', 'mobile', 'alternate_mobile', 'email', 'address',
    'city', 'state', 'pin_code', 'nationality', 'adults', 'children'
  ];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
    OR (p_payload - v_allowed) <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Only approved customer profile fields may be updated';
  END IF;

  UPDATE public.customers
  SET full_name = CASE WHEN p_payload ? 'full_name' THEN trim(p_payload->>'full_name') ELSE full_name END,
      mobile = CASE WHEN p_payload ? 'mobile' THEN trim(p_payload->>'mobile') ELSE mobile END,
      alternate_mobile = CASE WHEN p_payload ? 'alternate_mobile' THEN trim(p_payload->>'alternate_mobile') ELSE alternate_mobile END,
      email = CASE WHEN p_payload ? 'email' THEN lower(trim(p_payload->>'email')) ELSE email END,
      address = CASE WHEN p_payload ? 'address' THEN trim(p_payload->>'address') ELSE address END,
      city = CASE WHEN p_payload ? 'city' THEN trim(p_payload->>'city') ELSE city END,
      state = CASE WHEN p_payload ? 'state' THEN trim(p_payload->>'state') ELSE state END,
      pin_code = CASE WHEN p_payload ? 'pin_code' THEN trim(p_payload->>'pin_code') ELSE pin_code END,
      nationality = CASE WHEN p_payload ? 'nationality' THEN trim(p_payload->>'nationality') ELSE nationality END,
      adults = CASE WHEN p_payload ? 'adults' THEN (p_payload->>'adults')::integer ELSE adults END,
      children = CASE WHEN p_payload ? 'children' THEN (p_payload->>'children')::integer ELSE children END
  WHERE auth_user_id = v_uid
  RETURNING * INTO v_customer;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer profile not found';
  END IF;

  RETURN jsonb_build_object(
    'id', v_customer.id,
    'full_name', v_customer.full_name,
    'mobile', v_customer.mobile,
    'alternate_mobile', v_customer.alternate_mobile,
    'email', v_customer.email,
    'address', v_customer.address,
    'city', v_customer.city,
    'state', v_customer.state,
    'pin_code', v_customer.pin_code,
    'nationality', v_customer.nationality,
    'adults', v_customer.adults,
    'children', v_customer.children
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_customer_staff_tx(
  p_customer_id uuid,
  p_payload jsonb
)
RETURNS public.customers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_customer public.customers%ROWTYPE;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Customer update payload must be an object';
  END IF;

  UPDATE public.customers
  SET full_name = COALESCE(trim(p_payload->>'full_name'), full_name),
      mobile = COALESCE(trim(p_payload->>'mobile'), mobile),
      alternate_mobile = COALESCE(trim(p_payload->>'alternate_mobile'), alternate_mobile),
      email = COALESCE(lower(trim(p_payload->>'email')), email),
      address = COALESCE(trim(p_payload->>'address'), address),
      city = COALESCE(trim(p_payload->>'city'), city),
      state = COALESCE(trim(p_payload->>'state'), state),
      pin_code = COALESCE(trim(p_payload->>'pin_code'), pin_code),
      nationality = COALESCE(trim(p_payload->>'nationality'), nationality),
      id_proof_type = COALESCE(p_payload->>'id_proof_type', id_proof_type),
      id_proof_number = COALESCE(p_payload->>'id_proof_number', id_proof_number),
      id_proof_number_masked = COALESCE(p_payload->>'id_proof_number_masked', id_proof_number_masked),
      id_document_path = COALESCE(p_payload->>'id_document_path', id_document_path),
      id_document_original_name = COALESCE(p_payload->>'id_document_original_name', id_document_original_name),
      id_document_mime_type = COALESCE(p_payload->>'id_document_mime_type', id_document_mime_type),
      adults = COALESCE((p_payload->>'adults')::integer, adults),
      children = COALESCE((p_payload->>'children')::integer, children),
      notes = COALESCE(p_payload->>'notes', notes)
  WHERE id = p_customer_id
  RETURNING * INTO v_customer;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found';
  END IF;
  RETURN v_customer;
END;
$$;

REVOKE ALL ON FUNCTION public.update_customer_profile_tx(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_customer_staff_tx(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_customer_profile_tx(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_customer_staff_tx(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_room_block_tx(
  p_room_id uuid,
  p_reason text,
  p_block_start timestamptz,
  p_block_end timestamptz
)
RETURNS public.room_blocks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_block public.room_blocks%ROWTYPE;
  v_staff_name text;
  v_pending_count integer;
  v_remaining_count integer;
  v_locked_room_type_id uuid;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_block_start IS NULL OR p_block_end IS NULL OR p_block_end <= p_block_start THEN
    RAISE EXCEPTION 'Block end must be after block start';
  END IF;

  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found';
  END IF;
  v_locked_room_type_id := v_room.room_type_id;
  PERFORM pg_advisory_xact_lock(hashtext('rsh_inventory:' || v_room.room_type_id::text));
  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found';
  END IF;
  IF v_room.room_type_id IS DISTINCT FROM v_locked_room_type_id THEN
    RAISE EXCEPTION 'Room type changed while creating the block; retry the operation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.room_id = p_room_id
      AND b.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
      AND b.stay_period && pg_catalog.tstzrange(p_block_start, p_block_end, '[)')
  ) THEN
    RAISE EXCEPTION 'Maintenance block overlaps an active booking';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.room_blocks rb
    WHERE rb.room_id = p_room_id
      AND rb.is_active
      AND rb.block_period && pg_catalog.tstzrange(p_block_start, p_block_end, '[)')
  ) THEN
    RAISE EXCEPTION 'Maintenance block overlaps an existing block';
  END IF;

  SELECT COALESCE(SUM(COALESCE(b.rooms_requested, 1)), 0)::integer
  INTO v_pending_count
  FROM public.bookings b
  WHERE b.room_type_id = v_room.room_type_id
    AND b.status = 'Pending'
    AND b.room_id IS NULL
    AND b.stay_period && pg_catalog.tstzrange(p_block_start, p_block_end, '[)');

  SELECT COUNT(*)::integer
  INTO v_remaining_count
  FROM public.rooms r
  WHERE r.room_type_id = v_room.room_type_id
    AND r.is_active = true
    AND r.status <> 'Maintenance'
    AND r.housekeeping_status <> 'Maintenance'
    AND r.id <> p_room_id
    AND NOT EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.room_id = r.id
        AND b.status IN ('Approved', 'Reserved', 'Checked-In', 'Cancellation Requested')
        AND b.stay_period && pg_catalog.tstzrange(p_block_start, p_block_end, '[)')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.room_blocks rb
      WHERE rb.room_id = r.id
        AND rb.is_active
        AND rb.block_period && pg_catalog.tstzrange(p_block_start, p_block_end, '[)')
    );

  IF v_remaining_count < v_pending_count THEN
    RAISE EXCEPTION 'Maintenance block would exceed inventory reserved for pending requests';
  END IF;

  SELECT full_name INTO v_staff_name FROM public.staff_profiles WHERE id = v_uid;
  INSERT INTO public.room_blocks (room_id, reason, block_start, block_end, is_active, created_by)
  VALUES (p_room_id, COALESCE(NULLIF(trim(p_reason), ''), 'Scheduled Maintenance'), p_block_start, p_block_end, true, v_uid)
  RETURNING * INTO v_block;

  INSERT INTO public.audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
  VALUES (
    v_uid,
    COALESCE(v_staff_name, 'Staff'),
    private.current_staff_role(),
    'CREATE_ROOM_BLOCK',
    'Room',
    p_room_id::text,
    'Created maintenance block ' || v_block.id::text || ' for Room ' || v_room.room_number
  );

  RETURN v_block;
END;
$$;

DROP POLICY IF EXISTS room_blocks_write ON public.room_blocks;
DROP POLICY IF EXISTS room_blocks_ins ON public.room_blocks;
DROP POLICY IF EXISTS room_blocks_upd ON public.room_blocks;
DROP POLICY IF EXISTS room_blocks_del ON public.room_blocks;
REVOKE INSERT, UPDATE, DELETE ON public.room_blocks FROM authenticated;
REVOKE ALL ON FUNCTION public.create_room_block_tx(uuid, text, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_room_block_tx(uuid, text, timestamptz, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_room_pricing_tx(
  p_ac_price numeric,
  p_non_ac_price numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_settings_count integer;
  v_ac_type_count integer;
  v_non_ac_type_count integer;
  v_ac_room_count integer;
  v_non_ac_room_count integer;
BEGIN
  IF NOT private.has_staff_role(ARRAY['ADMIN']) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_ac_price IS NULL OR p_non_ac_price IS NULL
    OR p_ac_price < 0 OR p_non_ac_price < 0
    OR p_ac_price::text IN ('NaN', 'Infinity', '-Infinity')
    OR p_non_ac_price::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'Room prices must be finite non-negative amounts';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('rsh_room_pricing'));

  UPDATE public.hotel_settings
  SET ac_room_price = p_ac_price,
      non_ac_room_price = p_non_ac_price
  WHERE singleton_key = true;
  GET DIAGNOSTICS v_settings_count = ROW_COUNT;
  IF v_settings_count <> 1 THEN
    RAISE EXCEPTION 'Hotel settings are not initialized';
  END IF;

  UPDATE public.room_types SET base_price_per_night = p_ac_price WHERE ac_type = 'AC';
  GET DIAGNOSTICS v_ac_type_count = ROW_COUNT;
  UPDATE public.room_types SET base_price_per_night = p_non_ac_price WHERE ac_type = 'Non-AC';
  GET DIAGNOSTICS v_non_ac_type_count = ROW_COUNT;
  IF v_ac_type_count <> 1 OR v_non_ac_type_count <> 1 THEN
    RAISE EXCEPTION 'Both AC and Non-AC room types must be configured';
  END IF;

  UPDATE public.rooms SET price_per_night = p_ac_price WHERE ac_type = 'AC';
  GET DIAGNOSTICS v_ac_room_count = ROW_COUNT;
  UPDATE public.rooms SET price_per_night = p_non_ac_price WHERE ac_type = 'Non-AC';
  GET DIAGNOSTICS v_non_ac_room_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'ac_price', p_ac_price,
    'non_ac_price', p_non_ac_price,
    'ac_rooms_updated', v_ac_room_count,
    'non_ac_rooms_updated', v_non_ac_room_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_room_pricing_tx(numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_room_pricing_tx(numeric, numeric) TO authenticated;
