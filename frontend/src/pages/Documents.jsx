import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-toastify';
import {
  Plus, Pencil, Trash2, X, Search, Eye, Download, FileText, FileImage, FileType, FolderOpen, CloudUpload, HardDrive,
  MessageCircle, Link2, Copy, Share2, Tags, ChevronDown, Check, BadgeIndianRupee, Building2, Users, Truck, FileSignature, ReceiptText,
  FilePenLine, Folder, Tag, ExternalLink, Save,
} from 'lucide-react';
import api from '../utils/api';
import { fmtDate } from '../utils/format';
import { useApi, PageHeader, ConfirmModal, Empty, DateFilter, Field, StatCard } from '../components/ui';

/* ---------- Shared bits ---------- */

const MAX_MB = 10;
const MAX_FILES = 10;
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.doc,.docx';
const EXT_FORMAT = { pdf: 'pdf', jpg: 'jpg', jpeg: 'jpg', png: 'png', doc: 'doc', docx: 'docx' };
const FORMAT = {
  pdf: { label: 'PDF', icon: FileText, tone: 'bg-rose-50 text-rose-600', badge: 'badge-red' },
  jpg: { label: 'JPG', icon: FileImage, tone: 'bg-emerald-50 text-emerald-600', badge: 'badge-green' },
  png: { label: 'PNG', icon: FileImage, tone: 'bg-emerald-50 text-emerald-600', badge: 'badge-green' },
  doc: { label: 'DOC', icon: FileType, tone: 'bg-blue-50 text-blue-600', badge: 'badge-blue' },
  docx: { label: 'DOCX', icon: FileType, tone: 'bg-blue-50 text-blue-600', badge: 'badge-blue' },
};
const canPreview = (format) => ['pdf', 'jpg', 'png'].includes(format);
const formatOfName = (name) => EXT_FORMAT[String(name).split('.').pop().toLowerCase()] || null;
const baseName = (name) => String(name).replace(/\.[^.]+$/, '');
const fmtSize = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const apiBase = () => new URL(api.defaults.baseURL || '/api', window.location.origin).toString().replace(/\/+$/, '');
// The file, for its owner (the login cookie goes with it)
const fileUrl = (id, download = false) => `${apiBase()}/documents/${id}/file${download ? '?download=1' : ''}`;
// A shared link anyone can open while it is valid
const shareUrl = (token) => `${apiBase()}/public/documents/${token}`;

function FormatIcon({ format, size = 'h-9 w-9' }) {
  const f = FORMAT[format] || FORMAT.pdf;
  const Icon = f.icon;
  return <span className={`flex ${size} shrink-0 items-center justify-center rounded-lg ${f.tone}`}><Icon size={18} /></span>;
}

/* Same look as the Create Quotation popup: dark navy → royal blue → sky */
const NAVY_GRADIENT = 'bg-gradient-to-br from-[#0b1f3a] via-[#143f86] to-[#1d4ed8]';
const BTN_PRIMARY = `inline-flex items-center justify-center gap-2 rounded-xl ${NAVY_GRADIENT} px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-900/25 transition hover:brightness-110 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/30 disabled:opacity-60`;
const BTN_SOFT = 'inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#0b1f3a] transition hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20 disabled:opacity-50';
const BTN_WHATSAPP = 'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#17a84f] to-[#25D366] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-emerald-900/15 transition hover:brightness-105 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/25 disabled:opacity-60';
// Fields inside the popups: white, subtle blue borders, navy labels
const SHELL_FIELDS = '[&_.input]:border-blue-200 [&_.input:hover]:border-blue-300 [&_.input:focus]:border-blue-600 [&_.input:focus]:ring-blue-600/15 [&_.label]:text-[#1b2c4a]';
// Small square action buttons (table rows, file rows)
const ACTION_BTN = 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-500 ring-1 ring-inset ring-blue-100 transition hover:-translate-y-px hover:bg-blue-50 hover:text-blue-700 hover:shadow-sm hover:shadow-blue-900/10';

// Popup frame: gradient header with icon, white body, light-blue footer
function DocShell({ icon: Icon, title, subtitle, badge, onClose, formId, onSubmit, footer, error, maxWidth = 'max-w-lg', bodyClass = '', children }) {
  useEffect(() => {
    // Lists inside (type picker) stop their own Esc, so this only fires for the popup itself
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  const Body = onSubmit ? 'form' : 'div';
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0b1f3a]/60 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {/* No backdrop-blur here: it makes the browser blur the whole page again on every scrolled frame */}
      <div className={`flex max-h-[96vh] w-full ${maxWidth} flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl shadow-blue-950/40 sm:rounded-3xl`}>
        <div className="relative shrink-0 overflow-hidden bg-gradient-to-r from-[#0b1f3a] via-[#0f2d5c] to-[#1d4ed8] px-4 py-3.5 text-white md:px-6 md:py-4">
          <div className="pointer-events-none absolute -right-10 -top-24 h-56 w-56 rounded-full bg-sky-400/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 h-40 w-72 rounded-full bg-blue-500/20 blur-3xl" />
          <div className="relative flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/25 md:h-12 md:w-12"><Icon size={22} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-lg font-bold tracking-tight md:text-xl">{title}</h2>
                {badge && <span className="hidden shrink-0 rounded-full bg-sky-300/15 px-2.5 py-0.5 text-xs font-semibold text-sky-100 ring-1 ring-inset ring-sky-200/30 sm:inline">{badge}</span>}
              </div>
              {subtitle && <p className="truncate text-xs text-blue-100/80 md:text-sm">{subtitle}</p>}
            </div>
            <button type="button" className="rounded-lg p-1.5 text-white/90 transition hover:bg-white/15 md:p-2" onClick={onClose} aria-label="Close"><X size={22} /></button>
          </div>
        </div>
        <Body id={formId} onSubmit={onSubmit ? (e) => { e.preventDefault(); onSubmit(); } : undefined} className={`min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-white p-3 sm:p-4 md:p-6 ${SHELL_FIELDS} ${bodyClass}`}>
          {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
          {children}
        </Body>
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-blue-100 bg-gradient-to-r from-sky-50/80 to-blue-50/60 p-3 sm:gap-3 md:px-6 [&>*]:flex-1 sm:[&>*]:flex-none">{footer}</div>
        )}
      </div>
    </div>
  );
}

