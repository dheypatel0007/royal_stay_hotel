import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, ArrowLeft, Users, Clock } from 'lucide-react';
import { useHotel } from '../context/HotelContext';
import { formatMoney } from '../lib/hotelApi';
import lobbyHeroImg from '../assets/hotel-lobby-bg.jpg';

export default function RoomDetailsPage() {
  const { code } = useParams();
  const { hotel, roomTypes, loadingSite, siteError } = useHotel();
  const room = roomTypes.find((r) => r.code === code);
  const bookingEnabled = !loadingSite && !siteError && hotel.online_booking_enabled !== false;

  if (!room) {
    return (
      <div className="max-w-4xl mx-auto space-y-4 px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold text-navy-900">
          {loadingSite ? 'Loading room details...' : siteError ? 'Room details are temporarily unavailable.' : 'Room type not found.'}
        </h1>
        {!loadingSite && <Link to="/rooms" className="btn-outline-navy">Explore available rooms</Link>}
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <Link to="/rooms" className="inline-flex items-center gap-1.5 text-xs font-bold text-navy-900 hover:text-gold-600">
        <ArrowLeft className="w-4 h-4" /> Back to Rooms
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-3">
          <div className="rounded-3xl overflow-hidden border border-slate-200 shadow-md h-64 sm:h-80 lg:h-96 bg-navy-900">
            <img src={room.images?.[0]?.url || lobbyHeroImg} alt={room.name} loading="lazy" className="w-full h-full object-cover" />
          </div>
          {room.images?.length > 1 && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {room.images.slice(1).map((img) => (
                <img key={img.id} src={img.url} alt={img.title || room.name} loading="lazy" className="h-20 w-full object-cover rounded-xl border border-slate-200" />
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5">
          <span className="inline-block px-3 py-1 rounded-full bg-cream-100 border border-gold-400/50 text-gold-600 text-xs font-bold uppercase tracking-wider">
            {room.ac_type} Standard Room
          </span>
          <h1 className="font-serif text-3xl font-bold text-navy-900">{room.name}</h1>
          <div className="text-2xl font-extrabold text-navy-900">
            {formatMoney(room.base_price_per_night, hotel.currency_symbol)} <span className="text-sm font-normal text-slate-500">/ night</span>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">{room.description}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-cream-50 p-4 rounded-2xl border border-cream-200">
            <div className="flex items-center gap-2"><Users className="w-4 h-4 text-gold-600 shrink-0" /> Max {room.max_guests} Guests</div>
            <div className="flex items-center gap-2"><Clock className="w-4 h-4 text-gold-600 shrink-0" /> In {hotel.check_in_time} / Out {hotel.check_out_time}</div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-navy-900">Included Amenities</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
              {(room.amenities || []).map((a) => (
                <div key={a} className="flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" /> {a}
                </div>
              ))}
            </div>
          </div>

          <Link to={bookingEnabled ? `/book?roomType=${room.code}` : '/contact'} className="btn-gold w-full py-3">
            {bookingEnabled ? 'Reserve This Room Now' : 'Contact Us to Reserve'}
          </Link>
        </div>
      </div>
    </div>
  );
}
