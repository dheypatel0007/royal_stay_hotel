import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CheckCircle2, Search, ArrowRight } from 'lucide-react';
import { useHotel } from '../context/HotelContext';
import { formatMoney } from '../lib/hotelApi';

export default function BookingConfirmationPage() {
  const { hotel } = useHotel();
  const { state } = useLocation();
  let storedConfirmation = null;
  try {
    const stored = sessionStorage.getItem('rsh_last_booking');
    const parsed = stored ? JSON.parse(stored) : null;
    if (parsed && typeof parsed === 'object' && parsed.booking_code) {
      storedConfirmation = parsed;
    } else if (stored) {
      sessionStorage.removeItem('rsh_last_booking');
    }
  } catch {
    sessionStorage.removeItem('rsh_last_booking');
  }
  const confirmation = state?.confirmation || storedConfirmation;

  if (!confirmation) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-serif text-2xl font-bold text-navy-900">No Recent Booking Found</h1>
        <Link to="/track-booking" className="btn-navy">Track Existing Booking</Link>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-14">
      <div className="bg-white rounded-3xl border border-gold-400/50 shadow-xl p-5 sm:p-8 text-center space-y-6">
        <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-9 h-9" />
        </div>
        <div>
          <span className="text-xs font-bold uppercase tracking-[0.2em] text-gold-600">Booking Reference Generated</span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-navy-900 mt-1">Request Received</h1>
          <p className="text-sm text-slate-600 mt-2">
            Your request has been saved for review by {hotel.hotel_name || 'ROYAL STAY HOTEL'} Reception.
          </p>
        </div>

        <div className="bg-cream-100 border border-cream-200 rounded-2xl p-4 sm:p-5 space-y-2 text-sm">
          <div className="text-xs text-slate-500 uppercase tracking-wider">Booking Reference Code</div>
          <div className="font-mono text-xl sm:text-2xl font-black text-navy-900 tracking-wider break-all">{confirmation.booking_code}</div>
          {Array.isArray(confirmation.booking_codes) && confirmation.booking_codes.length > 1 && (
            <div className="text-xs text-slate-600 break-words">All references: {confirmation.booking_codes.join(', ')}</div>
          )}
          <div className="pt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs">
            <span>Room: <b>{confirmation.room_type_name}</b></span>
            <span>Nights: <b>{confirmation.nights}</b></span>
            <span>Total: <b>{formatMoney(confirmation.total_amount, hotel.currency_symbol)}</b></span>
          </div>
          <div className="pt-1 flex flex-wrap justify-center gap-2">
            <span role="status" className="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold">
              Current Status: {confirmation.status}
            </span>
            <span className="inline-block px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
              Payment: Pay at Hotel Desk or Online after Approval
            </span>
          </div>
        </div>

        <div className="flex flex-wrap justify-center gap-3">
          <Link to={`/track-booking?code=${encodeURIComponent(confirmation.booking_code)}`} className="btn-navy text-xs">
            <Search className="w-4 h-4" /> Track Status Live
          </Link>
          <Link to="/" className="btn-outline-navy text-xs">
            Return Home <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}
