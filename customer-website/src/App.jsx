import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { HotelProvider } from './context/HotelContext';
import Navbar from './components/Navbar';
import Footer from './components/Footer';

const HomePage = lazy(() => import('./pages/HomePage'));
const RoomsPage = lazy(() => import('./pages/RoomsPage'));
const RoomDetailsPage = lazy(() => import('./pages/RoomDetailsPage'));
const BookingPage = lazy(() => import('./pages/BookingPage'));
const BookingConfirmationPage = lazy(() => import('./pages/BookingConfirmationPage'));
const TrackBookingPage = lazy(() => import('./pages/TrackBookingPage'));
const AboutPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.AboutPage })));
const GalleryPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.GalleryPage })));
const FacilitiesPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.FacilitiesPage })));
const ContactPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.ContactPage })));
const LocationPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.LocationPage })));
const FaqPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.FaqPage })));
const CustomerLoginPage = lazy(() => import('./pages/CustomerAuthPages').then((m) => ({ default: m.CustomerLoginPage })));
const CustomerAccountPage = lazy(() => import('./pages/CustomerAuthPages').then((m) => ({ default: m.CustomerAccountPage })));

function LoadingFallback() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center text-sm font-semibold text-navy-900">
      Loading ROYAL STAY HOTEL...
    </div>
  );
}

export default function App() {
  return (
    <HotelProvider>
      <BrowserRouter>
        <div className="min-h-screen flex flex-col">
          <Navbar />
          <main className="flex-1">
            <Suspense fallback={<LoadingFallback />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/rooms" element={<RoomsPage />} />
                <Route path="/rooms/:code" element={<RoomDetailsPage />} />
                <Route path="/book" element={<BookingPage />} />
                <Route path="/booking-confirmation" element={<BookingConfirmationPage />} />
                <Route path="/track-booking" element={<TrackBookingPage />} />
                <Route path="/gallery" element={<GalleryPage />} />
                <Route path="/facilities" element={<FacilitiesPage />} />
                <Route path="/contact" element={<ContactPage />} />
                <Route path="/location" element={<LocationPage />} />
                <Route path="/faq" element={<FaqPage />} />
                <Route path="/login" element={<CustomerLoginPage />} />
                <Route path="/register" element={<CustomerLoginPage />} />
                <Route path="/account" element={<CustomerAccountPage />} />
                <Route path="*" element={<HomePage />} />
              </Routes>
            </Suspense>
          </main>
          <Footer />
        </div>
      </BrowserRouter>
    </HotelProvider>
  );
}
