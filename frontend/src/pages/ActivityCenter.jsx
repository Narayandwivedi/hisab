import { useState } from 'react';
import { toast } from 'react-toastify';
import {
  Activity, ArrowDownLeft, ArrowUpRight, Eye, FileText, Lock, Pencil, RefreshCw, Search, ShoppingCart, Trash2, Wallet,
} from 'lucide-react';
import api from '../utils/api';
import { money, fmtDate, toInputDate } from '../utils/format';
import { useApi, PageHeader, Modal, StatCard, Empty, ConfirmModal } from '../components/ui';
import { VoucherForm } from './Vouchers';
import { MoneyForm } from './Money';
import { ExpenseForm } from './Expenses';

const daysAgo = (days) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
};
const formatDayKey = (key, options = { day: 'numeric', month: 'short', year: 'numeric' }) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-GB', options);
};
const formatTime = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
};

const RANGES = [
  { key: 'today', label: 'Today', get: () => [new Date(), new Date()] },
  { key: 'yesterday', label: 'Yesterday', get: () => [daysAgo(1), daysAgo(1)] },
  { key: 'last7', label: '7 Days', get: () => [daysAgo(6), new Date()] },
  { key: 'last30', label: '30 Days', get: () => [daysAgo(29), new Date()] },
  { key: 'custom', label: 'Custom' },
];

// Where each kind of entry is deleted
const DELETE_URL = { sale: '/sales', purchase: '/purchases', receipt: '/receipts', payment: '/payments', expense: '/expenses' };

// How each kind of entry is shown. sign: '+' money in, '-' money out, '' neither.
const TYPES = {
  sale: { label: 'Sale', icon: FileText, tile: 'bg-blue-50 text-blue-700 ring-blue-100', value: 'text-slate-800', sign: '' },
  purchase: { label: 'Purchase', icon: ShoppingCart, tile: 'bg-amber-50 text-amber-700 ring-amber-100', value: 'text-slate-800', sign: '' },
  receipt: { label: 'Money Received', icon: ArrowDownLeft, tile: 'bg-emerald-50 text-emerald-700 ring-emerald-100', value: 'text-emerald-700', sign: '+' },
  payment: { label: 'Money Paid', icon: ArrowUpRight, tile: 'bg-rose-50 text-rose-700 ring-rose-100', value: 'text-rose-600', sign: '-' },
  expense: { label: 'Expense', icon: Wallet, tile: 'bg-slate-100 text-slate-700 ring-slate-200', value: 'text-rose-600', sign: '-' },
};

// Names the server uses when an entry has no party: no need to repeat them in brackets
const GENERIC_TITLES = new Set(['sale', 'purchase', 'money received', 'money paid', 'expense']);
const subjectOf = (item) => {
  const title = String(item.title || '').trim();
  return !title || GENERIC_TITLES.has(title.toLowerCase()) ? '' : title;
};

const valueText = (item) => {
  const { sign } = TYPES[item.type];
  return `${sign === '+' ? '+ ' : sign === '-' ? '− ' : ''}${money(item.amount)}`;
};

