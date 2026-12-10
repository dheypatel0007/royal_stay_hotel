import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Camera,
  FileText,
  Image as ImageIcon,
  X,
  RefreshCw,
  Eye,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { DOCUMENT_ACCEPT_ATTR, validateDocumentFileClient } from '../lib/idProofValidator';

function formatBytesLabel(bytes = 0) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function isPdfFile(file) {
  const name = String(file?.name || '').toLowerCase();
  return file?.type === 'application/pdf' || name.endsWith('.pdf');
}

function isPreviewableImage(file) {
  const name = String(file?.name || '').toLowerCase();
  const mime = String(file?.type || '').toLowerCase();
  if (isPdfFile(file)) return false;
  if (name.endsWith('.heic') || name.endsWith('.heif') || mime === 'image/heic' || mime === 'image/heif') {
    return false;
  }
  return mime.startsWith('image/') || ['.jpg', '.jpeg', '.png', '.webp'].some((e) => name.endsWith(e));
}

export default function DocumentUploadZone({
  files = [],
  onFilesChange,
  error = '',
  onError,
  existingName = '',
  multiple = false,
  uploading = false,
  progress = 0,
  successMessage = '',
  hint = 'Accepted formats: PDF, JPG, JPEG, PNG, WEBP, HEIC (max 10 MB). Mobile camera & gallery supported.',
}) {
  const browseRef = useRef(null);
  const cameraRef = useRef(null);
  const replaceRef = useRef(null);
  const [replaceIdx, setReplaceIdx] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [expandedPreviewIdx, setExpandedPreviewIdx] = useState(null);

  const previews = useMemo(
    () =>
      files.map((file) => ({
        file,
        url: URL.createObjectURL(file),
        isPdf: isPdfFile(file),
        isImg: isPreviewableImage(file),
      })),
    [files]
  );

  useEffect(() => {
    return () => {
      previews.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, [previews]);

  function clearFeedback() {
    if (onError) onError('');
  }

  function handleIncomingFiles(fileList, replaceSlot = null) {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    for (const f of incoming) {
      const check = validateDocumentFileClient(f);
      if (!check.valid) {
        if (onError) onError(check.message);
        return;
      }
    }

    clearFeedback();

    if (replaceSlot !== null && replaceSlot >= 0 && replaceSlot < files.length) {
      const next = [...files];
      next[replaceSlot] = incoming[0];
      onFilesChange(next);
      return;
    }

    if (!multiple) {
      onFilesChange([incoming[0]]);
      return;
    }

    const dedup = [...files];
    for (const f of incoming) {
      const alreadyQueued = dedup.some(
        (existing) => existing.name === f.name && existing.size === f.size && existing.lastModified === f.lastModified
      );
      if (!alreadyQueued) dedup.push(f);
    }
    onFilesChange(dedup.slice(0, 10));
  }

  function handleRemoveAt(idx) {
    clearFeedback();
    if (expandedPreviewIdx === idx) setExpandedPreviewIdx(null);
    onFilesChange(files.filter((_, i) => i !== idx));
  }

  return (
    <div className="space-y-2.5">
      {/* Hidden File Inputs */}
      <input
        ref={browseRef}
        type="file"
        multiple={multiple}
        accept={DOCUMENT_ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          handleIncomingFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          handleIncomingFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={replaceRef}
        type="file"
        accept={DOCUMENT_ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          handleIncomingFiles(e.target.files, replaceIdx);
          setReplaceIdx(null);
          e.target.value = '';
        }}
      />

      {/* Drag & Drop Surface */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (!uploading) handleIncomingFiles(e.dataTransfer?.files);
        }}
        className={`rounded-xl border-2 border-dashed p-4 transition-all ${
          dragOver
            ? 'border-royal-700 bg-royal-50/70'
            : error
            ? 'border-red-300 bg-red-50/40'
            : 'border-slate-300 bg-slate-50/70 hover:border-royal-600/60'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-royal-800 text-gold-400 flex items-center justify-center shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800">
                Drag &amp; drop identity document{multiple ? 's' : ''} here
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">{hint}</p>
              {existingName && files.length === 0 && (
                <p className="text-[11px] font-semibold text-royal-700 mt-1 truncate">
                  Current stored file: {existingName} (selecting a new file replaces it)
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={uploading}
              onClick={() => browseRef.current?.click()}
              className="btn-secondary h-9 px-3 text-xs"
            >
              <Upload className="w-3.5 h-3.5" />
              Browse Files
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => cameraRef.current?.click()}
              className="btn-gold h-9 px-3 text-xs"
            >
              <Camera className="w-3.5 h-3.5" />
              Use Camera
            </button>
          </div>
        </div>
      </div>

      {/* Selected File Previews */}
      {previews.length > 0 && (
        <div className="space-y-2">
          {previews.map((item, idx) => (
            <div key={`${item.file.name}-${item.file.size}-${idx}`} className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.isImg ? (
                    <img
                      src={item.url}
                      alt={item.file.name}
                      className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-royal-50 text-royal-800 border border-royal-100 flex items-center justify-center shrink-0">
                      {item.isPdf ? <FileText className="w-5 h-5" /> : <ImageIcon className="w-5 h-5" />}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 truncate">{item.file.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {item.isPdf ? 'PDF Document' : 'Image'} &bull; {formatBytesLabel(item.file.size)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {(item.isImg || item.isPdf) && (
                    <button
                      type="button"
                      onClick={() => setExpandedPreviewIdx(expandedPreviewIdx === idx ? null : idx)}
                      className="btn-secondary h-8 px-2.5 text-[11px]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {expandedPreviewIdx === idx ? 'Hide' : 'Preview'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => {
                      setReplaceIdx(idx);
                      replaceRef.current?.click();
                    }}
                    className="btn-secondary h-8 px-2.5 text-[11px]"
                    title="Replace selected file"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Replace
                  </button>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => handleRemoveAt(idx)}
                    className="btn-secondary h-8 px-2.5 text-[11px] text-red-600 hover:bg-red-50"
                    title="Remove selected file"
                  >
                    <X className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              </div>

              {expandedPreviewIdx === idx && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 overflow-hidden">
                  {item.isPdf ? (
                    <iframe
                      title={`Preview ${item.file.name}`}
                      src={item.url}
                      className="w-full h-64 rounded bg-white"
                    />
                  ) : item.isImg ? (
                    <img
                      src={item.url}
                      alt={item.file.name}
                      className="max-h-64 mx-auto rounded object-contain"
                    />
                  ) : null}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Upload Progress Indicator */}
      {uploading && (
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] font-semibold text-royal-800">
            <span>Encrypting &amp; uploading document{files.length > 1 ? 's' : ''}...</span>
            <span>{progress}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
            <div className="h-full bg-royal-800 transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {/* Single Error Display */}
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Single Success Display */}
      {!error && successMessage && (
        <div role="status" className="flex items-start gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          <span>{successMessage}</span>
        </div>
      )}
    </div>
  );
}
