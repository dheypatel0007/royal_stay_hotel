-- ROYAL STAY HOTEL: Auth Lockout Tracking & Verified Customer Account Linking

ALTER TABLE public.staff_profiles
  ADD COLUMN IF NOT EXISTS failed_login_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lock_until timestamptz;

-- Allow authenticated customers to read & update ONLY their own customer row (never staff or other guests)
DROP POLICY IF EXISTS customers_staff_select ON public.customers;
CREATE POLICY customers_staff_select ON public.customers
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']))
    OR auth_user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS customers_staff_update ON public.customers;
CREATE POLICY customers_staff_update ON public.customers
  FOR UPDATE TO authenticated
  USING (
    (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']))
    OR auth_user_id = (SELECT auth.uid())
  )
  WITH CHECK (
    (SELECT private.has_staff_role(ARRAY['ADMIN', 'RECEPTIONIST']))
    OR auth_user_id = (SELECT auth.uid())
  );

-- Link guest bookings created prior to customer signup once the customer's email is verified in auth.users
CREATE OR REPLACE FUNCTION public.link_customer_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text;
  v_confirmed timestamptz;
  v_cust_count integer := 0;
  v_bk_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT lower(trim(email)), email_confirmed_at
  INTO v_email, v_confirmed
  FROM auth.users
  WHERE id = v_uid;

  IF v_email IS NULL OR v_email = '' OR v_confirmed IS NULL THEN
    RETURN jsonb_build_object('linked_customers', 0, 'linked_bookings', 0, 'verified', false);
  END IF;

  -- Link bookings matching verified email that do not yet belong to an auth user
  UPDATE public.bookings
  SET auth_user_id = v_uid
  WHERE auth_user_id IS NULL
    AND guest_email_snapshot <> ''
    AND lower(guest_email_snapshot) = v_email;
  GET DIAGNOSTICS v_bk_count = ROW_COUNT;

  -- Link the earliest unlinked customer record matching email if user has none yet
  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE auth_user_id = v_uid) THEN
    UPDATE public.customers
    SET auth_user_id = v_uid
    WHERE id = (
      SELECT id FROM public.customers
      WHERE auth_user_id IS NULL AND email <> '' AND lower(email) = v_email
      ORDER BY created_at ASC
      LIMIT 1
    );
    GET DIAGNOSTICS v_cust_count = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object('linked_customers', v_cust_count, 'linked_bookings', v_bk_count, 'verified', true);
END;
$$;

REVOKE ALL ON FUNCTION public.link_customer_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_customer_account() TO authenticated;
