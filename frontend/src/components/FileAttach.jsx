import { useRef, useState } from 'react';
import { ImagePlus, FilePlus2, Paperclip, X, Eye, Loader2 } from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../utils/api';

const MAX_BYTES = 8 * 1024 * 1024;

// Big phone photos are shrunk to at most 1600px on the long side (JPEG) before upload
export const shrinkImage = (file) => new Promise((resolve) => {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return resolve(file);
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    URL.revokeObjectURL(url);
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob || blob.size >= file.size) return resolve(file);
      resolve(new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }));
    }, 'image/jpeg', 0.82);
  };
  img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
  img.src = url;
});

// Opens an attached file in a new tab. The tab is opened first so the browser does not block it.
export async function openAttachment(file) {
  const id = file?._id || file;
  if (!id) return;
  const tab = window.open('', '_blank');
  try {
    const blob = await api.get(`/attachments/${id}`, { responseType: 'blob' });
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    if (tab) tab.close();
    toast.error(e.message || 'Could not open the file');
  }
}

// Small paperclip link for lists: opens the file
export function AttachmentLink({ file, label }) {
  if (!file?._id) return null;
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); openAttachment(file); }} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-primary-50 hover:text-primary-700" title={`Open ${file.name}`}>
      <Paperclip size={11} />{label}
    </button>
  );
}

/**
 * Optional file on a form: "Upload" button, then the file name with View and Remove.
 * value: null or { _id, name, mimeType, size }. onChange gets the same shape (or null when removed).
 * The file is uploaded as soon as it is picked; the form saves only its id.
 */
export default function FileAttach({ label, hint, value, onChange, accept = 'image/*', pdf = false }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const Icon = pdf ? FilePlus2 : ImagePlus;

  const pick = async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    setBusy(true);
    try {
      const file = await shrinkImage(chosen);
      if (file.size > MAX_BYTES) throw new Error('The file is too big. Keep it under 8 MB.');
      const body = new FormData();
      body.append('file', file, file.name);
      // Saved by multer in the backend's uploads folder
      const saved = await api.post('/attachments', body, { headers: { 'Content-Type': 'multipart/form-data' } });
      onChange(saved);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <span className="label">{label} <span className="font-normal text-slate-400">(optional)</span></span>
      <input ref={input} type="file" className="hidden" accept={pdf ? `${accept},application/pdf` : accept} onChange={pick} />
      {value?._id ? (
        <div className="flex min-h-[2.5rem] items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5">
          <Paperclip size={15} className="shrink-0 text-emerald-700" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-emerald-800" title={value.name}>{value.name}</span>
          <button type="button" className="icon-btn p-1 hover:text-primary-700" onClick={() => openAttachment(value)} title="View" aria-label="View file"><Eye size={15} /></button>
          <button type="button" className="icon-btn p-1 hover:text-primary-700" onClick={() => input.current?.click()} title="Replace" aria-label="Replace file" disabled={busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Icon size={15} />}</button>
          <button type="button" className="icon-btn p-1 hover:text-rose-600" onClick={() => onChange(null)} title="Remove" aria-label="Remove file"><X size={15} /></button>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={busy} className="flex min-h-[2.5rem] w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-600 transition hover:border-primary-400 hover:bg-primary-50/40 hover:text-primary-700 disabled:opacity-60">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />}
          {busy ? 'Uploading…' : `Upload ${label.toLowerCase()}`}
        </button>
      )}
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}
