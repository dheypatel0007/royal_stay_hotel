import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, UserPlus, CheckCircle2, BedDouble, AlertTriangle, Edit } from 'lucide-react';
import { apiFetch, formatMoney, formatDate, formatTime } from '../lib/api';
import {
  todayIST,
  addDaysIST,
  nowTimeIST,
  calculateNightsIST,
  validateScheduleClientIST,
} from '../lib/istTime';
import { useAuth } from '../context/AuthContext';
import CustomerFormModal from '../components/CustomerFormModal';
import SearchBar from '../components/SearchBar';

export default function BookingFlowPage({ mode = 'Reservation' }) {
  const isWalkIn = mode === 'Walk-In';
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, settings, showToast } = useAuth();
  const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);

  const [customerQuery, setCustomerQuery] = useState('');
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [editingSelectedCustomer, setEditingSelectedCustomer] = useState(false);

  const initialToday = todayIST();
  const initialNowTime = nowTimeIST();

  const [checkInDate, setCheckInDate] = useState(initialToday);
  const [expectedCheckOutDate, setExpectedCheckOutDate] = useState(addDaysIST(1, initialToday));
  const [checkInTimeStr, setCheckInTimeStr] = useState(
    isWalkIn ? initialNowTime : initialNowTime > (settings.checkInTime || '12:00') ? initialNowTime : settings.checkInTime || '12:00'
  );
  const [expectedCheckOutTimeStr, setExpectedCheckOutTimeStr] = useState(settings.checkOutTime || '11:00');
  const [historicalReason, setHistoricalReason] = useState('');

  const [rooms, setRooms] = useState([]);
  const [selectedRoomId, setSelectedRoomId] = useState(searchParams.get('roomId') || '');

  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [roomRatePerNight, setRoomRatePerNight] = useState('');
  const [discount, setDiscount] = useState('0');
  const [advanceAmount, setAdvanceAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const cid = searchParams.get('customerId');
    if (cid) {
      apiFetch(`/api/customers/${cid}`)
        .then((c) => {
          setSelectedCustomer(c);
          setAdults(c.adults || 1);
          setChildren(c.children || 0);
        })
        .catch(() => {});
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    apiFetch(`/api/customers?q=${encodeURIComponent(customerQuery)}`)
      .then((list) => active && setCustomers(list))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [customerQuery]);

  useEffect(() => {
    let active = true;
    apiFetch(`/api/rooms?checkInDate=${checkInDate}&expectedCheckOutDate=${expectedCheckOutDate}`)
      .then((list) => {
        if (!active) return;
        const eligible = list.filter((r) => {
          if (isWalkIn) {
            return r.status === 'Available' && r.housekeepingStatus === 'Clean' && r.isAvailableForDates;
          }
          return r.isAvailableForDates && r.status !== 'Maintenance';
        });
        setRooms(eligible);
        if (selectedRoomId) {
          const match = eligible.find((r) => r._id === selectedRoomId);
          if (match) {
            setRoomRatePerNight((prev) => (!isAdmin ? String(match.pricePerNight) : prev || String(match.pricePerNight)));
          } else {
            setSelectedRoomId('');
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [checkInDate, expectedCheckOutDate, isWalkIn, selectedRoomId, isAdmin]);

  const selectedRoom = useMemo(() => rooms.find((r) => r._id === selectedRoomId), [rooms, selectedRoomId]);
  const nights = useMemo(() => calculateNightsIST(checkInDate, expectedCheckOutDate), [checkInDate, expectedCheckOutDate]);

  const scheduleError = useMemo(
    () =>
      validateScheduleClientIST({
        checkInDate,
        expectedCheckOutDate,
        checkInTimeStr,
        expectedCheckOutTimeStr,
        isAdmin,
      }),
    [checkInDate, expectedCheckOutDate, checkInTimeStr, expectedCheckOutTimeStr, isAdmin]
  );

  const isHistoricalEntry = isAdmin && (checkInDate < todayIST() || (checkInDate === todayIST() && checkInTimeStr < nowTimeIST()));

  const effectiveRate = Number(roomRatePerNight || selectedRoom?.pricePerNight || 0);
  const roomCharges = nights * effectiveRate;
  const cleanDiscount = Math.min(roomCharges, Math.max(0, Number(discount) || 0));
  const taxable = Math.max(0, roomCharges - cleanDiscount);
  const taxAmount = settings.taxEnabled ? Math.round((taxable * (Number(settings.taxRatePercent) || 0)) / 100) : 0;
  const totalAmount = taxable + taxAmount;
  const cleanAdvance = Math.max(0, Number(advanceAmount) || 0);
  const remainingAmount = Math.max(0, totalAmount - cleanAdvance);

  function handleCheckInDateChange(val) {
    setCheckInDate(val);
    if (expectedCheckOutDate < val) {
      setExpectedCheckOutDate(addDaysIST(1, val));
    }
    if (val === todayIST() && !isAdmin && checkInTimeStr < nowTimeIST()) {
      setCheckInTimeStr(nowTimeIST());
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!selectedCustomer) {
      showToast('Please select or register a customer first.', 'error');
      return;
    }
    if (!selectedRoomId) {
      showToast('Please select an available room.', 'error');
      return;
    }
    if (scheduleError) {
      showToast(scheduleError, 'error');
      return;
    }
    setSubmitting(true);
    try {
      const booking = await apiFetch('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          bookingType: isWalkIn ? 'Walk-In' : 'Reservation',
          customerId: selectedCustomer._id,
          roomId: selectedRoomId,
          checkInDate,
          expectedCheckOutDate,
          checkInTimeStr,
          expectedCheckOutTimeStr,
          adults: Number(adults) || 1,
          children: Number(children) || 0,
          roomRatePerNight: effectiveRate,
          discount: cleanDiscount,
          advanceAmount: cleanAdvance,
          paymentMethod,
          referenceNumber,
          specialInstructions,
          historicalReason,
          idempotencyKey: `bk-${selectedCustomer._id}-${selectedRoomId}-${Date.now()}`,
        }),
      });
      showToast(
        isWalkIn
          ? `Walk-in checked in! Booking ${booking.bookingCode}, Room ${booking.roomNumber} is now Occupied.`
          : `Reservation ${booking.bookingCode} confirmed for Room ${booking.roomNumber}.`
      );
      navigate(isWalkIn ? '/dashboard' : '/check-in');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-xl ${isWalkIn ? 'bg-gold-500 text-royal-900' : 'bg-royal-800 text-white'}`}>
            {isWalkIn ? <UserPlus className="w-6 h-6" /> : <CalendarPlus className="w-6 h-6" />}
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-royal-800">
              {isWalkIn ? 'Walk-In Customer (Direct Check-In)' : 'New Room Reservation'}
            </h1>
            <p className="text-xs text-slate-500">
              All dates & times are in Indian Standard Time (IST — Asia/Kolkata).
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* Step 1: Customer Selection */}
          <div className="card-premium p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-royal-800">1. Guest Information</h2>
              <button type="button" onClick={() => setShowNewCustomerModal(true)} className="btn-gold py-1.5 px-3 text-xs">
                <UserPlus className="w-3.5 h-3.5" />
                Register New Customer
              </button>
            </div>

            {selectedCustomer ? (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 font-bold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    {selectedCustomer.fullName}
                    <span className="text-xs font-semibold text-emerald-700">({selectedCustomer.mobile})</span>
                  </div>
                  <div className="text-xs text-emerald-800 mt-0.5">
                    {selectedCustomer.idProofType}: <b>{selectedCustomer.idProofNumberMasked || 'Verified'}</b> &bull; {selectedCustomer.address}, {selectedCustomer.city}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setEditingSelectedCustomer(true)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-royal-800 hover:underline"
                  >
                    <Edit className="w-3.5 h-3.5" /> Edit / Update ID
                  </button>
                  <button type="button" onClick={() => setSelectedCustomer(null)} className="text-xs font-bold text-rose-700 hover:underline">
                    Change Guest
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <SearchBar
                  value={customerQuery}
                  onChange={setCustomerQuery}
                  placeholder="Search returning customer by mobile number, name, or ID number..."
                />
                <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {customers.slice(0, 8).map((c) => (
                    <button
                      type="button"
                      key={c._id}
                      onClick={() => {
                        setSelectedCustomer(c);
                        setAdults(c.adults || 1);
                        setChildren(c.children || 0);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-royal-50 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900">{c.fullName}</span>
                        <span className="text-slate-500 ml-2">{c.mobile}</span>
                      </div>
                      <span className="text-royal-700 font-semibold">
                        {c.idProofType} &bull; {c.totalVisits} visits
                      </span>
                    </button>
                  ))}
                  {customers.length === 0 && (
                    <div className="p-3 text-xs text-slate-500 text-center">No customer records found. Click "Register New Customer" above.</div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Stay Dates & Times (IST) */}
          <div className="card-premium p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-royal-800">2. Stay Schedule (IST)</h2>
              <span className="text-xs font-semibold text-royal-700 bg-royal-50 px-2.5 py-1 rounded-full">
                {formatDate(checkInDate)} {formatTime(checkInTimeStr)} &rarr; {formatDate(expectedCheckOutDate)} {formatTime(expectedCheckOutTimeStr)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              <div>
                <label className="label-text">{isWalkIn ? 'Check-In Date (IST)' : 'Check-In Date (IST)'}</label>
                <input
                  type="date"
                  className="input-field"
                  required
                  min={isAdmin ? undefined : todayIST()}
                  value={checkInDate}
                  onChange={(e) => handleCheckInDateChange(e.target.value)}
                />
              </div>
              <div>
                <label className="label-text">Check-In Time (IST)</label>
                <input
                  type="time"
                  className="input-field"
                  required
                  min={!isAdmin && checkInDate === todayIST() ? nowTimeIST() : undefined}
                  value={checkInTimeStr}
                  onChange={(e) => setCheckInTimeStr(e.target.value)}
                />
              </div>
              <div>
                <label className="label-text">Check-Out Date (IST)</label>
                <input
                  type="date"
                  className="input-field"
                  required
                  min={checkInDate}
                  value={expectedCheckOutDate}
                  onChange={(e) => setExpectedCheckOutDate(e.target.value)}
                />
              </div>
              <div>
                <label className="label-text">Check-Out Time (IST)</label>
                <input
                  type="time"
                  className="input-field"
                  required
                  value={expectedCheckOutTimeStr}
                  onChange={(e) => setExpectedCheckOutTimeStr(e.target.value)}
                />
              </div>
            </div>

            {scheduleError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {scheduleError}
              </div>
            )}

            {isHistoricalEntry && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 space-y-2">
                <div className="text-xs font-bold text-amber-900">
                  Admin Historical Entry Mode: This booking will be logged in the system audit trail.
                </div>
                <input
                  className="input-field text-xs"
                  placeholder="Optional audit reason for historical date entry..."
                  value={historicalReason}
                  onChange={(e) => setHistoricalReason(e.target.value)}
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="label-text">Adults</label>
                <input type="number" min="1" className="input-field" value={adults} onChange={(e) => setAdults(e.target.value)} />
              </div>
              <div>
                <label className="label-text">Children</label>
                <input type="number" min="0" className="input-field" value={children} onChange={(e) => setChildren(e.target.value)} />
              </div>
              <div className="flex items-end">
                <div className="w-full px-3 py-2 rounded-lg bg-royal-50 border border-royal-100 text-sm font-bold text-royal-800 text-center">
                  {nights} Night{nights > 1 ? 's' : ''}
                </div>
              </div>
            </div>
          </div>

          {/* Step 3: Available Room Picker */}
          <div className="card-premium p-5 space-y-3">
            <h2 className="text-base font-extrabold text-royal-800 flex items-center gap-2">
              <BedDouble className="w-5 h-5 text-gold-600" />
              3. Select Available Room — Floor 1 ({rooms.length} available)
            </h2>

            {rooms.length === 0 ? (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm font-semibold text-red-700">
                No {isWalkIn ? 'Clean & Available' : 'non-overlapping'} rooms available for these dates.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {rooms.map((r) => {
                  const selected = r._id === selectedRoomId;
                  return (
                    <button
                      type="button"
                      key={r._id}
                      onClick={() => {
                        setSelectedRoomId(r._id);
                        setRoomRatePerNight(String(r.pricePerNight));
                      }}
                      className={`p-3 rounded-xl border-2 text-left transition-all ${
                        selected
                          ? 'border-royal-800 bg-royal-50 ring-2 ring-gold-400'
                          : 'border-slate-200 hover:border-royal-600 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-black text-base text-royal-800">Room {r.roomNumber}</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          {r.housekeepingStatus}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-700 mt-0.5">
                        {r.acType} Room
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Standard Room &bull; Floor 1
                      </div>
                      <div className="text-sm font-extrabold text-royal-800 mt-1.5">
                        {formatMoney(r.pricePerNight, settings.currencySymbol)}/night
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Pricing, Advance & Submit */}
        <div className="space-y-5">
          <div className="card-premium p-5 space-y-4 sticky top-5">
            <h2 className="text-base font-extrabold text-royal-800 border-b border-slate-200 pb-2">
              4. Tariff & Advance Summary
            </h2>

            {selectedRoom && (
              <div className="p-2.5 rounded-lg bg-royal-50 border border-royal-100 text-xs flex items-center justify-between">
                <span className="font-bold text-royal-800">
                  Room {selectedRoom.roomNumber} &bull; {selectedRoom.acType} Room
                </span>
                <span className="font-extrabold text-royal-800">
                  {formatMoney(selectedRoom.pricePerNight, settings.currencySymbol)}/night
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label-text">Room Rate / Night</label>
                <input
                  type="number"
                  min="0"
                  readOnly={!isAdmin}
                  className={`input-field font-bold ${!isAdmin ? 'bg-slate-100 text-slate-700' : ''}`}
                  value={roomRatePerNight}
                  onChange={(e) => isAdmin && setRoomRatePerNight(e.target.value)}
                />
              </div>
              <div>
                <label className="label-text">Discount ({settings.currencySymbol})</label>
                <input
                  type="number"
                  min="0"
                  max={roomCharges || undefined}
                  className="input-field"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">
                  Room Charges ({nights} x {formatMoney(effectiveRate, settings.currencySymbol)}):
                </span>
                <span className="font-semibold">{formatMoney(roomCharges, settings.currencySymbol)}</span>
              </div>
              {cleanDiscount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount:</span>
                  <span>- {formatMoney(cleanDiscount, settings.currencySymbol)}</span>
                </div>
              )}
              {taxAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Tax ({settings.taxRatePercent}%):</span>
                  <span>{formatMoney(taxAmount, settings.currencySymbol)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-300 text-base font-black text-royal-800">
                <span>Total Amount:</span>
                <span>{formatMoney(totalAmount, settings.currencySymbol)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label-text">Advance Collected</label>
                <input
                  type="number"
                  min="0"
                  className="input-field font-bold text-emerald-700"
                  value={advanceAmount}
                  onChange={(e) => setAdvanceAmount(e.target.value)}
                />
              </div>
              <div>
                <label className="label-text">Payment Method</label>
                <select className="input-field" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  {['Cash', 'UPI', 'Google Pay', 'PhonePe', 'Paytm', 'Debit Card', 'Credit Card', 'Bank Transfer'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {cleanAdvance > 0 && paymentMethod !== 'Cash' && (
              <div>
                <label className="label-text">UPI / Transaction Reference No.</label>
                <input
                  className="input-field"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Enter reference ID"
                />
              </div>
            )}

            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex justify-between items-center text-sm font-bold text-amber-900">
              <span>Remaining Balance:</span>
              <span className="text-lg">{formatMoney(remainingAmount, settings.currencySymbol)}</span>
            </div>

            <div>
              <label className="label-text">Special Instructions</label>
              <textarea
                rows={2}
                className="input-field"
                value={specialInstructions}
                onChange={(e) => setSpecialInstructions(e.target.value)}
                placeholder="Extra pillow, early check-in, pickup, etc."
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !selectedCustomer || !selectedRoomId || Boolean(scheduleError)}
              className={`w-full py-3 text-base font-extrabold rounded-xl shadow-md transition-all ${
                isWalkIn ? 'btn-gold' : 'btn-royal'
              }`}
            >
              {submitting
                ? 'Processing...'
                : isWalkIn
                ? 'Confirm Walk-In & Check-In Now'
                : 'Confirm Room Reservation'}
            </button>
          </div>
        </div>
      </form>

      {showNewCustomerModal && (
        <CustomerFormModal
          onClose={() => setShowNewCustomerModal(false)}
          onSaved={(cust) => {
            setSelectedCustomer(cust);
            setAdults(cust.adults || 1);
            setChildren(cust.children || 0);
            setShowNewCustomerModal(false);
          }}
        />
      )}
      {editingSelectedCustomer && selectedCustomer && (
        <CustomerFormModal
          initialData={selectedCustomer}
          onClose={() => setEditingSelectedCustomer(false)}
          onSaved={(cust) => {
            setSelectedCustomer(cust);
            setEditingSelectedCustomer(false);
          }}
        />
      )}
    </div>
  );
}
