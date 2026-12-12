import { useState } from 'react';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, Search, Boxes, Repeat, Sparkles, Handshake } from 'lucide-react';
import api from '../utils/api';
import { money, qty } from '../utils/format';
import { useApi, PageHeader, FormModal, ConfirmModal, Empty, Field } from '../components/ui';
import { UnitForm } from './Units';

const blank = { name: '', type: 'service', unit: 'API call', source: null, purchaseRate: '', saleRate: '', taxRate: '0', hsnSac: '', trackStock: true, openingStock: '', description: '' };

// What kind of item it is:
// resale:     bought in bulk and sold in parts, with stock (API calls)
// own:        made by us, only sold (RTO Sarthi)
// commission: a customer's work passed to a supplier, we keep the difference (vehicle fitness)
const SOURCES = [
  {
    key: 'resale',
    title: 'We buy it and resell',
    text: 'Buy in bulk, sell in parts. e.g. API calls, SMS credits.',
    icon: Repeat,
  },
  {
    key: 'own',
    title: 'Our own product / service',
    text: 'Made by us, we only sell it. e.g. RTO Sarthi, development.',
    icon: Sparkles,
  },
  {
    key: 'commission',
    title: 'Commission / broker work',
    text: 'A supplier does the work for our customer; we keep the difference. e.g. vehicle fitness.',
    icon: Handshake,
  },
];

export const itemSource = (item) => (item.isCommission ? 'commission' : item.isPurchased === false ? 'own' : 'resale');

