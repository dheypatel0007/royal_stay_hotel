import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BedDouble,
  CheckCircle2,
  UserCheck,
  CalendarClock,
  Sparkles,
  Wrench,
  LogIn,
  LogOut,
  IndianRupee,
  AlertCircle,
  CalendarPlus,
  UserPlus,
  Receipt,
  Search,
  Eye,
  CreditCard,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, formatDate, formatMoney, formatTime } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  QuickAvailableRoomsModal,
  QuickCustomerSearchModal,
  QuickPaymentModal,
} from '../components/QuickModals';
import HousekeepingPage from './HousekeepingPage';
import { DashboardSkeleton } from '../components/LoadingSkeleton';

const ROOM_STATUS_CARD = {
  Available: 'bg-emerald-50/70 border-emerald-200 text-emerald-950 hover:border-emerald-400',
  Occupied: 'bg-rose-50/70 border-rose-200 text-rose-950 hover:border-rose-400',
  Reserved: 'bg-amber-50/70 border-amber-200 text-amber-950 hover:border-amber-400',
  Cleaning: 'bg-sky-50/70 border-sky-200 text-sky-950 hover:border-sky-400',
  Maintenance: 'bg-slate-100 border-slate-300 text-slate-800 hover:border-slate-400',
};

const ROOM_BADGE = {
  Available: 'bg-emerald-100 text-emerald-800',
  Occupied: 'bg-rose-100 text-rose-800',
  Reserved: 'bg-amber-100 text-amber-800',
  Cleaning: 'bg-sky-100 text-sky-800',
  Maintenance: 'bg-slate-200 text-slate-700',
};

