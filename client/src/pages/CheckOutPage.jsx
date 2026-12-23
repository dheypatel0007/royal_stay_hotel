import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Plus, Trash2, CheckCircle2, Receipt } from 'lucide-react';
import { apiFetch, formatDateTime, formatMoney } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import SearchBar from '../components/SearchBar';

const SERVICE_CATEGORIES = ['Food', 'Laundry', 'Room Service', 'Extra Bed', 'Late Checkout', 'Other Charges'];
const PAYMENT_METHODS = ['Cash', 'UPI', 'Google Pay', 'PhonePe', 'Paytm', 'Debit Card', 'Credit Card', 'Bank Transfer'];

export default function CheckOutPage() {
  const { settings, showToast } = useAuth();
  const navigate = useNavigate();

  const [q, setQ] = useState('');
  const [stays, setStays] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [loadingList, setLoadingList] = useState(true);

  const [svcCategory, setSvcCategory] = useState('Food');
  const [svcDesc, setSvcDesc] = useState('');
  const [svcQty, setSvcQty] = useState('1');
  const [svcPrice, setSvcPrice] = useState('');
  const [serviceIdempotencyKey, setServiceIdempotencyKey] = useState('');
  const [addingSvc, setAddingSvc] = useState(false);

  const [discountInput, setDiscountInput] = useState('0');
  const [collectAmount, setCollectAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);

  const loadCheckedIn = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await apiFetch(`/api/bookings?status=Checked-In&q=${encodeURIComponent(q)}`);
      setStays(list);
      if (list.length > 0 && (!selectedId || !list.some((x) => x._id === selectedId))) {
        setSelectedId(list[0]._id);
      } else if (list.length === 0) {
        setSelectedId('');
        setDetail(null);
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoadingList(false);
    }
  }, [q, selectedId, showToast]);

  useEffect(() => {
    loadCheckedIn();
  }, [loadCheckedIn]);

  const loadDetail = useCallback(async (id) => {
    if (!id) return;
    try {
      const d = await apiFetch(`/api/bookings/${id}`);
      setDetail(d);
      setDiscountInput(String(d.discount || 0));
      setCollectAmount(String(Math.max(0, d.remainingAmount || 0)));
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [showToast]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    if (!detail?._id) return;
    const storageKey = `rsh-service-charge:${detail._id}`;
    const key = sessionStorage.getItem(storageKey) || crypto.randomUUID();
    sessionStorage.setItem(storageKey, key);
    setServiceIdempotencyKey(key);
  }, [detail?._id]);

  async function handleAddService(e) {
    e.preventDefault();
    if (!detail || !svcDesc || svcPrice === '') return;
    setAddingSvc(true);
    const key = serviceIdempotencyKey || crypto.randomUUID();
    sessionStorage.setItem(`rsh-service-charge:${detail._id}`, key);
    setServiceIdempotencyKey(key);
    try {
      await apiFetch(`/api/bookings/${detail._id}/services`, {
        method: 'POST',
        body: JSON.stringify({
          category: svcCategory,
          description: svcDesc,
          quantity: Number(svcQty) || 1,
          unitPrice: Number(svcPrice) || 0,
          idempotencyKey: key,
        }),
      });
      setSvcDesc('');
      setSvcQty('1');
      setSvcPrice('');
      const nextKey = crypto.randomUUID();
      sessionStorage.setItem(`rsh-service-charge:${detail._id}`, nextKey);
      setServiceIdempotencyKey(nextKey);
      await loadDetail(detail._id);
      showToast('Extra charge added and bill recalculated.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setAddingSvc(false);
    }
  }

  async function handleRemoveService(serviceId) {
    if (!detail) return;
    try {
      await apiFetch(`/api/bookings/${detail._id}/services/${serviceId}`, { method: 'DELETE' });
      await loadDetail(detail._id);
      showToast('Charge removed.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const previewDiscount = Math.max(0, Number(discountInput) || 0);
  const previewSubtotal = detail
    ? Math.max(0, (Number(detail.roomCharges) || 0) + (Number(detail.extraChargesTotal) || 0) - previewDiscount)
    : 0;
  const previewTax = detail && settings.taxEnabled ? Math.round((previewSubtotal * (Number(settings.taxRatePercent) || 0)) / 100) : 0;
  const previewFinalAmount = previewSubtotal + previewTax;
  const paidSoFar = detail ? Number(detail.paidAmount) || 0 : 0;
  const previewRemaining = Math.max(0, previewFinalAmount - paidSoFar);

  useEffect(() => {
    if (detail) {
      setCollectAmount(String(previewRemaining));
    }
  }, [previewRemaining, detail]);

  async function handleCompleteCheckout(e) {
    e.preventDefault();
    if (!detail) return;
    setCheckingOut(true);
    try {
      const res = await apiFetch(`/api/bookings/${detail._id}/check-out`, {
        method: 'POST',
        body: JSON.stringify({
          discount: previewDiscount,
          collectAmount: Math.max(0, Number(collectAmount) || 0),
          paymentMethod,
          referenceNumber,
          paymentNotes,
          idempotencyKey: `checkout-${detail._id}-${Date.now()}`,
        }),
      });
      showToast(`Check-out complete! Room ${detail.roomNumber} moved to Cleaning. Invoice ${res.invoice.invoiceNumber} generated.`);
      navigate(`/billing?invoiceId=${res.invoice._id}`);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setCheckingOut(false);
    }
  }

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-rose-700 text-white">
            <LogOut className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-royal-800">Guest Check-Out & Final Settlement</h1>
            <p className="text-xs text-slate-500">
              Search active stay by Room, Name, Mobile, or Booking ID &bull; Add extra charges &bull; Collect payment &bull; Generate final bill.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-3">
          <div className="card-premium p-3">
            <SearchBar
              compact
              value={q}
              onChange={setQ}
              placeholder="Search Room, Name, Mobile, Booking ID..."
            />
          </div>

          <div className="card-premium divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
            {loadingList ? (
              <div className="p-6 text-center text-xs text-slate-500">Loading active stays...</div>
            ) : stays.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No Checked-In guests found.</div>
            ) : (
              stays.map((s) => (
                <button
                  key={s._id}
                  onClick={() => setSelectedId(s._id)}
                  className={`w-full text-left p-4 transition-colors ${
                    selectedId === s._id ? 'bg-royal-50 border-l-4 border-l-royal-800' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-base text-royal-800">Room {s.roomNumber}</span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-red-100 text-red-800">{s.bookingCode}</span>
                  </div>
                  <div className="font-bold text-slate-900 text-sm mt-1">{s.customerId?.fullName || 'Guest'}</div>
                  <div className="text-xs text-slate-500">{s.customerId?.mobile}</div>
                  <div className="flex justify-between text-xs mt-2 font-semibold">
                    <span>Total: {formatMoney(s.totalAmount, settings.currencySymbol)}</span>
                    <span className={s.remainingAmount > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                      Due: {formatMoney(s.remainingAmount, settings.currencySymbol)}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-8 space-y-5">
          {!detail ? (
            <div className="card-premium p-12 text-center text-slate-500">Select a Checked-In guest on the left to begin check-out.</div>
          ) : (
            <>
              <div className="card-premium p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <span className="text-xs font-bold px-2 py-0.5 rounded bg-royal-50 text-royal-800">{detail.bookingCode}</span>
                    <h2 className="text-xl font-black text-slate-900 mt-1">{detail.customerId?.fullName}</h2>
                    <p className="text-xs text-slate-600">
                      Mobile: <b>{detail.customerId?.mobile}</b> &bull; {detail.customerId?.idProofType}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-black text-royal-800">
                      Room {detail.roomNumber} ({detail.roomType})
                    </div>
                    <div className="text-xs text-slate-500">
                      Checked In (IST): {formatDateTime(detail.actualCheckInAt || detail.checkInDate)}
                    </div>
                    <div className="text-xs text-slate-500">
                      Nights: <b>{detail.nights}</b> &bull; Rate: {formatMoney(detail.roomRatePerNight, settings.currencySymbol)}/night
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  <h3 className="text-sm font-extrabold text-royal-800 uppercase tracking-wide">
                    Extra Charges (Food, Laundry, Room Service, Extra Bed, Late Checkout)
                  </h3>
                  <form onSubmit={handleAddService} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <select className="input-field sm:col-span-3" value={svcCategory} onChange={(e) => setSvcCategory(e.target.value)}>
                      {SERVICE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <input
                      className="input-field sm:col-span-4"
                      placeholder="Item / Description"
                      required
                      value={svcDesc}
                      onChange={(e) => setSvcDesc(e.target.value)}
                    />
                    <input
                      type="number"
                      min="1"
                      className="input-field sm:col-span-1"
                      placeholder="Qty"
                      value={svcQty}
                      onChange={(e) => setSvcQty(e.target.value)}
                    />
                    <input
                      type="number"
                      min="0"
                      className="input-field sm:col-span-2"
                      placeholder="Rate"
                      required
                      value={svcPrice}
                      onChange={(e) => setSvcPrice(e.target.value)}
                    />
                    <button type="submit" disabled={addingSvc} className="btn-royal sm:col-span-2 py-2 text-xs">
                      <Plus className="w-4 h-4" /> Add
                    </button>
                  </form>

                  {(detail.services || []).length > 0 && (
                    <div className="border border-slate-200 rounded-lg overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-100 text-slate-600 font-bold">
                          <tr>
                            <th className="text-left px-3 py-2">Category</th>
                            <th className="text-left px-3 py-2">Description</th>
                            <th className="text-right px-3 py-2">Qty</th>
                            <th className="text-right px-3 py-2">Rate</th>
                            <th className="text-right px-3 py-2">Total</th>
                            <th className="px-2 py-2"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.services.map((s) => (
                            <tr key={s._id}>
                              <td className="px-3 py-2 font-semibold">{s.category}</td>
                              <td className="px-3 py-2">{s.description}</td>
                              <td className="px-3 py-2 text-right">{s.quantity}</td>
                              <td className="px-3 py-2 text-right">{formatMoney(s.unitPrice, settings.currencySymbol)}</td>
                              <td className="px-3 py-2 text-right font-bold">{formatMoney(s.total, settings.currencySymbol)}</td>
                              <td className="px-2 py-2 text-right">
                                <button type="button" onClick={() => handleRemoveService(s._id)} className="text-red-600 hover:text-red-800">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              <form onSubmit={handleCompleteCheckout} className="card-premium p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-2.5 text-sm bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <h3 className="text-sm font-extrabold text-royal-800 uppercase tracking-wide mb-2">Automatic Bill Calculation</h3>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Room Charges ({detail.nights} nights):</span>
                    <span className="font-semibold">{formatMoney(detail.roomCharges, settings.currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">+ Additional Charges:</span>
                    <span className="font-semibold">{formatMoney(detail.extraChargesTotal, settings.currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600">- Discount ({settings.currencySymbol}):</span>
                    <input
                      type="number"
                      min="0"
                      className="input-field w-28 text-right py-1"
                      value={discountInput}
                      onChange={(e) => setDiscountInput(e.target.value)}
                    />
                  </div>
                  {previewTax > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">+ Tax ({settings.taxRatePercent}%):</span>
                      <span className="font-semibold">{formatMoney(previewTax, settings.currencySymbol)}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 border-t border-slate-300 font-black text-base text-royal-800">
                    <span>= Final Amount:</span>
                    <span>{formatMoney(previewFinalAmount, settings.currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-semibold pt-1">
                    <span>Advance Paid:</span>
                    <span>{formatMoney(detail.advanceAmount, settings.currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Total Previous Payments:</span>
                    <span>{formatMoney(paidSoFar, settings.currencySymbol)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-300 font-black text-base text-rose-700">
                    <span>Remaining Balance:</span>
                    <span>{formatMoney(previewRemaining, settings.currencySymbol)}</span>
                  </div>
                </div>

                <div className="space-y-3 min-w-0">
                  <h3 className="text-sm font-extrabold text-royal-800 uppercase tracking-wide">Collect Final Payment</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="label-text">Amount Collecting Now</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="input-field font-black text-lg text-emerald-700"
                        value={collectAmount}
                        onChange={(e) => setCollectAmount(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label-text">Payment Method</label>
                      <select className="input-field" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="label-text">UPI / Card / Transaction Ref No.</label>
                    <input
                      className="input-field"
                      value={referenceNumber}
                      onChange={(e) => setReferenceNumber(e.target.value)}
                      placeholder="Optional reference number"
                    />
                  </div>
                  <div>
                    <label className="label-text">Checkout Notes</label>
                    <input
                      className="input-field"
                      value={paymentNotes}
                      onChange={(e) => setPaymentNotes(e.target.value)}
                      placeholder="Key returned, etc."
                    />
                  </div>

                  <button type="submit" disabled={checkingOut} className="w-full btn-gold py-3 text-base font-extrabold shadow-md">
                    <CheckCircle2 className="w-5 h-5" />
                    {checkingOut ? 'Finalizing Checkout...' : 'COMPLETE CHECK-OUT & GENERATE BILL'}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/billing?bookingId=${detail._id}`)}
                    className="w-full btn-outline py-2 text-xs"
                  >
                    <Receipt className="w-4 h-4" /> Preview Interim Bill
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
