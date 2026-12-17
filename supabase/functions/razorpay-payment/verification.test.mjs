import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyRazorpaySignature, matchesRazorpayPayment } from './verification.mjs';

const secret = 'test-secret-not-a-production-credential';
const orderId = 'order_test_123';
const paymentId = 'pay_test_456';
const expected = { orderId, amountPaise: 240000, currency: 'INR' };
const captured = {
  id: paymentId,
  order_id: orderId,
  status: 'captured',
  amount: 240000,
  currency: 'INR',
};

async function signatureFor(order, payment) {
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
    new TextEncoder().encode(`${order}|${payment}`),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

test('accepts a valid Razorpay HMAC signature', async () => {
  const signature = await signatureFor(orderId, paymentId);
  assert.equal(await verifyRazorpaySignature(secret, orderId, paymentId, signature), true);
});

test('rejects an invalid Razorpay HMAC signature', async () => {
  assert.equal(await verifyRazorpaySignature(secret, orderId, paymentId, '0'.repeat(64)), false);
  assert.equal(await verifyRazorpaySignature(secret, orderId, paymentId, 'not-a-signature'), false);
});

test('accepts only a captured payment matching id, order, amount, and currency', () => {
  assert.equal(matchesRazorpayPayment(paymentId, captured, expected), true);
  assert.equal(matchesRazorpayPayment('pay_other', captured, expected), false);
  assert.equal(matchesRazorpayPayment(paymentId, { ...captured, order_id: 'order_other' }, expected), false);
  assert.equal(matchesRazorpayPayment(paymentId, { ...captured, amount: 1 }, expected), false);
  assert.equal(matchesRazorpayPayment(paymentId, { ...captured, currency: 'USD' }, expected), false);
  assert.equal(matchesRazorpayPayment(paymentId, { ...captured, status: 'authorized' }, expected), false);
});
