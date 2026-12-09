import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Search, BedDouble, CreditCard, UserCheck } from 'lucide-react';
import { apiFetch, formatMoney } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import SearchBar from './SearchBar';

export function QuickCustomerSearchModal({ onClose }) {
  const navigate = useNavigate();
  const { settings } = useAuth();
  const [q, setQ] = useState('');
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch(`/api/customers?q=${encodeURIComponent(q)}`)
      .then((data) => active && setCustomers(data))
      .catch(() => {})
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [q]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col border border-slate-200">
        <div className="flex items-center justify-between px-6 py-4 bg-royal-800 text-white rounded-t-2xl">
          <div className="flex items-center gap-2">
            <Search className="w-5 h-5 text-gold-400" />
            <h2 className="text-lg font-bold">Search Customer Records</h2>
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
            placeholder="Search by customer name, mobile number, or ID proof number..."
          />
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {loading ? (
            <p className="text-sm text-slate-500 text-center py-8">Searching customer records...</p>
          ) : customers.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No customer records found.</p>
          ) : (
            customers.map((c) => (
              <div key={c._id} className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 hover:border-royal-600 hover:bg-royal-50/40 transition-all">
                <div>
                  <div className="font-bold text-slate-900">{c.fullName}</div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Mobile: <b>{c.mobile}</b> &bull; {c.idProofType}: <b>{c.idProofNumberMasked || c.idProofNumber}</b> &bull; Visits: <b>{c.totalVisits}</b>
                  </div>
                  <div className="text-xs text-slate-500">
                    Paid: {formatMoney(c.totalPaid, settings.currencySymbol)} &bull; Pending:{' '}
                    <span className={c.pendingBalance > 0 ? 'text-red-600 font-bold' : 'text-emerald-600 font-semibold'}>
                      {formatMoney(c.pendingBalance, settings.currencySymbol)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      onClose();
                      navigate(`/walk-in?customerId=${c._id}`);
                    }}
                    className="btn-gold py-1.5 px-3 text-xs"
                  >
                    Walk-In
                  </button>
                  <button
                    onClick={() => {
                      onClose();
                      navigate(`/new-booking?customerId=${c._id}`);
                    }}
                    className="btn-royal py-1.5 px-3 text-xs"
                  >
                    Book
                  </button>
                  <button
                    onClick={() => {
                      onClose();
                      navigate(`/customers?highlight=${c._id}`);
                    }}
                    className="btn-outline py-1.5 px-3 text-xs"
                  >
                    Profile
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function QuickAvailableRoomsModal({ onClose }) {
  const navigate = useNavigate();
  const { settings } = useAuth();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/rooms')
      .then((data) => setRooms(data.filter((r) => r.status === 'Available' && r.housekeepingStatus === 'Clean')))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col border border-slate-200">
        <div className="flex items-center justify-between px-6 py-4 bg-royal-800 text-white rounded-t-2xl">
          <div className="flex items-center gap-2">
            <BedDouble className="w-5 h-5 text-gold-400" />
            <h2 className="text-lg font-bold">Clean & Available Rooms Ready for Check-In ({rooms.length})</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <p className="text-center text-slate-500 py-8">Loading live room availability...</p>
          ) : rooms.length === 0 ? (
            <p className="text-center text-red-600 font-semibold py-8">No Clean & Available rooms right now.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {rooms.map((r) => (
                <div key={r._id} className="p-4 rounded-xl border-2 border-emerald-200 bg-emerald-50/40 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xl font-extrabold text-royal-800">Room {r.roomNumber}</span>
                      <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800">Clean & Ready</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-700 mt-1">
                      {r.roomType} &bull; {r.acType}
                    </p>
                    <p className="text-xs text-slate-500">
                      {r.floorName || 'Floor 1'} &bull; {r.bedType} Bed &bull; Max {r.maxGuests} Guests
                    </p>
                    <p className="text-base font-bold text-royal-800 mt-2">
                      {formatMoney(r.pricePerNight, settings.currencySymbol)} <span className="text-xs font-normal text-slate-500">/ night</span>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        onClose();
                        navigate(`/walk-in?roomId=${r._id}`);
                      }}
                      className="flex-1 btn-gold py-1.5 text-xs"
                    >
                      Walk-In
                    </button>
                    <button
                      onClick={() => {
                        onClose();
                        navigate(`/new-booking?roomId=${r._id}`);
                      }}
                      className="flex-1 btn-royal py-1.5 text-xs"
                    >
                      Reserve
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function QuickPaymentModal({ onClose, onSuccess }) {
  const { settings, showToast } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [paymentType, setPaymentType] = useState('Partial');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch('/api/bookings?status=Reserved,Checked-In,Checked-Out')
      .then((list) => {
        const pending = list.filter((b) => Number(b.remainingAmount) > 0);
        setBookings(pending);
        if (pending[0]) {
          setSelectedId(pending[0]._id);
          setAmount(String(pending[0].remainingAmount));
        }
      })
      .catch(() => {});
  }, []);

  const selectedBooking = bookings.find((b) => b._id === selectedId);

  async function handlePay(e) {
    e.preventDefault();
    if (!selectedId || Number(amount) <= 0) return;
    setSaving(true);
    try {
      await apiFetch('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: selectedId,
          amount: Number(amount),
          paymentType,
          paymentMethod,
          referenceNumber,
          notes,
          idempotencyKey: `quick-pay-${selectedId}-${Date.now()}`,
        }),
      });
      showToast(`Collected ${formatMoney(amount, settings.currencySymbol)} successfully.`);
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200">
        <div className="flex items-center justify-between px-6 py-4 bg-royal-800 text-white rounded-t-2xl">
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-gold-400" />
            <h2 className="text-lg font-bold">Quick Payment Collection</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handlePay} className="p-6 space-y-4">
          {bookings.length === 0 ? (
            <p className="text-sm text-emerald-700 font-semibold py-4 text-center">No pending balances across bookings.</p>
          ) : (
            <>
              <div>
                <label className="label-text">Select Booking with Pending Balance</label>
                <select
                  className="input-field"
                  value={selectedId}
                  onChange={(e) => {
                    setSelectedId(e.target.value);
                    const b = bookings.find((x) => x._id === e.target.value);
                    if (b) setAmount(String(b.remainingAmount));
                  }}
                >
                  {bookings.map((b) => (
                    <option key={b._id} value={b._id}>
                      Room {b.roomNumber} — {b.customerId?.fullName || 'Guest'} ({b.bookingCode}) • Due: {formatMoney(b.remainingAmount, settings.currencySymbol)}
                    </option>
                  ))}
                </select>
              </div>

              {selectedBooking && (
                <div className="p-3 rounded-lg bg-royal-50 text-xs text-royal-800 flex justify-between font-semibold">
                  <span>Total: {formatMoney(selectedBooking.totalAmount, settings.currencySymbol)}</span>
                  <span>Paid: {formatMoney(selectedBooking.paidAmount, settings.currencySymbol)}</span>
                  <span className="text-red-700">Due: {formatMoney(selectedBooking.remainingAmount, settings.currencySymbol)}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Amount ({settings.currencySymbol}) *</label>
                  <input type="number" min="1" step="0.01" required className="input-field font-bold" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
                <div>
                  <label className="label-text">Payment Type</label>
                  <select className="input-field" value={paymentType} onChange={(e) => setPaymentType(e.target.value)}>
                    <option value="Partial">Partial Payment</option>
                    <option value="Advance">Advance</option>
                    <option value="Final">Final Settlement</option>
                    <option value="Additional">Additional Charges</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Payment Method *</label>
                  <select className="input-field" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                    {['Cash', 'UPI', 'Google Pay', 'PhonePe', 'Paytm', 'Debit Card', 'Credit Card', 'Bank Transfer'].map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text">UPI / Card / Ref No.</label>
                  <input className="input-field" value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} placeholder="Optional ref ID" />
                </div>
              </div>

              <div>
                <label className="label-text">Notes</label>
                <input className="input-field" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional payment notes" />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={onClose} className="btn-outline">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn-gold">
                  <UserCheck className="w-4 h-4" />
                  {saving ? 'Recording...' : 'Collect Payment'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
