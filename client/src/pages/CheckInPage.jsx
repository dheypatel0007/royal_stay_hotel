import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogIn, CheckCircle2, XCircle, CalendarClock, X } from 'lucide-react';
import { apiFetch, formatDate, formatMoney, formatTime, nowTimeIST } from '../lib/api';
import { toISTDateISO } from '../lib/istTime';
import { useAuth } from '../context/AuthContext';
import SearchBar from '../components/SearchBar';

export default function CheckInPage() {
  const { user, settings, realtimeTick, showToast } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState('');
  const [editingSchedule, setEditingSchedule] = useState(null);

  const loadReserved = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiFetch(`/api/bookings?status=Reserved&q=${encodeURIComponent(q)}`);
      setBookings(list);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [q, showToast]);

  useEffect(() => {
    loadReserved();
  }, [loadReserved, realtimeTick]);

  async function handleConfirmCheckIn(booking) {
    setProcessingId(booking._id);
    try {
      await apiFetch(`/api/bookings/${booking._id}/check-in`, {
        method: 'POST',
        body: JSON.stringify({ checkInTimeStr: nowTimeIST() }),
      });
      showToast(`Checked in ${booking.customerId?.fullName} into Room ${booking.roomNumber}.`);
      loadReserved();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setProcessingId('');
    }
  }

  async function handleCancel(booking) {
    if (!window.confirm(`Cancel reservation ${booking.bookingCode}?`)) return;
    setProcessingId(booking._id);
    try {
      await apiFetch(`/api/bookings/${booking._id}/cancel`, { method: 'POST' });
      showToast(`Cancelled booking ${booking.bookingCode}.`);
      loadReserved();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setProcessingId('');
    }
  }

  async function handleSaveSchedule(e) {
    e.preventDefault();
    if (!editingSchedule) return;
    try {
      await apiFetch(`/api/bookings/${editingSchedule._id}/schedule`, {
        method: 'PUT',
        body: JSON.stringify(editingSchedule),
      });
      showToast('Booking schedule updated and logged in audit trail.');
      setEditingSchedule(null);
      loadReserved();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-700 text-white">
            <LogIn className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-royal-800">Guest Check-In Desk</h1>
            <p className="text-xs text-slate-500">Verify reservation details, ID proof, and confirm arrival to mark room Occupied.</p>
          </div>
        </div>
        <button onClick={() => navigate('/walk-in')} className="btn-gold">
          Direct Walk-In Check-In
        </button>
      </div>

      <div className="card-premium p-4">
        <SearchBar
          value={q}
          onChange={setQ}
          placeholder="Search pending check-ins by Booking ID, Customer Name, Mobile Number, or Room Number..."
        />
      </div>

      {loading ? (
        <div className="card-premium p-8 text-center text-slate-500">Loading pending reservations...</div>
      ) : bookings.length === 0 ? (
        <div className="card-premium p-8 text-center text-slate-500">
          No pending Reserved bookings found. Use <b>New Booking</b> or <b>Walk-In Customer</b> to create a stay.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {bookings.map((b) => {
            const c = b.customerId || {};
            const r = b.roomId || {};
            return (
              <div key={b._id} className="card-premium p-5 flex flex-col justify-between gap-4 border-t-4 border-t-royal-800">
                <div className="space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="text-xs font-extrabold px-2 py-0.5 rounded bg-royal-50 text-royal-800 border border-royal-200">
                        {b.bookingCode}
                      </span>
                      <span
                        className={`ml-1.5 text-[10px] font-bold px-2 py-0.5 rounded ${
                          b.bookingSource === 'Online'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {b.bookingSource === 'Online' ? 'Online Website' : b.bookingType || 'Reception'}
                      </span>
                      <h3 className="text-lg font-extrabold text-slate-900 mt-1">{c.fullName || 'Guest'}</h3>
                      <p className="text-xs text-slate-600">
                        Mobile: <b>{c.mobile}</b> &bull; ID Proof: <b>{c.idProofType}</b>
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-xl font-black text-royal-800">Room {b.roomNumber}</div>
                      <div className="text-xs font-semibold text-slate-500">{b.acType ? `${b.acType} Room` : b.roomType}</div>
                      <span
                        className={`inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          r.housekeepingStatus === 'Clean'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        HK: {r.housekeepingStatus || 'Clean'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <div>
                      <span className="text-slate-500">Check-In (IST):</span>
                      <div className="font-bold text-slate-800">
                        {formatDate(b.checkInDate)} at {formatTime(b.checkInTimeStr)}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500">Expected Check-Out (IST):</span>
                      <div className="font-bold text-slate-800">
                        {formatDate(b.expectedCheckOutDate)} at {formatTime(b.expectedCheckOutTimeStr)}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500">Total Amount:</span>
                      <div className="font-bold text-royal-800">{formatMoney(b.totalAmount, settings.currencySymbol)}</div>
                    </div>
                    <div>
                      <span className="text-slate-500">Advance / Remaining:</span>
                      <div className="font-bold">
                        <span className="text-emerald-700">{formatMoney(b.advanceAmount, settings.currencySymbol)}</span>
                        {' / '}
                        <span className="text-rose-700">{formatMoney(b.remainingAmount, settings.currencySymbol)}</span>
                      </div>
                    </div>
                  </div>

                  {b.specialInstructions && (
                    <div className="text-xs text-amber-800 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200">
                      Note: {b.specialInstructions}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                  <button
                    disabled={processingId === b._id}
                    onClick={() => handleConfirmCheckIn(b)}
                    className="flex-1 btn-royal bg-emerald-700 hover:bg-emerald-600"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {processingId === b._id ? 'Confirming...' : 'CONFIRM CHECK-IN'}
                  </button>
                  {user?.role === 'ADMIN' && (
                    <button
                      onClick={() =>
                        setEditingSchedule({
                          _id: b._id,
                          bookingCode: b.bookingCode,
                          checkInDate: toISTDateISO(b.checkInDate),
                          expectedCheckOutDate: toISTDateISO(b.expectedCheckOutDate),
                          checkInTimeStr: b.checkInTimeStr || '12:00',
                          expectedCheckOutTimeStr: b.expectedCheckOutTimeStr || '11:00',
                          reason: '',
                        })
                      }
                      className="btn-outline px-3"
                      title="Admin Edit Schedule"
                    >
                      <CalendarClock className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    disabled={processingId === b._id}
                    onClick={() => handleCancel(b)}
                    className="btn-outline text-red-700 border-red-200 hover:bg-red-50 px-3"
                    title="Cancel Reservation"
                  >
                    <XCircle className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editingSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white rounded-t-2xl">
              <h3 className="font-bold">Admin Schedule Correction ({editingSchedule.bookingCode})</h3>
              <button onClick={() => setEditingSchedule(null)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveSchedule} className="p-4 sm:p-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Check-In Date (IST)</label>
                  <input type="date" className="input-field" required value={editingSchedule.checkInDate} onChange={(e) => setEditingSchedule({ ...editingSchedule, checkInDate: e.target.value })} />
                </div>
                <div>
                  <label className="label-text">Check-In Time (IST)</label>
                  <input type="time" className="input-field" required value={editingSchedule.checkInTimeStr} onChange={(e) => setEditingSchedule({ ...editingSchedule, checkInTimeStr: e.target.value })} />
                </div>
                <div>
                  <label className="label-text">Check-Out Date (IST)</label>
                  <input type="date" className="input-field" required value={editingSchedule.expectedCheckOutDate} onChange={(e) => setEditingSchedule({ ...editingSchedule, expectedCheckOutDate: e.target.value })} />
                </div>
                <div>
                  <label className="label-text">Check-Out Time (IST)</label>
                  <input type="time" className="input-field" required value={editingSchedule.expectedCheckOutTimeStr} onChange={(e) => setEditingSchedule({ ...editingSchedule, expectedCheckOutTimeStr: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="label-text">Audit Reason *</label>
                <input className="input-field" required placeholder="Reason for schedule adjustment" value={editingSchedule.reason} onChange={(e) => setEditingSchedule({ ...editingSchedule, reason: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingSchedule(null)} className="btn-outline">Cancel</button>
                <button type="submit" className="btn-royal">Update & Log</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
