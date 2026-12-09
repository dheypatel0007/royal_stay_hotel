import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { BedDouble, Plus, Sparkles, Wrench, CheckCircle2, Edit3, X } from 'lucide-react';
import { apiFetch, formatMoney, formatDateTime } from '../lib/api';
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
  const { user, settings, showToast } = useAuth();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState([]);
  const [hkLogs, setHkLogs] = useState([]);
  const [tab, setTab] = useState('grid'); // 'grid' | 'housekeeping'
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showAddRoom, setShowAddRoom] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null);

  const [newRoom, setNewRoom] = useState({
    roomNumber: '',
    floor: '1',
    floorName: 'Floor 1',
    roomType: 'Deluxe',
    acType: 'AC',
    bedType: 'Queen',
    pricePerNight: '2500',
    maxGuests: '2',
  });

  const loadRooms = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (typeFilter) params.set('roomType', typeFilter);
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
  }, [typeFilter, statusFilter, showToast]);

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

  async function handleAddRoom(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          ...newRoom,
          floor: 1,
          floorName: 'Floor 1',
          pricePerNight: Number(newRoom.pricePerNight),
          maxGuests: Number(newRoom.maxGuests),
        }),
      });
      showToast(`Room ${newRoom.roomNumber} created.`);
      setShowAddRoom(false);
      setNewRoom({ roomNumber: '', floor: '1', floorName: 'Floor 1', roomType: 'Deluxe', acType: 'AC', bedType: 'Queen', pricePerNight: '2500', maxGuests: '2' });
      loadRooms();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleSaveEditRoom(e) {
    e.preventDefault();
    if (!editingRoom) return;
    try {
      await apiFetch(`/api/rooms/${editingRoom._id}`, {
        method: 'PUT',
        body: JSON.stringify({
          roomNumber: editingRoom.roomNumber,
          roomType: editingRoom.roomType,
          acType: editingRoom.acType,
          bedType: editingRoom.bedType,
          pricePerNight: Number(editingRoom.pricePerNight),
          maxGuests: Number(editingRoom.maxGuests),
          status: editingRoom.status,
          notes: editingRoom.notes || '',
        }),
      });
      showToast(`Room ${editingRoom.roomNumber} updated.`);
      setEditingRoom(null);
      loadRooms();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const isFrontDesk = ['ADMIN', 'RECEPTIONIST'].includes(user?.role);
  const canHousekeep = ['ADMIN', 'HOUSEKEEPING', 'RECEPTIONIST'].includes(user?.role);

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-royal-800 text-white">
            <BedDouble className="w-6 h-6 text-gold-400" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-royal-800">Room Management & Housekeeping (Floor 1)</h1>
            <p className="text-xs text-slate-500">
              Showing {rooms.length} room(s) on Floor 1 &bull; Admin can edit room numbers, categories, prices, and statuses.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab('grid')}
            className={tab === 'grid' ? 'btn-royal py-2 text-xs' : 'btn-outline py-2 text-xs'}
          >
            Room Grid ({rooms.length})
          </button>
          <button
            onClick={() => setTab('housekeeping')}
            className={tab === 'housekeeping' ? 'btn-gold py-2 text-xs' : 'btn-outline py-2 text-xs'}
          >
            <Sparkles className="w-3.5 h-3.5" /> Housekeeping Queue & Logs
          </button>
          {user?.role === 'ADMIN' && (
            <button onClick={() => setShowAddRoom(true)} className="btn-royal py-2 text-xs">
              <Plus className="w-4 h-4" /> Add Room
            </button>
          )}
        </div>
      </div>

      {/* Filters (Single Floor 1) */}
      <div className="card-premium p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="label-text">Filter by Room Category</label>
          <select className="input-field" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">All Categories</option>
            {['Standard', 'Deluxe', 'Super Deluxe', 'Executive Suite', 'Royal Suite', 'Family Room'].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label-text">Filter by Status</label>
          <select className="input-field" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            {['Available', 'Occupied', 'Reserved', 'Cleaning', 'Maintenance'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end gap-2">
          <button
            onClick={() => {
              setTypeFilter('');
              setStatusFilter('Available');
            }}
            className="flex-1 btn-gold py-2 text-xs"
          >
            <CheckCircle2 className="w-4 h-4" /> Instant Available
          </button>
          <button
            onClick={() => {
              setTypeFilter('');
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
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-xl font-black text-royal-800">Room {room.roomNumber}</div>
                    <div className="text-xs font-bold text-slate-700">
                      {room.floorName || 'Floor 1'} &bull; {room.roomType}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {user?.role === 'ADMIN' && (
                      <button
                        onClick={() => setEditingRoom({ ...room })}
                        title="Edit Room Details & Price"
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

                <div className="mt-2 text-xs text-slate-600 space-y-0.5">
                  <div>
                    {room.acType} &bull; {room.bedType} Bed &bull; Max {room.maxGuests} Guests
                  </div>
                  <div className="text-base font-extrabold text-royal-800 pt-1">
                    {formatMoney(room.pricePerNight, settings.currencySymbol)} <span className="text-xs font-normal text-slate-500">/ night</span>
                  </div>
                </div>

                {room.activeGuestName && (
                  <div className="mt-2 p-2 rounded-lg bg-white/80 border border-slate-200 text-xs">
                    <span className="font-bold text-slate-800">{room.activeGuestName}</span>
                    <span className="text-slate-500 ml-1">({room.activeBookingCode})</span>
                  </div>
                )}

                <div className="mt-2.5 flex items-center justify-between text-xs">
                  <span className="text-slate-500 font-semibold">Housekeeping:</span>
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
                    <option value="Clean">Mark Clean</option>
                    <option value="Dirty">Mark Dirty</option>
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
                        Room {r.roomNumber} <span className="text-xs font-semibold text-slate-500">({r.roomType})</span>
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
                <p className="text-sm text-emerald-700 font-semibold py-6 text-center">All rooms are currently Clean!</p>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white rounded-t-2xl">
              <h3 className="font-bold">Edit Room {editingRoom.roomNumber}</h3>
              <button onClick={() => setEditingRoom(null)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveEditRoom} className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Room Number *</label>
                  <input
                    className="input-field font-bold"
                    required
                    value={editingRoom.roomNumber}
                    onChange={(e) => setEditingRoom({ ...editingRoom, roomNumber: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text">Room Category</label>
                  <select
                    className="input-field"
                    value={editingRoom.roomType}
                    onChange={(e) => setEditingRoom({ ...editingRoom, roomType: e.target.value })}
                  >
                    {['Standard', 'Deluxe', 'Super Deluxe', 'Executive Suite', 'Royal Suite', 'Family Room'].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text">AC / Non-AC</label>
                  <select
                    className="input-field"
                    value={editingRoom.acType}
                    onChange={(e) => setEditingRoom({ ...editingRoom, acType: e.target.value })}
                  >
                    <option value="AC">AC</option>
                    <option value="Non-AC">Non-AC</option>
                  </select>
                </div>
                <div>
                  <label className="label-text">Bed Type</label>
                  <select
                    className="input-field"
                    value={editingRoom.bedType}
                    onChange={(e) => setEditingRoom({ ...editingRoom, bedType: e.target.value })}
                  >
                    {['Single', 'Double', 'Queen', 'King', 'Twin'].map((b) => (
                      <option key={b}>{b}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text">Price Per Night ({settings.currencySymbol}) *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    className="input-field font-bold"
                    value={editingRoom.pricePerNight}
                    onChange={(e) => setEditingRoom({ ...editingRoom, pricePerNight: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text">Maximum Guests *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    className="input-field"
                    value={editingRoom.maxGuests}
                    onChange={(e) => setEditingRoom({ ...editingRoom, maxGuests: e.target.value })}
                  />
                </div>
              </div>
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

      {/* Add Room Modal (Admin only, intentional inventory expansion) */}
      {showAddRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200">
            <div className="flex items-center justify-between px-5 py-4 bg-royal-800 text-white rounded-t-2xl">
              <h3 className="font-bold">Add Room (Floor 1)</h3>
              <button onClick={() => setShowAddRoom(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleAddRoom} className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Room Number *</label>
                  <input className="input-field" required value={newRoom.roomNumber} onChange={(e) => setNewRoom({ ...newRoom, roomNumber: e.target.value })} placeholder="e.g. 113" />
                </div>
                <div>
                  <label className="label-text">Floor</label>
                  <input className="input-field bg-slate-100" readOnly value="Floor 1" />
                </div>
                <div>
                  <label className="label-text">Room Category</label>
                  <select className="input-field" value={newRoom.roomType} onChange={(e) => setNewRoom({ ...newRoom, roomType: e.target.value })}>
                    {['Standard', 'Deluxe', 'Super Deluxe', 'Executive Suite', 'Royal Suite', 'Family Room'].map((t) => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label-text">AC / Non-AC</label>
                  <select className="input-field" value={newRoom.acType} onChange={(e) => setNewRoom({ ...newRoom, acType: e.target.value })}>
                    <option value="AC">AC</option>
                    <option value="Non-AC">Non-AC</option>
                  </select>
                </div>
                <div>
                  <label className="label-text">Bed Type</label>
                  <select className="input-field" value={newRoom.bedType} onChange={(e) => setNewRoom({ ...newRoom, bedType: e.target.value })}>
                    {['Single', 'Double', 'Queen', 'King', 'Twin'].map((b) => <option key={b}>{b}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label-text">Max Guests</label>
                  <input type="number" min="1" className="input-field" value={newRoom.maxGuests} onChange={(e) => setNewRoom({ ...newRoom, maxGuests: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="label-text">Price Per Night ({settings.currencySymbol}) *</label>
                <input type="number" min="0" required className="input-field" value={newRoom.pricePerNight} onChange={(e) => setNewRoom({ ...newRoom, pricePerNight: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAddRoom(false)} className="btn-outline">Cancel</button>
                <button type="submit" className="btn-royal">Save Room</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
