import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, Search, User, Store, ArrowLeftRight, ScanText, Loader2, CheckCircle2, AlertTriangle, Sparkles } from 'lucide-react';
import api from '../utils/api';
import { money } from '../utils/format';
import { useApi, PageHeader, FormModal, FormSection, ConfirmModal, Empty, Field } from '../components/ui';
import StateSelect from '../components/StateSelect';
import { shrinkImage } from '../components/FileAttach';
import { PartyToOpportunity } from './Leads';
import { stateName, stateOfGstin } from '../utils/gstStates';

const blank = { name: '', type: 'customer', contactPerson: '', mobile: '', email: '', address: '', city: '', state: '', pincode: '', gstin: '', openingBalance: '', openingBalanceType: 'receivable' };
const TYPE_BADGE = { customer: ['badge-blue', 'Customer'], supplier: ['badge-orange', 'Supplier'], both: ['badge-violet', 'Both'] };

const TYPE_OPTIONS = [
  { value: 'customer', label: 'Customer', hint: 'You sell to them', Icon: User },
  { value: 'supplier', label: 'Supplier', hint: 'You buy from them', Icon: Store },
  { value: 'both', label: 'Both', hint: 'You buy and sell', Icon: ArrowLeftRight },
];

const OPENING_BALANCE_OPTIONS = [
  { value: 'receivable', label: 'Receivable · they owe us', hint: 'The party has to pay you this amount.' },
  { value: 'payable', label: 'Payable · we owe them', hint: 'You have to pay the party this amount.' },
];

const ROLE_LABEL = { certificate: 'GST certificate', seller: 'Seller on the bill', buyer: 'Buyer / Bill to' };

// Upload a GST certificate or a GST bill: the party's name, GSTIN, state and address are read from it.
// A bill has two businesses (seller and buyer), so then you pick which one is this party.
function GstDocReader({ onRead }) {
  const input = useRef(null);
  const [reading, setReading] = useState(false);
  const [choices, setChoices] = useState(null);
  const [done, setDone] = useState(null);

  const use = (b) => {
    onRead(b);
    setChoices(null);
    setDone(b);
  };

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) && file.type !== 'application/pdf') {
      toast.error('Upload a photo, screenshot (JPG / PNG) or PDF');
      return;
    }
    setReading(true);
    setChoices(null);
    setDone(null);
    try {
      const body = new FormData();
      body.append('file', file.type === 'application/pdf' ? file : await shrinkImage(file));
      const { businesses } = await api.post('/parties/read-gst', body, { headers: { 'Content-Type': 'multipart/form-data' } });
      if (businesses.length === 1) use(businesses[0]);
      else setChoices(businesses);
    } catch (err) {
      toast.error(err.message || 'Could not read that document');
    } finally {
      setReading(false);
    }
  };

  return (
    <div className="rounded-lg border border-dashed border-indigo-300 bg-white/70 p-3">
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={pick} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-800">Fill from GST certificate or bill</p>
          <p className="text-[11px] text-slate-500">Upload a photo, screenshot or PDF. Name, GST number, state and address fill in automatically.</p>
        </div>
        <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => input.current?.click()} disabled={reading}>
          {reading ? <><Loader2 size={14} className="animate-spin" /> Reading…</> : <><ScanText size={14} /> Upload GST doc</>}
        </button>
      </div>
      {choices && (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-semibold text-slate-700">This bill has {choices.length} businesses. Which one is this party?</p>
          {choices.map((b, i) => (
            <button key={i} type="button" onClick={() => use(b)} className="block w-full rounded-lg bg-white px-3 py-2 text-left ring-1 ring-inset ring-slate-200 transition hover:bg-indigo-50 hover:ring-indigo-300">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">{b.name || 'No name'}</span>
                {b.role && <span className="badge-gray">{ROLE_LABEL[b.role]}</span>}
              </span>
              <span className="block text-xs text-slate-500">{[b.gstin, b.city, stateName(b.state)].filter(Boolean).join(' · ') || 'No GSTIN'}</span>
            </button>
          ))}
        </div>
      )}
      {done && (
        <div className="mt-2 space-y-1 text-xs">
          <p className="flex items-center gap-1.5 font-medium text-emerald-700"><CheckCircle2 size={14} /> Filled from the document. Check the details before saving.</p>
          {done.legalName && <p className="text-slate-500">Legal name: <b className="text-slate-700">{done.legalName}</b> (trade name used as party name)</p>}
          {done.gstinUnclear && <p className="flex items-center gap-1.5 font-medium text-amber-700"><AlertTriangle size={14} /> The GST number could not be read clearly. Type it in.</p>}
        </div>
      )}
    </div>
  );
}

