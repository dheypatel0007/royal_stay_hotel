import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { BedDouble, Sparkles, Wrench, CheckCircle2, Edit3, X, Save, Snowflake, Wind } from 'lucide-react';
import { apiFetch, formatMoney, formatDate, formatDateTime } from '../lib/api';
import { useAuth } from '../context/AuthContext';

const STATUS_CARD = {
  Available: 'border-emerald-300 bg-emerald-50/40',
  Occupied: 'border-red-300 bg-red-50/40',
  Reserved: 'border-amber-300 bg-amber-50/40',
  Cleaning: 'border-sky-300 bg-sky-50/50',
  Maintenance: 'border-slate-300 bg-slate-100',
};

const HK_BADGE = {
  Clean: 'bg-emerald-100 text-emerald-800',
  Dirty: 'bg-rose-100 text-rose-800',
  Cleaning: 'bg-sky-100 text-sky-800',
  Maintenance: 'bg-slate-300 text-slate-800',
};

export default function RoomsPage() {
  const { user, settings, refreshSettings, showToast } = useAuth();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState([]);
  const [hkLogs, setHkLogs] = useState([]);
  const [tab, setTab] = useState('grid'); // 'grid' | 'housekeeping'
  const [acFilter, setAcFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editingRoom, setEditingRoom] = useState(null);

  const [acPrice, setAcPrice] = useState(String(settings.acRoomPrice ?? 2000));
  const [nonAcPrice, setNonAcPrice] = useState(String(settings.nonAcRoomPrice ?? 1500));
  const [savingPricing, setSavingPricing] = useState(false);

  useEffect(() => {
    setAcPrice(String(settings.acRoomPrice ?? 2000));
    setNonAcPrice(String(settings.nonAcRoomPrice ?? 1500));
  }, [settings.acRoomPrice, settings.nonAcRoomPrice]);

  const loadRooms = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (acFilter) params.set('acType', acFilter);
      if (statusFilter) params.set('status', statusFilter);
      const [list, logs] = await Promise.all([
        apiFetch(`/api/rooms?${params.toString()}`),
        apiFetch('/api/rooms/housekeeping/logs'),
      ]);
      setRooms(list);
      setHkLogs(logs);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [acFilter, statusFilter, showToast]);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  async function handleHousekeepingChange(roomId, housekeepingStatus) {
    try {
      await apiFetch(`/api/rooms/${roomId}/housekeeping`, {
        method: 'PATCH',
        body: JSON.stringify({ housekeepingStatus }),
      });
      showToast(`Housekeeping updated to "${housekeepingStatus}".`);
      loadRooms();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleSaveGlobalPricing(e) {
    e.preventDefault();
    setSavingPricing(true);
    try {
      await apiFetch('/api/rooms/pricing', {
        method: 'PATCH',
        body: JSON.stringify({
          acRoomPrice: Number(acPrice),
          nonAcRoomPrice: Number(nonAcPrice),
        }),
      });
      await refreshSettings();
      await loadRooms();
      showToast('AC and Non-AC nightly room prices updated across all rooms.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingPricing(false);
    }
  }

  async function handleSaveEditRoom(e) {
    e.preventDefault();
    if (!editingRoom) return;
    try {
      await apiFetch(`/api/rooms/${editingRoom._id}`, {
        method: 'PUT',
        body: JSON.stringify({
          acType: editingRoom.acType,
          pricePerNight: Number(editingRoom.pricePerNight),
          status: editingRoom.status,
          housekeepingStatus: editingRoom.housekeepingStatus,
          notes: editingRoom.notes || '',
          syncPriceWithAcType: editingRoom.syncPriceWithAcType,
        }),
      });
      showToast(`Room ${editingRoom.roomNumber} updated.`);
      setEditingRoom(null);
      loadRooms();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(user?.role);
  const isFrontDesk = ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'].includes(user?.role);
  const canHousekeep = ['SUPER_ADMIN', 'ADMIN', 'HOUSEKEEPING', 'RECEPTIONIST'].includes(user?.role);
  const sym = settings.currencySymbol || '₹';

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-royal-800 text-white">
            <BedDouble className="w-6 h-6 text-gold-400" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-royal-800">Room Management — Floor 1 (12 Standard Rooms)</h1>
            <p className="text-xs text-slate-500">
              All 12 rooms (101–112) share one identical Standard Room layout with configurable AC / Non-AC options &amp; pricing.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab('grid')}
            className={tab === 'grid' ? 'btn-royal py-2 text-xs' : 'btn-outline py-2 text-xs'}
          >
            Room Dashboard ({rooms.length})
          </button>
          <button
            onClick={() => setTab('housekeeping')}
            className={tab === 'housekeeping' ? 'btn-gold py-2 text-xs' : 'btn-outline py-2 text-xs'}
          >
            <Sparkles className="w-3.5 h-3.5" /> Housekeeping Queue &amp; Logs
          </button>
        </div>
      </div>

      {/* Admin AC / Non-AC Global Room Pricing Panel */}
      {isAdmin && (
        <form onSubmit={handleSaveGlobalPricing} className="card-premium p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end bg-royal-50/40 border-royal-200">
          <div>
            <label className="label-text flex items-center gap-1.5">
              <Snowflake className="w-3.5 h-3.5 text-sky-600" /> AC Room Price / Night ({sym})
            </label>
            <input
              type="number"
              min="0"
              required
              className="input-field font-bold bg-white"
              value={acPrice}
              onChange={(e) => setAcPrice(e.target.value)}
            />
          </div>
          <div>
            <label className="label-text flex items-center gap-1.5">
              <Wind className="w-3.5 h-3.5 text-slate-600" /> Non-AC Room Price / Night ({sym})
            </label>
            <input
              type="number"
              min="0"
              required
              className="input-field font-bold bg-white"
              value={nonAcPrice}
              onChange={(e) => setNonAcPrice(e.target.value)}
            />
          </div>
          <div>
            <button type="submit" disabled={savingPricing} className="w-full btn-primary h-10 text-xs">
              <Save className="w-4 h-4" />
              {savingPricing ? 'Updating Prices...' : 'Apply AC & Non-AC Prices to Rooms'}
            </button>
          </div>
        </form>
      )}

      {/* Filters (AC / Non-AC & Status) */}
      <div className="card-premium p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="label-text">Filter by Room Option</label>
          <select className="input-field" value={acFilter} onChange={(e) => setAcFilter(e.target.value)}>
            <option value="">All Options (AC &amp; Non-AC)</option>
            <option value="AC">AC Room</option>
            <option value="Non-AC">Non-AC Room</option>
          </select>
        </div>
        <div>
          <label className="label-text">Filter by Status</label>
          <select className="input-field" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            {['Available', 'Occupied', 'Reserved', 'Cleaning', 'Maintenance'].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="flex items-end gap-2">
          <button
            onClick={() => {
              setAcFilter('');
              setStatusFilter('Available');
            }}
            className="flex-1 btn-gold py-2 text-xs"
          >
            <CheckCircle2 className="w-4 h-4" /> Instant Available
          </button>
          <button
            onClick={() => {
              setAcFilter('');
              setStatusFilter('');
            }}
            className="btn-outline py-2 text-xs"
          >
            Reset
          </button>
        </div>
      </div>

      {tab === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {rooms.map((room) => (
            <div key={room._id} className={`card-premium p-4 border-2 flex flex-col justify-between gap-3 ${STATUS_CARD[room.status] || ''}`}>
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xl font-black text-royal-800">Room {room.roomNumber}</div>
                    <div className="text-xs font-semibold text-slate-600">Floor 1 &bull; Standard Room</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isAdmin && (
                      <button
                        onClick={() => setEditingRoom({ ...room, syncPriceWithAcType: true })}
                        title="Configure AC/Non-AC, Price & Status"
                        className="p-1.5 rounded-lg bg-white border border-slate-300 text-royal-800 hover:bg-royal-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-white border border-slate-300 text-slate-800">
                      {room.status}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                      room.acType === 'AC'
                        ? 'bg-sky-100 text-sky-900 border-sky-200'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {room.acType === 'AC' ? <Snowflake className="w-3 h-3" /> : <Wind className="w-3 h-3" />}
                    {room.acType} Room
                  </span>
                  <div className="text-base font-extrabold text-royal-800">
                    {formatMoney(room.pricePerNight, sym)} <span className="text-xs font-normal text-slate-500">/ night</span>
                  </div>
                </div>

                {(room.activeGuestName || room.activeBookingCode) && (
                  <div className="mt-2.5 p-2.5 rounded-lg bg-white/90 border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-slate-900 truncate">{room.activeGuestName || 'Guest'}</span>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">{room.activeBookingCode}</span>
                    </div>
                    {room.activeCheckInDate && (
                      <div className="text-[11px] text-slate-600">
                        In: <b>{formatDate(room.activeCheckInDate)}</b> &rarr; Out: <b>{formatDate(room.activeCheckOutDate)}</b>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-2.5 flex items-center justify-between text-xs">
                  <span className="text-slate-500 font-semibold">Housekeeping / Maintenance:</span>
                  <span className={`px-2 py-0.5 rounded-full font-bold ${HK_BADGE[room.housekeepingStatus] || ''}`}>
                    {room.housekeepingStatus}
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200/80">
                {isFrontDesk && room.status === 'Available' && room.housekeepingStatus === 'Clean' && (
                  <div className="flex gap-2">
                    <button onClick={() => navigate(`/walk-in?roomId=${room._id}`)} className="flex-1 btn-gold py-1.5 text-xs">
                      Walk-In
                    </button>
                    <button onClick={() => navigate(`/new-booking?roomId=${room._id}`)} className="flex-1 btn-royal py-1.5 text-xs">
                      Reserve
                    </button>
                  </div>
                )}

                {canHousekeep && (
                  <select
                    className="input-field py-1 text-xs"
                    value={room.housekeepingStatus}
                    onChange={(e) => handleHousekeepingChange(room._id, e.target.value)}
                  >
                    <option value="Clean">Clean</option>
                    <option value="Dirty">Dirty</option>
                    <option value="Cleaning">Cleaning In Progress</option>
                    <option value="Maintenance">Maintenance</option>
                  </select>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="card-premium p-5 space-y-3">
            <h2 className="text-base font-extrabold text-royal-800 flex items-center gap-2">
              <Wrench className="w-5 h-5 text-gold-600" />
              Rooms Requiring Housekeeping / Maintenance
            </h2>
            <div className="space-y-2.5">
              {rooms
                .filter((r) => r.housekeepingStatus !== 'Clean' || r.status === 'Cleaning' || r.status === 'Maintenance')
                .map((r) => (
                  <div key={r._id} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between bg-slate-50">
                    <div>
                      <div className="font-black text-royal-800">
                        Room {r.roomNumber} <span className="text-xs font-semibold text-slate-500">({r.acType} Room)</span>
                      </div>
                      <div className="text-xs text-slate-600">
                        Room Status: <b>{r.status}</b> &bull; Housekeeping: <b>{r.housekeepingStatus}</b>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleHousekeepingChange(r._id, 'Cleaning')}
                        className="btn-outline py-1.5 px-2.5 text-xs"
                      >
                        Cleaning
                      </button>
                      <button
                        onClick={() => handleHousekeepingChange(r._id, 'Clean')}
                        className="btn-royal bg-emerald-700 hover:bg-emerald-600 py-1.5 px-3 text-xs"
                      >
                        Mark Clean
                      </button>
                    </div>
                  </div>
                ))}
              {rooms.filter((r) => r.housekeepingStatus !== 'Clean').length === 0 && (
                <p className="text-sm text-emerald-700 font-semibold py-6 text-center">All 12 rooms are currently Clean!</p>
              )}
            </div>
          </div>

          <div className="card-premium p-5 space-y-3">
            <h2 className="text-base font-extrabold text-royal-800">Housekeeping Audit Log</h2>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 text-xs">
              {hkLogs.map((log) => (
                <div key={log._id} className="py-2.5 flex justify-between gap-3">
                  <div>
                    <span className="font-bold text-royal-800">Room {log.roomNumber}</span>: {log.previousStatus} &rarr;{' '}
                    <b>{log.newStatus}</b>
                    {log.notes && <div className="text-slate-500">{log.notes}</div>}
                  </div>
                  <div className="text-right text-slate-500 shrink-0">
                    <div>{log.updatedByName}</div>
                    <div>{formatDateTime(log.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Admin Edit Room Modal */}
      {editingRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white">
              <h3 className="font-bold">Configure Room {editingRoom.roomNumber} (Standard Room)</h3>
              <button onClick={() => setEditingRoom(null)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveEditRoom} className="p-4 sm:p-5 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Room Option *</label>
                  <select
                    className="input-field font-bold"
                    value={editingRoom.acType}
                    onChange={(e) => {
                      const nextAc = e.target.value;
                      const defaultRate =
                        nextAc === 'Non-AC'
                          ? Number(settings.nonAcRoomPrice ?? 1500)
                          : Number(settings.acRoomPrice ?? 2000);
                      setEditingRoom({
                        ...editingRoom,
                        acType: nextAc,
                        pricePerNight: defaultRate,
                        syncPriceWithAcType: true,
                      });
                    }}
                  >
                    <option value="AC">AC Room</option>
                    <option value="Non-AC">Non-AC Room</option>
                  </select>
                </div>
                <div>
                  <label className="label-text">Price Per Night ({sym}) *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    className="input-field font-bold"
                    value={editingRoom.pricePerNight}
                    onChange={(e) =>
                      setEditingRoom({
                        ...editingRoom,
                        pricePerNight: e.target.value,
                        syncPriceWithAcType: false,
                      })
                    }
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Room Status</label>
                  <select
                    className="input-field"
                    value={editingRoom.status}
                    onChange={(e) => setEditingRoom({ ...editingRoom, status: e.target.value })}
                  >
                    {['Available', 'Occupied', 'Reserved', 'Cleaning', 'Maintenance'].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text">Housekeeping</label>
                  <select
                    className="input-field"
                    value={editingRoom.housekeepingStatus}
                    onChange={(e) => setEditingRoom({ ...editingRoom, housekeepingStatus: e.target.value })}
                  >
                    {['Clean', 'Dirty', 'Cleaning', 'Maintenance'].map((h) => (
                      <option key={h}>{h}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="label-text">Notes</label>
                <input
                  className="input-field"
                  value={editingRoom.notes || ''}
                  onChange={(e) => setEditingRoom({ ...editingRoom, notes: e.target.value })}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingRoom(null)} className="btn-outline">Cancel</button>
                <button type="submit" className="btn-royal">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
