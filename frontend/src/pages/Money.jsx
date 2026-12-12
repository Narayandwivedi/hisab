import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, Search, Link2, Check, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import api from '../utils/api';
import { money, fmtDate, toInputDate } from '../utils/format';
import { useApi, PageHeader, FormModal, ConfirmModal, Empty, DateFilter, Field, StatCard, FormSection } from '../components/ui';
import { PartyForm } from './Parties';
import AccountPicker from '../components/AccountPicker';

// Money Received and Money Paid share this page
const KIND = {
  receipt: {
    url: '/receipts', title: 'Money Received', single: 'Money Received', prefix: 'REC', numberField: 'receiptNumber', dateField: 'receiptDate',
    subtitle: 'Money customers paid you', partyType: 'customer', billField: 'sale', billUrl: '/sales', billLabel: (b) => b.invoiceNo || `INV-${b.invoiceNumber}`,
    billFieldLabel: 'Against sale (optional)', billDateField: 'saleDate', billWord: 'sale', partyWord: 'Customer', paidVerb: 'received', fromSource: 'sale', accountLabel: 'Received in', tone: 'green',
  },
  payment: {
    url: '/payments', title: 'Money Paid', single: 'Money Paid', prefix: 'PAY', numberField: 'paymentNumber', dateField: 'paymentDate',
    subtitle: 'Money you paid suppliers', partyType: 'supplier', billField: 'purchase', billUrl: '/purchases', billLabel: (b) => `PUR-${b.purchaseNumber}`,
    billFieldLabel: 'Against purchase (optional)', billDateField: 'purchaseDate', billWord: 'purchase', partyWord: 'Supplier', paidVerb: 'paid', fromSource: 'purchase', accountLabel: 'Paid from', tone: 'red',
  },
};

