import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, Wallet, Landmark, Smartphone, ArrowLeftRight, ArrowDown, BookOpenText } from 'lucide-react';
import api from '../utils/api';
import { money, toInputDate } from '../utils/format';
import { useApi, PageHeader, FormModal, ConfirmModal, Field, StatCard } from '../components/ui';

const ICONS = { cash: Wallet, bank: Landmark, upi: Smartphone };
const blank = { name: '', type: 'bank', openingBalance: '', notes: '', isDefault: false };

// defaultType: start a new account as this type (e.g. 'bank' when added from the money form)
export function AccountForm({ initial, defaultType, onClose, onSaved }) {
  const [form, setForm] = useState(initial ? { ...blank, ...initial } : { ...blank, type: defaultType || blank.type });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }));

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const saved = initial?._id ? await api.put(`/accounts/${initial._id}`, form) : await api.post('/accounts', form);
      toast.success('Account saved');
      onSaved(saved);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal title={initial?._id ? 'Edit Account' : 'New Account'} subtitle="Cash, bank or UPI account money moves through" onClose={onClose} onSubmit={save} saving={saving} error={error} maxWidth="max-w-md">
      <Field label="Account name" required><input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus required placeholder="e.g. HDFC Current A/c" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type">
          <select className="input" value={form.type} onChange={(e) => set('type', e.target.value)}>
            <option value="cash">Cash</option><option value="bank">Bank</option><option value="upi">UPI / Wallet</option>
          </select>
        </Field>
        <Field label="Opening balance"><input className="input" type="number" step="any" value={form.openingBalance} onChange={(e) => set('openingBalance', e.target.value)} placeholder="0" /></Field>
      </div>
      <Field label="Notes"><input className="input" value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary-600" checked={form.isDefault} onChange={(e) => set('isDefault', e.target.checked)} /> Use this account by default</label>
    </FormModal>
  );
}

// Move money between two of your own accounts, e.g. cash deposited in the bank.
// `accounts` are rows from GET /accounts (with balance).
export function TransferForm({ accounts, defaultFromId, onClose, onSaved }) {
  const firstFrom = defaultFromId || accounts[0]?._id || '';
  const [form, setForm] = useState({
    fromAccount: firstFrom,
    toAccount: accounts.find((a) => a._id !== firstFrom)?._id || '',
    amount: '',
    date: toInputDate(),
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }));
  const balanceOf = (id) => accounts.find((a) => a._id === id)?.balance;

  const save = async () => {
    if (form.fromAccount === form.toAccount) return setError('Choose two different accounts');
    setSaving(true);
    setError('');
    try {
      await api.post('/accounts/transfers', form);
      toast.success('Transfer saved');
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const accountField = (label, name) => (
    <Field label={label} required hint={form[name] ? `Balance: ${money(balanceOf(form[name]))}` : ''}>
      <select className="input" value={form[name]} onChange={(e) => set(name, e.target.value)} required>
        {accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
      </select>
    </Field>
  );

  return (
    <FormModal title="Transfer Money" subtitle="Move money between your own accounts" onClose={onClose} onSubmit={save} saving={saving} error={error} submitLabel="Transfer" maxWidth="max-w-md">
      {accounts.length < 2 ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-slate-700">Add one more account first. A transfer needs two accounts.</p>
      ) : (
        <>
          {accountField('From', 'fromAccount')}
          <div className="flex justify-center text-slate-400"><ArrowDown size={18} /></div>
          {accountField('To', 'toAccount')}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount" required><input className="input" type="number" min="0.01" step="any" value={form.amount} onChange={(e) => set('amount', e.target.value)} autoFocus required placeholder="0" /></Field>
            <Field label="Date"><input className="input" type="date" value={form.date} onChange={(e) => set('date', e.target.value)} /></Field>
          </div>
          <Field label="Notes"><input className="input" value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="e.g. Cash deposited in bank" /></Field>
        </>
      )}
    </FormModal>
  );
}

export default function Accounts() {
  const navigate = useNavigate();
  const { data, error, reload } = useApi('/accounts');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [transferring, setTransferring] = useState(false);
  const [busy, setBusy] = useState(false);
  const accounts = data || [];
  const sum = (rows) => rows.reduce((s, a) => s + a.balance, 0);
  const total = sum(accounts);
  const cash = sum(accounts.filter((a) => a.type === 'cash'));
  const bank = total - cash;

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/accounts/${deleting._id}`);
      toast.success('Account deleted');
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
      <PageHeader title="Cash & Bank" subtitle="Your cash and bank accounts, and how much is in each one">
        <button type="button" className="btn-secondary" onClick={() => setTransferring(true)}><ArrowLeftRight size={16} /> Transfer</button>
        <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={16} /> New Account</button>
      </PageHeader>
      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard icon={Wallet} label="Total balance" value={money(total)} hint={`Across ${accounts.length} account${accounts.length === 1 ? '' : 's'}`} tone="blue" />
        <StatCard icon={Wallet} label="Cash in hand" value={money(cash)} hint="All cash accounts" tone="green" />
        <StatCard icon={Landmark} label="In bank / UPI" value={money(bank)} hint="All bank and UPI accounts" tone="violet" />
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Account</th><th className="num">Opening</th><th className="num">Money in</th><th className="num">Money out</th><th className="num">Balance</th><th className="num">Actions</th></tr></thead>
          <tbody>
            {accounts.map((a) => {
              const Icon = ICONS[a.type] || Landmark;
              return (
                <tr key={a._id} className="cursor-pointer" onClick={() => navigate(`/accounts/${a._id}`)}>
                  <td>
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-600"><Icon size={18} /></span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-slate-900">{a.name}</span>
                        <span className="text-[11px] uppercase tracking-wide text-slate-500">{a.type}{a.isDefault ? ' · default' : ''}{a.notes ? ` · ${a.notes}` : ''}</span>
                      </span>
                    </div>
                  </td>
                  <td className="num">{money(a.openingBalance)}</td>
                  <td className="num text-emerald-700">{money(a.moneyIn)}</td>
                  <td className="num text-rose-600">{money(a.moneyOut)}</td>
                  <td className={`num text-base font-bold ${a.balance < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{money(a.balance)}</td>
                  <td className="num" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      <Link to={`/accounts/${a._id}`} className="btn-secondary px-2.5 py-1 text-xs"><BookOpenText size={14} /> Ledger</Link>
                      <button type="button" className="icon-btn" onClick={() => setEditing(a)} aria-label="Edit"><Pencil size={15} /></button>
                      <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(a)} aria-label="Delete"><Trash2 size={15} /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {accounts.length > 0 && (
            <tfoot>
              <tr className="bg-slate-50 font-bold">
                <td colSpan={4}>Total</td>
                <td className="num text-base">{money(total)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {editing && <AccountForm initial={editing._id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {transferring && <TransferForm accounts={accounts} onClose={() => setTransferring(false)} onSaved={() => { setTransferring(false); reload(); }} />}
      {deleting && <ConfirmModal title="Delete account?" message={`"${deleting.name}" will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}
