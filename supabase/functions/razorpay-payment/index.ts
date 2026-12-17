import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { matchesRazorpayPayment, verifyRazorpaySignature } from './verification.mjs';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const RAZORPAY_KEY_ID = Deno.env.get('RAZORPAY_KEY_ID') ?? '';
const RAZORPAY_KEY_SECRET = Deno.env.get('RAZORPAY_KEY_SECRET') ?? '';

const ALLOWED_ORIGIN_PATTERNS = [
  /^https:\/\/royal-stay-hotel[a-z0-9-]*\.vercel\.app$/i,
  /^http:\/\/localhost:\d+$/i,
  /^http:\/\/127\.0\.0\.1:\d+$/i,
];

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const extra = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed =
    extra.includes(origin) || ALLOWED_ORIGIN_PATTERNS.some((rx) => rx.test(origin));
  return {
    'Access-Control-Allow-Origin': allowed ? origin : 'https://royal-stay-hotel-self.vercel.app',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function jsonResponse(req: Request, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

async function authorizeBookingAccess(
  supabaseAdmin: ReturnType<typeof createClient>,
  req: Request,
  booking: { auth_user_id: string | null },
) {
  const authJwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!authJwt) return { authenticated: false, authorized: false };

  const { data: userRes, error: authError } = await supabaseAdmin.auth.getUser(authJwt);
  if (authError || !userRes?.user) return { authenticated: false, authorized: false };
  if (booking.auth_user_id === userRes.user.id) {
    return { authenticated: true, authorized: true };
  }

  const { data: staff, error: staffError } = await supabaseAdmin
    .from('staff_profiles')
    .select('role, is_active')
    .eq('id', userRes.user.id)
    .maybeSingle();
  if (staffError) throw staffError;

  return {
    authenticated: true,
    authorized: Boolean(staff?.is_active && ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'].includes(staff.role)),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return jsonResponse(req, 405, { message: 'Method not allowed' });

  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
    return jsonResponse(req, 503, {
      configured: false,
      message: 'Online Razorpay payments are not configured yet. Please complete payment at the hotel desk or ask Admin to configure Razorpay secrets.',
    });
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = await req.json();
    const action = String(body?.action || '').trim();

    if (action === 'create_order') {
      const bookingCode = String(body?.booking_code || '').trim().toUpperCase();

      const { data: booking, error: bookingError } = await supabaseAdmin
        .from('bookings')
        .select('id, booking_code, customer_id, auth_user_id, remaining_amount, status, guest_name_snapshot')
        .eq('booking_code', bookingCode)
        .maybeSingle();

      if (bookingError) {
        console.error('[razorpay-payment] Booking lookup failed.', bookingError);
        return jsonResponse(req, 500, { message: 'Booking payment could not be initialized.' });
      }
      if (!booking) return jsonResponse(req, 404, { message: 'Booking not found' });
      if (['Cancelled', 'Rejected'].includes(booking.status)) {
        return jsonResponse(req, 400, { message: `Booking is ${booking.status}` });
      }
      if (!['Approved', 'Reserved', 'Checked-In', 'Checked-Out'].includes(booking.status)) {
        return jsonResponse(req, 409, { message: 'Payment is available only after reception approves the booking.' });
      }

      let access;
      try {
        access = await authorizeBookingAccess(supabaseAdmin, req, booking);
      } catch (error) {
        console.error('[razorpay-payment] Booking authorization lookup failed.', error);
        return jsonResponse(req, 500, { message: 'Booking payment authorization could not be verified.' });
      }
      if (!access.authenticated) {
        return jsonResponse(req, 401, { message: 'Sign in to the customer account linked to this booking to initiate payment.' });
      }
      if (!access.authorized) return jsonResponse(req, 403, { message: 'Verification failed for booking payment' });

      const dueAmount = Number(booking.remaining_amount || 0);
      if (dueAmount <= 0) return jsonResponse(req, 400, { message: 'No remaining balance due on this booking' });

      const amountPaise = Math.round(dueAmount * 100);
      const { data: activePayment, error: activePaymentError } = await supabaseAdmin
        .from('payments')
        .select('provider_order_id, amount, currency')
        .eq('booking_id', booking.id)
        .eq('provider', 'razorpay')
        .in('status', ['created', 'pending'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (activePaymentError) {
        console.error('[razorpay-payment] Active payment lookup failed.', activePaymentError);
        return jsonResponse(req, 500, { message: 'Payment order could not be initialized.' });
      }
      if (activePayment) {
        if (Math.round(Number(activePayment.amount) * 100) !== amountPaise
          || activePayment.currency !== 'INR'
          || !activePayment.provider_order_id) {
          return jsonResponse(req, 409, { message: 'A prior payment attempt is still open; contact reception before retrying.' });
        }
        return jsonResponse(req, 200, {
          configured: true,
          keyId: RAZORPAY_KEY_ID,
          orderId: activePayment.provider_order_id,
          amountPaise,
          amountInr: dueAmount,
          currency: 'INR',
          bookingCode: booking.booking_code,
          guestName: booking.guest_name_snapshot,
        });
      }

      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          'Authorization': 'Basic ' + btoa(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: booking.booking_code,
          notes: { booking_id: booking.id, booking_code: booking.booking_code },
        }),
      });
      const rzpOrder = await rzpRes.json();
      if (!rzpRes.ok || !rzpOrder?.id) {
        return jsonResponse(req, 502, { message: rzpOrder?.error?.description || 'Failed to initiate Razorpay order' });
      }

      const { error: paymentInsertError } = await supabaseAdmin.from('payments').insert({
        booking_id: booking.id,
        customer_id: booking.customer_id,
        provider: 'razorpay',
        provider_order_id: rzpOrder.id,
        amount: dueAmount,
        currency: 'INR',
        status: 'created',
        idempotency_key: `rzp-order-${rzpOrder.id}`,
      });
      if (paymentInsertError) {
        const { data: racedPayment, error: racedLookupError } = await supabaseAdmin
          .from('payments')
          .select('provider_order_id, amount, currency')
          .eq('booking_id', booking.id)
          .eq('provider', 'razorpay')
          .in('status', ['created', 'pending'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!racedLookupError && racedPayment
          && Math.round(Number(racedPayment.amount) * 100) === amountPaise
          && racedPayment.currency === 'INR'
          && racedPayment.provider_order_id) {
          return jsonResponse(req, 200, {
            configured: true,
            keyId: RAZORPAY_KEY_ID,
            orderId: racedPayment.provider_order_id,
            amountPaise,
            amountInr: dueAmount,
            currency: 'INR',
            bookingCode: booking.booking_code,
            guestName: booking.guest_name_snapshot,
          });
        }
        console.error('[razorpay-payment] Payment order persistence failed.', paymentInsertError);
        return jsonResponse(req, 500, { message: 'Payment order could not be recorded. Please retry or contact reception.' });
      }

      return jsonResponse(req, 200, {
        configured: true,
        keyId: RAZORPAY_KEY_ID,
        orderId: rzpOrder.id,
        amountPaise,
        amountInr: dueAmount,
        currency: 'INR',
        bookingCode: booking.booking_code,
        guestName: booking.guest_name_snapshot,
      });
    }

    if (action === 'verify_payment') {
      const orderId = String(body?.razorpay_order_id || '').trim();
      const paymentId = String(body?.razorpay_payment_id || '').trim();
      const signature = String(body?.razorpay_signature || '').trim();

      if (!orderId || !paymentId || !signature) {
        return jsonResponse(req, 400, { message: 'Missing Razorpay verification payload' });
      }

      if (!await verifyRazorpaySignature(RAZORPAY_KEY_SECRET, orderId, paymentId, signature)) {
        return jsonResponse(req, 400, { message: 'Payment signature verification failed' });
      }

      const { data: existingPay, error: paymentLookupError } = await supabaseAdmin
        .from('payments')
        .select('id, booking_id, provider, provider_order_id, provider_payment_id, amount, currency, status')
        .eq('provider_order_id', orderId)
        .maybeSingle();

      if (paymentLookupError) {
        console.error('[razorpay-payment] Payment lookup failed.', paymentLookupError);
        return jsonResponse(req, 500, { message: 'Payment verification could not be completed.' });
      }
      if (!existingPay) return jsonResponse(req, 404, { message: 'Payment order record not found' });
      if (existingPay.provider !== 'razorpay' || existingPay.provider_order_id !== orderId) {
        return jsonResponse(req, 400, { message: 'Payment order does not match the stored payment record' });
      }
      if (!['created', 'pending', 'captured'].includes(existingPay.status)) {
        return jsonResponse(req, 409, { message: 'This payment order is no longer eligible for verification.' });
      }

      const { data: booking, error: bookingLookupError } = await supabaseAdmin
        .from('bookings')
        .select('id, auth_user_id')
        .eq('id', existingPay.booking_id)
        .maybeSingle();
      if (bookingLookupError) {
        console.error('[razorpay-payment] Payment booking lookup failed.', bookingLookupError);
        return jsonResponse(req, 500, { message: 'Payment verification could not be completed.' });
      }
      if (!booking) return jsonResponse(req, 404, { message: 'Payment booking not found' });
      let access;
      try {
        access = await authorizeBookingAccess(supabaseAdmin, req, booking);
      } catch (error) {
        console.error('[razorpay-payment] Verification authorization lookup failed.', error);
        return jsonResponse(req, 500, { message: 'Payment verification authorization could not be checked.' });
      }
      if (!access.authenticated) return jsonResponse(req, 401, { message: 'A valid customer or staff session is required.' });
      if (!access.authorized) return jsonResponse(req, 403, { message: 'Payment verification is not authorized for this booking.' });

      const providerPaymentRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        headers: {
          'Authorization': 'Basic ' + btoa(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`),
        },
      });
      const providerPayment = await providerPaymentRes.json();
      if (!providerPaymentRes.ok
        || !matchesRazorpayPayment(paymentId, providerPayment, {
          orderId,
          amountPaise: Math.round(Number(existingPay.amount) * 100),
          currency: existingPay.currency,
        })) {
        return jsonResponse(req, 400, { message: 'Provider payment details do not match the stored order' });
      }

      if (existingPay.status === 'captured') {
        if (existingPay.provider_payment_id !== paymentId) {
          return jsonResponse(req, 409, { message: 'This order was already finalized with a different payment' });
        }
        return jsonResponse(req, 200, { verified: true, duplicate: true });
      }

      const { data: finData, error: finErr } = await supabaseAdmin.rpc('finalize_gateway_payment_tx', {
        p_payment_id: existingPay.id,
        p_provider_payment_id: paymentId,
        p_signature: signature,
        p_order_id: orderId,
      });

      if (finErr) {
        return jsonResponse(req, 400, { message: finErr.message });
      }

      return jsonResponse(req, 200, {
        verified: true,
        transactionCode: finData?.transactionCode,
        bookingCode: finData?.bookingCode,
        paymentStatus: finData?.paymentStatus,
        remainingAmount: finData?.remainingAmount,
      });
    }

    return jsonResponse(req, 400, { message: `Unsupported action: ${action}` });
  } catch (err) {
    console.error('[razorpay-payment error]', err);
    return jsonResponse(req, 500, { message: 'Payment processing error' });
  }
});