const optional = <span className="text-xs font-normal text-slate-400">(optional)</span>;

export function PartyForm({ initial, defaultType = 'customer', onClose, onSaved }) {
  const [form, setForm] = useState(initial ? { ...blank, ...initial } : { ...blank, type: defaultType, openingBalanceType: defaultType === 'supplier' ? 'payable' : 'receivable' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }));
  const hasOpening = Number(form.openingBalance || 0) > 0;
  const gstinState = stateOfGstin(form.gstin);
  // A GSTIN decides the state
  const setGstin = (value) => {
    const gstin = value.toUpperCase();
    setForm((f) => ({ ...f, gstin, state: stateOfGstin(gstin) || f.state }));
  };
  // From an uploaded GST certificate / bill: only what was found replaces what is in the form
  const fillFromDoc = (b) => setForm((f) => {
    const next = { ...f };
    for (const field of ['name', 'gstin', 'address', 'city', 'state', 'pincode']) if (b[field]) next[field] = b[field];
    return next;
  });
  const openingOption = OPENING_BALANCE_OPTIONS.find((o) => o.value === form.openingBalanceType);

  // Suppliers usually carry a payable balance, customers a receivable one
  const pickType = (type) => setForm((f) => ({
    ...f,
    type,
    openingBalanceType: hasOpening ? f.openingBalanceType : type === 'supplier' ? 'payable' : 'receivable',
  }));

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const saved = initial?._id ? await api.put(`/parties/${initial._id}`, form) : await api.post('/parties', form);
      toast.success(initial?._id ? 'Party updated' : 'Party added');
      onSaved(saved);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal
      title={initial?._id ? 'Edit Party' : 'Add Party'}
      subtitle="A customer or supplier you deal with"
      onClose={onClose}
      onSubmit={save}
      saving={saving}
      error={error}
      submitLabel={initial?._id ? 'Update Party' : 'Save Party'}
    >
      <FormSection number={1} title="Party Details" tone="blue">
        <GstDocReader onRead={fillFromDoc} />
        <div>
          <label className="label">Party type <span className="text-rose-500">*</span></label>
          <div className="grid grid-cols-3 gap-2">
            {TYPE_OPTIONS.map(({ value, label, hint, Icon }) => {
              const active = form.type === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => pickType(value)}
                  aria-pressed={active}
                  className={`rounded-lg border px-1 py-2 transition sm:px-3 sm:text-left ${active ? 'border-primary-600 bg-primary-600 text-white shadow-md shadow-primary-600/20' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}
                >
                  <span className="flex flex-col items-center gap-1 text-xs font-semibold sm:flex-row sm:gap-1.5 sm:text-sm">
                    <Icon size={16} className="shrink-0" />
                    <span>{label}</span>
                  </span>
                  <span className={`mt-0.5 hidden text-[11px] sm:block ${active ? 'text-primary-100' : 'text-slate-400'}`}>{hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
          <Field label="Party name" required className="sm:col-span-3">
            <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Sharma Traders" autoComplete="off" autoFocus required />
          </Field>
          <Field label="Mobile number" className="sm:col-span-2">
            <input className="input" type="tel" value={form.mobile} onChange={(e) => set('mobile', e.target.value.replace(/[^\d+ ]/g, ''))} inputMode="tel" maxLength={15} placeholder="10 digits" autoComplete="off" />
          </Field>
          <Field label="Contact person" className="sm:col-span-5">
            <input className="input" value={form.contactPerson || ''} onChange={(e) => set('contactPerson', e.target.value)} placeholder="Optional, e.g. the owner or manager" autoComplete="off" />
          </Field>
        </div>
      </FormSection>

      <FormSection number={2} title="GST & Address" tone="indigo" hint="State decides CGST + SGST or IGST on a GST sale. Customers with a GSTIN need the full address on GST invoices.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">GST number {optional}</label>
            <input className="input uppercase" value={form.gstin} onChange={(e) => setGstin(e.target.value)} maxLength={15} placeholder="Unregistered / leave blank" autoComplete="off" />
            {gstinState && <p className="mt-1 text-[11px] text-slate-500">GSTIN state: <b className="text-slate-700">{stateName(gstinState)}</b></p>}
          </div>
          <div>
            <label className="label">Email {optional}</label>
            <input className="input" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="name@example.com" autoComplete="off" />
          </div>
        </div>
        <div>
          <label className="label">Address line {optional}</label>
          <input className="input" value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="Building, street, area" autoComplete="off" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <div className="col-span-2">
            <label className="label">City</label>
            <input className="input" value={form.city} onChange={(e) => set('city', e.target.value)} placeholder="e.g. Pune" autoComplete="off" />
          </div>
          <div className="col-span-2 sm:col-span-2">
            <label className="label">State</label>
            <StateSelect value={form.state} onChange={(v) => set('state', v)} locked={Boolean(gstinState)} />
          </div>
          <div className="col-span-2 sm:col-span-2">
            <label className="label">PIN code</label>
            <input className="input" value={form.pincode} onChange={(e) => set('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="6 digits" autoComplete="off" />
          </div>
        </div>
      </FormSection>

      <FormSection
        number={3}
        title="Opening Balance"
        tone="emerald"
        hint={hasOpening && openingOption ? openingOption.hint : 'Old balance with this party before you started entries here. Leave blank if there is none.'}
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5 sm:gap-3">
          <div className="relative sm:col-span-2">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-slate-400">₹</span>
            <input className="input pl-7" type="number" step="any" min="0" value={form.openingBalance} onChange={(e) => set('openingBalance', e.target.value)} placeholder="0" aria-label="Opening balance" />
          </div>
          <select
            className={`input font-semibold sm:col-span-3 disabled:bg-white/60 disabled:text-slate-400 ${hasOpening ? (form.openingBalanceType === 'payable' ? 'text-rose-700' : 'text-emerald-700') : ''}`}
            value={form.openingBalanceType}
            onChange={(e) => set('openingBalanceType', e.target.value)}
            disabled={!hasOpening}
            aria-label="Opening balance type"
          >
            {OPENING_BALANCE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </FormSection>
    </FormModal>
  );
}

export const BalanceText = ({ value }) => {
  if (Math.abs(value) < 0.005) return <span className="text-slate-400">Settled</span>;
  return value > 0
    ? <span className="font-semibold text-emerald-700">{money(value)} <span className="text-[11px] font-medium">to receive</span></span>
    : <span className="font-semibold text-rose-600">{money(-value)} <span className="text-[11px] font-medium">to pay</span></span>;
};

export default function Parties() {
  const { data, loading, error, reload } = useApi('/parties');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  // A party you're not doing business with now, moved to Lead Management → Opportunities
  const [toOpportunity, setToOpportunity] = useState(null);

  const rows = (data || []).filter((p) => (type === 'all' || p.type === type || p.type === 'both') && `${p.name} ${p.mobile}`.toLowerCase().includes(search.toLowerCase()));

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/parties/${deleting._id}`);
      toast.success('Party deleted');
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
      <PageHeader title="Parties" subtitle="Customers and suppliers, with what each one owes">
        <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={16} /> New Party</button>
      </PageHeader>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search name or mobile" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input w-auto" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="all">All parties</option>
          <option value="customer">Customers</option>
          <option value="supplier">Suppliers</option>
        </select>
      </div>
      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Name</th><th>Type</th><th className="num">Sales</th><th className="num">Purchases</th><th className="num">Balance</th><th className="w-28" /></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p._id}>
                <td>
                  <Link to={`/parties/${p._id}`} className="font-semibold text-slate-900 hover:text-primary-700">{p.name}</Link>
                  {(p.mobile || p.city || p.state) && <div className="text-[11px] text-slate-500">{[p.mobile, p.city, stateName(p.state)].filter(Boolean).join(' · ')}</div>}
                </td>
                <td><span className={TYPE_BADGE[p.type][0]}>{TYPE_BADGE[p.type][1]}</span></td>
                <td className="num">{money(p.sales)}</td>
                <td className="num">{money(p.purchases)}</td>
                <td className="num"><BalanceText value={p.balance} /></td>
                <td>
                  <div className="flex justify-end">
                    {p.type !== 'supplier' && <button type="button" className="icon-btn hover:text-indigo-600" onClick={() => setToOpportunity(p)} title="Not in use now: move to Opportunities" aria-label="Move to Opportunities"><Sparkles size={15} /></button>}
                    <button type="button" className="icon-btn" onClick={() => setEditing(p)} aria-label="Edit"><Pencil size={15} /></button>
                    <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(p)} aria-label="Delete"><Trash2 size={15} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !rows.length && <Empty text="No parties found" />}
      </div>
      {editing && <PartyForm initial={editing._id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {toOpportunity && <PartyToOpportunity party={toOpportunity} onClose={() => setToOpportunity(null)} onSaved={() => setToOpportunity(null)} />}
      {deleting && <ConfirmModal title="Delete party?" message={`"${deleting.name}" will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}