function OccupancyDonut({ total = 12, occupied = 0, reserved = 0, available = 0, cleaning = 0, maintenance = 0 }) {
  const safeTotal = Math.max(1, total);
  const pctOccupied = Math.round((occupied / safeTotal) * 100);
  const r = 40;
  const c = 2 * Math.PI * r;

  const segments = [
    { val: occupied, color: '#DC2626' },
    { val: reserved, color: '#D97706' },
    { val: cleaning, color: '#0284C7' },
    { val: maintenance, color: '#64748B' },
    { val: available, color: '#059669' },
  ];

  let offset = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative w-28 h-28 shrink-0">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="#E2E8F0" strokeWidth="11" />
          {segments.map((seg, i) => {
            if (seg.val <= 0) return null;
            const len = (seg.val / safeTotal) * c;
            const el = (
              <circle
                key={i}
                cx="50"
                cy="50"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth="11"
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
              />
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-black text-royal-800">{pctOccupied}%</span>
          <span className="text-[10px] font-bold text-slate-500 uppercase">Occupied</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2 text-xs">
        {[
          { label: 'Available', count: available, dot: 'bg-emerald-600' },
          { label: 'Occupied', count: occupied, dot: 'bg-red-600' },
          { label: 'Reserved', count: reserved, dot: 'bg-amber-500' },
          { label: 'Cleaning', count: cleaning, dot: 'bg-sky-600' },
          { label: 'Maintenance', count: maintenance, dot: 'bg-slate-500' },
        ].map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-slate-600">
              <span className={`w-2.5 h-2.5 rounded-full ${item.dot}`} />
              {item.label}
            </span>
            <span className="font-bold text-slate-900">{item.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { user, settings, realtimeTick } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showAvailModal, setShowAvailModal] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/dashboard');
      setData(res);
    } catch (err) {
      setError(err.message || 'Unable to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role !== 'HOUSEKEEPING') {
      loadDashboard();
    }
  }, [loadDashboard, user?.role, realtimeTick]);

  if (user?.role === 'HOUSEKEEPING') {
    return <HousekeepingPage />;
  }

  if (loading && !data) {
    return <DashboardSkeleton />;
  }

  const stats = data?.stats || {};
  const rooms = data?.rooms || [];
  const arrivals = data?.todaysArrivals || [];
  const departures = data?.todaysDepartures || [];
  const recentBookings = data?.recentBookings || [];
  const recentTransactions = data?.recentTransactions || [];

  const isFrontDesk = ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'].includes(user?.role);
  const canFinance = ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'].includes(user?.role);

  const kpiCards = [
    { label: 'Total Rooms', value: stats.totalRooms ?? 0, icon: BedDouble, color: 'text-royal-800 bg-royal-50' },
    { label: 'Available Rooms', value: stats.availableRooms ?? 0, icon: CheckCircle2, color: 'text-emerald-700 bg-emerald-50' },
    { label: 'Occupied Rooms', value: stats.occupiedRooms ?? 0, icon: UserCheck, color: 'text-red-700 bg-red-50' },
    { label: 'Reserved Rooms', value: stats.reservedRooms ?? 0, icon: CalendarClock, color: 'text-amber-700 bg-amber-50' },
    { label: 'Cleaning Rooms', value: stats.cleaningRooms ?? 0, icon: Sparkles, color: 'text-sky-700 bg-sky-50' },
    { label: 'Maintenance Rooms', value: stats.maintenanceRooms ?? 0, icon: Wrench, color: 'text-slate-700 bg-slate-100' },
    { label: "Today's Check-ins", value: stats.todaysCheckIns ?? 0, icon: LogIn, color: 'text-blue-700 bg-blue-50' },
    { label: "Today's Check-outs", value: stats.todaysCheckOuts ?? 0, icon: LogOut, color: 'text-indigo-700 bg-indigo-50' },
    {
      label: "Today's Collection",
      value: formatMoney(stats.todaysCollections ?? 0, settings.currencySymbol),
      icon: IndianRupee,
      color: 'text-emerald-800 bg-emerald-50',
    },
    {
      label: 'Pending Payments',
      value: formatMoney(stats.pendingPayments ?? 0, settings.currencySymbol),
      icon: AlertCircle,
      color: 'text-rose-700 bg-rose-50',
    },
  ];

  const quickActions = [
    { label: 'New Booking', icon: CalendarPlus, show: isFrontDesk, cls: 'btn-primary', onClick: () => navigate('/new-booking') },
    { label: 'Walk-in', icon: UserPlus, show: isFrontDesk, cls: 'btn-gold', onClick: () => navigate('/walk-in') },
    { label: 'Check-in', icon: LogIn, show: isFrontDesk, cls: 'btn-success', onClick: () => navigate('/check-in') },
    { label: 'Check-out', icon: LogOut, show: isFrontDesk, cls: 'btn-danger', onClick: () => navigate('/check-out') },
    { label: 'Generate Bill', icon: Receipt, show: canFinance, cls: 'btn-secondary', onClick: () => navigate('/billing') },
    { label: 'Search Guest', icon: Search, show: isFrontDesk, cls: 'btn-secondary', onClick: () => setShowSearchModal(true) },
    { label: 'Available Rooms', icon: Eye, show: isFrontDesk, cls: 'btn-secondary', onClick: () => setShowAvailModal(true) },
    { label: 'Collect Payment', icon: CreditCard, show: canFinance, cls: 'btn-gold', onClick: () => setShowPayModal(true) },
  ].filter((a) => a.show);

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-royal-800 tracking-tight">Reception Dashboard</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {settings.hotelName} &bull; {stats.totalRooms ?? 0} Rooms (Floor 1) &bull; Customers: <b>{stats.totalCustomers ?? 0}</b> &bull; Bookings: <b>{stats.totalBookings ?? 0}</b>
          </p>
        </div>
        <button onClick={loadDashboard} className="btn-secondary h-9 px-3 text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3">
          <span>{error}</span>
          <button onClick={loadDashboard} className="btn-secondary h-8 px-3 text-xs shrink-0">
            Retry
          </button>
        </div>
      )}

      {isFrontDesk && ((stats.pendingOnlineRequests ?? 0) > 0 || (stats.cancellationRequests ?? 0) > 0) && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-between gap-3">
          <span>
            Live Website Alerts: <b>{stats.pendingOnlineRequests ?? 0}</b> pending online booking request(s) and{' '}
            <b>{stats.cancellationRequests ?? 0}</b> cancellation request(s) awaiting review.
          </span>
          <button onClick={() => navigate('/online-requests')} className="btn-gold h-8 px-3 text-xs shrink-0">
            Review Online Requests &rarr;
          </button>
        </div>
      )}

      {/* 10 Compact KPI Cards */}
      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
        {kpiCards.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="card-premium px-3.5 py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-slate-500 truncate">{k.label}</div>
                <div className="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5 truncate">{k.value}</div>
              </div>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${k.color}`}>
                <Icon className="w-4 h-4" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Actions Strip */}
      {quickActions.length > 0 && (
        <div className="card-premium p-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">Quick Actions:</span>
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button key={act.label} onClick={act.onClick} className={`${act.cls} h-9 px-3 text-xs`}>
                <Icon className="w-3.5 h-3.5" />
                <span>{act.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Occupancy Chart + 12-Room Floor 1 Grid (aligned to top, no stretched empty bottom) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 card-premium p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-royal-800 uppercase tracking-wider">Room Occupancy Overview</h2>
            <span className="text-[11px] font-semibold text-slate-500">Floor 1</span>
          </div>
          <OccupancyDonut
            total={stats.totalRooms ?? 0}
            available={stats.availableRooms || 0}
            occupied={stats.occupiedRooms || 0}
            reserved={stats.reservedRooms || 0}
            cleaning={stats.cleaningRooms || 0}
            maintenance={stats.maintenanceRooms || 0}
          />
          <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>{stats.totalRooms ?? 0} Total Rooms</span>
            <button onClick={() => navigate('/rooms')} className="text-royal-800 font-semibold hover:underline">
              Room Management &rarr;
            </button>
          </div>
        </div>

        <div className="xl:col-span-8 card-premium p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-bold text-royal-800 uppercase tracking-wider">
              Floor 1 — Live Rooms ({rooms.length})
            </h2>
            <span className="text-[11px] text-slate-500">Click available room for Walk-In</span>
          </div>
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {rooms.map((room) => (
              <button
                key={room._id}
                onClick={() =>
                  navigate(
                    isFrontDesk && room.status === 'Available' && room.housekeepingStatus === 'Clean'
                      ? `/walk-in?roomId=${room._id}`
                      : '/rooms'
                  )
                }
                className={`p-3 rounded-xl border text-left transition-all ${ROOM_STATUS_CARD[room.status] || 'bg-white border-slate-200'}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-extrabold text-sm text-royal-900">Room {room.roomNumber}</span>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/90 border border-slate-200 text-slate-700">
                    {room.acType}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-slate-600 truncate mt-0.5">{room.acType} Room &bull; Standard</div>
                <div className="flex items-center justify-between gap-1 mt-2">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${ROOM_BADGE[room.status] || 'bg-slate-100'}`}>
                    {room.status}
                  </span>
                  <span className="text-xs font-extrabold text-royal-800">
                    {formatMoney(room.pricePerNight, settings.currencySymbol)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Today's Arrivals & Departures */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <div className="card-premium overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-xs font-bold text-royal-800 uppercase tracking-wider">Today&apos;s Arrival List ({arrivals.length})</h2>
            {isFrontDesk && (
              <button onClick={() => navigate('/check-in')} className="text-xs font-semibold text-royal-700 hover:underline">
                Check-in Desk &rarr;
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {arrivals.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-400">No arrivals scheduled for today.</p>
            ) : (
              arrivals.map((b) => (
                <div key={b._id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{b.customerId?.fullName || 'Guest'}</div>
                    <div className="text-slate-500 truncate">
                      {b.bookingCode} &bull; Room {b.roomNumber} &bull; {formatTime(b.checkInTimeStr)}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-royal-50 text-royal-800 shrink-0">{b.status}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card-premium overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-xs font-bold text-royal-800 uppercase tracking-wider">Today&apos;s Departure List ({departures.length})</h2>
            {isFrontDesk && (
              <button onClick={() => navigate('/check-out')} className="text-xs font-semibold text-royal-700 hover:underline">
                Check-out Desk &rarr;
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {departures.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-400">No departures scheduled for today.</p>
            ) : (
              departures.map((b) => (
                <div key={b._id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{b.customerId?.fullName || 'Guest'}</div>
                    <div className="text-slate-500 truncate">
                      {b.bookingCode} &bull; Room {b.roomNumber} &bull; Due: {formatMoney(b.remainingAmount, settings.currencySymbol)}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-rose-50 text-rose-800 shrink-0">{b.status}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Bookings & Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <div className="card-premium overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-xs font-bold text-royal-800 uppercase tracking-wider">Recent Bookings</h2>
            <button onClick={() => navigate('/reception-register')} className="text-xs font-semibold text-royal-700 hover:underline">
              Reception Register &rarr;
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="table-header">
                <tr>
                  <th className="text-left px-3.5 py-2.5">Booking</th>
                  <th className="text-left px-3.5 py-2.5">Guest</th>
                  <th className="text-left px-3.5 py-2.5">Room</th>
                  <th className="text-right px-3.5 py-2.5">Amount</th>
                  <th className="text-left px-3.5 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentBookings.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-slate-400">No bookings recorded yet.</td>
                  </tr>
                ) : (
                  recentBookings.map((b) => (
                    <tr
                      key={b._id}
                      onClick={() => navigate(b.bookingSource === 'Online' ? '/online-requests' : '/reception-register')}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="px-3.5 py-2.5 font-semibold text-royal-800 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{b.bookingCode}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              b.bookingSource === 'Online'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {b.bookingSource === 'Online' ? 'Online' : b.bookingType === 'Walk-In' ? 'Walk-In' : 'Desk'}
                          </span>
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 truncate max-w-[140px]">{b.customerId?.fullName || b.guestNameSnapshot || '-'}</td>
                      <td className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                        {b.roomNumber ? `Rm ${b.roomNumber}` : 'Unassigned'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-bold whitespace-nowrap">{formatMoney(b.totalAmount, settings.currencySymbol)}</td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">{b.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card-premium overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-xs font-bold text-royal-800 uppercase tracking-wider">Recent Transactions</h2>
            <button onClick={() => navigate('/payments')} className="text-xs font-semibold text-royal-700 hover:underline">
              All Payments &rarr;
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="table-header">
                <tr>
                  <th className="text-left px-3.5 py-2.5">TXN ID</th>
                  <th className="text-left px-3.5 py-2.5">Guest</th>
                  <th className="text-left px-3.5 py-2.5">Method</th>
                  <th className="text-right px-3.5 py-2.5">Amount</th>
                  <th className="text-left px-3.5 py-2.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-slate-400">No transactions recorded yet.</td>
                  </tr>
                ) : (
                  recentTransactions.map((t) => (
                    <tr key={t._id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5 font-semibold text-royal-800 whitespace-nowrap">{t.transactionCode}</td>
                      <td className="px-3.5 py-2.5 truncate max-w-[140px]">{t.customerName}</td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">{t.paymentMethod}</td>
                      <td className="px-3.5 py-2.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                        {formatMoney(t.amount, settings.currencySymbol)}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-500 whitespace-nowrap">{formatDate(t.paymentDate)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showSearchModal && <QuickCustomerSearchModal onClose={() => setShowSearchModal(false)} />}
      {showAvailModal && <QuickAvailableRoomsModal onClose={() => setShowAvailModal(false)} />}
      {showPayModal && <QuickPaymentModal onClose={() => setShowPayModal(false)} onSuccess={loadDashboard} />}
    </div>
  );
}
