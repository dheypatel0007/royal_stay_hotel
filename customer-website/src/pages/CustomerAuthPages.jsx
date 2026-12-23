import React, { useEffect, useState, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogIn, UserPlus, KeyRound, CalendarCheck2, LogOut, XCircle, RefreshCw, CreditCard } from 'lucide-react';
import { useHotel } from '../context/HotelContext';
import { supabase } from '../lib/supabaseClient';
import { formatDateShort, formatMoney, requestBookingCancellation } from '../lib/hotelApi';
import { startVerifiedOnlinePayment } from '../lib/razorpayCheckout';

export function CustomerLoginPage() {
  const { customerUser } = useHotel();
  const location = useLocation();
  const navigate = useNavigate();
  const [mode, setMode] = useState(location.pathname === '/register' ? 'signup' : 'login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (customerUser) navigate('/account', { replace: true });
  }, [customerUser, navigate]);

  useEffect(() => {
    setMode(location.pathname === '/register' ? 'signup' : 'login');
    setError('');
    setMessage('');
  }, [location.pathname]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (err) throw err;
        navigate('/account');
      } else if (mode === 'signup') {
        if (fullName.trim().length < 2) throw new Error('Full name is required.');
        if (password.length < 8) throw new Error('Password must be at least 8 characters.');
        const { error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: fullName.trim() } },
        });
        if (err) throw err;
        setMessage('Account created! Please check your email inbox to confirm your email before signing in.');
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/login`,
        });
        if (err) throw err;
        setMessage('Password reset instructions sent to your registered email address.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-lg p-7 space-y-5">
        <div className="flex gap-2 p-1 rounded-xl bg-cream-100">
          <button type="button" onClick={() => { navigate('/login'); setMode('login'); setError(''); setMessage(''); }} className={`flex-1 py-2 rounded-lg text-xs font-bold ${mode === 'login' ? 'bg-navy-900 text-white' : 'text-slate-600'}`}>
            Guest Sign In
          </button>
          <button type="button" onClick={() => { navigate('/register'); setMode('signup'); setError(''); setMessage(''); }} className={`flex-1 py-2 rounded-lg text-xs font-bold ${mode === 'signup' ? 'bg-navy-900 text-white' : 'text-slate-600'}`}>
            Create Account
          </button>
        </div>

        <h1 className="font-serif text-2xl font-bold text-navy-900">
          {mode === 'login' ? 'Customer Account' : mode === 'signup' ? 'Register Guest Profile' : 'Reset Password'}
        </h1>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}
        {message && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{message}</div>}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Full Name</label>
              <input className="input-luxury" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </div>
          )}
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Email Address</label>
            <input type="email" className="input-luxury" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          {mode !== 'forgot' && (
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Password</label>
              <input type="password" className="input-luxury" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
          )}
          <button type="submit" disabled={loading} className="btn-navy w-full py-2.5 text-xs">
            {mode === 'login' ? <LogIn className="w-4 h-4" /> : mode === 'signup' ? <UserPlus className="w-4 h-4" /> : <KeyRound className="w-4 h-4" />}
            {loading ? 'Processing...' : mode === 'login' ? 'Sign In' : mode === 'signup' ? 'Create Account' : 'Send Reset Email'}
          </button>
        </form>

        {mode === 'login' && (
          <div className="flex justify-between items-center text-xs pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setMode('forgot')} className="text-navy-800 font-semibold hover:underline">
              Forgot Password?
            </button>
            <Link to="/track-booking" className="text-gold-600 font-semibold hover:underline">
              Track without account &rarr;
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export function CustomerAccountPage() {
  const { hotel, customerUser, signOutCustomer, customerAccountError } = useHotel();
  const navigate = useNavigate();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [cancellingId, setCancellingId] = useState('');
  const [payingId, setPayingId] = useState('');
  const bookingEnabled = hotel.online_booking_enabled !== false;

  const loadMyBookings = useCallback(async () => {
    if (!customerUser) {
      setBookings([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { data, error: queryError } = await supabase
        .from('bookings')
        .select('*')
        .order('created_at', { ascending: false });
      if (queryError) throw queryError;
      setBookings(data || []);
    } catch (loadError) {
      setBookings([]);
      setError(loadError.message || 'Unable to load your booking history.');
    } finally {
      setLoading(false);
    }
  }, [customerUser]);

  useEffect(() => {
    if (!customerUser) {
      navigate('/login');
      return;
    }
    loadMyBookings();

    const ch = supabase
      .channel(`cust-bks-${customerUser.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings', filter: `auth_user_id=eq.${customerUser.id}` }, () => {
        loadMyBookings();
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Live updates are unavailable. Use Refresh to check your bookings again.');
        }
      });
    return () => {
      supabase.removeChannel(ch);
    };
  }, [customerUser, navigate, loadMyBookings]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-sm">
        <div className="min-w-0">
          <div className="text-xs font-bold uppercase tracking-wider text-gold-600">Guest Account</div>
          <h1 className="font-serif text-2xl font-bold text-navy-900 truncate">{customerUser?.user_metadata?.full_name || customerUser?.email}</h1>
          <p className="text-xs text-slate-500 break-all">{customerUser?.email}</p>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <Link to={bookingEnabled ? '/book' : '/contact'} className="btn-gold flex-1 sm:flex-none text-xs">
            <CalendarCheck2 className="w-4 h-4" /> {bookingEnabled ? 'New Booking' : 'Contact Front Desk'}
          </Link>
          <button type="button" onClick={loadMyBookings} disabled={loading} className="btn-outline-navy flex-1 sm:flex-none text-xs" aria-label="Refresh booking history">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button type="button" onClick={signOutCustomer} className="btn-outline-navy flex-1 sm:flex-none text-xs"><LogOut className="w-4 h-4" /> Sign Out</button>
        </div>
      </div>

      {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}
      {customerAccountError && <div role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">{customerAccountError}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{notice}</div>}

      <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-slate-100 font-serif font-bold text-lg text-navy-900">
          Your Booking History ({bookings.length})
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading your reservations...</div>
        ) : bookings.length === 0 ? (
          <div className="p-10 text-center space-y-3 text-sm text-slate-500">
            <p>No bookings linked to your account yet.</p>
            <Link to="/book" className="btn-navy text-xs">Book Your First Stay</Link>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {bookings.map((b) => (
              <div key={b.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-extrabold text-sm text-navy-900">{b.booking_code}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-cream-100 border border-cream-200 font-bold text-navy-900">{b.status}</span>
                  </div>
                  <div className="text-slate-600 break-words">
                    {b.room_type} ({b.ac_type}) {b.room_number ? `• Room ${b.room_number}` : ''} &bull; {formatDateShort(b.check_in_date)} &rarr; {formatDateShort(b.expected_check_out_date)}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 sm:gap-4 w-full sm:w-auto">
                  <div className="text-right">
                    <div className="font-extrabold text-sm text-navy-900">{formatMoney(b.total_amount, hotel.currency_symbol)}</div>
                    <div className="text-slate-500">Status: {b.payment_status}</div>
                  </div>
                  {['Approved', 'Reserved', 'Checked-In', 'Checked-Out'].includes(b.status) && Number(b.remaining_amount) > 0 && (
                    <button
                      type="button"
                      disabled={payingId === b.id}
                      onClick={async () => {
                        setError('');
                        setNotice('');
                        setPayingId(b.id);
                        try {
                          const res = await startVerifiedOnlinePayment({
                            bookingCode: b.booking_code,
                            hotelName: hotel.hotel_name || 'ROYAL STAY HOTEL',
                            customerEmail: customerUser?.email || b.guest_email_snapshot || '',
                            customerMobile: b.guest_mobile_snapshot || '',
                          });
                          if (res.status === 'verified') {
                            setNotice(`Payment verified for ${b.booking_code} (${res.verification?.transactionCode || 'Confirmed'}).`);
                            await loadMyBookings();
                          } else {
                            setNotice(res.message);
                          }
                        } catch (payError) {
                          setError(payError.message || 'Unable to process online payment.');
                        } finally {
                          setPayingId('');
                        }
                      }}
                      className="btn-gold py-1.5 px-3 text-xs"
                    >
                      <CreditCard className="w-3.5 h-3.5" /> {payingId === b.id ? 'Starting...' : 'Pay Online'}
                    </button>
                  )}
                  {['Pending', 'Approved', 'Reserved'].includes(b.status) && (
                    <button
                      type="button"
                      disabled={cancellingId === b.id}
                      onClick={async () => {
                        setError('');
                        setNotice('');
                        setCancellingId(b.id);
                        try {
                          await requestBookingCancellation({ bookingCode: b.booking_code, reason: 'Guest requested cancellation from account' });
                          setNotice(`Cancellation update submitted for ${b.booking_code}`);
                          await loadMyBookings();
                        } catch (cancelError) {
                          setError(cancelError.message || 'Unable to request cancellation.');
                        } finally {
                          setCancellingId('');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-50 inline-flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" /> {cancellingId === b.id ? 'Requesting...' : 'Cancel'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
