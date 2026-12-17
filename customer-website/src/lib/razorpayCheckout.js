import { initiateRazorpayOrder, verifyRazorpayPayment } from './hotelApi';

let checkoutScriptPromise = null;

function loadRazorpayScript() {
  if (typeof window !== 'undefined' && window.Razorpay) {
    return Promise.resolve(window.Razorpay);
  }
  if (!checkoutScriptPromise) {
    checkoutScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => {
        if (window.Razorpay) resolve(window.Razorpay);
        else reject(new Error('Razorpay Checkout failed to initialize.'));
      };
      script.onerror = () => {
        checkoutScriptPromise = null;
        reject(new Error('Unable to load Razorpay Checkout script.'));
      };
      document.head.appendChild(script);
    });
  }
  return checkoutScriptPromise;
}

/**
 * Initiates a server-side Razorpay order and verifies signature + capture on the backend.
 * Never marks a booking as Paid purely on client state.
 */
export async function startVerifiedOnlinePayment({ bookingCode, hotelName = 'ROYAL STAY HOTEL', customerEmail = '', customerMobile = '' }) {
  const order = await initiateRazorpayOrder({ bookingCode });
  if (!order?.configured || !order?.orderId || !order?.keyId) {
    return {
      status: 'unconfigured',
      message: order?.message || 'Online payment is not enabled yet. Please pay at the hotel reception desk.',
    };
  }

  const RazorpayCtor = await loadRazorpayScript();

  return new Promise((resolve, reject) => {
    const rzp = new RazorpayCtor({
      key: order.keyId,
      amount: order.amountPaise,
      currency: order.currency || 'INR',
      name: hotelName,
      description: `Booking ${order.bookingCode || bookingCode}`,
      order_id: order.orderId,
      prefill: {
        name: order.guestName || '',
        email: customerEmail || '',
        contact: customerMobile || '',
      },
      theme: { color: '#0D1F3C' },
      modal: {
        ondismiss: () => resolve({ status: 'dismissed', message: 'Payment window closed before completion.' }),
      },
      handler: async (response) => {
        try {
          const verified = await verifyRazorpayPayment({
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
          });
          resolve({ status: 'verified', verification: verified });
        } catch (err) {
          reject(err);
        }
      },
    });
    rzp.on('payment.failed', (resp) => {
      reject(new Error(resp?.error?.description || 'Payment failed or was declined by the gateway.'));
    });
    rzp.open();
  });
}
