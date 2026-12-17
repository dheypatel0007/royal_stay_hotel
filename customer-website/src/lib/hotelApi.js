import { supabase, publicBucketUrl } from './supabaseClient';

export function todayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function addDaysIST(days = 1, baseIso = todayIST()) {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function formatMoney(amount, symbol = '₹') {
  return `${symbol}${(Number(amount) || 0).toLocaleString('en-IN')}`;
}

export function formatDateShort(d) {
  if (!d) return '-';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export async function fetchPublicHotelOverview() {
  const results = await Promise.all([
    supabase.from('public_hotel_info').select('*').limit(1).maybeSingle(),
    supabase.from('room_types').select('*').eq('is_active', true).order('base_price_per_night', { ascending: true }),
    supabase.from('room_images').select('*').order('is_primary', { ascending: false }).order('display_order', { ascending: true }),
    supabase.from('hotel_facilities').select('*').eq('is_active', true).order('display_order', { ascending: true }),
    supabase.from('hotel_gallery').select('*').eq('is_published', true).order('display_order', { ascending: true }),
    supabase.from('hotel_reviews').select('*').eq('is_published', true).order('created_at', { ascending: false }),
  ]);
  const failedResult = results.find(({ error }) => error);
  if (failedResult?.error) {
    throw new Error(`Unable to load public hotel information: ${failedResult.error.message}`);
  }
  const [
    { data: info },
    { data: roomTypes },
    { data: roomImages },
    { data: facilities },
    { data: gallery },
    { data: reviews },
  ] = results;

  return {
    hotel: info || {
      hotel_name: 'ROYAL STAY HOTEL',
      tagline: 'Your Comfort, Our Royal Hospitality.',
      currency_symbol: '₹',
      check_in_time: '12:00',
      check_out_time: '11:00',
      online_booking_enabled: false,
    },
    roomTypes: (roomTypes || []).map((rt) => ({
      ...rt,
      images: (roomImages || [])
        .filter((img) => img.room_type_id === rt.id)
        .map((img) => ({ ...img, url: publicBucketUrl(img.storage_bucket, img.storage_path) })),
    })),
    facilities: facilities || [],
    gallery: (gallery || []).map((g) => ({
      ...g,
      url: publicBucketUrl(g.storage_bucket, g.storage_path),
    })),
    reviews: reviews || [],
  };
}

export async function checkAvailability({ checkInDate, checkOutDate, adults = 1, children = 0 }) {
  const { data, error } = await supabase.rpc('get_available_room_options', {
    p_check_in: checkInDate,
    p_check_out: checkOutDate,
    p_adults: Number(adults) || 1,
    p_children: Number(children) || 0,
  });
  if (error) throw new Error(error.message);
  return (data || []).map((item) => ({
    ...item,
    primary_image_url: item.primary_image_path ? publicBucketUrl('room-images', item.primary_image_path) : '',
  }));
}

export async function submitOnlineBooking(payload) {
  const { data, error } = await supabase.rpc('submit_online_booking_request', {
    p_payload: payload,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function trackBookingSecure(bookingCode, contact) {
  const { data, error } = await supabase.rpc('track_booking_secure', {
    p_booking_code: bookingCode,
    p_contact: contact,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function requestBookingCancellation({ bookingCode, contact = '', reason = '' }) {
  const { data, error } = await supabase.rpc('request_booking_cancellation', {
    p_booking_code: bookingCode,
    p_contact: contact,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
  return data;
}

async function invokePaymentFunction(body) {
  const { data, error } = await supabase.functions.invoke('razorpay-payment', { body });
  if (error) {
    let detail = null;
    try {
      if (error.context && typeof error.context.json === 'function') {
        detail = await error.context.json();
      }
    } catch {
      detail = null;
    }
    const err = new Error(detail?.message || error.message || 'Payment service unavailable.');
    if (detail && typeof detail === 'object') {
      err.configured = detail.configured;
    }
    throw err;
  }
  return data;
}

export async function initiateRazorpayOrder({ bookingCode }) {
  return invokePaymentFunction({ action: 'create_order', booking_code: bookingCode });
}

export async function verifyRazorpayPayment(payload) {
  return invokePaymentFunction({ action: 'verify_payment', ...payload });
}
