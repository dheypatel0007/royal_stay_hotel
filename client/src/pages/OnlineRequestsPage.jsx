import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Globe, CheckCircle2, XCircle, BedDouble, RefreshCw, AlertTriangle, Eye, X, LogIn } from 'lucide-react';
import { apiFetch, formatDate, formatDateTime, formatMoney } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export default function OnlineRequestsPage() {
  const { settings, online, realtimeTick, showToast } = useAuth();
  const navigate = useNavigate();
  const [requests, setRequests] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [selectedRooms, setSelectedRooms] = useState({});
  const [rejectReasons, setRejectReasons] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [detailBooking, setDetailBooking] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [bks, rms] = await Promise.all([
        apiFetch('/api/bookings?status=Pending,Cancellation Requested,Approved,Reserved,Rejected'),
        apiFetch('/api/rooms'),
      ]);
      setRequests(Array.isArray(bks) ? bks : []);
      setRooms(Array.isArray(rms) ? rms : []);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  async function openBookingDetails(id) {
    try {
      const detail = await apiFetch(`/api/bookings/${id}`);
      setDetailBooking(detail);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  useEffect(() => {
    loadData();
  }, [loadData, realtimeTick]);

  async function handleReview(bk, action) {
    if (!online) {
      showToast('Reconnect to Supabase before approving or rejecting bookings.', 'error');
      return;
    }
    setBusyId(bk._id);
    try {
      const payload = {
        action,
        roomId: action === 'approve' ? selectedRooms[bk._id] || null : null,
        reason: rejectReasons[bk._id] || '',
      };
      const updated = await apiFetch(`/api/bookings/${bk._id}/review`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast(
        action === 'approve'
          ? `Approved ${updated.bookingCode} and assigned Room ${updated.roomNumber}.`
          : action === 'reject'
          ? `Rejected ${updated.bookingCode}.`
          : `Cancellation finalized for ${updated.bookingCode}.`
      );
      loadData();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  }

  const pendingList = requests.filter((r) => r.status === 'Pending');
  const cancelList = requests.filter((r) => r.status === 'Cancellation Requested');
  const recentReviewed = requests
    .filter((r) => r.bookingSource === 'Online' && ['Approved', 'Reserved', 'Rejected'].includes(r.status))
    .slice(0, 12);

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center">
            <Globe className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-royal-800">Online Booking & Cancellation Requests</h1>
            <p className="text-xs text-slate-500">
              Live requests submitted from the customer commercial website synced in real time via Supabase.
            </p>
          </div>
        </div>
        <button type="button" onClick={loadData} className="btn-secondary h-9 px-3 text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Pending Online Booking Approvals */}
      <div className="card-premium overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-amber-50/60">
          <h2 className="text-sm font-bold text-royal-900">Pending Website Booking Requests ({pendingList.length})</h2>
          <span className="text-[11px] font-semibold text-slate-500">Backend verifies room overlap atomically on approval</span>
        </div>

        {pendingList.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">No pending online booking requests right now.</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pendingList.map((bk) => {
              const matchingRooms = rooms.filter((r) => r.acType === bk.acType && r.status !== 'Maintenance');
              return (
                <div key={bk._id} className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  <div className="lg:col-span-5 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-extrabold text-royal-800">{bk.bookingCode}</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                        {bk.acType} Request
                      </span>
                    </div>
                    <div className="font-bold text-slate-900">{bk.guestNameSnapshot || bk.customerId?.fullName}</div>
                    <div className="text-xs text-slate-600">
                      Tel: <b>{bk.guestMobileSnapshot}</b> {bk.guestEmailSnapshot ? `• ${bk.guestEmailSnapshot}` : ''}
                    </div>
                    <div className="text-xs text-slate-600">
                      Stay: <b>{formatDate(bk.checkInDate)}</b> &rarr; <b>{formatDate(bk.expectedCheckOutDate)}</b> ({bk.nights} night(s), {bk.adults}A / {bk.children}C)
                    </div>
                    <div className="text-xs font-bold text-royal-800">
                      Estimated Total: {formatMoney(bk.totalAmount, settings.currencySymbol)} ({bk.paymentStatus})
                    </div>
                    {bk.specialInstructions && (
                      <div className="text-[11px] text-slate-500 italic">Note: {bk.specialInstructions}</div>
                    )}
                  </div>

                  <div className="lg:col-span-4 space-y-2">
                    <label className="label-text flex items-center gap-1">
                      <BedDouble className="w-3.5 h-3.5 text-royal-700" /> Assign Room (optional auto-select)
                    </label>
                    <select
                      className="input-field h-9 text-xs"
                      value={selectedRooms[bk._id] || ''}
                      onChange={(e) => setSelectedRooms((prev) => ({ ...prev, [bk._id]: e.target.value }))}
                    >
                      <option value="">Auto-assign first free {bk.acType} room</option>
                      {matchingRooms.map((r) => (
                        <option key={r._id} value={r._id}>
                          Room {r.roomNumber} ({r.acType} • {r.status} / {r.housekeepingStatus})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="Rejection reason (if rejecting)"
                      className="input-field h-9 text-xs"
                      value={rejectReasons[bk._id] || ''}
                      onChange={(e) => setRejectReasons((prev) => ({ ...prev, [bk._id]: e.target.value }))}
                    />
                  </div>

                  <div className="lg:col-span-3 flex flex-wrap lg:justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => openBookingDetails(bk._id)}
                      className="btn-secondary h-9 px-3 text-xs"
                    >
                      <Eye className="w-4 h-4" /> Details
                    </button>
                    <button
                      type="button"
                      disabled={!online || busyId === bk._id}
                      onClick={() => handleReview(bk, 'approve')}
                      className="btn-success h-9 px-3.5 text-xs"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={!online || busyId === bk._id}
                      onClick={() => handleReview(bk, 'reject')}
                      className="btn-danger h-9 px-3.5 text-xs"
                    >
                      <XCircle className="w-4 h-4" /> Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Cancellation Requests */}
      {cancelList.length > 0 && (
        <div className="card-premium overflow-hidden border-l-4 border-rose-600">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2 bg-rose-50/70">
            <AlertTriangle className="w-4 h-4 text-rose-700" />
            <h2 className="text-sm font-bold text-rose-900">Customer Cancellation Requests ({cancelList.length})</h2>
          </div>
          <div className="divide-y divide-slate-200">
            {cancelList.map((bk) => (
              <div key={bk._id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-mono font-bold text-royal-800">{bk.bookingCode}</span> &bull;{' '}
                  <b>{bk.guestNameSnapshot}</b> ({bk.guestMobileSnapshot}) &bull; Room {bk.roomNumber || 'Unassigned'}
                  <div className="text-slate-600 mt-0.5">Reason: {bk.cancellationRequestReason || 'Guest requested cancellation'}</div>
                </div>
                <button
                  type="button"
                  disabled={!online || busyId === bk._id}
                  onClick={() => handleReview(bk, 'approve_cancellation')}
                  className="btn-danger h-8 px-3 text-xs"
                >
                  Confirm Cancellation &amp; Release Room
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recently Reviewed */}
      {recentReviewed.length > 0 && (
        <div className="card-premium overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-royal-800">
            Recently Reviewed Online Requests
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="table-header">
                <tr>
                  <th className="text-left px-4 py-2.5">Code</th>
                  <th className="text-left px-4 py-2.5">Guest &amp; Contact</th>
                  <th className="text-left px-4 py-2.5">Stay</th>
                  <th className="text-left px-4 py-2.5">Room / AC</th>
                  <th className="text-right px-4 py-2.5">Amount &amp; Payment</th>
                  <th className="text-left px-4 py-2.5">Status</th>
                  <th className="text-right px-4 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentReviewed.map((b) => (
                  <tr key={b._id}>
                    <td className="px-4 py-2.5 font-mono font-bold text-royal-800">{b.bookingCode}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold">{b.guestNameSnapshot || b.customerId?.fullName}</div>
                      <div className="text-[11px] text-slate-500">{b.guestMobileSnapshot}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      {formatDate(b.checkInDate)} &rarr; {formatDate(b.expectedCheckOutDate)}
                      <div className="text-[11px] text-slate-500">{b.adults}A / {b.children}C</div>
                    </td>
                    <td className="px-4 py-2.5">{b.roomNumber ? `Room ${b.roomNumber} (${b.acType})` : b.acType}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="font-bold">{formatMoney(b.totalAmount, settings.currencySymbol)}</div>
                      <div className="text-[11px] text-slate-500">{b.paymentStatus}</div>
                    </td>
                    <td className="px-4 py-2.5">{b.status}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex gap-1.5">
                        <button type="button" onClick={() => openBookingDetails(b._id)} className="btn-secondary h-7 px-2.5 text-[11px]">
                          <Eye className="w-3 h-3" /> View
                        </button>
                        {b.status === 'Reserved' && (
                          <button type="button" onClick={() => navigate('/check-in')} className="btn-primary h-7 px-2.5 text-[11px]">
                            <LogIn className="w-3 h-3" /> Check-In
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {detailBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="flex items-center justify-between px-6 py-4 bg-royal-800 text-white sticky top-0">
              <div>
                <h2 className="text-base font-bold">{detailBooking.bookingCode} — Online Booking Details</h2>
                <p className="text-xs text-slate-300">
                  Source: {detailBooking.bookingSource} &bull; {detailBooking.acType} &bull; Status: {detailBooking.status}
                </p>
              </div>
              <button type="button" onClick={() => setDetailBooking(null)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-1">
                  <div className="font-bold text-royal-800 uppercase">Guest Information</div>
                  <div className="font-bold text-sm text-slate-900">{detailBooking.customerId?.fullName || detailBooking.guestNameSnapshot}</div>
                  <div>Mobile: <b>{detailBooking.customerId?.mobile || detailBooking.guestMobileSnapshot}</b></div>
                  {(detailBooking.customerId?.email || detailBooking.guestEmailSnapshot) && (
                    <div>Email: <b>{detailBooking.customerId?.email || detailBooking.guestEmailSnapshot}</b></div>
                  )}
                  <div>Guests: {detailBooking.adults} Adult(s), {detailBooking.children} Child(ren)</div>
                </div>
                <div className="space-y-1">
                  <div className="font-bold text-royal-800 uppercase">Stay &amp; Billing</div>
                  <div>Room: <b>{detailBooking.roomNumber ? `Room ${detailBooking.roomNumber} (${detailBooking.acType})` : `Pending Assignment (${detailBooking.acType})`}</b></div>
                  <div>Check-In: <b>{formatDateTime(detailBooking.checkInDate)}</b></div>
                  <div>Check-Out: <b>{formatDateTime(detailBooking.expectedCheckOutDate)}</b> ({detailBooking.nights} night(s))</div>
                  <div>Total: <b>{formatMoney(detailBooking.totalAmount, settings.currencySymbol)}</b> &bull; Status: <b>{detailBooking.paymentStatus}</b></div>
                </div>
              </div>
              {detailBooking.specialInstructions && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                  <b>Guest Request:</b> {detailBooking.specialInstructions}
                </div>
              )}
              {detailBooking.status === 'Reserved' && (
                <div className="flex justify-end pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setDetailBooking(null);
                      navigate('/check-in');
                    }}
                    className="btn-primary h-9 px-4 text-xs"
                  >
                    <LogIn className="w-4 h-4" /> Proceed to Check-In Desk
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
