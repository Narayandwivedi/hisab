import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, Search, Receipt, Percent, FileMinus, Package, Wallet, Landmark, Smartphone } from 'lucide-react';
import api from '../utils/api';
import { money, fmtDate, toInputDate, round2 } from '../utils/format';
import { useApi, PageHeader, FormModal, ConfirmModal, Empty, DateFilter, Field, StatCard, FormSection } from '../components/ui';
import AccountPicker from '../components/AccountPicker';
import FileAttach, { AttachmentLink } from '../components/FileAttach';
import { ExpenseTypeForm } from './ExpenseTypes';

export function ExpenseForm({ initial, onClose, onSaved }) {
  const types = useApi('/expense-types');
  const accounts = useApi('/accounts');
  const items = useApi('/items');
  const [form, setForm] = useState(() => (initial ? {
    date: toInputDate(initial.expenseDate),
    expenseType: initial.expenseType?._id || '',
    amount: initial.amount,
    taxRate: initial.taxRate || 0,
    account: initial.account?._id || '',
    paidTo: initial.paidTo || '',
    item: initial.item?._id || '',
    reference: initial.reference || '',
    notes: initial.notes || '',
    screenshot: initial.screenshot || null,
    invoiceFile: initial.invoiceFile || null,
  } : { date: toInputDate(), expenseType: '', amount: '', taxRate: 0, account: '', paidTo: '', item: '', reference: '', notes: '', screenshot: null, invoiceFile: null }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [addingType, setAddingType] = useState(false);
  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }));

  useEffect(() => {
    // A new expense starts on Bank / UPI (the default bank account if there is one); cash only when no bank account exists
    if (!form.account && accounts.data?.length) {
      const banks = accounts.data.filter((a) => a.type !== 'cash');
      set('account', (banks.find((a) => a.isDefault) || banks[0] || accounts.data.find((a) => a.isDefault) || accounts.data[0])._id);
    }
  }, [accounts.data, form.account]);

  const tax = round2((Number(form.amount || 0) * Number(form.taxRate || 0)) / 100);
  const total = round2(Number(form.amount || 0) + tax);

  const save = async () => {
    if (!form.account) { setError('Choose the account the money was paid from'); return; }
    setSaving(true);
    setError('');
    try {
      // Files are uploaded already; send only their ids
      const body = { ...form, screenshot: form.screenshot?._id || null, invoiceFile: form.invoiceFile?._id || null };
      if (initial) await api.put(`/expenses/${initial._id}`, body);
      else await api.post('/expenses', body);
      toast.success('Expense saved');
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <FormModal title={initial ? 'Edit Expense' : 'New Expense'} subtitle="Money spent running the business, e.g. hosting or a domain for your own product" onClose={onClose} onSubmit={save} saving={saving} error={error} maxWidth="max-w-2xl" submitLabel={initial ? 'Update Expense' : 'Save Expense'}>
        <FormSection number={1} title="What was it for?" tone="blue">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Date" required><input type="date" className="input" value={form.date} onChange={(e) => set('date', e.target.value)} required /></Field>
            <Field label="Expense type" required className="sm:col-span-2">
              <div className="flex gap-2">
                <select className="input" value={form.expenseType} onChange={(e) => set('expenseType', e.target.value)} required autoFocus={!initial}>
                  <option value="">Select type</option>
                  {(types.data || []).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                </select>
                <button type="button" className="btn-secondary shrink-0 px-3" onClick={() => setAddingType(true)} title="New expense type"><Plus size={16} /></button>
              </div>
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Paid to">
              <input className="input" value={form.paidTo} onChange={(e) => set('paidTo', e.target.value)} placeholder="e.g. Hostinger, GoDaddy" />
            </Field>
            <Field label="For which product" hint="Pick one to see that product's profit after its own costs">
              <select className="input" value={form.item} onChange={(e) => set('item', e.target.value)}>
                <option value="">Whole business</option>
                {(items.data || []).map((i) => <option key={i._id} value={i._id}>{i.name}</option>)}
              </select>
            </Field>
          </div>
        </FormSection>

        <FormSection number={2} title="How much?" tone="rose">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Amount (before GST)" required>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base font-semibold text-slate-400">₹</span>
                <input className="input pl-7 text-lg font-bold tabular-nums text-rose-700" type="number" step="any" min="0" placeholder="0" value={form.amount} onChange={(e) => set('amount', e.target.value)} onFocus={(e) => e.target.select()} required />
              </div>
            </Field>
            <Field label="GST" hint="Leave 0% if the bill had no GST">
              <div className="flex flex-wrap gap-1.5">
                {[0, 5, 12, 18, 28].map((r) => (
                  <button key={r} type="button" onClick={() => set('taxRate', r)} className={`min-w-[3rem] rounded-lg px-2.5 py-2 text-sm font-semibold ring-1 ring-inset transition ${Number(form.taxRate) === r ? 'bg-rose-600 text-white ring-rose-600' : 'bg-white text-slate-700 ring-slate-300 hover:ring-rose-400'}`}>
                    {r}%
                  </button>
                ))}
              </div>
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[['Amount', Number(form.amount || 0)], [`GST ${Number(form.taxRate) || 0}%`, tax], ['Total paid', total]].map(([label, value], k) => (
              <div key={label} className={`rounded-lg px-3 py-2 ${k === 2 ? 'bg-rose-600 text-white' : 'bg-white ring-1 ring-inset ring-slate-200'}`}>
                <div className={`text-[11px] font-medium ${k === 2 ? 'text-rose-50' : 'text-slate-500'}`}>{label}</div>
                <div className="text-base font-bold tabular-nums">{money(value)}</div>
              </div>
            ))}
          </div>
        </FormSection>

        <FormSection number={3} title="Paid from" tone="indigo">
          <AccountPicker accounts={accounts} value={form.account} onChange={(id) => set('account', id)} label="Paid with" bankQuestion="Which bank account was it paid from?" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Bill / UTR / reference no."><input className="input" value={form.reference} onChange={(e) => set('reference', e.target.value)} placeholder="Optional" /></Field>
            <Field label="Notes"><input className="input" value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="e.g. rtosarthi.in renewal 1 year" /></Field>
          </div>
        </FormSection>

        <FormSection number={4} title="Attachments" tone="slate" hint="Both optional. Photos or PDF, up to 8 MB.">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FileAttach label="Screenshot" hint="e.g. payment done screenshot" value={form.screenshot} onChange={(f) => set('screenshot', f)} />
            <FileAttach label="Expense invoice" hint="The bill / invoice you got" value={form.invoiceFile} onChange={(f) => set('invoiceFile', f)} pdf />
          </div>
        </FormSection>
      </FormModal>
      {addingType && (
        <ExpenseTypeForm onClose={() => setAddingType(false)} onSaved={async (t) => { await types.reload(); setAddingType(false); set('expenseType', t._id); }} />
      )}
    </>
  );
}

