import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, ShieldCheck, XCircle, RefreshCw, CreditCard } from 'lucide-react';
import { useHotel } from '../context/HotelContext';
import { supabase } from '../lib/supabaseClient';
import { formatDateShort, formatMoney, requestBookingCancellation, trackBookingSecure } from '../lib/hotelApi';
import { startVerifiedOnlinePayment } from '../lib/razorpayCheckout';

export default function TrackBookingPage() {
  const { hotel, customerUser } = useHotel();
  const [searchParams] = useSearchParams();
  const [bookingCode, setBookingCode] = useState(searchParams.get('code') || '');
  const [contact, setContact] = useState('');
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [paying, setPaying] = useState(false);
  const [notice, setNotice] = useState('');

  async function lookupBooking(e) {
    if (e) e.preventDefault();
    setError('');
    setNotice('');
    setBooking(null);
    setLoading(true);
    try {
      const data = await trackBookingSecure(bookingCode.trim(), contact.trim());
      setBooking(data);
    } catch (err) {
      setBooking(null);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!booking?.id || !contact) return;
    let active = true;
    const refreshStatus = async () => {
      try {
        const latest = await trackBookingSecure(booking.booking_code, contact.trim());
        if (active) setBooking(latest);
      } catch (refreshError) {
        if (active) setError(`Unable to refresh booking status: ${refreshError.message}`);
      }
    };
    const ch = supabase
      .channel(`track-${booking.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bookings', filter: `id=eq.${booking.id}` }, refreshStatus)
      .subscribe();
    const intervalId = window.setInterval(refreshStatus, 30_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      supabase.removeChannel(ch);
    };
  }, [booking?.id, booking?.booking_code, contact]);

  async function handleRequestCancel() {
    if (!booking) return;
    setCancelling(true);
    setError('');
    setNotice('');
    try {
      const res = await requestBookingCancellation({
        bookingCode: booking.booking_code,
        contact: contact.trim(),
        reason: cancelReason.trim(),
      });
      setNotice(`Booking status updated to: ${res.status}`);
      const refreshed = await trackBookingSecure(booking.booking_code, contact.trim());
      setBooking(refreshed);
    } catch (err) {
      setError(err.message);
    } finally {
      setCancelling(false);
    }
  }

  async function handleOnlinePayment() {
    if (!booking || paying) return;
    setPaying(true);
    setError('');
    setNotice('');
    try {
      const result = await startVerifiedOnlinePayment({
        bookingCode: booking.booking_code,
        hotelName: hotel.hotel_name || 'ROYAL STAY HOTEL',
        customerEmail: customerUser?.email || '',
        customerMobile: contact.trim(),
      });
      if (result.status === 'verified') {
        setNotice(`Payment verified server-side (${result.verification?.transactionCode || 'Confirmed'}).`);
        const refreshed = await trackBookingSecure(booking.booking_code, contact.trim());
        setBooking(refreshed);
      } else {
        setNotice(result.message);
      }
    } catch (err) {
      setError(err.message || 'Unable to process online payment.');
    } finally {
      setPaying(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div>
        <div className="text-xs font-bold uppercase tracking-[0.2em] text-gold-600">Secure Verification</div>
        <h1 className="font-serif text-3xl font-bold text-navy-900 mt-1">Track or Cancel Your Booking</h1>
        <p className="text-sm text-slate-600 mt-1">
          Enter both your Booking Reference and registered Mobile Number or Email to view live status securely.
        </p>
      </div>

      <form onSubmit={lookupBooking} className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
        <div className="min-w-0">
          <label className="text-xs font-bold text-slate-700 block mb-1">Booking Reference</label>
          <input className="input-luxury font-mono uppercase" placeholder="e.g. BK-20261211-0001" value={bookingCode} onChange={(e) => setBookingCode(e.target.value)} required />
        </div>
        <div className="min-w-0">
          <label className="text-xs font-bold text-slate-700 block mb-1">Registered Mobile or Email</label>
          <input className="input-luxury" placeholder="Mobile or Email" value={contact} onChange={(e) => setContact(e.target.value)} required />
        </div>
        <button type="submit" disabled={loading} className="btn-navy w-full">
          <Search className="w-4 h-4" /> {loading ? 'Verifying...' : 'Track Booking'}
        </button>
      </form>

      {error && <div role="alert" className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}
      {notice && <div role="status" className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{notice}</div>}

      {booking && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-md space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <div className="font-mono text-lg font-extrabold text-navy-900">{booking.booking_code}</div>
              <div className="text-xs text-slate-500">Guest: <b>{booking.guest_name}</b></div>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-3 py-1 rounded-full bg-navy-900 text-gold-300 text-xs font-bold">{booking.status}</span>
              <button type="button" onClick={() => lookupBooking()} className="p-2 rounded-lg border border-slate-200 text-slate-600" title="Refresh"><RefreshCw className="w-4 h-4" /></button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="break-words"><span className="text-slate-500 block">Room Type</span><b>{booking.room_type} ({booking.ac_type})</b></div>
            <div className="break-words"><span className="text-slate-500 block">Assigned Room</span><b>{booking.room_number ? `Room ${booking.room_number}` : 'Pending Reception'}</b></div>
            <div><span className="text-slate-500 block">Check-In</span><b>{formatDateShort(booking.check_in_date)}</b></div>
            <div><span className="text-slate-500 block">Check-Out</span><b>{formatDateShort(booking.expected_check_out_date)}</b></div>
          </div>

          <div className="bg-cream-50 border border-cream-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div>Total: <b>{formatMoney(booking.total_amount, hotel.currency_symbol)}</b></div>
            <div>Paid: <b className="text-emerald-700">{formatMoney(booking.paid_amount, hotel.currency_symbol)}</b></div>
            <div>Balance: <b className="text-navy-900">{formatMoney(booking.remaining_amount, hotel.currency_symbol)}</b></div>
            <div>Payment Status: <b>{booking.payment_status}</b></div>
            {['Approved', 'Reserved', 'Checked-In', 'Checked-Out'].includes(booking.status) && Number(booking.remaining_amount) > 0 && (
              customerUser ? (
                <button
                  type="button"
                  disabled={paying}
                  onClick={handleOnlinePayment}
                  className="btn-gold py-2 px-3.5 text-xs"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  {paying ? 'Initializing Payment...' : 'Pay Balance Online'}
                </button>
              ) : (
                <span className="text-[11px] text-slate-600">
                  Pay at hotel desk, or sign in to Guest Account to pay online when enabled.
                </span>
              )
            )}
          </div>

          {booking.rejection_reason && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
              Reception Note: {booking.rejection_reason}
            </div>
          )}

          {['Pending', 'Approved', 'Reserved'].includes(booking.status) && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <label className="text-xs font-bold text-slate-700 block">Need to cancel?</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input className="input-luxury flex-1" placeholder="Optional cancellation reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
                <button type="button" onClick={handleRequestCancel} disabled={cancelling} className="min-h-[44px] w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 inline-flex items-center gap-1.5">
                  <XCircle className="w-4 h-4" /> {cancelling ? 'Sending...' : 'Request Cancellation'}
                </button>
              </div>
            </div>
          )}

          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-gold-600" />
            Status is checked securely every 30 seconds and also refreshes on authorized Realtime updates.
          </div>
        </div>
      )}
    </div>
  );
}
