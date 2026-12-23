import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Receipt, Download, Printer, Share2, FilePlus2 } from 'lucide-react';
import { apiFetch, authUrl, formatDateTime, formatMoney } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import SearchBar from '../components/SearchBar';

export default function BillingPage() {
  const { settings, showToast } = useAuth();
  const [searchParams] = useSearchParams();

  const [q, setQ] = useState('');
  const [invoices, setInvoices] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [selectedBookingForGen, setSelectedBookingForGen] = useState('');
  const [generating, setGenerating] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [invList, bkList] = await Promise.all([
        apiFetch(`/api/invoices?q=${encodeURIComponent(q)}`),
        apiFetch('/api/bookings?status=Checked-Out'),
      ]);
      setInvoices(invList);
      setBookings(bkList);

      const urlInvId = searchParams.get('invoiceId');
      if (urlInvId) {
        const match = invList.find((i) => i._id === urlInvId);
        if (match) setSelectedInvoice(match);
      } else if (invList[0] && !selectedInvoice) {
        setSelectedInvoice(invList[0]);
      }
      if (bkList[0] && !selectedBookingForGen) {
        setSelectedBookingForGen(searchParams.get('bookingId') || bkList[0]._id);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [q, searchParams, selectedInvoice, selectedBookingForGen, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const bId = searchParams.get('bookingId');
    if (bId) {
      apiFetch(`/api/invoices/from-booking/${bId}`, { method: 'POST' })
        .then((inv) => setSelectedInvoice(inv))
        .catch(() => {});
    }
  }, [searchParams]);

  async function handleGenerateFromBooking() {
    if (!selectedBookingForGen) return;
    setGenerating(true);
    try {
      const inv = await apiFetch(`/api/invoices/from-booking/${selectedBookingForGen}`, { method: 'POST' });
      setSelectedInvoice(inv);
      await loadData();
      showToast(`Invoice ${inv.invoiceNumber} ready.`);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setGenerating(false);
    }
  }

  function handleWhatsAppShare(inv) {
    const cust = inv.customerSnapshot || {};
    const hotel = inv.hotelSnapshot || {};
    const mobileClean = String(cust.mobile || '').replace(/\D/g, '');
    const waPhone = mobileClean.length === 10 ? `91${mobileClean}` : mobileClean;
    const text = [
      `*${hotel.hotelName || 'ROYAL STAY HOTEL'}*`,
      `Invoice No: *${inv.invoiceNumber}*`,
      `Booking ID: ${inv.bookingCode}`,
      `Guest: ${cust.fullName}`,
      `Room: ${inv.roomNumber} (${inv.roomType})`,
      `Nights: ${inv.nights}`,
      `Grand Total: *${formatMoney(inv.grandTotal, settings.currencySymbol)}*`,
      `Total Paid: ${formatMoney(inv.totalPaid, settings.currencySymbol)}`,
      `Balance Due: ${formatMoney(inv.remainingBalance, settings.currencySymbol)}`,
      `Thank you for staying with us!`,
    ].join('\n');
    const url = `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  const hotel = selectedInvoice?.hotelSnapshot || settings;
  const cust = selectedInvoice?.customerSnapshot || {};

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-700 text-white">
            <Receipt className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-royal-800">Billing, Invoices & Receipts</h1>
            <p className="text-xs text-slate-500">Generate, print (Ctrl+P), download real PDF, share on WhatsApp, or reprint old invoices.</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            className="input-field w-64 text-xs"
            value={selectedBookingForGen}
            onChange={(e) => setSelectedBookingForGen(e.target.value)}
          >
            {bookings.length === 0 && <option value="">No bookings available</option>}
            {bookings.map((b) => (
              <option key={b._id} value={b._id}>
                Room {b.roomNumber} — {b.customerId?.fullName} ({b.bookingCode})
              </option>
            ))}
          </select>
          <button onClick={handleGenerateFromBooking} disabled={generating || !selectedBookingForGen} className="btn-royal py-2 text-xs">
            <FilePlus2 className="w-4 h-4" />
            {generating ? 'Generating...' : 'Generate / Refresh Bill'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="no-print lg:col-span-4 space-y-3">
          <div className="card-premium p-3">
            <SearchBar
              compact
              value={q}
              onChange={setQ}
              placeholder="Search Invoice #, Booking ID, Guest, Room..."
            />
          </div>

          <div className="card-premium divide-y divide-slate-100 max-h-[650px] overflow-y-auto">
            {invoices.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No invoices generated yet.</div>
            ) : (
              invoices.map((inv) => (
                <button
                  key={inv._id}
                  onClick={() => setSelectedInvoice(inv)}
                  className={`w-full text-left p-3.5 transition-colors ${
                    selectedInvoice?._id === inv._id ? 'bg-royal-50 border-l-4 border-l-royal-800' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-xs text-royal-800">{inv.invoiceNumber}</span>
                    <span className="text-[11px] font-bold text-slate-500">Room {inv.roomNumber}</span>
                  </div>
                  <div className="font-bold text-sm text-slate-900 mt-0.5">{inv.customerSnapshot?.fullName}</div>
                  <div className="flex justify-between text-xs mt-1 text-slate-600">
                    <span>{inv.bookingCode}</span>
                    <span className="font-bold text-royal-800">{formatMoney(inv.grandTotal, settings.currencySymbol)}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-8">
          {!selectedInvoice ? (
            <div className="card-premium p-12 text-center text-slate-500">Select an invoice or generate one from a booking.</div>
          ) : (
            <div className="space-y-3">
              <div className="no-print flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn-royal py-2 text-xs"
                >
                  <Download className="w-4 h-4" />
                  Save PDF / Print
                </button>
                <button onClick={() => window.print()} className="btn-outline py-2 text-xs">
                  <Printer className="w-4 h-4" />
                  Print Invoice
                </button>
                <button onClick={() => handleWhatsAppShare(selectedInvoice)} className="btn-gold py-2 text-xs">
                  <Share2 className="w-4 h-4" />
                  Share on WhatsApp
                </button>
              </div>

              <div className="bg-white rounded-xl border border-slate-300 shadow-md overflow-hidden">
                <div className="bg-royal-800 text-white p-6 border-b-4 border-gold-500 flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-4">
                    {hotel.logoPath && (
                      <img src={hotel.logoPath} alt="Logo" className="w-16 h-16 rounded-lg bg-white object-cover p-1" />
                    )}
                    <div>
                      <h2 className="text-2xl font-black tracking-wide text-gold-400">{hotel.hotelName || 'ROYAL STAY HOTEL'}</h2>
                      <p className="text-xs text-slate-200 mt-1">Address: {hotel.address || '-'}</p>
                      <p className="text-xs text-slate-200">
                        Contact: {hotel.contact || '-'} &bull; Email: {hotel.email || '-'}
                      </p>
                      {hotel.gstNumber && <p className="text-xs text-gold-400 mt-0.5">GSTIN: {hotel.gstNumber}</p>}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-extrabold uppercase tracking-widest text-gold-400">Tax Invoice / Receipt</div>
                    <div className="text-base font-bold mt-1">{selectedInvoice.invoiceNumber}</div>
                    <div className="text-xs text-slate-300">Booking ID: {selectedInvoice.bookingCode}</div>
                    <div className="text-xs text-slate-300">Issued (IST): {formatDateTime(selectedInvoice.issuedAt)}</div>
                  </div>
                </div>

                <div className="p-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                      <div className="font-extrabold text-royal-800 uppercase tracking-wider mb-1">Guest Information</div>
                      <div className="text-sm font-bold text-slate-900">{cust.fullName}</div>
                      <div>Mobile: <b>{cust.mobile}</b></div>
                      <div>Address: {[cust.address, cust.city, cust.state, cust.pinCode].filter(Boolean).join(', ')}</div>
                      <div>ID Proof: {cust.idProofType}</div>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                      <div className="font-extrabold text-royal-800 uppercase tracking-wider mb-1">Stay Details (IST)</div>
                      <div className="text-sm font-bold text-royal-800">
                        Room {selectedInvoice.roomNumber} ({selectedInvoice.roomType})
                      </div>
                      <div>Check-In: <b>{formatDateTime(selectedInvoice.checkInAt)}</b></div>
                      <div>Check-Out: <b>{formatDateTime(selectedInvoice.checkOutAt)}</b></div>
                      <div>
                        Nights: <b>{selectedInvoice.nights}</b> &bull; Rate: {formatMoney(selectedInvoice.roomRatePerNight, settings.currencySymbol)}/night
                      </div>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-royal-800 text-white text-xs uppercase">
                        <tr>
                          <th className="text-left px-4 py-2.5">Description</th>
                          <th className="text-right px-4 py-2.5">Qty / Nights</th>
                          <th className="text-right px-4 py-2.5">Rate</th>
                          <th className="text-right px-4 py-2.5">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        <tr>
                          <td className="px-4 py-2.5 font-semibold">
                            Room Tariff — Room {selectedInvoice.roomNumber} ({selectedInvoice.roomType})
                          </td>
                          <td className="px-4 py-2.5 text-right">{selectedInvoice.nights} Night(s)</td>
                          <td className="px-4 py-2.5 text-right">{formatMoney(selectedInvoice.roomRatePerNight, settings.currencySymbol)}</td>
                          <td className="px-4 py-2.5 text-right font-bold">{formatMoney(selectedInvoice.roomCharges, settings.currencySymbol)}</td>
                        </tr>
                        {(selectedInvoice.services || []).map((s, idx) => (
                          <tr key={idx}>
                            <td className="px-4 py-2.5">{s.category}: {s.description}</td>
                            <td className="px-4 py-2.5 text-right">{s.quantity}</td>
                            <td className="px-4 py-2.5 text-right">{formatMoney(s.unitPrice, settings.currencySymbol)}</td>
                            <td className="px-4 py-2.5 text-right font-bold">{formatMoney(s.total, settings.currencySymbol)}</td>
                          </tr>
                        ))}
                        {(selectedInvoice.creditNotes || []).map((note) => (
                          <tr key={note.id} className="text-rose-700">
                            <td className="px-4 py-2.5">
                              Credit note {note.creditNoteNumber}: {note.reason}
                            </td>
                            <td className="px-4 py-2.5 text-right">Credit</td>
                            <td className="px-4 py-2.5 text-right">-</td>
                            <td className="px-4 py-2.5 text-right font-bold">- {formatMoney(note.amount, settings.currencySymbol)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                    <div className="text-xs text-slate-600 space-y-1 p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="font-bold text-royal-800 uppercase">Payment Reference</div>
                      <div>Method(s): <b>{selectedInvoice.paymentMethodSummary || 'N/A'}</b></div>
                      <div>Transaction Ref: {(selectedInvoice.transactionReferences || []).join(', ') || 'None'}</div>
                      <div>Prepared By: {selectedInvoice.issuedByName || 'Front Desk'}</div>
                    </div>

                    <div className="space-y-1.5 text-sm">
                      <div className="flex justify-between">
                        <span className="text-slate-600">Room Charges:</span>
                        <span>{formatMoney(selectedInvoice.roomCharges, settings.currencySymbol)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Additional Services:</span>
                        <span>{formatMoney(selectedInvoice.extraChargesTotal, settings.currencySymbol)}</span>
                      </div>
                      {Number(selectedInvoice.discount) > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>Discount:</span>
                          <span>- {formatMoney(selectedInvoice.discount, settings.currencySymbol)}</span>
                        </div>
                      )}
                      {Number(selectedInvoice.taxAmount) > 0 && (
                        <div className="flex justify-between">
                          <span>Tax ({selectedInvoice.taxRatePercent}%):</span>
                          <span>{formatMoney(selectedInvoice.taxAmount, settings.currencySymbol)}</span>
                        </div>
                      )}
                      <div className="flex justify-between px-3 py-2 rounded-lg bg-royal-800 text-gold-400 font-black text-base">
                        <span>Original Invoice Total:</span>
                        <span>{formatMoney(selectedInvoice.grandTotal, settings.currencySymbol)}</span>
                      </div>
                      {selectedInvoice.creditTotal > 0 && (
                        <div className="flex justify-between text-rose-700 font-bold">
                          <span>Credit Notes:</span>
                          <span>- {formatMoney(selectedInvoice.creditTotal, settings.currencySymbol)}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold">
                        <span>Adjusted Total:</span>
                        <span>{formatMoney(selectedInvoice.adjustedGrandTotal, settings.currencySymbol)}</span>
                      </div>
                      <div className="flex justify-between text-xs pt-1">
                        <span>Advance Paid:</span>
                        <span>{formatMoney(selectedInvoice.advancePaid, settings.currencySymbol)}</span>
                      </div>
                      <div className="flex justify-between text-sm font-bold text-emerald-700">
                        <span>Total Paid:</span>
                        <span>{formatMoney(selectedInvoice.totalPaid, settings.currencySymbol)}</span>
                      </div>
                      <div className="flex justify-between text-sm font-bold text-rose-700 border-t border-slate-200 pt-1">
                        <span>Remaining Balance:</span>
                        <span>{formatMoney(selectedInvoice.remainingBalance, settings.currencySymbol)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-200 text-center text-xs text-slate-500 space-y-1">
                    <div className="font-bold text-royal-800">{hotel.invoiceHeaderNote}</div>
                    <div>{hotel.invoiceFooterNote}</div>
                    <div className="text-[11px]">{hotel.invoiceTerms}</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
