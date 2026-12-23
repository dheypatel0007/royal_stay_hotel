import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Building2, Menu, X, UserCircle2, CalendarCheck2 } from 'lucide-react';
import { useHotel } from '../context/HotelContext';

const NAV_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/rooms', label: 'Rooms' },
  { to: '/facilities', label: 'Facilities' },
  { to: '/gallery', label: 'Gallery' },
  { to: '/about', label: 'About' },
  { to: '/track-booking', label: 'Track Booking' },
  { to: '/contact', label: 'Contact' },
];

export default function Navbar() {
  const { hotel, customerUser, loadingSite, siteError } = useHotel();
  const [open, setOpen] = useState(false);
  const bookingEnabled = !loadingSite && !siteError && hotel.online_booking_enabled !== false;

  return (
    <header className="sticky top-0 z-40 bg-navy-950/95 backdrop-blur-md text-white border-b border-gold-500/30 shadow-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {hotel.logo_storage_path ? (
            <img
              src={hotel.logo_storage_path}
              alt={hotel.hotel_name}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl object-cover bg-white p-0.5 border border-gold-400 shrink-0"
            />
          ) : (
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-gold-400 to-gold-600 text-navy-950 flex items-center justify-center shadow shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <div className="font-serif font-bold tracking-wider text-sm sm:text-base text-gold-400 truncate">
              {hotel.hotel_name || 'ROYAL STAY HOTEL'}
            </div>
            <div className="text-[10px] tracking-[0.16em] uppercase text-slate-300 hidden sm:block lg:hidden xl:block truncate">
              {hotel.tagline || 'Your Comfort, Our Royal Hospitality.'}
            </div>
          </div>
        </Link>

        <nav className="hidden lg:flex items-center gap-3.5 xl:gap-5 text-[11px] xl:text-xs font-semibold uppercase tracking-wider shrink-0">
          {NAV_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `transition-colors whitespace-nowrap ${isActive ? 'text-gold-400' : 'text-slate-200 hover:text-gold-300'}`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden lg:flex items-center gap-2 shrink-0">
          <Link
            to={customerUser ? '/account' : '/login'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/20 text-xs font-semibold hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <UserCircle2 className="w-4 h-4 text-gold-400 shrink-0" />
            {customerUser ? 'My Stays' : 'Guest Login'}
          </Link>
          {bookingEnabled ? (
            <Link to="/book" className="btn-gold min-h-[38px] h-9 px-3.5 xl:px-4 text-xs whitespace-nowrap">
              <CalendarCheck2 className="w-4 h-4" />
              Book Now
            </Link>
          ) : (
            <Link to="/contact" className="btn-gold min-h-[38px] h-9 px-3.5 xl:px-4 text-xs whitespace-nowrap">Contact Us</Link>
          )}
        </div>

        <button
          type="button"
          aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={open}
          aria-controls="mobile-navigation"
          onClick={() => setOpen((o) => !o)}
          className="lg:hidden p-2 rounded-lg border border-white/20 text-gold-400 shrink-0"
        >
          {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {open && (
        <div id="mobile-navigation" className="lg:hidden bg-navy-900 border-t border-gold-500/20 px-4 py-4 space-y-2 max-h-[calc(100vh-4rem)] overflow-y-auto">
          {NAV_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `block py-2 px-3 rounded-lg text-sm font-semibold ${isActive ? 'bg-gold-500 text-navy-950' : 'text-slate-100'}`
              }
            >
              {item.label}
            </NavLink>
          ))}
          <div className="pt-2 flex flex-col sm:flex-row gap-2 border-t border-white/10">
            <Link
              to={customerUser ? '/account' : '/login'}
              onClick={() => setOpen(false)}
              className="flex-1 text-center py-2.5 rounded-xl border border-white/20 text-xs font-semibold"
            >
              {customerUser ? 'My Stays' : 'Guest Login'}
            </Link>
            <Link
              to={bookingEnabled ? '/book' : '/contact'}
              onClick={() => setOpen(false)}
              className="flex-1 btn-gold py-2.5 text-xs text-center"
            >
              {bookingEnabled ? 'Book Now' : 'Contact Us'}
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
