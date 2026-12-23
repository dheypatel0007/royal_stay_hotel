import React, { useEffect, useState, useCallback } from 'react';
import { Globe, Upload, Plus, Trash2, Star } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { publicStorageUrl } from '../lib/supabaseApi';
import { useAuth } from '../context/AuthContext';

export default function WebsiteCmsSection() {
  const { showToast, online } = useAuth();
  const [facilities, setFacilities] = useState([]);
  const [gallery, setGallery] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [roomImages, setRoomImages] = useState([]);
  const [roomTypes, setRoomTypes] = useState([]);
  const [roomBlocks, setRoomBlocks] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [cmsError, setCmsError] = useState('');
  const [cmsLoading, setCmsLoading] = useState(false);

  const [facForm, setFacForm] = useState({ name: '', category: 'Comfort', description: '' });
  const [galForm, setGalForm] = useState({ title: '', category: 'Lobby', caption: '', file: null });
  const [roomImgForm, setRoomImgForm] = useState({ roomTypeId: '', title: '', file: null });
  const [revForm, setRevForm] = useState({ guestName: '', stayType: 'Family Stay', rating: 5, comment: '', isPublished: false });
  const [blockForm, setBlockForm] = useState({ roomId: '', reason: '', blockStart: '', blockEnd: '' });

  const loadCms = useCallback(async () => {
    setCmsLoading(true);
    setCmsError('');
    try {
      const results = await Promise.all([
        supabase.from('hotel_facilities').select('*').order('display_order', { ascending: true }),
        supabase.from('hotel_gallery').select('*').order('display_order', { ascending: true }),
        supabase.from('hotel_reviews').select('*').order('created_at', { ascending: false }),
        supabase.from('room_types').select('*').order('base_price_per_night', { ascending: true }),
        supabase.from('room_images').select('*').order('is_primary', { ascending: false }).order('display_order', { ascending: true }),
        supabase.from('rooms').select('id, room_number, ac_type').order('room_number', { ascending: true }),
        supabase.from('room_blocks').select('*, rooms(room_number)').eq('is_active', true).order('block_start', { ascending: false }),
      ]);
      const failedResult = results.find(({ error }) => error);
      if (failedResult?.error) throw new Error(failedResult.error.message);

      const [
        { data: f },
        { data: g },
        { data: r },
        { data: rt },
        { data: ri },
        { data: rm },
        { data: bl },
      ] = results;
      setFacilities(f || []);
      setGallery(g || []);
      setReviews(r || []);
      setRoomTypes(rt || []);
      setRoomImages(ri || []);
      setRooms(rm || []);
      setRoomBlocks(bl || []);
      setRoomImgForm((p) => ({ ...p, roomTypeId: p.roomTypeId || rt?.[0]?.id || '' }));
      setBlockForm((p) => ({ ...p, roomId: p.roomId || rm?.[0]?.id || '' }));
    } catch (error) {
      setCmsError(`Unable to load website content: ${error.message}`);
    } finally {
      setCmsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCms();
  }, [loadCms]);

  async function handleAddFacility(e) {
    e.preventDefault();
    if (!online || !facForm.name.trim()) return;
    const { error } = await supabase.from('hotel_facilities').insert({
      name: facForm.name.trim(),
      category: facForm.category.trim() || 'General',
      description: facForm.description.trim(),
    });
    if (error) return showToast(error.message, 'error');
    setFacForm({ name: '', category: 'Comfort', description: '' });
    showToast('Facility published to customer website.');
    loadCms();
  }

  async function handleUploadGallery(e) {
    e.preventDefault();
    if (!online || !galForm.file || !galForm.title.trim()) return;
    const safeName = galForm.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `gallery/${Date.now()}-${safeName}`;
    const { error: upErr } = await supabase.storage.from('hotel-gallery').upload(storagePath, galForm.file, { upsert: true });
    if (upErr) return showToast(upErr.message, 'error');
    const { error } = await supabase.from('hotel_gallery').insert({
      title: galForm.title.trim(),
      category: galForm.category.trim() || 'Lobby',
      caption: galForm.caption.trim(),
      storage_bucket: 'hotel-gallery',
      storage_path: storagePath,
      is_published: true,
    });
    if (error) {
      const { error: cleanupError } = await supabase.storage.from('hotel-gallery').remove([storagePath]);
      return showToast(cleanupError ? `${error.message}; uploaded file cleanup failed: ${cleanupError.message}` : error.message, 'error');
    }
    setGalForm({ title: '', category: 'Lobby', caption: '', file: null });
    showToast('Gallery photo uploaded and published.');
    loadCms();
  }

  async function handleUploadRoomPhoto(e) {
    e.preventDefault();
    if (!online || !roomImgForm.file || !roomImgForm.roomTypeId) return;
    const safeName = roomImgForm.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${roomImgForm.roomTypeId}/${Date.now()}-${safeName}`;
    const { error: upErr } = await supabase.storage.from('room-images').upload(storagePath, roomImgForm.file, { upsert: true });
    if (upErr) return showToast(upErr.message, 'error');
    const { error } = await supabase.from('room_images').insert({
      room_type_id: roomImgForm.roomTypeId,
      title: roomImgForm.title.trim() || 'Room Photo',
      storage_bucket: 'room-images',
      storage_path: storagePath,
      is_primary: true,
    });
    if (error) {
      const { error: cleanupError } = await supabase.storage.from('room-images').remove([storagePath]);
      return showToast(cleanupError ? `${error.message}; uploaded file cleanup failed: ${cleanupError.message}` : error.message, 'error');
    }
    setRoomImgForm((p) => ({ ...p, title: '', file: null }));
    showToast('Room photograph published.');
    loadCms();
  }

  async function handleAddReview(e) {
    e.preventDefault();
    if (!online || !revForm.guestName.trim() || !revForm.comment.trim()) return;
    const { error } = await supabase.from('hotel_reviews').insert({
      guest_name: revForm.guestName.trim(),
      stay_type: revForm.stayType.trim(),
      rating: Number(revForm.rating || 5),
      comment: revForm.comment.trim(),
      is_published: revForm.isPublished,
    });
    if (error) return showToast(error.message, 'error');
    setRevForm({ guestName: '', stayType: 'Family Stay', rating: 5, comment: '', isPublished: false });
    showToast('Guest review saved.');
    loadCms();
  }

  async function handleToggleVisibility(table, row, column, label) {
    const { error } = await supabase.from(table).update({ [column]: !row[column] }).eq('id', row.id);
    if (error) return showToast(error.message, 'error');
    showToast(`${label} ${row[column] ? 'hidden' : 'published'}.`);
    loadCms();
  }

  async function handleDeleteContent(table, row, label) {
    if (!window.confirm(`Remove this ${label} from the website?`)) return;
    const { error } = await supabase.from(table).delete().eq('id', row.id);
    if (error) return showToast(error.message, 'error');

    if (row.storage_path && row.storage_bucket) {
      const { error: storageError } = await supabase.storage.from(row.storage_bucket).remove([row.storage_path]);
      if (storageError) {
        await loadCms();
        return showToast(`${label} was removed from the website, but its stored file could not be deleted: ${storageError.message}`, 'error');
      }
    }

    showToast(`${label} removed.`);
    loadCms();
  }

  async function handleAddBlock(e) {
    e.preventDefault();
    if (!online || !blockForm.roomId || !blockForm.blockStart || !blockForm.blockEnd) return;
    const { error } = await supabase.rpc('create_room_block_tx', {
      p_room_id: blockForm.roomId,
      p_reason: blockForm.reason.trim() || 'Scheduled Maintenance',
      p_block_start: new Date(`${blockForm.blockStart}T12:00:00+05:30`).toISOString(),
      p_block_end: new Date(`${blockForm.blockEnd}T11:00:00+05:30`).toISOString(),
    });
    if (error) return showToast(error.message, 'error');
    setBlockForm((p) => ({ ...p, reason: '', blockStart: '', blockEnd: '' }));
    showToast('Maintenance block created; online availability updated automatically.');
    loadCms();
  }

  return (
    <div className="card-premium p-5 space-y-6">
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
        <Globe className="w-5 h-5 text-royal-800" />
        <div>
          <h2 className="text-base font-bold text-royal-800">Commercial Website Content, Media &amp; Room Blocks</h2>
          <p className="text-xs text-slate-500">All updates reflect directly on the customer commercial website via shared Supabase storage &amp; database.</p>
        </div>
      </div>

      {cmsLoading && <p role="status" className="text-xs text-slate-500">Loading website content...</p>}
      {cmsError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <span>{cmsError}</span>
          <button type="button" onClick={loadCms} className="font-bold underline">Retry</button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Facilities */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800">Facilities ({facilities.length})</h3>
          <form onSubmit={handleAddFacility} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input className="input-field h-9 text-xs" placeholder="Facility name (e.g. 24/7 Front Desk)" value={facForm.name} onChange={(e) => setFacForm({ ...facForm, name: e.target.value })} required />
            <input className="input-field h-9 text-xs" placeholder="Category" value={facForm.category} onChange={(e) => setFacForm({ ...facForm, category: e.target.value })} />
            <input className="input-field h-9 text-xs sm:col-span-2" placeholder="Description (optional)" value={facForm.description} onChange={(e) => setFacForm({ ...facForm, description: e.target.value })} />
            <button type="submit" disabled={!online} className="btn-primary h-9 px-3 text-xs disabled:opacity-50"><Plus className="w-3.5 h-3.5" /> Add</button>
          </form>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {facilities.map((f) => (
              <div key={f.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <span className="min-w-0"><b>{f.name}</b> <span className="text-slate-500">({f.category})</span>{f.description && <span className="block text-slate-500">{f.description}</span>}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={() => handleToggleVisibility('hotel_facilities', f, 'is_active', 'Facility')} className="font-bold text-royal-800">{f.is_active ? 'Hide' : 'Publish'}</button>
                  <button type="button" onClick={() => handleDeleteContent('hotel_facilities', f, 'facility')} className="text-rose-600" aria-label={`Delete ${f.name}`}><Trash2 className="w-3.5 h-3.5" /></button>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Room Type Photos */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800">Room Option Photos</h3>
          <form onSubmit={handleUploadRoomPhoto} className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select className="input-field h-9 text-xs" value={roomImgForm.roomTypeId} onChange={(e) => setRoomImgForm({ ...roomImgForm, roomTypeId: e.target.value })}>
                {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
              </select>
              <input className="input-field h-9 text-xs" placeholder="Photo caption" value={roomImgForm.title} onChange={(e) => setRoomImgForm({ ...roomImgForm, title: e.target.value })} />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input type="file" accept="image/png,image/jpeg,image/webp" className="text-xs flex-1 min-w-0" required onChange={(e) => setRoomImgForm({ ...roomImgForm, file: e.target.files?.[0] || null })} />
              <button type="submit" disabled={!online || !roomTypes.length} className="btn-gold h-9 px-3 text-xs disabled:opacity-50 justify-center sm:w-auto w-full"><Upload className="w-3.5 h-3.5" /> Upload Room Photo</button>
            </div>
          </form>
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {roomImages.map((image) => (
              <div key={image.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                <span className="flex min-w-0 items-center gap-2">
                  <img src={publicStorageUrl(image.storage_bucket || 'room-images', image.storage_path)} alt={image.title || 'Room'} className="h-10 w-14 shrink-0 rounded object-cover" />
                  <span className="truncate">{roomTypes.find((rt) => rt.id === image.room_type_id)?.name || 'Room photo'} - {image.title || 'Untitled'}</span>
                </span>
                <button type="button" onClick={() => handleDeleteContent('room_images', image, 'room photo')} className="shrink-0 text-rose-600" aria-label={`Delete ${image.title || 'room photo'}`}><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>

          <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800 pt-2">Hotel Gallery ({gallery.length})</h3>
          <form onSubmit={handleUploadGallery} className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input className="input-field h-9 text-xs" placeholder="Photo title" value={galForm.title} onChange={(e) => setGalForm({ ...galForm, title: e.target.value })} required />
              <input className="input-field h-9 text-xs" placeholder="Section (Lobby, Rooms, Exterior)" value={galForm.category} onChange={(e) => setGalForm({ ...galForm, category: e.target.value })} />
            </div>
            <input className="input-field h-9 text-xs" placeholder="Caption (optional)" value={galForm.caption} onChange={(e) => setGalForm({ ...galForm, caption: e.target.value })} />
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input type="file" accept="image/png,image/jpeg,image/webp" className="text-xs flex-1 min-w-0" required onChange={(e) => setGalForm({ ...galForm, file: e.target.files?.[0] || null })} />
              <button type="submit" disabled={!online} className="btn-primary h-9 px-3 text-xs disabled:opacity-50 justify-center sm:w-auto w-full"><Upload className="w-3.5 h-3.5" /> Add Gallery Photo</button>
            </div>
          </form>
          <div className="space-y-1.5">
            {gallery.map((g) => (
              <div key={g.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                <img src={publicStorageUrl(g.storage_bucket, g.storage_path)} alt={g.title} className="h-12 w-16 shrink-0 rounded object-cover" />
                <span className="min-w-0 flex-1 truncate">{g.title}</span>
                <button type="button" onClick={() => handleToggleVisibility('hotel_gallery', g, 'is_published', 'Gallery photo')} className="shrink-0 font-bold text-royal-800">{g.is_published ? 'Unpublish' : 'Publish'}</button>
                <button type="button" onClick={() => handleDeleteContent('hotel_gallery', g, 'gallery photo')} className="shrink-0 text-rose-600" aria-label={`Delete ${g.title}`}><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
        </div>

        {/* Maintenance Date Blocks */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800">Room Maintenance Blocks ({roomBlocks.length})</h3>
          <form onSubmit={handleAddBlock} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <select className="input-field h-9 text-xs" value={blockForm.roomId} onChange={(e) => setBlockForm({ ...blockForm, roomId: e.target.value })}>
              {rooms.map((r) => <option key={r.id} value={r.id}>Room {r.room_number}</option>)}
            </select>
            <input type="date" className="input-field h-9 text-xs" value={blockForm.blockStart} onChange={(e) => setBlockForm({ ...blockForm, blockStart: e.target.value })} required />
            <input type="date" className="input-field h-9 text-xs" value={blockForm.blockEnd} onChange={(e) => setBlockForm({ ...blockForm, blockEnd: e.target.value })} required />
            <input className="input-field h-9 text-xs" placeholder="Reason" value={blockForm.reason} onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })} />
            <button type="submit" className="btn-danger h-9 px-3 text-xs sm:col-span-2 lg:col-span-4 justify-center">Block Room Dates From Sale</button>
          </form>
          <div className="space-y-1 max-h-32 overflow-y-auto text-xs">
            {roomBlocks.map((b) => (
              <div key={b.id} className="flex items-center justify-between px-3 py-1.5 rounded bg-rose-50 border border-rose-200">
                <span><b>Rm {b.rooms?.room_number}</b>: {String(b.block_start).slice(0, 10)} &rarr; {String(b.block_end).slice(0, 10)} ({b.reason})</span>
                <button type="button" onClick={() => handleDeleteContent('room_blocks', b, 'maintenance block')} className="text-rose-700 font-bold">Release</button>
              </div>
            ))}
          </div>
        </div>

        {/* Guest Reviews */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-royal-800">Guest Reviews ({reviews.length})</h3>
          <form onSubmit={handleAddReview} className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input className="input-field h-9 text-xs" placeholder="Guest Name" value={revForm.guestName} onChange={(e) => setRevForm({ ...revForm, guestName: e.target.value })} required />
              <input className="input-field h-9 text-xs" placeholder="Stay Type" value={revForm.stayType} onChange={(e) => setRevForm({ ...revForm, stayType: e.target.value })} />
              <select className="input-field h-9 text-xs" value={revForm.rating} onChange={(e) => setRevForm({ ...revForm, rating: Number(e.target.value) })}>
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Stars</option>)}
              </select>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input className="input-field h-9 text-xs flex-1 min-w-0" placeholder="Guest review comment..." value={revForm.comment} onChange={(e) => setRevForm({ ...revForm, comment: e.target.value })} required />
              <button type="submit" disabled={!online} className="btn-primary h-9 px-3 text-xs disabled:opacity-50 justify-center sm:w-auto w-full"><Star className="w-3.5 h-3.5" /> Save Review</button>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={revForm.isPublished} onChange={(e) => setRevForm({ ...revForm, isPublished: e.target.checked })} />
              Publish on customer website
            </label>
          </form>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {reviews.map((review) => (
              <div key={review.id} className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                <span className="min-w-0">
                  <b>{review.guest_name}</b> - {review.rating}/5 - {review.is_published ? 'Published' : 'Draft'}
                  <span className="block text-slate-600">{review.comment}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={() => handleToggleVisibility('hotel_reviews', review, 'is_published', 'Review')} className="font-bold text-royal-800">
                    {review.is_published ? 'Unpublish' : 'Publish'}
                  </button>
                  <button type="button" onClick={() => handleDeleteContent('hotel_reviews', review, 'guest review')} className="text-rose-600" aria-label={`Delete review by ${review.guest_name}`}><Trash2 className="w-3.5 h-3.5" /></button>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
