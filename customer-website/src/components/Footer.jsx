import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Phone, Mail, Clock } from 'lucide-react';
import { useHotel } from '../context/HotelContext';

export default function Footer() {
  const { hotel } = useHotel();
  const bookingEnabled = hotel.online_booking_enabled !== false;
  const fullAddress = [hotel.address, hotel.city, hotel.state, hotel.pin_code, hotel.country]
    .filter(Boolean)
    .join(', ');

  return (
    <footer className="bg-navy-950 text-slate-300 border-t border-gold-500/30 mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
        <div className="space-y-3">
          <div className="font-serif text-lg font-bold text-gold-400">{hotel.hotel_name || 'ROYAL STAY HOTEL'}</div>
          <p className="text-xs text-slate-400 italic">&ldquo;{hotel.tagline || 'Your Comfort, Our Royal Hospitality.'}&rdquo;</p>
          {hotel.about_summary && <p className="text-xs text-slate-400 leading-relaxed">{hotel.about_summary}</p>}
        </div>

        <div className="space-y-2 text-xs">
          <div className="font-bold text-white uppercase tracking-wider mb-3">Explore</div>
          <Link to="/rooms" className="block hover:text-gold-400">Rooms &amp; Rates</Link>
          <Link to="/facilities" className="block hover:text-gold-400">Facilities</Link>
          <Link to="/gallery" className="block hover:text-gold-400">Photo Gallery</Link>
          <Link to="/location" className="block hover:text-gold-400">Location &amp; Directions</Link>
          <Link to="/faq" className="block hover:text-gold-400">Guest FAQ</Link>
        </div>

        <div className="space-y-2 text-xs">
          <div className="font-bold text-white uppercase tracking-wider mb-3">Reservations</div>
          <Link to={bookingEnabled ? '/book' : '/contact'} className="block hover:text-gold-400">
            {bookingEnabled ? 'Book Online' : 'Contact Reception'}
          </Link>
          <Link to="/track-booking" className="block hover:text-gold-400">Track / Cancel Booking</Link>
          <Link to="/account" className="block hover:text-gold-400">Booking History</Link>
          <div className="pt-2 flex items-center gap-1.5 text-slate-400">
            <Clock className="w-3.5 h-3.5 text-gold-400 shrink-0" />
            <span>Check-in {hotel.check_in_time || '12:00'} &bull; Check-out {hotel.check_out_time || '11:00'} IST</span>
          </div>
        </div>

        <div className="space-y-2 text-xs">
          <div className="font-bold text-white uppercase tracking-wider mb-3">Concierge &amp; Contact</div>
          {fullAddress && (
            <div className="flex items-start gap-2">
              <MapPin className="w-3.5 h-3.5 text-gold-400 shrink-0 mt-0.5" />
              <span>{fullAddress}</span>
            </div>
          )}
          {hotel.contact && (
            <div className="flex items-center gap-2">
              <Phone className="w-3.5 h-3.5 text-gold-400 shrink-0" />
              <span>{hotel.contact}</span>
            </div>
          )}
          {hotel.email && (
            <div className="flex items-center gap-2">
              <Mail className="w-3.5 h-3.5 text-gold-400 shrink-0" />
              <span>{hotel.email}</span>
            </div>
          )}
          {!fullAddress && !hotel.contact && !hotel.email && (
            <p className="text-slate-500">Contact details can be published anytime from Hotel Admin Settings.</p>
          )}
        </div>
      </div>
      <div className="border-t border-white/10 py-4 px-4 text-center text-[11px] text-slate-500">
        &copy; {new Date().getFullYear()} {hotel.hotel_name || 'ROYAL STAY HOTEL'}. All rights reserved.
      </div>
    </footer>
  );
}