export function MoneyForm({ kind, initial, onClose, onSaved }) {
  const cfg = KIND[kind];
  const parties = useApi('/parties');
  const accounts = useApi('/accounts');
  const [form, setForm] = useState(() => (initial ? {
    date: toInputDate(initial[cfg.dateField]),
    party: initial.party?._id || '',
    amount: initial.amount,
    account: initial.account?._id || '',
    bill: initial[cfg.billField]?._id || '',
    reference: initial.reference || '',
    notes: initial.notes || '',
  } : { date: toInputDate(), party: '', amount: '', account: '', bill: '', reference: '', notes: '' }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [newParty, setNewParty] = useState(false);
  const bills = useApi(form.party ? cfg.billUrl : null, { party: form.party });
  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }));

  useEffect(() => {
    if (!form.account && accounts.data?.length) set('account', (accounts.data.find((a) => a.isDefault) || accounts.data[0])._id);
  }, [accounts.data, form.account]);

  const party = (parties.data || []).find((p) => p._id === form.party);
  // Bills of this party still pending (and the one this entry is already against)
  const openBills = (form.party ? bills.data || [] : []).filter((b) => b.pendingAmount > 0 || b._id === form.bill);
  const partyOptions = (parties.data || []).filter((p) => p.type === cfg.partyType || p.type === 'both' || p._id === form.party);
  const otherParties = (parties.data || []).filter((p) => !partyOptions.includes(p));

  const save = async () => {
    if (!form.account) { setError(`Choose the account the money was ${cfg.paidVerb} ${kind === 'receipt' ? 'in' : 'from'}`); return; }
    setSaving(true);
    setError('');
    try {
      const body = { ...form, [cfg.billField]: form.bill || null };
      if (initial) await api.put(`${cfg.url}/${initial._id}`, body);
      else await api.post(cfg.url, body);
      toast.success(`${cfg.single} saved`);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const isReceipt = kind === 'receipt';
  const selectedBill = openBills.find((b) => b._id === form.bill);
  // What is still open after this entry: the bill's pending, or the party's balance when not against a bill
  const amount = Number(form.amount || 0);
  // When editing, the saved pending already has this entry taken off: add it back
  const ownShare = initial && (selectedBill ? initial[cfg.billField]?._id === selectedBill._id : initial.party?._id === form.party) ? Number(initial.amount || 0) : 0;
  const owedBefore = (selectedBill ? selectedBill.pendingAmount : party ? Math.abs(party.balance || 0) : 0) + ownShare;
  const pickBill = (bill) => setForm((f) => ({ ...f, bill: bill ? bill._id : '', amount: bill ? bill.pendingAmount : f.amount }));
  const balanceText = !party ? '' : party.balance > 0 ? `${money(party.balance)} to receive from them` : party.balance < 0 ? `${money(-party.balance)} to pay them` : 'Nothing pending';
  const optionClass = (on) => `flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm ring-1 ring-inset transition ${on ? 'bg-white ring-2 ring-emerald-500' : 'bg-white/70 ring-slate-200 hover:ring-emerald-300'}`;

  return (
    <>
      <FormModal title={initial ? `Edit ${cfg.single}` : `New ${cfg.single}`} subtitle={cfg.subtitle} onClose={onClose} onSubmit={save} saving={saving} error={error} maxWidth="max-w-2xl" submitLabel={initial ? 'Update' : `Save ${cfg.single}`}>
        <FormSection number={1} title={isReceipt ? 'Who paid you?' : 'Who did you pay?'} tone="blue">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Date" required><input type="date" className="input" value={form.date} onChange={(e) => set('date', e.target.value)} required /></Field>
            <Field label={cfg.partyWord} required className="sm:col-span-2">
              <div className="flex gap-2">
                <select className="input" value={form.party} onChange={(e) => setForm((f) => ({ ...f, party: e.target.value, bill: '' }))} required autoFocus={!initial}>
                  <option value="">Select {cfg.partyWord.toLowerCase()}</option>
                  {partyOptions.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                  {otherParties.length > 0 && <optgroup label="Other parties">{otherParties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</optgroup>}
                </select>
                <button type="button" className="btn-secondary shrink-0 px-3" onClick={() => setNewParty(true)} title={`New ${cfg.partyWord.toLowerCase()}`}><Plus size={16} /></button>
              </div>
            </Field>
          </div>
          {party && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-2 text-sm ring-1 ring-inset ring-slate-200">
              <span className="font-semibold text-slate-800">{party.name}{party.mobile && <span className="font-normal text-slate-500"> · {party.mobile}</span>}</span>
              <span className={`font-semibold ${party.balance > 0 ? 'text-emerald-700' : party.balance < 0 ? 'text-rose-700' : 'text-slate-500'}`}>{balanceText}</span>
            </div>
          )}
        </FormSection>

        {form.party && (
          <FormSection number={2} title={`Against which ${cfg.billWord}?`} tone="emerald" hint={openBills.length ? `Pick a ${cfg.billWord} to settle it, or leave it as a general ${cfg.paidVerb === 'received' ? 'receipt' : 'payment'}.` : `No pending ${cfg.billWord}s for this ${cfg.partyWord.toLowerCase()}.`}>
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              <button type="button" className={optionClass(!form.bill)} onClick={() => pickBill(null)}>
                <span className="font-medium text-slate-700">Not against a {cfg.billWord}</span>
                {!form.bill && <Check size={16} className="text-emerald-600" />}
              </button>
              {openBills.map((b) => {
                const on = b._id === form.bill;
                return (
                  <button key={b._id} type="button" className={optionClass(on)} onClick={() => pickBill(b)}>
                    <span className="min-w-0">
                      <span className="font-semibold text-slate-900">{cfg.billLabel(b)}</span>
                      <span className="text-xs text-slate-500"> · {fmtDate(b[cfg.billDateField])} · total {money(b.totalAmount)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="badge-orange">{money(b.pendingAmount)} pending</span>
                      {on && <Check size={16} className="text-emerald-600" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </FormSection>
        )}

        <FormSection number={form.party ? 3 : 2} title={isReceipt ? 'Amount received' : 'Amount paid'} tone="indigo">
          <div>
            <Field label="Amount" required>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base font-semibold text-slate-400">₹</span>
                  <input className={`input pl-7 text-lg font-bold tabular-nums ${isReceipt ? 'text-emerald-700' : 'text-rose-700'}`} type="number" step="any" min="0" placeholder="0" value={form.amount} onChange={(e) => set('amount', e.target.value)} onFocus={(e) => e.target.select()} required />
                </div>
                {owedBefore > 0 && <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => set('amount', owedBefore)} title="Fill the full pending amount">Full</button>}
              </div>
            </Field>
          </div>
          <AccountPicker accounts={accounts} value={form.account} onChange={(id) => set('account', id)} label={cfg.accountLabel} bankQuestion={`Which bank account was it ${cfg.paidVerb} ${isReceipt ? 'in' : 'from'}?`} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="UTR / cheque / reference no."><input className="input" value={form.reference} onChange={(e) => set('reference', e.target.value)} placeholder="Optional" /></Field>
            <Field label="Notes"><input className="input" value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Optional" /></Field>
          </div>
          {party && owedBefore > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-2 text-sm ring-1 ring-inset ring-slate-200">
              <span className="text-slate-600">{selectedBill ? `${cfg.billLabel(selectedBill)} pending` : 'Pending'} {money(owedBefore)} − this {money(amount)}</span>
              <span className={`font-semibold ${owedBefore - amount > 0.001 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {owedBefore - amount > 0.001 ? `Still pending ${money(owedBefore - amount)}` : owedBefore - amount < -0.001 ? `${money(amount - owedBefore)} extra (advance)` : 'Fully settled'}
              </span>
            </div>
          )}
        </FormSection>
      </FormModal>
      {newParty && (
        <PartyForm defaultType={cfg.partyType} onClose={() => setNewParty(false)} onSaved={async (p) => { await parties.reload(); setNewParty(false); set('party', p._id); }} />
      )}
    </>
  );
}

export default function Money({ kind }) {
  const cfg = KIND[kind];
  const [params, setParams] = useSearchParams();
  const [range, setRange] = useState({ from: '', to: '', preset: 'all' });
  const { data, loading, error, reload } = useApi(cfg.url, { from: range.from, to: range.to });
  const [editing, setEditing] = useState(params.get('new') ? 'new' : null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const rows = (data || []).filter((r) => `${cfg.prefix}-${r[cfg.numberField]} ${r.party?.name} ${r.notes} ${r.reference}`.toLowerCase().includes(search.toLowerCase()));
  const total = rows.reduce((s, r) => s + r.amount, 0);

  const close = () => {
    setEditing(null);
    if (params.get('new')) setParams({}, { replace: true });
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`${cfg.url}/${deleting._id}`);
      toast.success('Entry deleted');
      setDeleting(null);
      reload();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const fromBill = (r) => r.source !== 'manual';

  return (
    <>
      <PageHeader title={cfg.title} subtitle={cfg.subtitle}>
        <button type="button" className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> New entry</button>
      </PageHeader>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <StatCard icon={cfg.tone === 'green' ? ArrowDownLeft : ArrowUpRight} label={`Total ${cfg.title.toLowerCase()}`} value={money(total)} hint={`${rows.length} entries`} tone={cfg.tone} />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search number, party, notes" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <DateFilter value={range} onChange={setRange} />
      </div>
      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>No.</th><th>Date</th><th>Party</th><th>Account</th><th>Against</th><th>Notes</th><th className="num">Amount</th><th className="w-20" /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r._id}>
                <td className="whitespace-nowrap font-semibold text-slate-900">{cfg.prefix}-{r[cfg.numberField]}</td>
                <td className="whitespace-nowrap">{fmtDate(r[cfg.dateField])}</td>
                <td>{r.party?.name}</td>
                <td>{r.account?.name}</td>
                <td className="whitespace-nowrap text-xs">{r[cfg.billField] ? <span className="badge-gray">{cfg.billLabel(r[cfg.billField])}</span> : <span className="text-slate-400">—</span>}</td>
                <td className="max-w-[200px] truncate text-xs text-slate-500">{[r.reference, r.notes].filter(Boolean).join(' · ')}</td>
                <td className={`num font-semibold ${kind === 'receipt' ? 'text-emerald-700' : 'text-rose-600'}`}>{money(r.amount)}</td>
                <td>
                  {fromBill(r) ? (
                    <span className="flex justify-end pr-2 text-slate-400" title={`Made from the ${cfg.fromSource}. Edit that ${cfg.fromSource} to change it.`}><Link2 size={15} /></span>
                  ) : (
                    <div className="flex justify-end">
                      <button type="button" className="icon-btn" onClick={() => setEditing(r)} aria-label="Edit"><Pencil size={15} /></button>
                      <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(r)} aria-label="Delete"><Trash2 size={15} /></button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !rows.length && <Empty text="No entries in this period" />}
      </div>
      {editing && <MoneyForm kind={kind} initial={editing === 'new' ? null : editing} onClose={close} onSaved={() => { close(); reload(); }} />}
      {deleting && <ConfirmModal title={`Delete ${cfg.prefix}-${deleting[cfg.numberField]}?`} message={`This entry of ${money(deleting.amount)} from ${deleting.party?.name} will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}