// A light-blue card with a gradient number, like the quotation sections
function DSection({ number, icon: Icon, title, hint, action, children }) {
  return (
    <section className="rounded-2xl border border-blue-100 bg-gradient-to-b from-sky-50 to-blue-50/50 p-3.5 shadow-[0_1px_2px_rgba(11,31,58,0.04),0_10px_30px_-18px_rgba(29,78,216,0.35)] md:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-md shadow-blue-900/25 ${NAVY_GRADIENT}`}>{number ?? (Icon && <Icon size={15} />)}</span>
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-[15px] font-bold tracking-tight text-[#0b1f3a]">{title}{number != null && Icon && <Icon size={15} className="shrink-0 text-blue-500/70" />}</h3>
            {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
          </div>
        </div>
        {action}
      </div>
      {children && <div className="mt-3.5 space-y-3">{children}</div>}
    </section>
  );
}

// Icon and tint for each document type (your own types get a tag)
const TYPE_ICONS = {
  'GST Documents': { icon: BadgeIndianRupee, tone: 'from-[#0b1f3a] to-[#1d4ed8]' },
  'Business Documents': { icon: Building2, tone: 'from-[#0f2d5c] to-[#2563eb]' },
  'Customer Documents': { icon: Users, tone: 'from-[#123a7a] to-[#3b82f6]' },
  'Vehicle Documents': { icon: Truck, tone: 'from-[#0b1f3a] to-[#0284c7]' },
  Agreements: { icon: FileSignature, tone: 'from-[#143f86] to-[#1d4ed8]' },
  Invoices: { icon: ReceiptText, tone: 'from-[#0f2d5c] to-[#0ea5e9]' },
  Quotations: { icon: FilePenLine, tone: 'from-[#123a7a] to-[#2563eb]' },
  'Other Documents': { icon: Folder, tone: 'from-[#334155] to-[#64748b]' },
};
const typeLook = (name) => TYPE_ICONS[name] || { icon: Tag, tone: 'from-[#0369a1] to-[#38bdf8]' };

function TypeIcon({ name, size = 'h-8 w-8', icon = 16 }) {
  const { icon: Icon, tone } = typeLook(name);
  return <span className={`flex ${size} shrink-0 items-center justify-center rounded-lg bg-gradient-to-br ${tone} text-white shadow-sm shadow-blue-900/20`}><Icon size={icon} /></span>;
}

// The type list: opens over the page (a sheet from the bottom on phones), with search
function TypeDropdown({ types, value, onChange, onAddNew, invalid }) {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState(null);
  const [sheet, setSheet] = useState(false);
  const button = useRef(null);
  const panel = useRef(null);
  const search = useRef(null);
  const closeTimer = useRef(null);

  const groups = [
    { label: 'Standard types', names: types?.standard || [] },
    { label: 'Your types', names: (types?.custom || []).map((t) => t.name) },
  ];
  const term = query.trim().toLowerCase();
  const shownGroups = groups.map((g) => ({ ...g, names: g.names.filter((n) => n.toLowerCase().includes(term)) })).filter((g) => g.names.length);
  const flat = shownGroups.flatMap((g) => g.names);
  const total = groups.reduce((n, g) => n + g.names.length, 0);

  const place = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(Math.max(r.width, 280), window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    const below = window.innerHeight - r.bottom;
    const up = below < 340 && r.top > below;
    setPos(up ? { left, width, bottom: window.innerHeight - r.top + 6, maxHeight: r.top - 16 } : { left, width, top: r.bottom + 6, maxHeight: below - 16 });
  };

  const show = () => {
    clearTimeout(closeTimer.current);
    setSheet(window.innerWidth < 640);
    setQuery('');
    setActive(Math.max(0, groups.flatMap((g) => g.names).indexOf(value)));
    place();
    setMounted(true);
    // Next tick: mount hidden first, then animate in
    closeTimer.current = setTimeout(() => setVisible(true), 16);
  };
  const hide = (refocus = false) => {
    setVisible(false);
    closeTimer.current = setTimeout(() => setMounted(false), 160);
    if (refocus) button.current?.focus();
  };
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  useEffect(() => {
    if (!mounted) return undefined;
    if (!sheet) setTimeout(() => search.current?.focus(), 30);
    const outside = (e) => { if (!panel.current?.contains(e.target) && !button.current?.contains(e.target)) hide(); };
    // Scrolling the list itself moves nothing
    const reposition = (e) => { if (!sheet && !(e.type === 'scroll' && panel.current?.contains(e.target))) place(); };
    document.addEventListener('mousedown', outside);
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [mounted, sheet]);

  const choose = (name) => { onChange(name); hide(true); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(flat.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (flat[active]) choose(flat[active]); }
    // Esc closes only this list, not the popup it is in
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(true); }
    else if (e.key === 'Tab') hide();
  };

  const count = (n) => types?.counts?.[n] || 0;
  let index = -1;
  const list = (
    <div
      ref={panel}
      onKeyDown={onKey}
      style={sheet ? undefined : { left: pos?.left, width: pos?.width, top: pos?.top, bottom: pos?.bottom }}
      className={sheet
        ? `fixed inset-x-0 bottom-0 z-[80] flex max-h-[80vh] flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl transition-transform duration-200 ease-out ${visible ? 'translate-y-0' : 'translate-y-full'}`
        : `fixed z-[80] flex flex-col overflow-hidden rounded-2xl bg-white shadow-2xl shadow-blue-950/25 ring-1 ring-blue-100 transition duration-150 ease-out ${pos?.bottom !== undefined ? 'origin-bottom' : 'origin-top'} ${visible ? 'scale-100 opacity-100' : 'scale-95 opacity-0'}`}
    >
      {sheet && <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-slate-300" />}
      <div className="shrink-0 border-b border-blue-100 bg-gradient-to-r from-sky-50 to-blue-50/70 p-2.5">
        {sheet && <p className="mb-2 px-1 text-sm font-bold text-[#0b1f3a]">Document Type</p>}
        {total > 5 && (
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-blue-400" />
            <input ref={search} className="input min-h-[2.375rem] border-blue-200 py-1.5 pl-9 focus:border-blue-600 focus:ring-blue-600/15" value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }} placeholder="Search document types…" aria-label="Search document types" />
          </div>
        )}
      </div>
      <div role="listbox" aria-label="Document types" className="min-h-0 flex-1 overflow-y-auto p-1.5" style={sheet ? undefined : { maxHeight: Math.min(320, Math.max(160, (pos?.maxHeight || 320) - 110)) }}>
        {shownGroups.map((g) => (
          <div key={g.label} className="mb-1 last:mb-0">
            <p className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">{g.label}</p>
            {g.names.map((name) => {
              index += 1;
              const i = index;
              const selected = name === value;
              return (
                <button key={name} type="button" role="option" aria-selected={selected} onMouseEnter={() => setActive(i)} onClick={() => choose(name)}
                  className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors duration-100 sm:py-1.5 ${selected ? 'bg-blue-50 ring-1 ring-inset ring-blue-200' : i === active ? 'bg-slate-50' : ''}`}>
                  <TypeIcon name={name} />
                  <span className={`min-w-0 flex-1 truncate text-sm ${selected ? 'font-bold text-blue-800' : 'font-semibold text-[#0b1f3a]'}`}>{name}</span>
                  {count(name) > 0 && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">{count(name)}</span>}
                  {selected && <Check size={16} className="shrink-0 text-blue-700" />}
                </button>
              );
            })}
          </div>
        ))}
        {!flat.length && <p className="px-3 py-6 text-center text-sm text-slate-500">{total ? `No type matches "${query}"` : 'Loading types…'}</p>}
      </div>
      <div className="shrink-0 border-t border-blue-100 bg-slate-50/70 p-1.5">
        <button type="button" onClick={() => { hide(); onAddNew(query.trim()); }} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-semibold text-blue-700 transition hover:bg-blue-50">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border-2 border-dashed border-blue-300"><Plus size={15} /></span>
          {query.trim() && !flat.some((n) => n.toLowerCase() === term) ? `Add "${query.trim()}" as a new type` : 'Add a new type'}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => (mounted && visible ? hide() : show())}
        onKeyDown={(e) => { if (!mounted && ['ArrowDown', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); } }}
        className={`input flex min-h-[2.75rem] min-w-0 items-center gap-2.5 py-1.5 text-left transition ${mounted && visible ? 'border-blue-600 ring-4 ring-blue-600/15' : invalid ? 'border-rose-400 ring-4 ring-rose-500/10' : 'hover:border-blue-300'}`}
        aria-label="Document Type"
        aria-haspopup="listbox"
        aria-expanded={mounted && visible}
      >
        {value ? <><TypeIcon name={value} size="h-7 w-7" icon={14} /><span className="min-w-0 flex-1 truncate font-semibold text-[#0b1f3a]">{value}</span></>
          : <><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-slate-400"><FolderOpen size={14} /></span><span className="min-w-0 flex-1 truncate text-slate-400">Select document type</span></>}
        <ChevronDown size={16} className={`shrink-0 text-blue-500 transition-transform duration-200 ${mounted && visible ? 'rotate-180' : ''}`} />
      </button>
      {mounted && createPortal(
        <>
          {sheet && <div className={`fixed inset-0 z-[79] bg-[#0b1f3a]/40 transition-opacity duration-200 ${visible ? 'opacity-100' : 'opacity-0'}`} onMouseDown={() => hide()} />}
          {list}
        </>,
        document.body,
      )}
    </>
  );
}

// Document type picker with "add a new type" in place
function TypeSelect({ types, value, onChange, onAdded, invalid = false }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const t = await api.post('/documents/types', { name });
      await onAdded();
      onChange(t.name);
      setAdding(false);
      setName('');
      toast.success(`Type "${t.name}" added`);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (adding) {
    return (
      <div className="flex gap-2">
        <input className="input min-h-[2.75rem] border-blue-300 focus:border-blue-600 focus:ring-blue-600/15" value={name} onChange={(e) => setName(e.target.value)} placeholder="New type, e.g. Bank Documents" autoFocus maxLength={60}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') { e.stopPropagation(); setAdding(false); } }} />
        <button type="button" className={`${BTN_PRIMARY} shrink-0 px-4`} onClick={add} disabled={busy}>Add</button>
        <button type="button" className={`${BTN_SOFT} shrink-0 px-3`} onClick={() => setAdding(false)} aria-label="Cancel new type"><X size={16} /></button>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <TypeDropdown types={types} value={value} onChange={onChange} invalid={invalid} onAddNew={(typed) => { setName(typed); setAdding(true); }} />
      <button type="button" className="inline-flex min-h-[2.75rem] shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-white px-3 text-blue-700 transition hover:border-blue-300 hover:bg-blue-50" onClick={() => setAdding(true)} title="Add a new type" aria-label="Add a new type"><Plus size={16} /></button>
    </div>
  );
}

/* ---------- Upload ---------- */

function UploadModal({ types, reloadTypes, onClose, onSaved }) {
  const input = useRef(null);
  const [files, setFiles] = useState([]);
  const [type, setType] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [typeMissing, setTypeMissing] = useState(false);

  // Checked here first; the server checks again (type, size and the file's real content)
  const addFiles = (list) => {
    const problems = [];
    const next = [...files];
    for (const file of list) {
      const format = formatOfName(file.name);
      if (!format) { problems.push(`"${file.name}": only PDF, JPG, PNG, DOC or DOCX`); continue; }
      if (file.size > MAX_MB * 1024 * 1024) { problems.push(`"${file.name}" is over ${MAX_MB} MB`); continue; }
      if (next.length >= MAX_FILES) { problems.push(`At most ${MAX_FILES} files at a time`); break; }
      next.push({ file, format, name: baseName(file.name) });
    }
    setFiles(next);
    setError(problems.join(' · '));
  };

  const save = async () => {
    if (!type) { setTypeMissing(true); setError('Choose the document type'); return; }
    if (!files.length) { setError('Choose at least one file'); return; }
    if (files.some((f) => !f.name.trim())) { setError('Give every document a name'); return; }
    setSaving(true);
    setError('');
    try {
      const body = new FormData();
      files.forEach((f) => body.append('files', f.file));
      body.append('names', JSON.stringify(files.map((f) => f.name.trim())));
      body.append('type', type);
      body.append('description', description);
      const saved = await api.post('/documents', body, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => e.total && setProgress(Math.round((e.loaded / e.total) * 100)),
      });
      toast.success(saved.length === 1 ? `"${saved[0].name}" uploaded` : `${saved.length} documents uploaded`);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
      setProgress(0);
    }
  };

  const total = files.reduce((n, f) => n + f.file.size, 0);
  const formId = 'doc-upload-form';
  return (
    <DocShell
      icon={CloudUpload}
      title="Upload Document"
      subtitle={`Up to ${MAX_FILES} files at a time · ${MAX_MB} MB each`}
      badge={files.length ? `${files.length} file${files.length === 1 ? '' : 's'}` : null}
      onClose={onClose}
      formId={formId}
      onSubmit={save}
      error={error}
      footer={(
        <>
          <button type="button" className={BTN_SOFT} onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className={`${BTN_PRIMARY} sm:px-8`} disabled={saving}>
            <CloudUpload size={16} />{saving ? `Uploading ${progress}%` : files.length > 1 ? `Upload ${files.length} Documents` : 'Upload Document'}
          </button>
        </>
      )}
    >
      <DSection number={1} icon={Tags} title="Document Details">
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,2.6fr)_minmax(0,1fr)]">
          <Field label="Document Type" required>
            <TypeSelect types={types} value={type} onChange={(t) => { setType(t); setTypeMissing(false); }} onAdded={reloadTypes} invalid={typeMissing && !type} />
          </Field>
          <Field label="Upload Date">
            <input className="input min-h-[2.75rem] bg-blue-50/70 font-semibold text-blue-800" value={fmtDate(new Date())} readOnly tabIndex={-1} />
          </Field>
        </div>
      </DSection>

      <DSection number={2} icon={FileText} title="Files" hint="Name each document; the file name is used by default."
        action={files.length > 0 && <span className="hidden shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-200 sm:inline">{fmtSize(total)}</span>}>
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles([...e.dataTransfer.files]); }}
          onClick={() => input.current?.click()}
          className={`group flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${dragging ? 'border-blue-500 bg-blue-50' : 'border-blue-200 bg-white hover:border-blue-400 hover:bg-blue-50/50'}`}
        >
          <span className={`flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg shadow-blue-900/25 transition group-hover:scale-105 ${NAVY_GRADIENT}`}><CloudUpload size={24} /></span>
          <p className="mt-1 text-sm font-bold text-[#0b1f3a]">Tap to choose files <span className="hidden font-medium text-slate-500 sm:inline">or drop them here</span></p>
          <p className="text-xs text-slate-500">PDF, JPG, PNG, DOC, DOCX · max {MAX_MB} MB each</p>
          <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { addFiles([...e.target.files]); e.target.value = ''; }} aria-label="Upload Document" />
        </div>
        {files.length > 0 && (
          <div className="space-y-2">
            {files.map((f, i) => (
              <div key={i} className="flex items-center gap-3 rounded-xl bg-white p-2.5 shadow-sm ring-1 ring-inset ring-blue-100 transition hover:ring-blue-200">
                <FormatIcon format={f.format} size="h-10 w-10" />
                <div className="min-w-0 flex-1">
                  <input className="input min-h-[2.25rem] py-1.5 font-semibold" value={f.name} onChange={(e) => setFiles((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Document Name" required />
                  <p className="mt-1 truncate text-[11px] text-slate-500">{f.file.name} · <span className="font-semibold">{FORMAT[f.format].label}</span> · {fmtSize(f.file.size)}</p>
                </div>
                <button type="button" className={`${ACTION_BTN} hover:bg-rose-50! hover:text-rose-600!`} onClick={() => setFiles((list) => list.filter((_, j) => j !== i))} aria-label={`Remove ${f.file.name}`} title="Remove"><X size={15} /></button>
              </div>
            ))}
          </div>
        )}
        {saving && <div className="h-2 overflow-hidden rounded-full bg-blue-100"><div className={`h-full rounded-full transition-all ${NAVY_GRADIENT}`} style={{ width: `${progress}%` }} /></div>}
      </DSection>

      <DSection number={3} icon={Pencil} title="Description">
        <Field label="Description">
          <textarea className="input min-h-[64px]" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional, e.g. GST registration certificate, valid from April 2024" maxLength={1000} />
        </Field>
      </DSection>
    </DocShell>
  );
}

/* ---------- Edit ---------- */

function EditModal({ doc, types, reloadTypes, onClose, onSaved }) {
  const [form, setForm] = useState({ name: doc.name, type: doc.type, description: doc.description || '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await api.put(`/documents/${doc._id}`, form);
      toast.success('Document details saved');
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };
  const formId = 'doc-edit-form';
  return (
    <DocShell
      icon={Pencil}
      title="Edit Document Details"
      subtitle={doc.originalName || doc.name}
      onClose={onClose}
      formId={formId}
      onSubmit={save}
      error={error}
      maxWidth="max-w-lg"
      footer={(
        <>
          <button type="button" className={BTN_SOFT} onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className={`${BTN_PRIMARY} sm:px-8`} disabled={saving}><Save size={16} />{saving ? 'Saving…' : 'Save Details'}</button>
        </>
      )}
    >
      <div className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-inset ring-blue-100">
        <FormatIcon format={doc.format} size="h-11 w-11" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-[#0b1f3a]">{doc.originalName || doc.name}</p>
          <p className="text-xs text-slate-500">{FORMAT[doc.format]?.label} · {fmtSize(doc.size)} · uploaded {fmtDate(doc.createdAt)}</p>
        </div>
      </div>
      <DSection icon={FileText} title="Details">
        <Field label="Document Name" required><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={150} /></Field>
        <Field label="Document Type" required><TypeSelect types={types} value={form.type} onChange={(type) => setForm((f) => ({ ...f, type }))} onAdded={reloadTypes} /></Field>
        <Field label="Description"><textarea className="input min-h-[64px]" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Optional" maxLength={1000} /></Field>
      </DSection>
    </DocShell>
  );
}

/* ---------- Preview ---------- */

function PreviewModal({ doc, onClose, onShare }) {
  const src = fileUrl(doc._id);
  return (
    <DocShell
      icon={Eye}
      title={doc.name}
      subtitle={`${doc.type} · ${FORMAT[doc.format]?.label} · ${fmtSize(doc.size)} · ${fmtDate(doc.createdAt)}`}
      badge={FORMAT[doc.format]?.label}
      onClose={onClose}
      maxWidth="max-w-4xl"
      footer={(
        <>
          {canPreview(doc.format) && <a href={src} target="_blank" rel="noreferrer" className={`${BTN_SOFT} sm:mr-auto`}><ExternalLink size={15} /> New tab</a>}
          <a className={BTN_SOFT} href={fileUrl(doc._id, true)}><Download size={15} /> Download</a>
          <button type="button" className={BTN_WHATSAPP} onClick={onShare}><MessageCircle size={15} /> WhatsApp</button>
        </>
      )}
    >
      {doc.description && <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-slate-600 ring-1 ring-inset ring-blue-100">{doc.description}</p>}
      <div className="flex min-h-[50vh] items-center justify-center overflow-hidden rounded-2xl bg-slate-100 ring-1 ring-inset ring-blue-100">
        {doc.format === 'pdf' && <iframe title={doc.name} src={src} className="h-[64vh] w-full border-0" />}
        {(doc.format === 'jpg' || doc.format === 'png') && <img src={src} alt={doc.name} className="max-h-[64vh] max-w-full object-contain" />}
        {!canPreview(doc.format) && (
          <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-slate-600">
            <FormatIcon format={doc.format} size="h-14 w-14" />
            <p className="mt-1 font-bold text-[#0b1f3a]">Word files can't be shown in the browser</p>
            <p>Download it to open in Word, Google Docs or WPS Office.</p>
            <a className={`${BTN_PRIMARY} mt-2`} href={fileUrl(doc._id, true)}><Download size={15} /> Download {FORMAT[doc.format]?.label}</a>
          </div>
        )}
      </div>
    </DocShell>
  );
}

/* ---------- WhatsApp ---------- */

// Indian 10-digit numbers get 91 in front; anything else is used as typed (digits only)
const waNumber = (value) => {
  const digits = String(value || '').replace(/\D/g, '').replace(/^0+/, '');
  return digits.length === 10 ? `91${digits}` : digits;
};

function ShareModal({ doc, onClose, onChanged }) {
  const [file, setFile] = useState(null);
  const [canShareFile, setCanShareFile] = useState(false);
  const [phone, setPhone] = useState('');
  const [days, setDays] = useState(7);
  const [link, setLink] = useState(doc.shareExpiresAt ? { expiresAt: doc.shareExpiresAt } : null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(`Hello, sharing "${doc.name}" with you.`);
  // Saved parties with a mobile number, to pick the contact from
  const parties = useApi('/parties');
  const contacts = (parties.data || []).filter((p) => p.mobile).sort((a, b) => a.name.localeCompare(b.name));
  const pickedParty = contacts.find((p) => waNumber(p.mobile) === waNumber(phone));

  // Fetch the file now, so "Share file" can hand it to the phone's share sheet straight away on tap
  useEffect(() => {
    let live = true;
    api.get(`/documents/${doc._id}/file`, { responseType: 'blob' }).then((blob) => {
      if (!live) return;
      const base = doc.name.replace(/[\\/:*?"<>|]+/g, '_');
      const f = new File([blob], base.toLowerCase().endsWith(`.${doc.format}`) ? base : `${base}.${doc.format}`, { type: doc.mimeType });
      setFile(f);
      setCanShareFile(Boolean(navigator.canShare && navigator.canShare({ files: [f] })));
    }).catch(() => {});
    return () => { live = false; };
  }, [doc]);

  const shareFile = async () => {
    try {
      await navigator.share({ files: [file], title: doc.name, text: message });
    } catch (e) {
      if (e.name !== 'AbortError') toast.error('Could not open the share menu. Send a link instead.');
    }
  };

  const makeLink = async () => {
    const res = await api.post(`/documents/${doc._id}/share`, { days });
    const out = { url: shareUrl(res.token), expiresAt: res.expiresAt };
    setLink(out);
    onChanged();
    return out;
  };

  // Opens WhatsApp (app on phones, WhatsApp Web on computers) with the message and the link
  const sendLink = async () => {
    // Open the tab now, while the tap still counts, so the browser doesn't block it
    const tab = window.open('', '_blank');
    setBusy('send');
    try {
      const l = link?.url ? link : await makeLink();
      const text = `${message}\n\n${doc.name} (${FORMAT[doc.format]?.label}, ${fmtSize(doc.size)}):\n${l.url}\n\nLink valid until ${fmtDate(l.expiresAt)}.`;
      const url = `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      toast.error(e.message);
    } finally {
      setBusy('');
    }
  };

  const copyLink = async () => {
    setBusy('copy');
    try {
      const l = link?.url ? link : await makeLink();
      await navigator.clipboard.writeText(l.url);
      toast.success('Link copied');
    } catch (e) {
      toast.error(e.message || 'Could not copy the link');
    } finally {
      setBusy('');
    }
  };

  const stopSharing = async () => {
    setBusy('stop');
    try {
      await api.delete(`/documents/${doc._id}/share`);
      setLink(null);
      onChanged();
      toast.success('The link no longer works');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy('');
    }
  };

  const phoneDigits = waNumber(phone);
  return (
    <DocShell icon={MessageCircle} title="Share on WhatsApp" subtitle={`${doc.name} · ${FORMAT[doc.format]?.label} · ${fmtSize(doc.size)}`} onClose={onClose} maxWidth="max-w-xl">
      <DSection number={1} icon={Share2} title="Send the file itself"
        hint={canShareFile ? "Opens your phone's share menu with the file attached. Choose WhatsApp, then the contact." : file ? 'This browser can’t attach files to WhatsApp directly (phones usually can). Download the file and attach it in WhatsApp, or send a secure link below.' : 'Preparing the file…'}>
        <div className="flex flex-col gap-2 sm:flex-row">
          {canShareFile && <button type="button" className={`${BTN_WHATSAPP} flex-1`} onClick={shareFile}><MessageCircle size={16} /> Share file to WhatsApp</button>}
          <a className={`${BTN_SOFT} flex-1`} href={fileUrl(doc._id, true)}><Download size={15} /> Download file</a>
        </div>
      </DSection>

      <DSection number={2} icon={Link2} title="Send a secure link" hint="WhatsApp opens with a message and a private link to this document. The link stops working when it expires or when you stop sharing.">
        {contacts.length > 0 && (
          <Field label="Choose a saved party">
            <select className="input" value={pickedParty?._id || ''} onChange={(e) => setPhone(contacts.find((p) => p._id === e.target.value)?.mobile || '')} aria-label="Choose a saved party">
              <option value="">Type a number below, or pick a party</option>
              {contacts.map((p) => <option key={p._id} value={p._id}>{p.name} · {p.mobile}</option>)}
            </select>
          </Field>
        )}
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Field label="WhatsApp number" hint={phone ? (phoneDigits.length >= 10 ? `Opens chat with +${phoneDigits}` : 'Enter the full number') : 'Leave blank to pick the contact in WhatsApp'}>
            <input className="input" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="e.g. 98765 43210" />
          </Field>
          <Field label="Link valid for">
            <select className="input" value={days} onChange={(e) => setDays(Number(e.target.value))} disabled={Boolean(link?.url)}>
              <option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option>
            </select>
          </Field>
        </div>
        <Field label="Message"><textarea className="input min-h-[60px]" rows={2} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" className={`${BTN_WHATSAPP} flex-1`} onClick={sendLink} disabled={busy === 'send' || (phone && phoneDigits.length < 10)}>
            <MessageCircle size={16} /> {busy === 'send' ? 'Opening…' : 'Open WhatsApp'}
          </button>
          <button type="button" className={BTN_SOFT} onClick={copyLink} disabled={busy === 'copy'}><Copy size={15} /> Copy link</button>
        </div>
        {link && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-xs shadow-sm ring-1 ring-inset ring-blue-100">
            <span className="text-slate-600"><span className="badge-green mr-1.5">Shared</span>Link works until <b className="text-[#0b1f3a]">{fmtDate(link.expiresAt)}</b></span>
            <button type="button" className="rounded-lg px-2 py-1 font-semibold text-rose-600 transition hover:bg-rose-50" onClick={stopSharing} disabled={busy === 'stop'}>Stop sharing</button>
          </div>
        )}
      </DSection>
    </DocShell>
  );
}

/* ---------- Types ---------- */

function TypesModal({ types, reloadTypes, onClose }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await api.post('/documents/types', { name });
      await reloadTypes();
      setName('');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (t) => {
    try {
      await api.delete(`/documents/types/${t._id}`);
      await reloadTypes();
      toast.success(`Type "${t.name}" deleted`);
    } catch (err) {
      toast.error(err.message);
    }
  };
  const count = (n) => types?.counts?.[n] || 0;
  const row = (name, extra) => (
    <div key={name} className="flex items-center gap-3 rounded-xl bg-white px-2.5 py-2 ring-1 ring-inset ring-blue-100 transition hover:ring-blue-200">
      <TypeIcon name={name} />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#0b1f3a]">{name}</span>
      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">{count(name)} doc{count(name) === 1 ? '' : 's'}</span>
      {extra}
    </div>
  );
  return (
    <DocShell icon={Tags} title="Document Types" subtitle="Standard types plus your own" onClose={onClose} maxWidth="max-w-md">
      <DSection icon={Plus} title="Add a type">
        <form onSubmit={add} className="flex gap-2">
          <input className="input min-h-[2.75rem]" value={name} onChange={(e) => setName(e.target.value)} placeholder="New type, e.g. Bank Documents" maxLength={60} aria-label="New type name" />
          <button type="submit" className={`${BTN_PRIMARY} shrink-0`} disabled={busy}><Plus size={16} /> Add</button>
        </form>
      </DSection>
      {(types?.custom || []).length > 0 && (
        <div className="space-y-1.5">
          <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Your types</p>
          {types.custom.map((t) => row(t.name, (
            <button type="button" className={`${ACTION_BTN} hover:bg-rose-50! hover:text-rose-600!`} onClick={() => remove(t)} aria-label={`Delete type ${t.name}`} title={count(t.name) ? 'Move its documents to another type first' : 'Delete type'}><Trash2 size={14} /></button>
          )))}
        </div>
      )}
      <div className="space-y-1.5">
        <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Standard types</p>
        {(types?.standard || []).map((t) => row(t))}
      </div>
    </DocShell>
  );
}

/* ---------- Page ---------- */

export default function Documents() {
  const [range, setRange] = useState({ from: '', to: '', preset: 'all' });
  const { data, loading, error, reload } = useApi('/documents', { from: range.from, to: range.to });
  const types = useApi('/documents/types');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [formatFilter, setFormatFilter] = useState('');
  const [uploading, setUploading] = useState(false);
  const [managingTypes, setManagingTypes] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null);
  const [sharing, setSharing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const all = data || [];
  const term = search.trim().toLowerCase();
  const rows = all.filter((d) => (!typeFilter || d.type === typeFilter)
    && (!formatFilter || (formatFilter === 'image' ? ['jpg', 'png'].includes(d.format) : formatFilter === 'word' ? ['doc', 'docx'].includes(d.format) : d.format === formatFilter))
    && (!term || `${d.name} ${d.type} ${d.description} ${d.originalName}`.toLowerCase().includes(term)));
  const typeNames = [...(types.data?.standard || []), ...(types.data?.custom || []).map((t) => t.name)];
  const reloadAll = () => Promise.all([reload(), types.reload()]);

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/documents/${deleting._id}`);
      toast.success('Document deleted');
      setDeleting(null);
      reloadAll();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Document Management" subtitle="GST papers, agreements, customer and vehicle documents in one safe place">
        <button type="button" className={BTN_SOFT} onClick={() => setManagingTypes(true)}><Tags size={16} /> Types</button>
        <button type="button" className={BTN_PRIMARY} onClick={() => setUploading(true)}><CloudUpload size={16} /> Upload Document</button>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard icon={FolderOpen} label="Documents" value={String(all.length)} hint={`${new Set(all.map((d) => d.type)).size} types used`} tone="blue" />
        <StatCard icon={HardDrive} label="Storage used" value={fmtSize(all.reduce((n, d) => n + d.size, 0))} hint={`Max ${MAX_MB} MB per file`} tone="slate" />
        <StatCard icon={Link2} label="Shared links active" value={String(all.filter((d) => d.shareExpiresAt).length)} hint="Links that still open" tone={all.some((d) => d.shareExpiresAt) ? 'green' : 'slate'} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search name, type, description" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input w-auto min-h-0 py-2 text-sm" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by type">
          <option value="">All types</option>
          {typeNames.map((t) => <option key={t} value={t}>{t}{types.data?.counts?.[t] ? ` (${types.data.counts[t]})` : ''}</option>)}
        </select>
        <select className="input w-auto min-h-0 py-2 text-sm" value={formatFilter} onChange={(e) => setFormatFilter(e.target.value)} aria-label="Filter by format">
          <option value="">All formats</option><option value="pdf">PDF</option><option value="image">Images (JPG, PNG)</option><option value="word">Word (DOC, DOCX)</option>
        </select>
        <DateFilter value={range} onChange={setRange} />
      </div>

      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Document Name</th><th>Document Type</th><th>Upload Date</th><th>File Format</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d._id}>
                <td className="max-w-[320px]">
                  <button type="button" className="flex w-full min-w-0 items-center gap-3 text-left" onClick={() => setViewing(d)}>
                    <FormatIcon format={d.format} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-slate-900 hover:text-primary-700">{d.name}</span>
                      <span className="block truncate text-xs text-slate-500">{d.description || d.originalName}</span>
                    </span>
                  </button>
                </td>
                <td>
                  <span className="inline-flex max-w-[220px] items-center gap-2 rounded-full bg-blue-50 py-0.5 pl-0.5 pr-2.5 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-100">
                    <TypeIcon name={d.type} size="h-5 w-5 rounded-full!" icon={11} /><span className="truncate">{d.type}</span>
                  </span>
                </td>
                <td className="whitespace-nowrap">{fmtDate(d.createdAt)}</td>
                <td className="whitespace-nowrap">
                  <span className={FORMAT[d.format]?.badge}>{FORMAT[d.format]?.label}</span> <span className="text-xs text-slate-500">{fmtSize(d.size)}</span>
                  {d.shareExpiresAt && <div className="mt-0.5 text-[11px] font-medium text-emerald-700">Shared till {fmtDate(d.shareExpiresAt)}</div>}
                </td>
                <td>
                  <div className="flex justify-end gap-1.5">
                    <button type="button" className={ACTION_BTN} onClick={() => setViewing(d)} title={canPreview(d.format) ? 'View' : 'Details'} aria-label="View"><Eye size={15} /></button>
                    <a href={fileUrl(d._id, true)} className={ACTION_BTN} title="Download" aria-label="Download"><Download size={15} /></a>
                    <button type="button" className={`${ACTION_BTN} text-[#17a84f] hover:bg-emerald-50! hover:text-[#128a41]!`} onClick={() => setSharing(d)} title="Share on WhatsApp" aria-label="Share on WhatsApp"><MessageCircle size={15} /></button>
                    <button type="button" className={ACTION_BTN} onClick={() => setEditing(d)} title="Edit details" aria-label="Edit"><Pencil size={15} /></button>
                    <button type="button" className={`${ACTION_BTN} hover:bg-rose-50! hover:text-rose-600!`} onClick={() => setDeleting(d)} title="Delete" aria-label="Delete"><Trash2 size={15} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !rows.length && (
          <Empty text={all.length ? 'No documents match these filters' : 'No documents yet'}>
            {!all.length && <button type="button" className={BTN_PRIMARY} onClick={() => setUploading(true)}><CloudUpload size={16} /> Upload Document</button>}
          </Empty>
        )}
      </div>

      {/* Always here, so opening a popup doesn't make the browser work out the style of every table cell again */}
      <div className="contents">
        {uploading && <UploadModal types={types.data} reloadTypes={types.reload} onClose={() => setUploading(false)} onSaved={() => { setUploading(false); reloadAll(); }} />}
        {editing && <EditModal doc={editing} types={types.data} reloadTypes={types.reload} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reloadAll(); }} />}
        {viewing && <PreviewModal doc={viewing} onClose={() => setViewing(null)} onShare={() => { setSharing(viewing); setViewing(null); }} />}
        {sharing && <ShareModal doc={sharing} onClose={() => setSharing(null)} onChanged={reload} />}
        {managingTypes && <TypesModal types={types.data} reloadTypes={types.reload} onClose={() => setManagingTypes(false)} />}
        {deleting && (
          <ConfirmModal
            title={`Delete "${deleting.name}"?`}
            message={`The file (${FORMAT[deleting.format]?.label}, ${fmtSize(deleting.size)}) will be removed for good${deleting.shareExpiresAt ? ', and its shared link will stop working' : ''}.`}
            onCancel={() => setDeleting(null)}
            onConfirm={remove}
            busy={busy}
          />
        )}
      </div>
    </>
  );
}
