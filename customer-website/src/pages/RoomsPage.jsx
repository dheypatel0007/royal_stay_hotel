import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Users, BedDouble, ArrowRight } from 'lucide-react';
import { useHotel } from '../context/HotelContext';
import { addDaysIST, checkAvailability, formatMoney, todayIST } from '../lib/hotelApi';
import lobbyHeroImg from '../assets/hotel-lobby-bg.jpg';

export default function RoomsPage() {
  const { hotel, roomTypes, loadingSite, siteError } = useHotel();
  const [checkIn, setCheckIn] = useState(todayIST());
  const [checkOut, setCheckOut] = useState(addDaysIST(1));
  const [adults, setAdults] = useState(2);
  const [liveOptions, setLiveOptions] = useState(null);
  const [checking, setChecking] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const bookingEnabled = !loadingSite && !siteError && hotel.online_booking_enabled !== false;

  async function runCheck(ci = checkIn, co = checkOut, ad = adults) {
    setChecking(true);
    setErrMsg('');
    setLiveOptions(null);
    try {
      const data = await checkAvailability({ checkInDate: ci, checkOutDate: co, adults: ad, children: 0 });
      setLiveOptions(data);
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    runCheck();
  }, []);

  const listToRender = liveOptions === null ? roomTypes : liveOptions;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div>
        <div className="text-xs font-bold uppercase tracking-[0.2em] text-gold-600">Stay at Royal Stay</div>
        <h1 className="font-serif text-3xl sm:text-4xl font-bold text-navy-900 mt-1">Our Rooms &amp; Rates</h1>
        <p className="text-sm text-slate-600 mt-1">
          Explore our room options and check live availability for your dates.
        </p>
      </div>

      {/* Live Availability Filter */}
      <form
        onSubmit={(e) => { e.preventDefault(); runCheck(); }}
        className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
      >
        <div className="min-w-0">
          <label className="text-xs font-bold text-slate-600 flex items-center gap-1 mb-1">
            <Calendar className="w-3.5 h-3.5 text-gold-600" /> Check-In
          </label>
          <input
            type="date"
            min={todayIST()}
            value={checkIn}
            onChange={(e) => {
              const v = e.target.value;
              setCheckIn(v);
              if (checkOut <= v) setCheckOut(addDaysIST(1, v));
              setLiveOptions(null);
              setErrMsg('');
            }}
            required
            className="input-luxury"
          />
        </div>
        <div className="min-w-0">
          <label className="text-xs font-bold text-slate-600 mb-1 block">Check-Out</label>
          <input type="date" min={addDaysIST(1, checkIn)} value={checkOut} onChange={(e) => { setCheckOut(e.target.value); setLiveOptions(null); setErrMsg(''); }} required className="input-luxury" />
        </div>
        <div className="min-w-0">
          <label className="text-xs font-bold text-slate-600 flex items-center gap-1 mb-1">
            <Users className="w-3.5 h-3.5 text-gold-600" /> Adults
          </label>
          <select className="input-luxury" value={adults} onChange={(e) => { setAdults(Number(e.target.value)); setLiveOptions(null); setErrMsg(''); }}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} Adult(s)</option>)}
          </select>
        </div>
        <button type="submit" disabled={checking} className="btn-navy w-full">
          {checking ? 'Checking...' : 'Update Availability'}
        </button>
      </form>

      {siteError && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">Room details could not be loaded. Please refresh the page or contact the hotel.</div>}
      {errMsg && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">Live availability could not be checked. Room availability is not confirmed. {errMsg}</div>}
      {checking && <p role="status" className="text-sm text-slate-500">Checking live room availability...</p>}
      {liveOptions?.length === 0 && !checking && <div role="status" className="p-6 border border-slate-200 bg-white text-sm text-slate-600">No rooms match those dates and guest requirements. Try different dates or contact our team.</div>}
      {liveOptions === null && roomTypes.length === 0 && loadingSite && <div role="status" className="p-6 border border-slate-200 bg-white text-sm text-slate-500">Loading room options...</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {listToRender.map((item) => {
          const price = item.price_per_night ?? item.base_price_per_night;
          const avail = item.available_count;
          const code = item.code;
          const img = item.primary_image_url || item.images?.[0]?.url || lobbyHeroImg;
          return (
            <div key={code} className="bg-white rounded-2xl overflow-hidden border border-slate-200 shadow-sm flex flex-col">
              <div className="h-60 relative bg-navy-900">
                <img src={img} alt={item.name} loading="lazy" className="w-full h-full object-cover" />
                <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-navy-950/90 text-gold-300 text-xs font-bold">
                  {item.ac_type}
                </span>
                {typeof avail === 'number' && (
                  <span className={`absolute top-3 right-3 px-3 py-1 rounded-full text-xs font-bold ${avail > 0 ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}>
                    {avail > 0 ? `${avail} Room(s) Available` : 'Sold Out for Dates'}
                  </span>
                )}
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-serif text-xl font-bold text-navy-900 flex items-center gap-2">
                      <BedDouble className="w-5 h-5 text-gold-600" /> {item.name}
                    </h2>
                    <div className="text-right">
                      <div className="text-lg font-extrabold text-navy-900">{formatMoney(price, hotel.currency_symbol)}</div>
                      <div className="text-[11px] text-slate-500">per night</div>
                    </div>
                  </div>
                  <p className="text-sm text-slate-600">{item.description}</p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(item.amenities || []).map((a) => (
                      <span key={a} className="px-2.5 py-0.5 rounded-lg bg-cream-100 border border-cream-200 text-xs text-navy-900">{a}</span>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 pt-2">
                  <Link to={`/rooms/${code}`} className="btn-outline-navy flex-1 text-xs">View Details</Link>
                  <Link
                    to={bookingEnabled ? `/book?roomType=${code}&checkIn=${checkIn}&checkOut=${checkOut}&adults=${adults}` : '/contact'}
                    className="btn-gold flex-1 text-xs"
                  >
                    {bookingEnabled ? 'Book Online' : 'Contact Us'} {bookingEnabled && <ArrowRight className="w-3.5 h-3.5" />}
                  </Link>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {!checking && !errMsg && liveOptions === null && !loadingSite && roomTypes.length === 0 && !siteError && (
        <div className="p-6 border border-slate-200 bg-white text-sm text-slate-600">No room types are currently published.</div>
      )}
    </div>
  );
}