const dayHeading = (key) => {
  if (key === toInputDate(new Date())) return 'Today';
  if (key === toInputDate(daysAgo(1))) return 'Yesterday';
  return formatDayKey(key, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
};

const fieldValue = (row) => {
  if (row.kind === 'money') return money(row.value);
  if (row.kind === 'date') return fmtDate(row.value);
  if (row.kind === 'datetime') return new Date(row.value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  return row.value;
};

// The details popup: every field of one entry, and Edit when it can be changed here
function EntryPopup({ item, onClose, onEdit, onDelete }) {
  const { data: entry, error, loading } = useApi(`/reports/activity/${item.type}/${item.id}`);
  const type = TYPES[item.type];
  const Icon = type.icon;
  return (
    <Modal
      title={type.label}
      subtitle={entry?.title && !GENERIC_TITLES.has(entry.title.toLowerCase()) ? entry.title : undefined}
      onClose={onClose}
      maxWidth="max-w-lg"
      footer={(
        <>
          {entry?.editable && <button type="button" className="btn-secondary mr-auto text-rose-600 hover:bg-rose-50" onClick={() => onDelete(item)}><Trash2 size={15} /> Delete</button>}
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          {entry?.editable && <button type="button" className="btn-primary" onClick={() => onEdit(entry)}><Pencil size={15} /> Edit</button>}
        </>
      )}
    >
      {loading && !entry ? (
        <div className="flex justify-center py-10"><RefreshCw size={20} className="animate-spin text-slate-400" /></div>
      ) : error ? (
        <p className="text-sm font-medium text-rose-600">{error}</p>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ring-1 ring-inset ${type.tile}`}><Icon size={20} /></span>
            <p className={`text-xl font-bold tabular-nums ${type.value}`}>{valueText(item)}</p>
          </div>
          {entry.lockedHint && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              <Lock size={14} className="mt-0.5 shrink-0" /> {entry.lockedHint}
            </p>
          )}
          <dl className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
            {entry.fields.map((row) => (
              <div key={row.label} className="flex gap-3 px-3 py-2 text-sm">
                <dt className="w-32 shrink-0 text-slate-500">{row.label}</dt>
                <dd className="min-w-0 flex-1 whitespace-pre-line break-words font-medium text-slate-800">{fieldValue(row)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Modal>
  );
}

export default function ActivityCenter() {
  const [rangeKey, setRangeKey] = useState('last7');
  const [range, setRange] = useState(() => ({ from: toInputDate(daysAgo(6)), to: toInputDate(new Date()) }));
  const [custom, setCustom] = useState(range);
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  // The entry open in the details popup, and the one open in its own edit form ({ type, record })
  const [viewItem, setViewItem] = useState(null);
  const [editing, setEditing] = useState(null);
  const [editLoading, setEditLoading] = useState('');
  const { data, error, loading, reload } = useApi('/reports/activity', range);

  const selectRange = (key) => {
    setRangeKey(key);
    const preset = RANGES.find((r) => r.key === key);
    if (preset?.get) {
      const [from, to] = preset.get();
      setRange({ from: toInputDate(from), to: toInputDate(to) });
    } else {
      setCustom(range);
    }
  };
  const customValid = custom.from && custom.to && custom.from <= custom.to;

  // Loads the entry, then opens its own edit form; a locked entry (made by a sale or purchase) opens its details instead
  const openEdit = async (item) => {
    const key = `${item.type}-${item.id}`;
    setEditLoading(key);
    try {
      const entry = await api.get(`/reports/activity/${item.type}/${item.id}`);
      if (entry.editable && entry.record) {
        setViewItem(null);
        setEditing({ type: item.type, record: entry.record });
      } else {
        setViewItem(item);
      }
    } catch (e) {
      toast.error(e.message || 'Could not open this entry');
    } finally {
      setEditLoading('');
    }
  };
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const removeEntry = async () => {
    setDeleteBusy(true);
    try {
      await api.delete(`${DELETE_URL[deleting.type]}/${deleting.id}`);
      toast.success(`${TYPES[deleting.type].label} deleted`);
      setDeleting(null);
      setViewItem(null);
      reload();
    } catch (e) {
      toast.error(e.message || 'Could not delete this entry');
    } finally {
      setDeleteBusy(false);
    }
  };
  const closeEdit = () => setEditing(null);
  const finishEdit = () => { setEditing(null); reload(); };

  const renderEditor = () => {
    if (!editing) return null;
    const { type, record } = editing;
    if (type === 'sale' || type === 'purchase') return <VoucherForm kind={type} voucherId={record._id} onClose={closeEdit} onSaved={finishEdit} />;
    if (type === 'receipt' || type === 'payment') return <MoneyForm kind={type} initial={record} onClose={closeEdit} onSaved={finishEdit} />;
    if (type === 'expense') return <ExpenseForm initial={record} onClose={closeEdit} onSaved={finishEdit} />;
    return null;
  };

  const items = data?.items || [];
  const q = search.trim().toLowerCase();
  const searched = items.filter((item) => !q || `${item.title} ${item.detail} ${TYPES[item.type]?.label}`.toLowerCase().includes(q));
  const visible = searched.filter((item) => !typeFilter || item.type === typeFilter);
  const typeCounts = searched.reduce((acc, item) => ({ ...acc, [item.type]: (acc[item.type] || 0) + 1 }), {});
  // Only the kinds that happened in this period get a filter chip (and the picked one, so it can be cleared)
  const presentTypes = Object.keys(TYPES).filter((type) => typeCounts[type] || type === typeFilter);

  // Group by calendar day, keeping the newest-first order
  const days = [];
  visible.forEach((item) => {
    const key = toInputDate(item.date);
    const last = days[days.length - 1];
    if (last?.key === key) last.items.push(item);
    else days.push({ key, items: [item] });
  });

  const totals = data?.totals || {};
  const periodText = range.from === range.to ? formatDayKey(range.from) : `${formatDayKey(range.from)} – ${formatDayKey(range.to)}`;

  return (
    <>
      <PageHeader title="Activity Center" subtitle={`Every entry saved, in one place · ${periodText}`}>
        <div className="flex rounded-lg bg-slate-100 p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => selectRange(r.key)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${rangeKey === r.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn" title="Refresh" aria-label="Refresh" onClick={reload}>
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </PageHeader>

      {rangeKey === 'custom' && (
        <div className="card mb-4 flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-500">From
            <input type="date" className="input mt-1" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
          </label>
          <label className="text-xs font-medium text-slate-500">To
            <input type="date" className="input mt-1" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          </label>
          <button type="button" className="btn-primary" disabled={!customValid} onClick={() => setRange({ ...custom })}>Apply</button>
          {!customValid && <p className="pb-2 text-xs font-medium text-rose-600">"From" date must be on or before "To" date</p>}
        </div>
      )}

      {error && <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p>}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard icon={FileText} tone="blue" label="Sales" value={money(totals.sales)} />
        <StatCard icon={ShoppingCart} tone="orange" label="Purchases" value={money(totals.purchases)} />
        <StatCard icon={ArrowDownLeft} tone="green" label="Money Received" value={money(totals.received)} />
        <StatCard icon={ArrowUpRight} tone="red" label="Money Paid" value={money(totals.paid)} />
        <StatCard icon={Wallet} tone="slate" label="Expenses" value={money(totals.expenses)} />
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-2 border-b border-slate-200 p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-2 overflow-x-auto">
            {['', ...presentTypes].map((type) => {
              const active = typeFilter === type;
              const count = type ? typeCounts[type] || 0 : searched.length;
              return (
                <button
                  key={type || 'all'}
                  type="button"
                  onClick={() => setTypeFilter(type)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition ${active ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
                >
                  {type ? TYPES[type].label : 'All'} <span className={active ? 'text-slate-300' : 'text-slate-400'}>{count}</span>
                </button>
              );
            })}
          </div>
          <div className="relative lg:w-64 lg:shrink-0">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search party, item, number…" />
          </div>
        </div>

        {loading && !data ? (
          <div className="flex justify-center py-16"><RefreshCw size={22} className="animate-spin text-slate-400" /></div>
        ) : visible.length === 0 ? (
          <Empty text={q || typeFilter ? 'No entries match. Try a different search or filter.' : 'Nothing was saved in this period.'} />
        ) : (
          <div className={`transition-opacity ${loading ? 'pointer-events-none opacity-50' : ''}`}>
            {days.map((day) => (
              <div key={day.key}>
                <p className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {dayHeading(day.key)}
                  <span className="ml-2 font-medium normal-case tracking-normal text-slate-400">{day.items.length} {day.items.length === 1 ? 'entry' : 'entries'}</span>
                </p>
                <ul className="divide-y divide-slate-100">
                  {day.items.map((item) => {
                    const type = TYPES[item.type];
                    const TypeIcon = type.icon;
                    const subject = subjectOf(item);
                    const rowKey = `${item.type}-${item.id}`;
                    const edited = item.updatedAt && new Date(item.updatedAt) - new Date(item.createdAt) > 1000;
                    return (
                      <li key={rowKey} className="flex cursor-pointer items-center gap-3 py-3 pl-4 pr-2 transition hover:bg-slate-50" onClick={() => setViewItem(item)}>
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${type.tile}`}><TypeIcon size={18} /></span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-slate-800">
                            <span className="font-semibold">{type.label}</span>
                            {subject && <span className="font-medium text-slate-500"> ({subject})</span>}
                          </p>
                          <p className="truncate text-xs text-slate-500" title={item.detail}>{item.detail || '—'}</p>
                          {edited && <p className="mt-0.5 text-[11px] text-amber-700">Edited · {formatTime(item.updatedAt)}</p>}
                        </div>
                        <div className="shrink-0 text-right">
                          <p className={`whitespace-nowrap text-sm font-bold tabular-nums ${type.value}`}>{valueText(item)}</p>
                          <p className="text-[11px] text-slate-400" title="Saved at">{formatTime(item.createdAt)}</p>
                        </div>
                        <div className="flex shrink-0 flex-col items-center gap-0.5 md:flex-row" onClick={(e) => e.stopPropagation()}>
                          <button type="button" title="View details" aria-label="View details" className="icon-btn p-1.5 text-slate-400 hover:text-emerald-600" onClick={() => setViewItem(item)}>
                            <Eye size={16} />
                          </button>
                          <button type="button" title="Edit" aria-label="Edit" disabled={editLoading === rowKey} className="icon-btn p-1.5 text-slate-400 hover:text-blue-600 disabled:opacity-50" onClick={() => openEdit(item)}>
                            {editLoading === rowKey ? <RefreshCw size={16} className="animate-spin" /> : <Pencil size={16} />}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
        {items.length > 0 && <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Showing {visible.length} of {items.length} entries</p>}
      </section>

      {viewItem && (
        <EntryPopup
          item={viewItem}
          onClose={() => setViewItem(null)}
          onEdit={(entry) => { setViewItem(null); setEditing({ type: viewItem.type, record: entry.record }); }}
          onDelete={setDeleting}
        />
      )}
      {deleting && (
        <ConfirmModal
          title={`Delete this ${TYPES[deleting.type].label.toLowerCase()}?`}
          message={`${subjectOf(deleting) ? `${subjectOf(deleting)} · ` : ''}${money(deleting.amount)} will be deleted${deleting.type === 'sale' || deleting.type === 'purchase' ? ', with the money paid with it' : ''}. Balances will be corrected.`}
          onCancel={() => setDeleting(null)}
          onConfirm={removeEntry}
          busy={deleteBusy}
        />
      )}
      {renderEditor()}
    </>
  );
}
