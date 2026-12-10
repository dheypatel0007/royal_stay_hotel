import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Users, CalendarCheck, BedDouble, Receipt, CreditCard, Search } from 'lucide-react';
import { apiFetch, formatDate, formatMoney } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import SearchBar from './SearchBar';

export default function GlobalSearchModal({ initialQuery = '', onClose }) {
  const navigate = useNavigate();
  const { settings } = useAuth();
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState({ customers: [], bookings: [], rooms: [], invoices: [], transactions: [] });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const trimmed = q.trim();
    if (!trimmed) {
      setResults({ customers: [], bookings: [], rooms: [], invoices: [], transactions: [] });
      return;
    }
    let active = true;
    setLoading(true);
    const t = setTimeout(() => {
      apiFetch(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then((res) => active && setResults(res))
        .catch(() => {})
        .finally(() => active && setLoading(false));
    }, 150);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q]);

  const totalCount =
    results.customers.length +
    results.bookings.length +
    results.rooms.length +
    results.invoices.length +
    results.transactions.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col border border-slate-200">
        <div className="flex items-center justify-between px-6 py-4 bg-royal-800 text-white rounded-t-2xl">
          <div className="flex items-center gap-2.5">
            <Search className="w-5 h-5 text-gold-400" />
            <h2 className="text-lg font-bold">Global Hotel Search (Ctrl+F)</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 bg-slate-50">
          <SearchBar
            autoFocus
            value={q}
            onChange={setQ}
            placeholder="Search across Customers, Mobile, Booking ID, Room Number, Invoice #, or Transaction ID..."
          />
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!q.trim() ? (
            <div className="text-center text-sm text-slate-500 py-10">
              Type a Customer Name, Mobile Number, Booking ID, Room Number, Invoice Number, or Transaction ID to search the entire database.
            </div>
          ) : loading ? (
            <div className="text-center text-sm text-slate-500 py-10">Searching database records...</div>
          ) : totalCount === 0 ? (
            <div className="text-center text-sm text-slate-500 py-10">No matching records found for "{q}".</div>
          ) : (
            <>
              {results.customers.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-gold-600" /> Customers ({results.customers.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.customers.map((c) => (
                      <button
                        key={c._id}
                        onClick={() => {
                          onClose();
                          navigate(`/customers?highlight=${c._id}`);
                        }}
                        className="text-left p-3 rounded-xl border border-slate-200 hover:border-royal-700 hover:bg-royal-50/50 text-xs"
                      >
                        <div className="font-bold text-sm text-slate-900">{c.fullName}</div>
                        <div className="text-slate-600">Mobile: {c.mobile} &bull; {c.idProofType} &bull; {c.city}</div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {results.bookings.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800 flex items-center gap-1.5">
                    <CalendarCheck className="w-4 h-4 text-gold-600" /> Bookings ({results.bookings.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.bookings.map((b) => (
                      <button
                        key={b._id}
                        onClick={() => {
                          onClose();
                          if (b.status === 'Reserved') navigate('/check-in');
                          else if (b.status === 'Checked-In') navigate('/check-out');
                          else navigate(`/billing?bookingId=${b._id}`);
                        }}
                        className="text-left p-3 rounded-xl border border-slate-200 hover:border-royal-700 hover:bg-royal-50/50 text-xs"
                      >
                        <div className="flex justify-between font-bold text-royal-800">
                          <span>{b.bookingCode}</span>
                          <span>Room {b.roomNumber} ({b.status})</span>
                        </div>
                        <div className="text-slate-700 mt-0.5">{b.customerId?.fullName} ({b.customerId?.mobile})</div>
                        <div className="text-slate-500">Check-In: {formatDate(b.checkInDate)} &bull; Total: {formatMoney(b.totalAmount, settings.currencySymbol)}</div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {results.rooms.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800 flex items-center gap-1.5">
                    <BedDouble className="w-4 h-4 text-gold-600" /> Rooms ({results.rooms.length})
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {results.rooms.map((r) => (
                      <button
                        key={r._id}
                        onClick={() => {
                          onClose();
                          navigate('/rooms');
                        }}
                        className="text-left p-3 rounded-xl border border-slate-200 hover:border-royal-700 hover:bg-royal-50/50 text-xs"
                      >
                        <div className="font-black text-royal-800">Room {r.roomNumber}</div>
                        <div className="text-slate-600">{r.acType} Room &bull; {r.status}</div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {results.invoices.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800 flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-gold-600" /> Invoices ({results.invoices.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.invoices.map((inv) => (
                      <button
                        key={inv._id}
                        onClick={() => {
                          onClose();
                          navigate(`/billing?invoiceId=${inv._id}`);
                        }}
                        className="text-left p-3 rounded-xl border border-slate-200 hover:border-royal-700 hover:bg-royal-50/50 text-xs"
                      >
                        <div className="flex justify-between font-bold text-royal-800">
                          <span>{inv.invoiceNumber}</span>
                          <span>{formatMoney(inv.grandTotal, settings.currencySymbol)}</span>
                        </div>
                        <div className="text-slate-600">{inv.customerSnapshot?.fullName} &bull; Room {inv.roomNumber}</div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {results.transactions.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800 flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 text-gold-600" /> Transactions ({results.transactions.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.transactions.map((t) => (
                      <button
                        key={t._id}
                        onClick={() => {
                          onClose();
                          navigate('/payments');
                        }}
                        className="text-left p-3 rounded-xl border border-slate-200 hover:border-royal-700 hover:bg-royal-50/50 text-xs"
                      >
                        <div className="flex justify-between font-bold text-royal-800">
                          <span>{t.transactionCode}</span>
                          <span>{formatMoney(t.amount, settings.currencySymbol)} ({t.paymentMethod})</span>
                        </div>
                        <div className="text-slate-600">{t.customerName} &bull; {t.bookingCode} &bull; Room {t.roomNumber}</div>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
