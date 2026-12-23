import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Calendar, CheckCircle2, ShieldCheck, ArrowRight, Loader2 } from 'lucide-react';
import { useHotel } from '../context/HotelContext';
import { addDaysIST, checkAvailability, formatMoney, submitOnlineBooking, todayIST } from '../lib/hotelApi';
import lobbyHeroImg from '../assets/hotel-lobby-bg.jpg';

function validDateParam(value, fallback) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : fallback;
}

function boundedIntegerParam(value, fallback, min, max) {
  if (!value || !/^\d+$/.test(value)) return fallback;
  const parsed = Number(value);
  return parsed >= min && parsed <= max ? parsed : fallback;
}

function requiredRoomsFor(option, adults, children) {
  const maxAdults = Math.max(1, Number(option.max_adults) || 1);
  const maxChildren = Math.max(0, Number(option.max_children) || 0);
  const maxGuests = Math.max(1, Number(option.max_guests) || 1);
  if (children > 0 && maxChildren === 0) return Number.POSITIVE_INFINITY;
  return Math.max(
    1,
    Math.ceil(adults / maxAdults),
    children > 0 ? Math.ceil(children / maxChildren) : 0,
    Math.ceil((adults + children) / maxGuests)
  );
}

export default function BookingPage() {
  const { hotel, customerUser, loadingSite, siteError, refreshSite } = useHotel();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const initialCheckIn = validDateParam(searchParams.get('checkIn'), todayIST());
  const initialCheckOut = validDateParam(searchParams.get('checkOut'), addDaysIST(1, initialCheckIn));
  const [checkInDate, setCheckInDate] = useState(initialCheckIn);
  const [checkOutDate, setCheckOutDate] = useState(initialCheckOut > initialCheckIn ? initialCheckOut : addDaysIST(1, initialCheckIn));
  const [adults, setAdults] = useState(boundedIntegerParam(searchParams.get('adults'), 2, 1, 6));
  const [children, setChildren] = useState(boundedIntegerParam(searchParams.get('children'), 0, 0, 4));
  const [roomsRequested, setRoomsRequested] = useState(boundedIntegerParam(searchParams.get('rooms'), 1, 1, 4));

  const [options, setOptions] = useState([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState('');

  const [fullName, setFullName] = useState(customerUser?.user_metadata?.full_name || '');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState(customerUser?.email || '');
  const [specialRequests, setSpecialRequests] = useState('');

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKey = useMemo(() => `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, []);

  function invalidateAvailability() {
    setOptions([]);
    setSelectedRoomTypeId('');
    setStep(1);
    setError('');
  }

  async function loadOptions() {
    setError('');
    setOptions([]);
    setSelectedRoomTypeId('');
    setStep(1);
    if (checkInDate < todayIST() || checkOutDate <= checkInDate) {
      setError('Choose a valid check-in date and a later check-out date.');
      return;
    }
    setLoadingOptions(true);
    try {
      const res = await checkAvailability({ checkInDate, checkOutDate, adults, children });
      setOptions(res);
      const preferredCode = searchParams.get('roomType');
      const suitable = (option) =>
        Number(option.available_count) >= roomsRequested
        && requiredRoomsFor(option, adults, children) <= roomsRequested;
      const match = preferredCode
        ? res.find((option) => option.code === preferredCode && suitable(option))
        : null;
      if (match) {
        setSelectedRoomTypeId(match.room_type_id);
        setStep(3);
      } else {
        setStep(2);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingOptions(false);
    }
  }

  useEffect(() => {
    if (!loadingSite && !siteError && hotel.online_booking_enabled !== false) {
      loadOptions();
    }
  }, [loadingSite, siteError, hotel.online_booking_enabled]);

  const selectedOption = options.find((o) => o.room_type_id === selectedRoomTypeId);

  async function handleConfirmSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setError('');

    if (
      !selectedOption
      || Number(selectedOption.available_count) < roomsRequested
      || requiredRoomsFor(selectedOption, adults, children) > roomsRequested
    ) {
      setError('The selected rooms cannot accommodate your party for these dates. Check availability again.');
      return;
    }
    if (fullName.trim().length < 2) {
      setError('Please enter guest full name.');
      return;
    }
    if (!/^\d{10,13}$/.test(mobile.replace(/\D/g, ''))) {
      setError('Please enter a valid 10 to 13 digit mobile number.');
      return;
    }

    setSubmitting(true);
    try {
      const confirmation = await submitOnlineBooking({
        check_in_date: checkInDate,
        check_out_date: checkOutDate,
        room_type_id: selectedRoomTypeId,
        rooms_requested: roomsRequested,
        adults,
        children,
        full_name: fullName.trim(),
        mobile: mobile.trim(),
        email: email.trim(),
        special_requests: specialRequests.trim(),
        idempotency_key: idempotencyKey,
      });
      sessionStorage.setItem('rsh_last_booking', JSON.stringify(confirmation));
      navigate('/booking-confirmation', { state: { confirmation, contact: mobile.trim() || email.trim() } });
    } catch (err) {
      setError(err.message || 'Unable to submit booking request.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingSite) {
    return <div role="status" className="mx-auto max-w-3xl px-4 py-16 text-center text-sm text-slate-600">Loading hotel booking information...</div>;
  }

  if (siteError || hotel.online_booking_enabled === false) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-serif text-3xl font-bold text-navy-900">
          {siteError ? 'Booking Information Unavailable' : 'Online Reservations Temporarily Paused'}
        </h1>
        <p className="text-sm text-slate-600">
          {siteError
            ? `We could not verify current hotel settings (${siteError}). Please retry or contact reception.`
            : `Please contact our reception desk directly${hotel.contact ? ` at ${hotel.contact}` : ''} for room availability.`}
        </p>
        {siteError && <button type="button" onClick={refreshSite} className="btn-outline-navy">Retry</button>}
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.2em] text-gold-600">Direct Reservation</div>
          <h1 className="font-serif text-3xl font-bold text-navy-900 mt-1">Book Your Stay</h1>
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold">
          {[
            { n: 1, label: 'Dates & Guests' },
            { n: 2, label: 'Select Room' },
            { n: 3, label: 'Guest Details & Confirm' },
          ].map((s) => (
            <span
              key={s.n}
              className={`px-3 py-1.5 rounded-full border ${
                step === s.n ? 'bg-navy-900 text-gold-300 border-navy-900' : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {s.n}. {s.label}
            </span>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium">{error}</div>
      )}

      {/* STEP 1 */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-5">
        <h2 className="font-serif text-xl font-bold text-navy-900 flex items-center gap-2">
          <Calendar className="w-5 h-5 text-gold-600 shrink-0" /> Step 1: Select Dates &amp; Guests
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="min-w-0">
            <label className="text-xs font-bold text-slate-600 block mb-1">Check-In Date</label>
            <input
              type="date"
              min={todayIST()}
              required
              className="input-luxury"
              value={checkInDate}
              onChange={(e) => {
                const v = e.target.value;
                setCheckInDate(v);
                if (checkOutDate <= v) setCheckOutDate(addDaysIST(1, v));
                invalidateAvailability();
              }}
            />
          </div>
          <div className="min-w-0">
            <label className="text-xs font-bold text-slate-600 block mb-1">Check-Out Date</label>
            <input type="date" min={addDaysIST(1, checkInDate)} className="input-luxury" value={checkOutDate} required onChange={(e) => { setCheckOutDate(e.target.value); invalidateAvailability(); }} />
          </div>
          <div className="min-w-0">
            <label className="text-xs font-bold text-slate-600 block mb-1">Adults</label>
            <select className="input-luxury" value={adults} onChange={(e) => { setAdults(Number(e.target.value)); invalidateAvailability(); }}>
              {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="min-w-0">
            <label className="text-xs font-bold text-slate-600 block mb-1">Children</label>
            <select className="input-luxury" value={children} onChange={(e) => { setChildren(Number(e.target.value)); invalidateAvailability(); }}>
              {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="min-w-0 sm:col-span-2 md:col-span-1">
            <label className="text-xs font-bold text-slate-600 block mb-1">Rooms</label>
            <select className="input-luxury" value={roomsRequested} onChange={(e) => { setRoomsRequested(Number(e.target.value)); invalidateAvailability(); }}>
              {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} Room(s)</option>)}
            </select>
          </div>
        </div>
        <button type="button" onClick={loadOptions} disabled={loadingOptions} className="btn-navy w-full sm:w-auto">
          {loadingOptions ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          Check Live Availability <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* STEP 2 */}
      {options.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4">
          <h2 className="font-serif text-xl font-bold text-navy-900">Step 2: Choose Available Room Option</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {options.map((opt) => {
              const requiredRooms = requiredRoomsFor(opt, adults, children);
              const enough = Number(opt.available_count) >= roomsRequested && requiredRooms <= roomsRequested;
              const isSelected = selectedRoomTypeId === opt.room_type_id;
              return (
                <button
                  key={opt.room_type_id}
                  type="button"
                  disabled={!enough}
                  onClick={() => { setSelectedRoomTypeId(opt.room_type_id); setStep(3); }}
                  className={`flex w-full flex-col gap-4 rounded-2xl p-4 text-left border-2 transition-all sm:flex-row sm:p-5 ${
                    isSelected
                      ? 'border-gold-500 bg-cream-50 shadow-md'
                      : enough
                      ? 'border-slate-200 hover:border-navy-700'
                      : 'border-slate-100 bg-slate-50 opacity-60 cursor-not-allowed'
                  }`}
                >
                  <div className="h-40 rounded-xl overflow-hidden bg-navy-900 sm:h-auto sm:min-h-[130px] sm:w-40 sm:shrink-0">
                    <img
                      src={opt.primary_image_url || lobbyHeroImg}
                      alt={opt.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-serif text-lg font-bold text-navy-900">{opt.name}</span>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${enough ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}`}>
                        {!enough && requiredRooms > roomsRequested
                          ? `Select at least ${requiredRooms} room(s)`
                          : `${opt.available_count} free`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{opt.description}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-sm font-bold text-navy-900">
                      <span>{formatMoney(opt.price_per_night, hotel.currency_symbol)} / night</span>
                      <span>
                        {opt.nights} night(s) &times; {roomsRequested} room(s) = {formatMoney(Number(opt.estimated_total) * roomsRequested, hotel.currency_symbol)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {!loadingOptions && !error && options.length === 0 && step === 2 && (
        <div role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No room options can accommodate your party for these dates. Change your dates or guest details and check again.
        </div>
      )}

      {/* STEP 3 & 4 */}
      {selectedOption && (
        <form onSubmit={handleConfirmSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4">
            <h2 className="font-serif text-xl font-bold text-navy-900">Step 3: Guest Details</h2>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Full Name <span className="text-rose-600">*</span></label>
              <input className="input-luxury" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="As printed on government photo ID" required />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Mobile Number <span className="text-rose-600">*</span></label>
                <input className="input-luxury" value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="10-digit mobile number" required />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Email Address (Optional)</label>
                <input type="email" className="input-luxury" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="guest@example.com" />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Special Requests</label>
              <textarea rows={3} className="input-luxury" value={specialRequests} onChange={(e) => setSpecialRequests(e.target.value)} placeholder="Early check-in preference, floor preference, arrival time..." />
            </div>
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-24 bg-navy-900 text-white rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
            <h3 className="font-serif text-xl font-bold text-gold-400">Booking Summary</h3>
            <div className="text-xs space-y-2 border-y border-white/15 py-3">
              <div className="flex justify-between gap-3"><span>Accommodation</span><b className="text-right">{selectedOption.name}</b></div>
              <div className="flex justify-between gap-3"><span>Check-In ({hotel.check_in_time})</span><b className="text-right">{checkInDate}</b></div>
              <div className="flex justify-between gap-3"><span>Check-Out ({hotel.check_out_time})</span><b className="text-right">{checkOutDate}</b></div>
              <div className="flex justify-between gap-3"><span>Rooms / Nights</span><b className="text-right">{roomsRequested} &times; {selectedOption.nights} night(s)</b></div>
              <div className="flex justify-between gap-3"><span>Guests</span><b className="text-right">{adults} Adults, {children} Children</b></div>
              <div className="flex justify-between gap-3"><span>Room Charges</span><b className="text-right">{formatMoney(Number(selectedOption.estimated_room_charges) * roomsRequested, hotel.currency_symbol)}</b></div>
              {Number(selectedOption.estimated_tax) > 0 && (
                <div className="flex justify-between gap-3"><span>Estimated Tax</span><b className="text-right">{formatMoney(Number(selectedOption.estimated_tax) * roomsRequested, hotel.currency_symbol)}</b></div>
              )}
              <div className="flex justify-between gap-3 text-base font-extrabold text-gold-300 pt-2 border-t border-white/15">
                <span>Total Calculated by Server</span>
                <span className="text-right">{formatMoney(Number(selectedOption.estimated_total) * roomsRequested, hotel.currency_symbol)}</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-300 flex items-start gap-1.5">
              <ShieldCheck className="w-4 h-4 text-gold-400 shrink-0" />
              Present valid Government Photo ID at hotel check-in. Prices and room availability are verified atomically in Supabase PostgreSQL.
            </p>
            <button type="submit" disabled={submitting} className="btn-gold w-full py-3">
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {submitting ? 'Submitting Request...' : 'Submit Booking Request'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