const ACCOUNT_ICONS = { cash: Wallet, bank: Landmark, upi: Smartphone };

export default function Expenses() {
  const [params, setParams] = useSearchParams();
  const [range, setRange] = useState({ from: '', to: '', preset: 'all' });
  const [typeFilter, setTypeFilter] = useState('');
  // all / gst (GST % above 0) / nogst (0 or blank)
  const [gstFilter, setGstFilter] = useState('all');
  const { data, loading, error, reload } = useApi('/expenses', { from: range.from, to: range.to, expenseType: typeFilter });
  const types = useApi('/expense-types');
  const [editing, setEditing] = useState(params.get('new') ? 'new' : null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const hasGst = (r) => Number(r.taxRate) > 0 || Number(r.taxAmount) > 0;
  const gstCounts = { all: (data || []).length, gst: (data || []).filter(hasGst).length };
  gstCounts.nogst = gstCounts.all - gstCounts.gst;
  const rows = (data || []).filter((r) => (gstFilter === 'all' || (gstFilter === 'gst') === hasGst(r))).filter((r) => `EXP-${r.expenseNumber} ${r.expenseType?.name} ${r.paidTo} ${r.item?.name} ${r.notes} ${r.reference}`.toLowerCase().includes(search.toLowerCase()));
  const total = rows.reduce((s, r) => s + r.totalAmount, 0);
  const gst = rows.reduce((s, r) => s + r.taxAmount, 0);
  const forProducts = rows.filter((r) => r.item).reduce((s, r) => s + r.totalAmount, 0);
  const noGstTotal = rows.filter((r) => !hasGst(r)).reduce((s, r) => s + r.totalAmount, 0);
  // Where the money went: total per expense type, biggest first
  const byType = [...rows.reduce((map, r) => {
    const key = r.expenseType?._id || 'none';
    const cur = map.get(key) || { id: key, name: r.expenseType?.name || 'Other', total: 0, count: 0 };
    cur.total += r.totalAmount;
    cur.count += 1;
    return map.set(key, cur);
  }, new Map()).values()].sort((a, b) => b.total - a.total);
  const filtered = Boolean(search || typeFilter || gstFilter !== 'all' || range.from || range.to);
  const clearFilters = () => { setSearch(''); setTypeFilter(''); setGstFilter('all'); setRange({ from: '', to: '', preset: 'all' }); };

  const close = () => {
    setEditing(null);
    if (params.get('new')) setParams({}, { replace: true });
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/expenses/${deleting._id}`);
      toast.success('Expense deleted');
      setDeleting(null);
      reload();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Expenses" subtitle="Running costs of your business and products">
        <Link to="/expense-types" className="btn-secondary">Expense Types</Link>
        <button type="button" className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> New Expense</button>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={Receipt} label={gstFilter === 'gst' ? 'Spent (with GST)' : gstFilter === 'nogst' ? 'Spent (without GST)' : 'Total spent'} value={money(total)} hint={`${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`} tone="red" />
        <StatCard icon={Percent} label="GST paid" value={money(gst)} hint={`On ${money(total - noGstTotal)} of bills · input credit`} tone="violet" />
        <StatCard icon={FileMinus} label="Without GST" value={money(noGstTotal)} hint="Bills with 0% GST" tone="slate" />
        <StatCard icon={Package} label="Booked to products" value={money(forProducts)} hint={`${money(total - forProducts)} for the whole business`} tone="orange" />
      </div>

      {byType.length > 1 && (
        <div className="card mb-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">Where the money went</h2>
            {typeFilter && <button type="button" className="text-xs font-semibold text-primary-700 hover:underline" onClick={() => setTypeFilter('')}>Show all types</button>}
          </div>
          <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
            {byType.slice(0, 8).map((t) => {
              const pct = total > 0 ? (t.total / total) * 100 : 0;
              return (
                <button key={t.id} type="button" onClick={() => t.id !== 'none' && setTypeFilter(typeFilter === t.id ? '' : t.id)} className="group text-left" title="Show only this type">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="truncate font-medium text-slate-700 group-hover:text-primary-700">{t.name} <span className="text-xs font-normal text-slate-400">· {t.count}</span></span>
                    <span className="shrink-0 font-semibold tabular-nums text-slate-900">{money(t.total)} <span className="text-xs font-normal text-slate-400">{Math.round(pct)}%</span></span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-rose-500 transition-all group-hover:bg-rose-600" style={{ width: `${Math.max(pct, 2)}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search paid to, product, notes" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input w-auto" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">All types</option>
          {(types.data || []).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
        </select>
        <div className="inline-flex rounded-lg bg-slate-100 p-1">
          {[['all', 'All'], ['gst', 'With GST'], ['nogst', 'Without GST']].map(([key, label]) => (
            <button key={key} type="button" onClick={() => setGstFilter(key)} className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${gstFilter === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
              {label} <span className="text-slate-400">{gstCounts[key]}</span>
            </button>
          ))}
        </div>
        <DateFilter value={range} onChange={setRange} />
        {filtered && <button type="button" className="text-xs font-semibold text-slate-500 hover:text-rose-600" onClick={clearFilters}>Clear filters</button>}
      </div>

      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}

      {/* Phones: one card per expense */}
      <div className="space-y-2 md:hidden">
        {rows.map((r) => {
          const AccIcon = ACCOUNT_ICONS[r.account?.type] || Wallet;
          return (
            <div key={r._id} className="card !p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="badge-gray">{r.expenseType?.name}</span>
                    {r.item && <span className="badge-violet">{r.item.name}</span>}
                  </div>
                  <p className="mt-1 truncate text-sm font-semibold text-slate-900">{r.paidTo || 'No name'}</p>
                  <p className="text-[11px] text-slate-500">EXP-{r.expenseNumber} · {fmtDate(r.expenseDate)} · <AccIcon size={11} className="inline" /> {r.account?.name}</p>
                  {(r.notes || r.reference) && <p className="truncate text-[11px] text-slate-500">{[r.reference, r.notes].filter(Boolean).join(' · ')}</p>}
                  {(r.screenshot || r.invoiceFile) && <div className="mt-1 flex flex-wrap gap-1"><AttachmentLink file={r.screenshot} label="Screenshot" /><AttachmentLink file={r.invoiceFile} label="Invoice" /></div>}
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-bold tabular-nums text-rose-600">{money(r.totalAmount)}</p>
                  <p className="text-[11px] text-slate-500">{hasGst(r) ? `GST ${r.taxRate}% · ${money(r.taxAmount)}` : 'No GST'}</p>
                  <div className="mt-1 flex justify-end">
                    <button type="button" className="icon-btn" onClick={() => setEditing(r)} aria-label="Edit"><Pencil size={15} /></button>
                    <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(r)} aria-label="Delete"><Trash2 size={15} /></button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="table-wrap hidden md:block">
        <table className="table">
          <thead><tr><th>Expense</th><th>Type</th><th>Paid to</th><th>Product</th><th>Paid from</th><th className="num">GST</th><th className="num">Total</th><th className="w-20" /></tr></thead>
          <tbody>
            {rows.map((r) => {
              const AccIcon = ACCOUNT_ICONS[r.account?.type] || Wallet;
              return (
                <tr key={r._id} className="group">
                  <td className="whitespace-nowrap">
                    <div className="font-semibold text-slate-900">EXP-{r.expenseNumber}</div>
                    <div className="text-[11px] text-slate-500">{fmtDate(r.expenseDate)}</div>
                  </td>
                  <td><span className="badge-gray">{r.expenseType?.name}</span></td>
                  <td>
                    <div className="font-medium text-slate-800">{r.paidTo || <span className="text-slate-300">—</span>}</div>
                    {(r.notes || r.reference) && <div className="max-w-[220px] truncate text-[11px] text-slate-500">{[r.reference, r.notes].filter(Boolean).join(' · ')}</div>}
                    {(r.screenshot || r.invoiceFile) && <div className="mt-1 flex flex-wrap gap-1"><AttachmentLink file={r.screenshot} label="Screenshot" /><AttachmentLink file={r.invoiceFile} label="Invoice" /></div>}
                  </td>
                  <td>{r.item ? <span className="badge-violet">{r.item.name}</span> : <span className="text-xs text-slate-400">Business</span>}</td>
                  <td className="whitespace-nowrap text-sm"><span className="inline-flex items-center gap-1.5 text-slate-700"><AccIcon size={14} className="text-slate-400" />{r.account?.name}</span></td>
                  <td className="num whitespace-nowrap">
                    {hasGst(r) ? <><span className="badge-violet">{r.taxRate}%</span><div className="text-[11px] text-slate-500">{money(r.taxAmount)}</div></> : <span className="text-xs text-slate-400">No GST</span>}
                  </td>
                  <td className="num font-bold text-rose-600">{money(r.totalAmount)}</td>
                  <td>
                    <div className="flex justify-end opacity-60 transition group-hover:opacity-100">
                      <button type="button" className="icon-btn" onClick={() => setEditing(r)} aria-label="Edit"><Pencil size={15} /></button>
                      <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(r)} aria-label="Delete"><Trash2 size={15} /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr className="bg-slate-50 font-semibold">
                <td colSpan={5} className="text-slate-600">{rows.length} expenses</td>
                <td className="num text-slate-700">{money(gst)}</td>
                <td className="num text-rose-700">{money(total)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {!loading && !rows.length && (
        <div className="card">
          <Empty text={filtered ? 'No expenses match these filters' : 'No expenses yet'}>
            {filtered
              ? <button type="button" className="btn-secondary btn-sm" onClick={clearFilters}>Clear filters</button>
              : <button type="button" className="btn-primary btn-sm" onClick={() => setEditing('new')}><Plus size={14} /> Add your first expense</button>}
          </Empty>
        </div>
      )}

      {editing && <ExpenseForm initial={editing === 'new' ? null : editing} onClose={close} onSaved={() => { close(); reload(); }} />}
      {deleting && <ConfirmModal title={`Delete EXP-${deleting.expenseNumber}?`} message={`This expense of ${money(deleting.totalAmount)} will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}
