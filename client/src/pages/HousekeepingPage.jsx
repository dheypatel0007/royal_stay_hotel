import React, { useEffect, useState, useCallback } from 'react';
import { Sparkles, CheckCircle2, Wrench, RefreshCw, AlertTriangle } from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';
import { useAuth } from '../context/AuthContext';

const HK_STYLES = {
  Clean: 'bg-emerald-50 border-emerald-200 text-emerald-900',
  Dirty: 'bg-rose-50 border-rose-200 text-rose-900',
  Cleaning: 'bg-sky-50 border-sky-200 text-sky-900',
  Maintenance: 'bg-slate-100 border-slate-300 text-slate-800',
};

export default function HousekeepingPage() {
  const { showToast } = useAuth();
  const [rooms, setRooms] = useState([]);
  const [logs, setLogs] = useState([]);
  const [filter, setFilter] = useState('ALL');
  const [noteInputs, setNoteInputs] = useState({});
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [r, l] = await Promise.all([apiFetch('/api/rooms'), apiFetch('/api/rooms/housekeeping/logs')]);
      setRooms(r);
      setLogs(l);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function updateStatus(room, housekeepingStatus) {
    try {
      await apiFetch(`/api/rooms/${room._id}/housekeeping`, {
        method: 'PATCH',
        body: JSON.stringify({
          housekeepingStatus,
          notes: noteInputs[room._id] !== undefined ? noteInputs[room._id] : room.notes,
        }),
      });
      showToast(`Room ${room.roomNumber} marked as ${housekeepingStatus}.`);
      loadData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const counts = {
    clean: rooms.filter((r) => r.housekeepingStatus === 'Clean').length,
    dirty: rooms.filter((r) => r.housekeepingStatus === 'Dirty').length,
    cleaning: rooms.filter((r) => r.housekeepingStatus === 'Cleaning').length,
    maintenance: rooms.filter((r) => r.housekeepingStatus === 'Maintenance').length,
  };

  const filtered = filter === 'ALL' ? rooms : rooms.filter((r) => r.housekeepingStatus === filter);

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-royal-800">Housekeeping Operations</h1>
            <p className="text-xs text-slate-500">
              Update room cleanliness & maintenance status. Only rooms marked Clean become Available for guests.
            </p>
          </div>
        </div>

        <button onClick={loadData} className="btn-secondary h-9 px-3 text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button onClick={() => setFilter(filter === 'Clean' ? 'ALL' : 'Clean')} className="card-premium p-4 text-left hover:border-emerald-400">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Clean Rooms
          </div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{counts.clean}</div>
        </button>
        <button onClick={() => setFilter(filter === 'Dirty' ? 'ALL' : 'Dirty')} className="card-premium p-4 text-left hover:border-rose-400">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-rose-600" /> Dirty (Needs Cleaning)
          </div>
          <div className="text-2xl font-extrabold text-rose-700 mt-1">{counts.dirty}</div>
        </button>
        <button onClick={() => setFilter(filter === 'Cleaning' ? 'ALL' : 'Cleaning')} className="card-premium p-4 text-left hover:border-sky-400">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-sky-600" /> Cleaning In Progress
          </div>
          <div className="text-2xl font-extrabold text-sky-700 mt-1">{counts.cleaning}</div>
        </button>
        <button onClick={() => setFilter(filter === 'Maintenance' ? 'ALL' : 'Maintenance')} className="card-premium p-4 text-left hover:border-slate-400">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Wrench className="w-4 h-4 text-slate-600" /> Maintenance
          </div>
          <div className="text-2xl font-extrabold text-slate-800 mt-1">{counts.maintenance}</div>
        </button>
      </div>

      {/* Room Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filtered.map((room) => (
          <div key={room._id} className={`card-premium p-4 border space-y-3 ${HK_STYLES[room.housekeepingStatus] || ''}`}>
            <div className="flex items-start justify-between">
              <div>
                <div className="text-lg font-extrabold text-royal-800">Room {room.roomNumber}</div>
                <div className="text-xs text-slate-600">
                  Floor 1 &bull; Standard Room ({room.acType})
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-white border border-slate-200">
                {room.housekeepingStatus}
              </span>
            </div>

            <div className="text-xs text-slate-600">
              Occupancy Status: <b>{room.status}</b>
            </div>

            <input
              className="input-field h-8 text-xs"
              placeholder="Cleaning / maintenance note..."
              value={noteInputs[room._id] !== undefined ? noteInputs[room._id] : room.notes || ''}
              onChange={(e) => setNoteInputs((p) => ({ ...p, [room._id]: e.target.value }))}
            />

            <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2">
              <button type="button" onClick={() => updateStatus(room, 'Clean')} className="btn-success h-8 px-2 text-xs">
                Mark Clean
              </button>
              <button type="button" onClick={() => updateStatus(room, 'Cleaning')} className="btn-secondary h-8 px-2 text-xs">
                Cleaning
              </button>
              <button type="button" onClick={() => updateStatus(room, 'Dirty')} className="btn-danger h-8 px-2 text-xs">
                Dirty
              </button>
              <button type="button" onClick={() => updateStatus(room, 'Maintenance')} className="btn-secondary h-8 px-2 text-xs">
                Maintenance
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Audit History */}
      <div className="card-premium overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm text-royal-800">
          Housekeeping Activity Log
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="table-header">
              <tr>
                <th className="text-left px-4 py-2.5">Room</th>
                <th className="text-left px-4 py-2.5">Status Change</th>
                <th className="text-left px-4 py-2.5">Notes</th>
                <th className="text-left px-4 py-2.5">Staff</th>
                <th className="text-left px-4 py-2.5">Date & Time (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-400">No housekeeping updates logged yet.</td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l._id}>
                    <td className="px-4 py-2.5 font-bold text-royal-800">Room {l.roomNumber}</td>
                    <td className="px-4 py-2.5">
                      {l.previousStatus} &rarr; <b>{l.newStatus}</b>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{l.notes || '-'}</td>
                    <td className="px-4 py-2.5">{l.updatedByName}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDateTime(l.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
