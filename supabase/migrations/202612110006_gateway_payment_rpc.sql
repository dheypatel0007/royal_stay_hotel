-- ROYAL STAY HOTEL: Service-role-only transactional Razorpay payment finalization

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
BEGIN
  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found';
  END IF;
  IF v_pay.status = 'captured' THEN
    RETURN jsonb_build_object('verified', true, 'duplicate', true);
  END IF;

  UPDATE public.payments
  SET provider_payment_id = p_provider_payment_id,
      provider_signature = p_signature,
      status = 'captured',
      verified_at = now()
  WHERE id = v_pay.id;

  SELECT * INTO v_bk FROM public.bookings WHERE id = v_pay.booking_id FOR UPDATE;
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
    'Razorpay', p_provider_payment_id, 'rzp-pay-' || p_provider_payment_id,
    'Completed', 'Verified Razorpay payment (' || p_order_id || ')', 'Razorpay Checkout'
  )
  RETURNING * INTO v_txn;

  v_bk := private.recalculate_booking_financials(v_bk.id);
  PERFORM private.sync_daily_cash_register((now() AT TIME ZONE 'Asia/Kolkata')::date);

  INSERT INTO public.notifications (audience, customer_id, booking_id, event_type, title, message)
  VALUES ('RECEPTIONIST', v_bk.customer_id, v_bk.id, 'PAYMENT_CAPTURED',
    'Online Payment Received: ' || v_bk.booking_code,
    '₹' || v_pay.amount || ' captured via Razorpay (' || v_txn.transaction_code || ').');

  RETURN jsonb_build_object('verified', true, 'transactionCode', v_txn.transaction_code, 'booking', to_jsonb(v_bk));
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_gateway_payment_tx(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_gateway_payment_tx(uuid, text, text, text) TO service_role;
