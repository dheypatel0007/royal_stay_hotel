import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BedDouble,
  CalendarDays,
  Check,
  MapPin,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
} from 'lucide-react';
import { useHotel } from '../context/HotelContext';
import { addDaysIST, formatMoney, todayIST } from '../lib/hotelApi';
import lobbyHeroImg from '../assets/hotel-lobby-bg.jpg';

function SectionHeading({ eyebrow, title, description, linkTo, linkLabel }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-5">
      <div className="max-w-2xl">
        <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-gold-600">{eyebrow}</p>
        <h2 className="mt-2 font-display text-3xl font-semibold leading-tight text-navy-950 sm:text-4xl">{title}</h2>
        {description && <p className="mt-3 max-w-xl text-sm leading-7 text-slate-600">{description}</p>}
      </div>
      {linkTo && (
        <Link to={linkTo} className="group inline-flex items-center gap-2 pb-1 text-sm font-semibold text-navy-900">
          {linkLabel}
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
        </Link>
      )}
    </div>
  );
}

export default function HomePage() {
  const { hotel, roomTypes, facilities, gallery, reviews, loadingSite, siteError, refreshSite } = useHotel();
  const navigate = useNavigate();
  const [checkIn, setCheckIn] = useState(todayIST());
  const [checkOut, setCheckOut] = useState(addDaysIST(1));
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const bookingEnabled = !loadingSite && !siteError && hotel.online_booking_enabled !== false;

  function handleSearch(event) {
    event.preventDefault();
    const query = new URLSearchParams({
      checkIn,
      checkOut,
      adults: String(adults),
      children: String(children),
    });
    navigate(`/book?${query.toString()}`);
  }

  const location = [hotel.city, hotel.state].filter(Boolean).join(', ');

  return (
    <div className="overflow-hidden">
      {siteError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:px-6">
          <span>Some hotel information could not be loaded. Please try again or contact the hotel directly.</span>
          <button type="button" onClick={refreshSite} className="font-semibold underline underline-offset-2">Retry</button>
        </div>
      )}
      <section className="relative isolate bg-navy-950 text-white">
        <div className="relative flex min-h-[500px] sm:min-h-[580px] lg:min-h-[680px] items-center">
          <img
            src={hotel.hero_image_path || lobbyHeroImg}
            alt={`${hotel.hotel_name || 'ROYAL STAY HOTEL'} lobby`}
            fetchpriority="high"
            className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
          />
          <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(8,19,38,0.88)_0%,rgba(8,19,38,0.66)_48%,rgba(8,19,38,0.24)_100%)]" />
          <div className="absolute inset-0 -z-10 bg-gradient-to-t from-navy-950/75 via-transparent to-navy-950/20" />

          <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8 lg:pb-40 lg:pt-24">
            <div className="max-w-3xl animate-rise">
              <div className="mb-4 sm:mb-6 inline-flex items-center gap-2 border-b border-gold-400/70 pb-2 text-[10px] font-bold uppercase tracking-[0.22em] sm:tracking-[0.27em] text-gold-300 sm:text-xs">
                <Sparkles className="h-4 w-4 shrink-0" />
                {location || 'A more considered stay'}
              </div>
              <h1 className="font-display text-4xl font-medium leading-[1.02] tracking-tight text-white sm:text-6xl lg:text-7xl xl:text-8xl">
                {hotel.hotel_name || 'ROYAL STAY HOTEL'}
              </h1>
              <p className="mt-4 sm:mt-6 max-w-xl font-display text-xl italic leading-snug text-gold-200 sm:text-3xl">
                {hotel.tagline || 'Your Comfort, Our Royal Hospitality.'}
              </p>
              {hotel.about_summary && (
                <p className="mt-4 sm:mt-5 max-w-xl text-sm leading-7 text-white/80 sm:text-base">
                  {hotel.about_summary}
                </p>
              )}
              <div className="mt-7 sm:mt-8 flex flex-wrap items-center gap-3 sm:gap-4">
                <Link to="/rooms" className="btn-gold group min-h-12 w-full sm:w-auto rounded-none px-6 uppercase tracking-[0.12em]">
                  Discover your stay
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
                {hotel.contact && (
                  <a
                    href={`tel:${hotel.contact.replace(/[^\d+]/g, '')}`}
                    className="inline-flex min-h-12 w-full sm:w-auto justify-center items-center gap-2 border border-white/40 px-5 text-sm font-medium text-white transition-colors hover:border-gold-300 hover:text-gold-200"
                  >
                    Speak with our team
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-20 bg-cream-50 px-4 pb-2 pt-0 sm:px-6 lg:bg-transparent lg:px-8 lg:pb-0 lg:absolute lg:inset-x-0 lg:bottom-0 lg:translate-y-1/2">
          <form
            onSubmit={handleSearch}
            className="mx-auto -mt-8 grid max-w-7xl grid-cols-1 gap-3 border border-gold-500/30 bg-white p-4 text-slate-900 shadow-2xl sm:grid-cols-2 sm:p-5 lg:mt-0 lg:grid-cols-[1.15fr_1.15fr_0.9fr_0.9fr_auto] lg:items-end lg:gap-4 lg:p-6"
          >
            <div className="min-w-0">
              <label htmlFor="home-checkin" className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-navy-900">
                <CalendarDays className="h-4 w-4 text-gold-600" /> Check in
              </label>
              <input
                id="home-checkin"
                type="date"
                min={todayIST()}
                value={checkIn}
                onChange={(event) => {
                  const value = event.target.value;
                  setCheckIn(value);
                  if (checkOut <= value) setCheckOut(addDaysIST(1, value));
                }}
                className="input-luxury rounded-none border-slate-200"
                required
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="home-checkout" className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-navy-900">
                <CalendarDays className="h-4 w-4 text-gold-600" /> Check out
              </label>
              <input
                id="home-checkout"
                type="date"
                min={addDaysIST(1, checkIn)}
                value={checkOut}
                onChange={(event) => setCheckOut(event.target.value)}
                className="input-luxury rounded-none border-slate-200"
                required
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="home-adults" className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-navy-900">
                <Users className="h-4 w-4 text-gold-600" /> Adults
              </label>
              <select id="home-adults" className="input-luxury rounded-none border-slate-200" value={adults} onChange={(event) => setAdults(Number(event.target.value))}>
                {[1, 2, 3, 4, 5, 6].map((count) => <option key={count} value={count}>{count} {count === 1 ? 'adult' : 'adults'}</option>)}
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="home-children" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.16em] text-navy-900">
                Children
              </label>
              <select id="home-children" className="input-luxury rounded-none border-slate-200" value={children} onChange={(event) => setChildren(Number(event.target.value))}>
                {[0, 1, 2, 3, 4].map((count) => <option key={count} value={count}>{count} {count === 1 ? 'child' : 'children'}</option>)}
              </select>
            </div>
            <button type="submit" disabled={!bookingEnabled} className="btn-navy min-h-[44px] w-full sm:col-span-2 lg:col-span-1 lg:w-auto rounded-none px-6 uppercase tracking-[0.1em] disabled:cursor-not-allowed">
              {loadingSite ? 'Loading hotel details...' : bookingEnabled ? 'Find a room' : 'Booking unavailable'}
              {bookingEnabled && <ArrowRight className="h-4 w-4" />}
            </button>
            {!loadingSite && !bookingEnabled && (
              <p className="sm:col-span-2 lg:col-span-5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2">
                {siteError
                  ? `Online booking check failed: ${siteError}`
                  : 'Online reservations are currently paused by Hotel Administration in Settings.'}
              </p>
            )}
          </form>
        </div>
      </section>

      <section className="bg-cream-50 px-4 pb-16 pt-12 sm:px-6 sm:pb-20 sm:pt-14 lg:px-8 lg:pt-36">
        <div className="mx-auto max-w-7xl space-y-9">
          <SectionHeading
            eyebrow="A place to settle in"
            title="Make room for a little more comfort."
            description="Thoughtful spaces, attentive hospitality and the ease of booking directly with our team."
            linkTo="/rooms"
            linkLabel="Explore all rooms"
          />

          {roomTypes.length === 0 ? (
            <div className="border border-cream-200 bg-white p-8 text-sm leading-6 text-slate-600">
              Room details are being prepared. Please contact our team to plan your stay.
            </div>
          ) : (
            <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
              {roomTypes.slice(0, 3).map((room) => (
                <article key={room.id} className="group overflow-hidden border border-cream-200 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl">
                  <Link to={`/rooms/${room.code}`} className="block">
                    <div className="relative h-64 overflow-hidden bg-navy-900">
                      <img
                        src={room.images?.[0]?.url || lobbyHeroImg}
                        alt={room.name}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
                      />
                      <span className="absolute left-4 top-4 bg-navy-950/85 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-gold-200">
                        {room.ac_type}
                      </span>
                      <span className="absolute bottom-4 right-4 bg-white px-3 py-2 text-sm font-bold text-navy-950">
                        {formatMoney(room.base_price_per_night, hotel.currency_symbol)}
                        <span className="ml-1 text-[10px] font-normal text-slate-500">/ night</span>
                      </span>
                    </div>
                    <div className="p-5 sm:p-6">
                      <h3 className="flex items-center gap-2 font-display text-2xl font-semibold text-navy-950">
                        <BedDouble className="h-5 w-5 text-gold-600" />
                        {room.name}
                      </h3>
                      {room.description && <p className="mt-3 line-clamp-2 text-sm leading-6 text-slate-600">{room.description}</p>}
                      {room.amenities?.length > 0 && (
                        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
                          {room.amenities.slice(0, 3).map((amenity) => (
                            <li key={amenity} className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                              <Check className="h-3.5 w-3.5 text-gold-600" /> {amenity}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-sm font-semibold text-navy-900">
                        <span>View this room</span>
                        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                      </div>
                    </div>
                  </Link>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="border-y border-cream-200 bg-cream-100 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionHeading
            eyebrow="The details make the stay"
            title="Comfort, considered."
            description="Discover the amenities and little touches available to make your visit feel effortless."
            linkTo="/facilities"
            linkLabel="See our facilities"
          />
          {facilities.length > 0 && (
            <div className="mt-9 grid gap-px border border-cream-200 bg-cream-200 sm:grid-cols-2 lg:grid-cols-4">
              {facilities.slice(0, 8).map((facility) => (
                <div key={facility.id} className="min-h-36 bg-white p-5 sm:p-6">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-gold-600">{facility.category}</p>
                  <h3 className="mt-3 font-display text-xl font-semibold text-navy-950">{facility.name}</h3>
                  {facility.description && <p className="mt-2 text-xs leading-5 text-slate-600">{facility.description}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {(gallery.length > 0 || reviews.length > 0) && (
        <section className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-12 lg:px-8">
          {gallery.length > 0 && (
            <div className="space-y-7 lg:col-span-7">
              <SectionHeading eyebrow="A glimpse of Royal Stay" title="Spaces made to be remembered." linkTo="/gallery" linkLabel="View gallery" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {gallery.slice(0, 5).map((image, index) => (
                  <div key={image.id} className={`overflow-hidden bg-cream-200 ${index === 0 ? 'col-span-2 row-span-2 aspect-[4/3] sm:col-span-2 sm:aspect-auto' : 'aspect-[4/3]'}`}>
                    <img src={image.url} alt={image.title || 'Royal Stay Hotel'} loading="lazy" className="h-full w-full object-cover transition duration-700 hover:scale-105" />
                  </div>
                ))}
              </div>
            </div>
          )}
          {reviews.length > 0 && (
            <div className={`space-y-7 ${gallery.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12'}`}>
              <SectionHeading eyebrow="Guest experiences" title="Kind words from our guests." />
              <div className="space-y-3">
                {reviews.slice(0, 3).map((review) => (
                  <article key={review.id} className="border border-slate-200 bg-white p-5 sm:p-6">
                    <div className="flex items-center justify-between gap-4">
                      <h3 className="font-semibold text-navy-950">{review.guest_name}</h3>
                      <span className="inline-flex items-center gap-1 text-sm font-semibold text-gold-600">
                        <Star className="h-4 w-4 fill-current" /> {review.rating}/5
                      </span>
                    </div>
                    {review.comment && <p className="mt-3 text-sm leading-6 text-slate-600">&ldquo;{review.comment}&rdquo;</p>}
                  </article>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8">
        <div className="relative mx-auto max-w-7xl overflow-hidden bg-navy-950 px-6 py-10 text-white sm:px-10 sm:py-12 lg:flex lg:items-center lg:justify-between lg:px-14">
          <div className="absolute right-0 top-0 h-56 w-56 translate-x-1/3 -translate-y-1/3 rounded-full border border-gold-400/20" />
          <div className="relative max-w-2xl">
            <div className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-gold-300">
              <ShieldCheck className="h-4 w-4" /> Book directly with us
            </div>
            <h2 className="mt-4 font-display text-3xl font-medium sm:text-4xl">Your next stay starts here.</h2>
            <p className="mt-3 max-w-xl text-sm leading-6 text-white/70">
              Check your dates or get in touch with our team for help planning your visit.
            </p>
          </div>
          <div className="relative mt-7 flex flex-col sm:flex-row flex-wrap gap-3 lg:mt-0 lg:justify-end">
            {bookingEnabled && <Link to="/book" className="btn-gold min-h-12 w-full sm:w-auto rounded-none px-6 uppercase tracking-[0.1em]">Book your stay <ArrowRight className="h-4 w-4" /></Link>}
            <Link to="/contact" className="inline-flex min-h-12 w-full sm:w-auto justify-center items-center border border-white/30 px-5 text-sm font-semibold text-white transition-colors hover:border-gold-300 hover:text-gold-200">
              <MapPin className="mr-2 h-4 w-4 text-gold-300" /> Contact &amp; directions
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
