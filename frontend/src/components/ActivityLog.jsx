import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown, History, Lock, LogIn, LogOut, Pencil, Plus, RefreshCw, Search, ShieldAlert, Trash2, X,
} from 'lucide-react';
import api from '../utils/api';

// The hidden activity log: every add, edit and delete (with old and new values) and every sign-in.
// Nothing on screen points to it: only Ctrl + Space opens it, and it is kept in memory only,
// so Esc, Ctrl + Space again or a refresh closes it.

const IST = 'Asia/Kolkata';
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: IST });
const shiftDate = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const dayKey = (value) => new Date(value).toLocaleDateString('en-CA', { timeZone: IST });
const formatDay = (key) => {
  const today = todayIST();
  if (key === today) return 'Today';
  if (key === shiftDate(today, -1)) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
};
const formatTime = (value) => new Date(value).toLocaleTimeString('en-IN', { timeZone: IST, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });

const RANGES = [
  { key: 'today', label: 'Today', days: [0, 0] },
  { key: 'yesterday', label: 'Yesterday', days: [-1, -1] },
  { key: 'last7', label: '7 Days', days: [-6, 0] },
  { key: 'last30', label: '30 Days', days: [-29, 0] },
  { key: 'custom', label: 'Custom' },
];

const ACTIONS = {
  create: { label: 'Added', icon: Plus, tile: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  update: { label: 'Edited', icon: Pencil, tile: 'bg-blue-50 text-blue-700 ring-blue-200' },
  delete: { label: 'Deleted', icon: Trash2, tile: 'bg-rose-50 text-rose-700 ring-rose-200' },
  login: { label: 'Signed in', icon: LogIn, tile: 'bg-slate-100 text-slate-600 ring-slate-200' },
  login_failed: { label: 'Wrong password', icon: ShieldAlert, tile: 'bg-amber-50 text-amber-700 ring-amber-200' },
  logout: { label: 'Signed out', icon: LogOut, tile: 'bg-slate-100 text-slate-600 ring-slate-200' },
};
// Filter chips: sign-in rows are one group
const FILTERS = [
  { key: '', label: 'All', match: () => true },
  { key: 'create', label: 'Added', match: (a) => a === 'create' },
  { key: 'update', label: 'Edited', match: (a) => a === 'update' },
  { key: 'delete', label: 'Deleted', match: (a) => a === 'delete' },
  { key: 'auth', label: 'Sign-ins', match: (a) => a === 'login' || a === 'login_failed' || a === 'logout' },
];

const device = (ua = '') => {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [browser, os].filter(Boolean).join(' on ');
};
const show = (value) => (value === null || value === undefined || value === '' ? '—' : String(value));

function ChangesTable({ item }) {
  const { action, changes } = item;
  const single = action !== 'update';
  return (
    <div className="mt-3 overflow-x-auto rounded-xl ring-1 ring-slate-200">
      {action === 'delete' && <p className="bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">What was deleted</p>}
      {action === 'create' && <p className="bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">What was entered</p>}
      <table className="w-full text-xs">
        <thead className="bg-slate-50 text-slate-500">
          <tr>
            <th className="px-3 py-1.5 text-left font-semibold">Field</th>
            {single ? <th className="px-3 py-1.5 text-left font-semibold">Value</th> : (
              <>
                <th className="px-3 py-1.5 text-left font-semibold">Old value</th>
                <th className="px-3 py-1.5 text-left font-semibold">New value</th>
              </>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {changes.map((c, i) => (
            <tr key={`${c.field}-${i}`} className="align-top">
              <td className="whitespace-nowrap px-3 py-1.5 font-medium text-slate-700">{c.field}</td>
              {single ? (
                <td className={`break-words px-3 py-1.5 ${action === 'delete' ? 'text-rose-700' : 'text-slate-800'}`}>{show(action === 'delete' ? c.from : c.to)}</td>
              ) : (
                <>
                  <td className="break-words px-3 py-1.5 text-rose-600"><span className={c.from != null ? 'line-through decoration-rose-300' : ''}>{show(c.from)}</span></td>
                  <td className="break-words px-3 py-1.5 font-medium text-emerald-700">{show(c.to)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({ item, entities, expanded, onToggle, onHistory }) {
  const cfg = ACTIONS[item.action] || ACTIONS.update;
  const Icon = cfg.icon;
  const hasChanges = item.changes?.length > 0;
  const meta = [device(item.userAgent), item.ip].filter(Boolean).join(' · ');
  return (
    <li className="px-3 py-3 md:px-5">
      <button type="button" onClick={hasChanges ? onToggle : undefined} className={`flex w-full items-start gap-3 text-left ${hasChanges ? 'cursor-pointer' : 'cursor-default'}`}>
        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${cfg.tile}`}><Icon size={16} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{item.summary}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">{cfg.label}</span>
            {item.entity && entities[item.entity] && item.entity !== 'User' && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{entities[item.entity]}</span>}
            {item.auto && <span className="rounded-full bg-violet-50 px-2 py-0.5 font-semibold text-violet-700">Linked change</span>}
            {hasChanges && <span>{item.changes.length} field{item.changes.length === 1 ? '' : 's'}</span>}
            {meta && <span className="text-slate-400">{meta}</span>}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-slate-500">
          {formatTime(item.createdAt)}
          {hasChanges && <ChevronDown size={16} className={`transition ${expanded ? 'rotate-180' : ''}`} />}
        </span>
      </button>
      {expanded && hasChanges && (
        <div className="pl-11">
          <ChangesTable item={item} />
          {onHistory && item.entityId && ['create', 'update', 'delete'].includes(item.action) && (
            <button type="button" onClick={onHistory} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:underline">
              <History size={13} /> Full history of this record
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function Panel({ onClose }) {
  const [range, setRange] = useState('today');
  const [custom, setCustom] = useState(() => ({ from: shiftDate(todayIST(), -6), to: todayIST() }));
  const [record, setRecord] = useState(null); // { id, name }: one record's whole history
  const [filter, setFilter] = useState('');
  const [entity, setEntity] = useState('');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(() => new Set());
  const [state, setState] = useState({ loading: true, error: '', data: null });

  const params = useMemo(() => {
    if (record) return { entityId: record.id };
    if (range === 'custom') return custom;
    const preset = RANGES.find((r) => r.key === range);
    const today = todayIST();
    return { from: shiftDate(today, preset.days[0]), to: shiftDate(today, preset.days[1]) };
  }, [range, custom, record]);

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    api.get('/activity-log', { params })
      .then((data) => setState({ loading: false, error: '', data }))
      .catch((e) => setState({ loading: false, error: e.message, data: null }));
  }, [params]);
  useEffect(() => { load(); }, [load]);

  // Esc closes this (and not a popup underneath); the page behind does not scroll
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const items = useMemo(() => state.data?.items || [], [state.data]);
  const entities = state.data?.entities || {};
  const q = search.trim().toLowerCase();
  const chip = FILTERS.find((f) => f.key === filter) || FILTERS[0];
  const visible = items.filter((i) => chip.match(i.action)
    && (!entity || i.entity === entity)
    && (!q || `${i.summary} ${i.ip || ''} ${(i.changes || []).map((c) => `${c.field} ${c.from ?? ''} ${c.to ?? ''}`).join(' ')}`.toLowerCase().includes(q)));
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, items.filter((i) => f.match(i.action)).length]));
  const presentEntities = [...new Set(items.map((i) => i.entity).filter((e) => e && entities[e]))];

  const days = [];
  for (const item of visible) {
    const key = dayKey(item.createdAt);
    const last = days[days.length - 1];
    if (last?.key === key) last.items.push(item);
    else days.push({ key, items: [item] });
  }
  const toggle = (id) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const openHistory = (item) => {
    setRecord({ id: item.entityId, name: item.entityName || item.summary });
    setFilter(''); setEntity(''); setSearch('');
    setExpanded(new Set());
  };

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-slate-50" role="dialog" aria-modal="true" aria-label="Activity log">
      <header className="flex shrink-0 items-center gap-3 bg-slate-900 px-4 py-3 text-white md:px-6">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10"><Lock size={18} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold">Activity Log</h2>
          <p className="text-[11px] text-slate-400">Every add, edit, delete and sign-in · Ctrl + Space or Esc to close</p>
        </div>
        <button type="button" onClick={load} className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Reload"><RefreshCw size={18} className={state.loading ? 'animate-spin' : ''} /></button>
        <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Close"><X size={20} /></button>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl space-y-4 px-3 py-4 md:px-6 md:py-6">
          {record ? (
            <div className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200 md:p-4">
              <History size={18} className="shrink-0 text-primary-600" />
              <p className="min-w-0 flex-1 text-sm text-slate-700">History of <span className="font-semibold text-slate-900">{record.name}</span>, from the start</p>
              <button type="button" onClick={() => setRecord(null)} className="btn-secondary btn-sm">Back</button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 rounded-2xl bg-white p-3 ring-1 ring-slate-200 md:flex-row md:items-center md:p-4">
              <div className="flex gap-1.5 overflow-x-auto">
                {RANGES.map((r) => (
                  <button key={r.key} type="button" onClick={() => setRange(r.key)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${range === r.key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                    {r.label}
                  </button>
                ))}
              </div>
              {range === 'custom' && (
                <div className="flex items-center gap-2 md:ml-auto">
                  <input type="date" className="input py-1.5 text-xs" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} />
                  <span className="text-xs text-slate-400">to</span>
                  <input type="date" className="input py-1.5 text-xs" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} />
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
            {[['Total', counts[''], 'text-slate-900'], ['Added', counts.create, 'text-emerald-700'], ['Edited', counts.update, 'text-blue-700'], ['Deleted', counts.delete, 'text-rose-700']].map(([label, value, tone]) => (
              <div key={label} className="rounded-2xl bg-white p-3 ring-1 ring-slate-200 md:p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
                <p className={`mt-0.5 text-xl font-bold tabular-nums md:text-2xl ${tone}`}>{(value || 0).toLocaleString('en-IN')}</p>
              </div>
            ))}
          </div>

          <section className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
            <div className="flex flex-col gap-2 border-b border-slate-200 p-3 md:flex-row md:items-center md:px-5">
              <div className="flex gap-1.5 overflow-x-auto">
                {FILTERS.map((f) => (
                  <button key={f.key || 'all'} type="button" onClick={() => setFilter(f.key)}
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition ${filter === f.key ? 'border-primary-600 bg-primary-600 text-white' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>
                    {f.label} <span className={filter === f.key ? 'text-primary-100' : 'text-slate-400'}>{counts[f.key]}</span>
                  </button>
                ))}
              </div>
              <div className="flex gap-2 md:ml-auto">
                {presentEntities.length > 1 && (
                  <select className="input py-1.5 text-xs md:w-44" value={entity} onChange={(e) => setEntity(e.target.value)} aria-label="Record type">
                    <option value="">All records</option>
                    {presentEntities.map((e) => <option key={e} value={e}>{entities[e]}</option>)}
                  </select>
                )}
                <label className="relative block min-w-0 flex-1 md:w-56 md:flex-none">
                  <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input type="search" className="input py-1.5 pl-8 text-xs" placeholder="Search name, value, IP…" value={search} onChange={(e) => setSearch(e.target.value)} />
                </label>
              </div>
            </div>

            {state.error ? (
              <p className="px-5 py-12 text-center text-sm text-rose-600">{state.error}</p>
            ) : state.loading && !state.data ? (
              <p className="px-5 py-12 text-center text-sm text-slate-500">Loading…</p>
            ) : !visible.length ? (
              <p className="px-5 py-12 text-center text-sm text-slate-500">Nothing logged {items.length ? 'matches these filters' : record ? 'for this record' : 'in these days'}.</p>
            ) : (
              days.map((day) => (
                <div key={day.key}>
                  <p className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50/95 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 backdrop-blur md:px-5">
                    {formatDay(day.key)} <span className="font-semibold text-slate-400">· {day.items.length}</span>
                  </p>
                  <ul className="divide-y divide-slate-100">
                    {day.items.map((item) => (
                      <Row key={item._id} item={item} entities={entities} expanded={expanded.has(item._id)}
                        onToggle={() => toggle(item._id)} onHistory={record ? null : () => openHistory(item)} />
                    ))}
                  </ul>
                </div>
              ))
            )}
            {state.data?.truncated && <p className="border-t border-slate-100 px-5 py-2 text-center text-xs text-amber-700">Showing the newest {items.length} of {state.data.total}. Pick fewer days to see the rest.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}

export default function ActivityLog() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.code !== 'Space') return;
      e.preventDefault();
      setOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return open ? <Panel onClose={close} /> : null;
}
