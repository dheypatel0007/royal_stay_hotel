import React from 'react';
import { MapPin, Phone, Mail, Clock, HelpCircle, Sparkles } from 'lucide-react';
import { useHotel } from '../context/HotelContext';
import lobbyHeroImg from '../assets/hotel-lobby-bg.jpg';

export function AboutPage() {
  const { hotel } = useHotel();
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div>
        <div className="text-xs font-bold uppercase tracking-[0.2em] text-gold-600">Our Heritage</div>
        <h1 className="font-serif text-3xl sm:text-4xl font-bold text-navy-900 mt-1">About {hotel.hotel_name || 'ROYAL STAY HOTEL'}</h1>
        <p className="text-gold-600 italic mt-1">{hotel.tagline || 'Your Comfort, Our Royal Hospitality.'}</p>
      </div>
      <div className="rounded-3xl overflow-hidden h-52 sm:h-72 lg:h-80 border border-slate-200 shadow">
        <img src={hotel.hero_image_path || lobbyHeroImg} alt={hotel.hotel_name} className="w-full h-full object-cover" />
      </div>
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-700 leading-relaxed">
        <p>
          {hotel.about_summary || `Welcome to ${hotel.hotel_name || 'ROYAL STAY HOTEL'}. We look forward to making your stay comfortable with thoughtful hospitality and convenient direct reservations.`}
        </p>
        {hotel.booking_policy && (
          <div className="pt-3 border-t border-slate-100">
            <h2 className="font-bold text-navy-900 mb-1">Booking Policy</h2>
            <p className="text-xs text-slate-600">{hotel.booking_policy}</p>
          </div>
        )}
        {hotel.cancellation_policy && (
          <div className="pt-3 border-t border-slate-100">
            <h2 className="font-bold text-navy-900 mb-1">Cancellation Policy</h2>
            <p className="text-xs text-slate-600">{hotel.cancellation_policy}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function GalleryPage() {
  const { gallery } = useHotel();
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div>
        <div className="text-xs font-bold uppercase tracking-[0.2em] text-gold-600">Visual Tour</div>
        <h1 className="font-serif text-3xl font-bold text-navy-900 mt-1">Hotel Gallery</h1>
      </div>
      {gallery.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Property photographs uploaded by ROYAL STAY HOTEL administration will appear here automatically.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {gallery.map((g) => (
            <div key={g.id} className="bg-white rounded-2xl overflow-hidden border border-slate-200 shadow-sm">
              <div className="aspect-[4/3] bg-slate-100">
                <img src={g.url} alt={g.title} className="w-full h-full object-cover" />
              </div>
              <div className="p-4">
                <div className="text-[11px] font-bold uppercase text-gold-600">{g.category}</div>
                <div className="font-bold text-navy-900">{g.title}</div>
                {g.caption && <p className="text-xs text-slate-500 mt-0.5">{g.caption}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function FacilitiesPage() {
  const { facilities } = useHotel();
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div>
        <div className="text-xs font-bold uppercase tracking-[0.2em] text-gold-600">Amenities</div>
        <h1 className="font-serif text-3xl font-bold text-navy-900 mt-1">Hotel Facilities</h1>
      </div>
      {facilities.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Facilities published by hotel management will appear here live.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {facilities.map((f) => (
            <div key={f.id} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-gold-600 uppercase">
                <Sparkles className="w-3.5 h-3.5" /> {f.category}
              </div>
              <h2 className="font-serif text-lg font-bold text-navy-900">{f.name}</h2>
              {f.description && <p className="text-xs text-slate-600">{f.description}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ContactPage() {
  const { hotel } = useHotel();
  const fullAddress = [hotel.address, hotel.city, hotel.state, hotel.pin_code, hotel.country].filter(Boolean).join(', ');
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div>
        <div className="text-xs font-bold uppercase tracking-[0.2em] text-gold-600">24/7 Front Desk</div>
        <h1 className="font-serif text-3xl font-bold text-navy-900 mt-1">Contact {hotel.hotel_name || 'ROYAL STAY HOTEL'}</h1>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4 text-sm">
          <div className="flex items-start gap-3">
            <Phone className="w-5 h-5 text-gold-600 shrink-0 mt-0.5" />
            <div><div className="font-bold text-navy-900">Reception Phone</div><div>{hotel.contact || 'Configured in Hotel Admin Settings'}</div></div>
          </div>
          <div className="flex items-start gap-3">
            <Mail className="w-5 h-5 text-gold-600 shrink-0 mt-0.5" />
            <div className="min-w-0"><div className="font-bold text-navy-900">Email</div><div className="break-all">{hotel.email || 'Configured in Hotel Admin Settings'}</div></div>
          </div>
          <div className="flex items-start gap-3">
            <MapPin className="w-5 h-5 text-gold-600 shrink-0 mt-0.5" />
            <div className="min-w-0"><div className="font-bold text-navy-900">Address</div><div className="break-words">{fullAddress || 'Configured in Hotel Admin Settings'}</div></div>
          </div>
          <div className="flex items-start gap-3">
            <Clock className="w-5 h-5 text-gold-600 shrink-0 mt-0.5" />
            <div><div className="font-bold text-navy-900">Standard Check-In / Check-Out</div><div>Check-In: {hotel.check_in_time} IST &bull; Check-Out: {hotel.check_out_time} IST</div></div>
          </div>
        </div>
        <div className="bg-navy-900 text-white rounded-3xl p-6 flex flex-col justify-center space-y-3">
          <h2 className="font-serif text-xl font-bold text-gold-400">Direct Desk Assistance</h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            For group bookings, extended stays, or early check-in arrangements, contact our Front Desk using the verified details shown here or submit an online booking request directly.
          </p>
          {hotel.whatsapp_number && (
            <a
              href={`https://wa.me/${hotel.whatsapp_number.replace(/\D/g, '')}`}
              target="_blank"
              rel="noreferrer"
              className="btn-gold text-xs self-start"
            >
              Chat on WhatsApp
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

export function LocationPage() {
  const { hotel } = useHotel();
  const fullAddress = [hotel.address, hotel.city, hotel.state, hotel.pin_code, hotel.country].filter(Boolean).join(', ');
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <h1 className="font-serif text-3xl font-bold text-navy-900">Hotel Location</h1>
      <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
        <p className="text-sm text-slate-700 flex items-center gap-2">
          <MapPin className="w-5 h-5 text-gold-600 shrink-0" />
          <span>{fullAddress || 'Exact hotel street address will appear once configured in Admin Settings.'}</span>
        </p>
        {hotel.map_embed_url && (
          <iframe
            title="Hotel Map"
            src={hotel.map_embed_url}
            className="w-full h-64 sm:h-80 lg:h-96 rounded-2xl border border-slate-200"
            loading="lazy"
          />
        )}
      </div>
    </div>
  );
}

export function FaqPage() {
  const { hotel } = useHotel();
  const customFaqs = Array.isArray(hotel.faqs) ? hotel.faqs : [];
  const policyFaqs = [
    { q: 'What are the standard check-in and check-out timings?', a: `Standard check-in is ${hotel.check_in_time || '12:00'} IST and check-out is ${hotel.check_out_time || '11:00'} IST.` },
    { q: 'Is a government photo ID required at check-in?', a: 'Yes, valid original government-approved photo identification (Masked Aadhaar, PAN Card, Passport, Driving Licence, or Voter ID) is mandatory for all adult guests at reception check-in.' },
    { q: 'How are online booking requests confirmed?', a: 'Every booking request checks live Supabase inventory immediately and is reviewed by Reception unless instant auto-confirmation is enabled. You can check status anytime on the Track Booking page.' },
    ...customFaqs,
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <div>
        <div className="text-xs font-bold uppercase tracking-[0.2em] text-gold-600">Guest Information</div>
        <h1 className="font-serif text-3xl font-bold text-navy-900 mt-1 flex items-center gap-2">
          <HelpCircle className="w-7 h-7 text-gold-600" /> Frequently Asked Questions
        </h1>
      </div>
      <div className="space-y-3">
        {policyFaqs.map((item, idx) => (
          <div key={idx} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5 shadow-sm">
            <h2 className="font-bold text-sm text-navy-900">{item.q || item.question}</h2>
            <p className="text-xs text-slate-600 leading-relaxed">{item.a || item.answer}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
