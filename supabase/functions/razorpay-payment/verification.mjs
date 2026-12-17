export async function verifyRazorpaySignature(secret, orderId, paymentId, signature) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${orderId}|${paymentId}`),
  );
  const expected = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  return constantTimeHexEqual(expected, signature);
}

export function matchesRazorpayPayment(paymentId, payment, expected) {
  return payment?.id === paymentId
    && payment?.order_id === expected.orderId
    && payment?.status === 'captured'
    && Number.isSafeInteger(payment?.amount)
    && payment.amount === expected.amountPaise
    && payment?.currency === expected.currency;
}

function constantTimeHexEqual(expected, provided) {
  if (typeof provided !== 'string' || !/^[\da-f]{64}$/i.test(provided)) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ provided.charCodeAt(index);
  }
  return difference === 0;
}
