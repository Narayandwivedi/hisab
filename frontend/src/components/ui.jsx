/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useState } from 'react';
import { X, Inbox } from 'lucide-react';
import api from '../utils/api';
import { rangePreset } from '../utils/format';

// Loads a GET endpoint; reload() fetches it again
export function useApi(url, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(params || {});

  const reload = useCallback(() => {
    if (!url) return Promise.resolve();
    setLoading(true);
    return api.get(url, { params: JSON.parse(key) })
      .then((res) => { setData(res); setError(''); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [url, key]);

  useEffect(() => { reload(); }, [reload]);
  // An entry saved by voice changes lists, balances and totals: load again
  useEffect(() => {
    if (!url) return undefined;
    const onSaved = () => { reload(); };
    window.addEventListener('voice:saved', onSaved);
    return () => window.removeEventListener('voice:saved', onSaved);
  }, [url, reload]);
  return { data, error, loading, reload, setData };
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div>
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500 md:text-sm">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

const openModals = [];

// dark: the add / edit form look, with a dark header and a grey footer
export function Modal({ title, subtitle, onClose, children, footer, maxWidth = 'max-w-xl', dark = false }) {
  useEffect(() => {
    // Only the top-most popup closes on Esc (a "new item" popup can open over a sale)
    const token = {};
    openModals.push(token);
    const onKey = (e) => e.key === 'Escape' && openModals[openModals.length - 1] === token && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      openModals.splice(openModals.indexOf(token), 1);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`flex max-h-[95vh] w-full ${maxWidth} flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl`}>
        {dark ? (
          <div className="flex shrink-0 items-center justify-between gap-3 bg-gradient-to-r from-[#1f2a3c] via-[#27374f] to-[#314866] px-4 py-3 text-white md:px-5 md:py-4">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold md:text-xl">{title}</h2>
              {subtitle && <p className="mt-0.5 text-xs text-slate-300 md:text-sm">{subtitle}</p>}
            </div>
            <button type="button" className="rounded-lg p-1.5 text-white transition hover:bg-white/20 md:p-2" onClick={onClose} aria-label="Close"><X size={22} /></button>
          </div>
        ) : (
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">{title}</h2>
              {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
            </div>
            <button type="button" className="icon-btn -mr-2 -mt-1" onClick={onClose} aria-label="Close"><X size={18} /></button>
          </div>
        )}
        <div className={`flex-1 overflow-y-auto ${dark ? 'p-3 md:p-6' : 'px-5 py-4'}`}>{children}</div>
        {footer && (
          <div className={`flex shrink-0 justify-end gap-2 border-t border-slate-200 ${dark ? 'bg-slate-50 p-3 md:gap-3 md:p-4 [&>button]:flex-1 md:[&>button]:flex-none' : 'px-5 py-3'}`}>{footer}</div>
        )}
      </div>
    </div>
  );
}

// A form inside a modal: Save / Cancel in the footer
export function FormModal({ title, subtitle, onClose, onSubmit, saving, submitLabel = 'Save', error, children, maxWidth }) {
  const formId = `form-${title.replace(/\W+/g, '-')}`;
  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      maxWidth={maxWidth}
      dark
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className="btn-primary px-8" disabled={saving}>{saving ? 'Saving…' : submitLabel}</button>
        </>
      )}
    >
      <form id={formId} onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-3 md:space-y-4">
        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
        {children}
      </form>
    </Modal>
  );
}

const SECTION_TONES = {
  blue: { box: 'from-blue-50 to-sky-50 border-blue-200', badge: 'bg-blue-600' },
  emerald: { box: 'from-emerald-50 to-teal-50 border-emerald-200', badge: 'bg-emerald-600' },
  amber: { box: 'from-amber-50 to-orange-50 border-amber-200', badge: 'bg-amber-500' },
  indigo: { box: 'from-indigo-50 to-blue-50 border-indigo-200', badge: 'bg-indigo-600' },
  rose: { box: 'from-rose-50 to-orange-50 border-rose-200', badge: 'bg-rose-600' },
  slate: { box: 'from-slate-50 to-blue-50 border-slate-300', badge: 'bg-slate-600' },
};

// Numbered, lightly tinted block that groups related fields inside a form popup.
// hint: one short line under the title. action: something for the right of the title.
export function FormSection({ number, title, hint, tone = 'blue', action, children }) {
  const t = SECTION_TONES[tone] || SECTION_TONES.blue;
  return (
    <section className={`rounded-xl border-2 bg-gradient-to-r p-3 md:p-4 ${t.box}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-bold text-slate-800 md:text-base">
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs text-white md:h-7 md:w-7 md:text-sm ${t.badge}`}>{number}</span>
          <span className="truncate">{title}</span>
        </h3>
        {action}
      </div>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {children && <div className="mt-3 space-y-3">{children}</div>}
    </section>
  );
}

export function ConfirmModal({ title, message, onCancel, onConfirm, busy, confirmLabel = 'Delete' }) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      maxWidth="max-w-md"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn-danger" onClick={onConfirm} disabled={busy}>{busy ? 'Please wait…' : confirmLabel}</button>
        </>
      )}
    >
      <p className="text-sm text-slate-600">{message}</p>
    </Modal>
  );
}