// purchaseOnly: opened from a purchase, so it's something bought and resold
export function ItemForm({ initial, onClose, onSaved, purchaseOnly = false }) {
  const [form, setForm] = useState(() => {
    if (initial) return { ...blank, ...initial, source: itemSource(initial) };
    return purchaseOnly ? { ...blank, source: 'resale' } : blank;
  });
  const fixedSource = purchaseOnly;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }));
  const margin = Number(form.saleRate || 0) - Number(form.purchaseRate || 0);
  const units = useApi('/units');
  const [addingUnit, setAddingUnit] = useState(false);
  const unitNames = (units.data || []).map((u) => u.name);
  const commission = form.source === 'commission';
  const bought = form.source === 'resale' || commission;
  const own = form.source === 'own';

  // A new item starts on the unit that usually fits its kind
  const START_UNIT = { resale: 'API call', own: 'Licence', commission: 'Job' };
  const pickSource = (source) => setForm((f) => ({
    ...f,
    source,
    trackStock: source === 'resale',
    unit: !initial && Object.values(START_UNIT).includes(f.unit) ? START_UNIT[source] : f.unit,
  }));

  const save = async () => {
    if (!form.source) {
      setError('Choose what kind of item this is');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const body = { ...form, isPurchased: form.source !== 'own', isCommission: commission };
      const saved = initial?._id ? await api.put(`/items/${initial._id}`, body) : await api.post('/items', body);
      toast.success(initial?._id ? 'Item updated' : 'Item added');
      onSaved(saved);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const unitLabel = form.unit || 'unit';

  return (
    <>
    <FormModal title={initial?._id ? 'Edit Item' : 'New Item'} subtitle="Something you sell, or buy and resell" onClose={onClose} onSubmit={save} saving={saving} error={error}>
      <Field label="Item name" required>
        <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus required placeholder={commission ? 'e.g. Vehicle Fitness' : own ? 'e.g. RTO Sarthi' : 'e.g. WhatsApp API call'} />
      </Field>

      {!fixedSource && (
        <Field label="What kind of item is this?" required>
          <div className="grid gap-2 sm:grid-cols-3">
            {SOURCES.map(({ key, title, text, icon: Icon }) => {
              const active = form.source === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => pickSource(key)}
                  className={`flex items-start gap-3 rounded-xl border-2 p-3 text-left transition ${active ? 'border-primary-600 bg-primary-50' : 'border-slate-200 hover:border-slate-300'}`}
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${active ? 'bg-primary-600 text-white' : 'bg-slate-100 text-slate-500'}`}><Icon size={16} /></span>
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">{title}</span>
                    <span className="block text-[11px] leading-snug text-slate-500">{text}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Field>
      )}

      {form.source && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <div className="flex rounded-lg bg-slate-100 p-0.5">
                {[['service', 'Service'], ['goods', 'Goods']].map(([key, label]) => (
                  <button key={key} type="button" onClick={() => set('type', key)} className={`flex-1 rounded-md py-1.5 text-xs font-semibold ${form.type === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{label}</button>
                ))}
              </div>
            </Field>
            <Field label="Unit" hint="What one quantity means">
              <select className="input" value={form.unit} onChange={(e) => (e.target.value === '__new' ? setAddingUnit(true) : set('unit', e.target.value))}>
                {!unitNames.includes(form.unit) && form.unit && <option value={form.unit}>{form.unit}</option>}
                {unitNames.map((u) => <option key={u} value={u}>{u}</option>)}
                <option value="__new">+ Add new unit…</option>
              </select>
            </Field>
          </div>

          {bought ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label={commission ? "Usual supplier's rate" : `Purchase rate (per ${unitLabel})`} hint={commission ? 'What the supplier charges you. Can change on each sale' : 'What you pay for one'}>
                  <input className="input" type="number" step="any" min="0" value={form.purchaseRate} onChange={(e) => set('purchaseRate', e.target.value)} placeholder="2" />
                </Field>
                <Field label={commission ? 'Usual rate to customer' : `Sale rate (per ${unitLabel})`} hint={commission ? 'What you charge the customer. Can change on each sale' : 'What you charge for one'}>
                  <input className="input" type="number" step="any" min="0" value={form.saleRate} onChange={(e) => set('saleRate', e.target.value)} placeholder="3" />
                </Field>
              </div>
              {(form.purchaseRate !== '' || form.saleRate !== '') && (
                <p className={`rounded-lg px-3 py-2 text-xs font-medium ${margin >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                  {commission ? 'Your commission' : 'Margin'} {money(margin)} per {unitLabel}
                  {Number(form.purchaseRate) > 0 && ` (${Math.round((margin / Number(form.purchaseRate)) * 100)}%)`}
                  {!commission && <> · e.g. 1000 {form.unit || 'units'} earn {money(margin * 1000)}</>}
                </p>
              )}
              {commission && (
                <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">
                  On a sale of this item you also pick the supplier and their rate. The supplier's bill is made automatically, so no separate purchase is needed.
                </p>
              )}
            </>
          ) : (
            <>
              <Field label={`Sale price (per ${unitLabel})`} hint="Your usual price. You can change it on each sale.">
                <input className="input" type="number" step="any" min="0" value={form.saleRate} onChange={(e) => set('saleRate', e.target.value)} placeholder="15000" />
              </Field>
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                Your own product: sell as many as you like. No purchase needed, nothing runs out, and the full sale is your earning.
              </p>
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="GST %">
              <select className="input" value={form.taxRate} onChange={(e) => set('taxRate', e.target.value)}>
                {[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}
              </select>
            </Field>
            <Field label="HSN / SAC code">
              <input className="input tabular-nums" value={form.hsnSac} onChange={(e) => set('hsnSac', e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" placeholder="e.g. 998314" />
            </Field>
          </div>
          <p className="-mt-1 text-[11px] text-slate-500">
            Printed on GST invoices. Services use a SAC code (starts with 99, e.g. 998314 IT services, 998315 hosting); goods use an HSN code. 4, 6 or 8 digits. Confirm the right code with your CA.
          </p>

          {form.source === 'resale' && (
            <>
              <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary-600" checked={form.trackStock} onChange={(e) => set('trackStock', e.target.checked)} />
                <span className="text-sm">
                  <span className="font-semibold text-slate-800">Keep a balance of how many are left</span>
                  <span className="block text-xs text-slate-500">e.g. 1000 API calls bought, 600 sold → 400 left. Turn off if your provider bills you after use, with no prepaid limit.</span>
                </span>
              </label>
              {form.trackStock && (
                <Field label="Opening quantity" hint="Already in hand before you started using this app">
                  <input className="input" type="number" step="any" min="0" value={form.openingStock} onChange={(e) => set('openingStock', e.target.value)} placeholder="0" />
                </Field>
              )}
            </>
          )}

          <Field label="Description">
            <textarea className="input" rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} />
          </Field>
        </>
      )}
    </FormModal>
    {addingUnit && (
      <UnitForm
        onClose={() => setAddingUnit(false)}
        onSaved={async (unit) => { await units.reload(); setAddingUnit(false); set('unit', unit.name); }}
      />
    )}
    </>
  );
}

export default function Items() {
  const { data, loading, error, reload } = useApi('/items');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const rows = (data || []).filter((i) => i.name.toLowerCase().includes(search.toLowerCase()));

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/items/${deleting._id}`);
      toast.success('Item deleted');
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
      <PageHeader title="Items & Services" subtitle="What you buy and sell, with rates, stock left and profit">
        <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={16} /> New Item</button>
      </PageHeader>

      <div className="relative mb-3 max-w-xs">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" placeholder="Search items" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">Buy rate</th>
              <th className="num">Sell rate</th>
              <th className="num">Bought</th>
              <th className="num">Sold</th>
              <th className="num">Left</th>
              <th className="num">Profit</th>
              <th className="w-20" />
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item._id}>
                <td>
                  <div className="font-semibold text-slate-900">{item.name}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                    {item.isCommission
                      ? <span className="badge-blue">Commission work</span>
                      : item.isPurchased === false
                        ? <span className="badge-green">Own product</span>
                        : <span className="badge-orange">Bought &amp; resold</span>}
                    <span className={item.type === 'service' ? 'badge-violet' : 'badge-gray'}>{item.type === 'service' ? 'Service' : 'Goods'}</span>
                    per {item.unit}{item.taxRate ? ` · GST ${item.taxRate}%` : ''}{item.hsnSac ? ` · HSN/SAC ${item.hsnSac}` : ''}
                  </div>
                </td>
                <td className="num">{item.isPurchased === false ? <span className="text-slate-300">—</span> : money(item.purchaseRate)}</td>
                <td className="num">{money(item.saleRate)}</td>
                <td className="num">{item.isPurchased === false ? <span className="text-slate-300">—</span> : qty(item.purchasedQty)}</td>
                <td className="num">{qty(item.soldQty)}</td>
                <td className="num">
                  {item.trackStock
                    ? <span className={`font-semibold ${item.stock < 0 ? 'text-rose-600' : item.stock === 0 ? 'text-amber-600' : 'text-slate-900'}`}>{qty(item.stock)}</span>
                    : <span className="text-xs text-slate-400">Unlimited</span>}
                </td>
                <td className={`num font-semibold ${item.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                  {money(item.netProfit)}
                  {item.expenses > 0 && <div className="text-[11px] font-normal text-slate-500">after {money(item.expenses)} expenses</div>}
                </td>
                <td>
                  <div className="flex justify-end">
                    <button type="button" className="icon-btn" onClick={() => setEditing(item)} aria-label="Edit"><Pencil size={15} /></button>
                    <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(item)} aria-label="Delete"><Trash2 size={15} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !rows.length && (
          <Empty text={search ? 'No item matches your search' : 'No items yet. Add your own software (e.g. RTO Sarthi) or something you resell (e.g. WhatsApp API call bought at ₹2, sold at ₹3).'}>
            {!search && <button type="button" className="btn-primary btn-sm" onClick={() => setEditing({})}><Boxes size={14} /> Add first item</button>}
          </Empty>
        )}
      </div>

      {editing && <ItemForm initial={editing._id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {deleting && <ConfirmModal title="Delete item?" message={`"${deleting.name}" will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}