// Tinted summary tiles, same look as Crusher Book
const TONES = {
  blue: { card: 'from-blue-50 to-sky-50 border-blue-200', icon: 'bg-blue-600', value: 'text-blue-700' },
  green: { card: 'from-emerald-50 to-teal-50 border-emerald-200', icon: 'bg-emerald-600', value: 'text-emerald-700' },
  red: { card: 'from-rose-50 to-pink-50 border-rose-200', icon: 'bg-rose-600', value: 'text-rose-700' },
  orange: { card: 'from-amber-50 to-orange-50 border-amber-200', icon: 'bg-amber-500', value: 'text-amber-700' },
  violet: { card: 'from-indigo-50 to-violet-50 border-indigo-200', icon: 'bg-indigo-600', value: 'text-indigo-700' },
  slate: { card: 'from-slate-50 to-gray-50 border-slate-200', icon: 'bg-slate-600', value: 'text-slate-800' },
};

export function StatCard({ label, value, hint, icon: Icon, tone = 'blue' }) {
  const t = TONES[tone] || TONES.blue;
  return (
    <div className={`rounded-xl border-2 bg-gradient-to-r p-3 md:px-4 md:py-4 ${t.card}`}>
      <div className="flex flex-col gap-1.5 md:flex-row md:items-center md:gap-3">
        {Icon && (
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white md:h-11 md:w-11 ${t.icon}`}>
            <Icon className="h-5 w-5" />
          </span>
        )}
        <div className="min-w-0">
          <p className={`truncate text-xl font-bold leading-tight tabular-nums md:text-2xl ${t.value}`} title={typeof value === 'string' ? value : undefined}>{value}</p>
          <p className="mt-0.5 text-xs font-semibold text-slate-700 md:text-sm">{label}</p>
          {hint && <p className="truncate text-[11px] text-slate-500 md:text-xs">{hint}</p>}
        </div>
      </div>
    </div>
  );
}

export function Empty({ text = 'Nothing here yet', children }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center text-sm text-slate-500">
      <Inbox size={28} className="text-slate-300" />
      <p>{text}</p>
      {children}
    </div>
  );
}

const PRESETS = [
  ['all', 'All'],
  ['today', 'Today'],
  ['month', 'This month'],
  ['lastMonth', 'Last month'],
  ['fy', 'This FY'],
];

// From / to date filter with quick presets
export function DateFilter({ value, onChange }) {
  const [preset, setPreset] = useState(value.preset || 'all');
  const pick = (key) => {
    setPreset(key);
    onChange({ ...rangePreset(key), preset: key });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex rounded-lg bg-slate-100 p-0.5">
        {PRESETS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => pick(key)}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${preset === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <input type="date" className="input w-auto min-h-0 py-1.5 text-xs" value={value.from} onChange={(e) => { setPreset('custom'); onChange({ ...value, from: e.target.value, preset: 'custom' }); }} aria-label="From date" />
      <span className="text-xs text-slate-400">to</span>
      <input type="date" className="input w-auto min-h-0 py-1.5 text-xs" value={value.to} onChange={(e) => { setPreset('custom'); onChange({ ...value, to: e.target.value, preset: 'custom' }); }} aria-label="To date" />
    </div>
  );
}

export function Field({ label, required, children, hint, className = '' }) {
  return (
    <div className={className}>
      <label className="label">{label}{required && <span className="text-rose-500"> *</span>}</label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}
