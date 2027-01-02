import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, X, Search, FileText, Receipt, CheckCircle2, Clock, Paperclip, FileCheck2 } from 'lucide-react';
import api from '../utils/api';
import { money, qty, fmtDate, toInputDate, round2 } from '../utils/format';
import FileAttach, { openAttachment } from '../components/FileAttach';
import { useApi, PageHeader, FormModal, FormSection, ConfirmModal, Empty, DateFilter, Field, StatCard } from '../components/ui';
import { ItemForm } from './Items';
import { PartyForm } from './Parties';
import { useAuth } from '../context/AuthContext';
import StateSelect from '../components/StateSelect';
import { stateName, stateLabel, stateOfGstin, FULL_ADDRESS_FROM } from '../utils/gstStates';

// The address a GST sale is billed to, from a party
const blankBilling = { address: '', city: '', state: '', pincode: '' };
const partyBilling = (party) => ({ address: party?.address || '', city: party?.city || '', state: party?.state || '', pincode: party?.pincode || '' });

// Sale and purchase share this page; KIND holds what differs
const KIND = {
  sale: {
    url: '/sales', title: 'Sales', single: 'Sale', dateField: 'saleDate',
    // Non-GST "INV-0001", GST "INV-2026-27-0001": made by the backend
    label: (v) => v.invoiceNo || `INV-${v.invoiceNumber}`,
    subtitle: 'What you sold to customers', partyLabel: 'Customer', partyType: 'customer', rateField: 'saleRate',
    nowLabel: 'Received now', nowHint: 'Money the customer paid with this sale. It stays on the sale (shown in Cash & Bank). Most customers pay upfront, so it starts at the full total.',
  },
  purchase: {
    url: '/purchases', title: 'Purchases', single: 'Purchase', dateField: 'purchaseDate',
    // No number of its own: only the supplier's bill no., when there is one
    label: (v) => (v.supplierInvoice ? `Bill ${v.supplierInvoice}` : ''),
    subtitle: 'What you bought, e.g. API credits from your provider', partyLabel: 'Supplier', partyType: 'supplier', rateField: 'purchaseRate',
    nowLabel: 'Paid now', nowHint: 'Money you paid the supplier with this purchase. It stays on the purchase (shown in Cash & Bank). Starts at the full total.',
  },
};

// "2026-27" for a YYYY-MM-DD date (financial year, April to March)
const financialYearOf = (date) => {
  const [y, m] = String(date || '').split('-').map(Number);
  if (!y || !m) return '';
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};

// The sale's invoice PDF, made by the backend (opens in a new tab; the login cookie goes with it)
const invoicePdfUrl = (saleId) => `${new URL(api.defaults.baseURL || '/api', window.location.origin).toString().replace(/\/+$/, '')}/sales/${saleId}/invoice-pdf`;

// agent / costRate / vehicleNo: only for commission work on a sale (the supplier who does it, their rate, the customer's vehicle)
// A new line starts at quantity 1
const blankLine = () => ({ item: '', quantity: 1, rate: '', taxRate: 0, agent: '', costRate: '', vehicleNo: '', billText: '' });

// GST sale of API calls: the bill shows one "Wallet Recharge" line (qty 1, the line amount) instead of the
// number of calls. The calls are still recorded on the sale for stock, reports and profit.
const isApiCallUnit = (item) => /^api\s*calls?$/i.test(String(item?.unit || '').trim());
const walletText = (item) => `Wallet Recharge : ${item.name}`;

const lineCommission = (line) => round2(Number(line.quantity || 0) * (Number(line.rate || 0) - Number(line.costRate || 0)));

const lineMath = (line) => {
  const amount = round2(Number(line.quantity || 0) * Number(line.rate || 0));
  const taxAmount = round2((amount * Number(line.taxRate || 0)) / 100);
  return { amount, taxAmount, total: round2(amount + taxAmount) };
};

// Worked out for the user, not typed
const COMPUTED_CLASS = 'input bg-slate-50 font-semibold tabular-nums';

// A number box with a ₹ in front
function MoneyInput({ value, onChange, className = '', ...rest }) {
  return (
    <div className="relative flex-1">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-slate-400">₹</span>
      <input className={`input pl-7 tabular-nums ${className}`} type="number" step="any" min="0" value={value} onChange={onChange} onFocus={(e) => e.target.select()} placeholder="0" {...rest} />
    </div>
  );
}

// "Still owes ₹X" / "Fully paid" strip at the bottom of a payment section
// How a bill was settled: fully in cash / bank, part paid, or all on credit
const PAY_STATUS = {
  paid: { label: 'Cash', badge: 'badge-green' },
  partial: { label: 'Partial', badge: 'badge-orange' },
  credit: { label: 'Credit', badge: 'badge-gray' },
};
const payStatus = (total, paid) => (paid <= 0 ? 'credit' : paid + 0.001 >= total ? 'paid' : 'partial');

function BalanceStrip({ label, total, paid, accountName }) {
  const left = round2(Math.max(0, total - paid));
  const advance = round2(Math.max(0, paid - total));
  const status = PAY_STATUS[payStatus(total, paid)];
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-white/70 px-3 py-2 text-sm text-slate-600 ring-1 ring-inset ring-slate-200">
      <span className="flex items-center gap-2 font-semibold text-slate-800">
        {total > 0 && <span className={status.badge}>{status.label}</span>}
        {total <= 0 ? '—' : advance > 0 ? 'Fully paid + advance' : left <= 0 ? 'Fully paid' : paid > 0 ? 'Part paid' : 'Not paid yet'}
        {paid > 0 && accountName && <span className="font-normal text-slate-500">· {money(paid)} via {accountName}</span>}
      </span>
      {advance > 0
        ? <span className="font-semibold">Advance (kept in party balance): <span className="text-blue-700">{money(advance)}</span></span>
        : <span className="font-semibold">{label}: <span className={left > 0 ? 'text-amber-700' : 'text-emerald-700'}>{money(left)}</span></span>}
    </div>
  );
}

const SummaryCell = ({ label, value, tone = 'text-slate-900', strong }) => (
  <div className={`rounded-lg px-3 py-2 ${strong ? 'bg-emerald-600 text-white' : 'bg-white ring-1 ring-inset ring-slate-200'}`}>
    <div className={`text-[11px] font-medium ${strong ? 'text-emerald-50' : 'text-slate-500'}`}>{label}</div>
    <div className={`text-base font-bold tabular-nums ${strong ? 'text-white' : tone}`}>{money(value)}</div>
  </div>
);

const AccountSelect = ({ accounts, value, onChange }) => (
  <select className="input" value={value} onChange={onChange}>
    {(accounts || []).map((a) => <option key={a._id} value={a._id}>{a.name} ({a.type === 'cash' ? 'Cash' : a.type === 'upi' ? 'UPI' : 'Bank'}) · {money(a.balance)}</option>)}
  </select>
);

// prefill: a new bill that starts filled in, e.g. a sale made from a quotation ({ party, notes, isGst, lines })
export function VoucherForm({ kind, voucherId, onClose, onSaved, prefill = null }) {
  const cfg = KIND[kind];
  const { user } = useAuth();
  const items = useApi('/items');
  const parties = useApi('/parties');
  const accounts = useApi('/accounts');
  // supplierPaid: commission sale only, { supplierId: { amount, account } } paid upfront to each supplier
  // isGst / partyGstin: sale only. A GST sale carries GST on its lines and prints as a tax invoice.
  const [form, setForm] = useState(() => ({
    date: toInputDate(), party: '', supplierInvoice: '', notes: '', showBankDetails: true, isGst: false, partyGstin: '', billing: blankBilling, nowAmount: '', nowAccount: '', supplierPaid: {}, attachment: null, invoiceFile: null, lines: [blankLine()],
    ...(prefill ? { ...prefill, lines: prefill.lines?.length ? prefill.lines.map((l) => ({ ...blankLine(), ...l })) : [blankLine()] } : {}),
  }));
  // Prefilled party: once parties load, bring in its GSTIN and address as picking it would
  const [prefillParty, setPrefillParty] = useState(prefill?.party || '');
  useEffect(() => {
    if (!prefillParty || !parties.data) return;
    const party = parties.data.find((p) => p._id === prefillParty);
    setForm((f) => (f.party === prefillParty ? { ...f, partyGstin: party?.gstin || '', billing: partyBilling(party) } : f));
    setPrefillParty('');
  }, [prefillParty, parties.data]);
  // What was paid to each supplier separately (Money Paid), so the form can show what is still pending
  const [supplierPaidElsewhere, setSupplierPaidElsewhere] = useState({});
  const [loaded, setLoaded] = useState(!voucherId);
  // New bill: the paid amount follows the total (most customers pay upfront) until it is typed in
  const [paidTyped, setPaidTyped] = useState(Boolean(voucherId));
  // The bill's own number when editing ({ label, serialNo, isGst, financialYear })
  const [original, setOriginal] = useState(null);
  // The number it will get: a new bill, or a sale moved to the other series (GST switched / another financial year)
  const [preview, setPreview] = useState(null);
  const saleSeries = kind === 'sale' ? `${form.isGst}|${financialYearOf(form.date)}` : '';
  useEffect(() => {
    if (voucherId && !original) return;
    if (kind !== 'sale') return;
    const [isGst, fy] = saleSeries.split('|');
    if (!fy) return;
    if (original && String(original.isGst) === isGst && original.financialYear === fy) { setPreview(null); return; }
    let live = true;
    api.get(`${cfg.url}/next-number?isGst=${isGst}&date=${form.date}`).then((r) => live && setPreview({ label: r.invoiceNo, serialNo: r.serialNo })).catch(() => {});
    return () => { live = false; };
  }, [voucherId, cfg, kind, original, saleSeries]);
  const numberLabel = preview?.label || original?.label;
  const serialNo = original?.serialNo || preview?.serialNo;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [newItemForLine, setNewItemForLine] = useState(null);
  const [newParty, setNewParty] = useState(false);
  const [newSupplierForLine, setNewSupplierForLine] = useState(null);

  useEffect(() => {
    if (!voucherId) return;
    api.get(`${cfg.url}/${voucherId}`).then((v) => {
      setOriginal({ label: cfg.label(v), serialNo: v.serialNo, isGst: Boolean(v.isGst || v.taxAmount > 0), financialYear: v.financialYear || financialYearOf(toInputDate(v[cfg.dateField])) });
      setForm({
        date: toInputDate(v[cfg.dateField]),
        party: v.party?._id || '',
        supplierInvoice: v.supplierInvoice || '',
        notes: v.notes || '',
        showBankDetails: v.showBankDetails !== false,
        // Sales saved before the GST switch: any GST on them makes them GST sales
        isGst: Boolean(v.isGst || v.taxAmount > 0),
        partyGstin: v.partyGstin || v.party?.gstin || '',
        // As billed; older sales: the party's current address
        billing: v.billingAddress?.state || v.billingAddress?.address ? { ...blankBilling, ...v.billingAddress } : partyBilling(v.party),
        nowAmount: v.nowAmount || '',
        nowAccount: v.nowAccount || '',
        // Sale: the customer's payment screenshot. Purchase: the bill / payment screenshot.
        attachment: (kind === 'sale' ? v.paymentScreenshot : v.screenshot) || null,
        // Purchase: the supplier's invoice
        invoiceFile: v.invoiceFile || null,
        supplierPaid: Object.fromEntries((v.supplierBills || []).map((b) => [String(b.party?._id || b.party), { amount: b.nowAmount || '', account: b.nowAccount || '' }])),
        lines: v.items.map((l) => ({
          item: String(l.item), quantity: l.quantity, rate: l.rate, taxRate: l.taxRate,
          agent: l.agent ? String(l.agent._id || l.agent) : '', costRate: l.costRate ?? '', vehicleNo: l.vehicleNo || '',
          billText: l.billText || '',
        })),
      });
      setSupplierPaidElsewhere(Object.fromEntries((v.supplierBills || []).map((b) => [String(b.party?._id || b.party), round2(b.settledAmount - b.nowAmount)])));
      setLoaded(true);
    }).catch((e) => setError(e.message));
  }, [voucherId, cfg]);

  // Start on the default cash / bank account
  useEffect(() => {
    if (!form.nowAccount && accounts.data?.length) setForm((f) => ({ ...f, nowAccount: (accounts.data.find((a) => a.isDefault) || accounts.data[0])._id }));
  }, [accounts.data, form.nowAccount]);

  const itemMap = useMemo(() => new Map((items.data || []).map((i) => [i._id, i])), [items.data]);
  const partyOptions = (parties.data || []).filter((p) => p.type === cfg.partyType || p.type === 'both' || p._id === form.party);
  const otherParties = (parties.data || []).filter((p) => !partyOptions.includes(p));

  const setLine = (index, patch) => setForm((f) => ({
    ...f,
    // Fields left undefined in the patch keep what the line already has
    lines: f.lines.map((l, i) => (i === index
      ? { ...l, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) }
      : l)),
  }));
  const suppliers = (parties.data || []).filter((p) => p._id !== form.party);
  const billCommission = kind === 'sale' ? form.lines.reduce((n, l) => n + (itemMap.get(l.item)?.isCommission ? lineCommission(l) : 0), 0) : 0;
  // A sale without GST has no tax on any line
  const usesGst = kind !== 'sale' || form.isGst;
  const pickItem = (index, itemId) => {
    const item = itemMap.get(itemId);
    setLine(index, {
      item: itemId,
      rate: item ? item[cfg.rateField] : '',
      taxRate: item && usesGst ? item.taxRate : 0,
      // Commission work starts with the supplier's usual rate
      costRate: item?.isCommission ? item.purchaseRate : '',
      billText: kind === 'sale' && form.isGst && isApiCallUnit(item) ? walletText(item) : '',
    });
  };

  const pickParty = (partyId) => {
    const party = (parties.data || []).find((p) => p._id === partyId);
    setForm((f) => ({ ...f, party: partyId, partyGstin: party?.gstin || '', billing: partyBilling(party) }));
  };
  // Turning GST on fills each line's GST % from its item; turning it off clears it
  const setGst = (on) => setForm((f) => ({
    ...f,
    isGst: on,
    partyGstin: on ? f.partyGstin || (parties.data || []).find((p) => p._id === f.party)?.gstin || '' : f.partyGstin,
    lines: f.lines.map((l) => {
      const item = itemMap.get(l.item);
      return { ...l, taxRate: on ? item?.taxRate || 0 : 0, billText: on && isApiCallUnit(item) ? l.billText || walletText(item) : '' };
    }),
  }));

  const totals = form.lines.reduce((t, l) => {
    const m = lineMath(l);
    return { subtotal: t.subtotal + m.amount, tax: t.tax + m.taxAmount, total: t.total + m.total };
  }, { subtotal: 0, tax: 0, total: 0 });

  // GST sale (services): place of supply = the customer's state. Same as ours: CGST + SGST, else IGST.
  const sellerStateCode = user?.state || stateOfGstin(user?.gstin);
  const gstinState = stateOfGstin(form.partyGstin);
  const placeOfSupply = gstinState || form.billing.state;
  const interState = Boolean(placeOfSupply && sellerStateCode && placeOfSupply !== sellerStateCode);
  const cgst = interState ? 0 : round2(totals.tax / 2);
  const gstSplit = interState ? [['IGST', totals.tax]] : [['CGST', cgst], ['SGST', round2(totals.tax - cgst)]];
  // Full address: customers with a GSTIN, or unregistered with a taxable value of 50,000 or more
  const needsFullAddress = Boolean(form.partyGstin) || totals.subtotal >= FULL_ADDRESS_FROM;
  const setBilling = (field, value) => setForm((f) => ({ ...f, billing: { ...f.billing, [field]: value } }));
  const setPartyGstin = (value) => {
    const gstin = value.toUpperCase();
    setForm((f) => ({ ...f, partyGstin: gstin, billing: { ...f.billing, state: stateOfGstin(gstin) || f.billing.state } }));
  };

  // Commission sale: split the form into a customer side and a supplier side
  const commissionLines = kind === 'sale' ? form.lines.map((l, index) => ({ line: l, index })).filter(({ line }) => itemMap.get(line.item)?.isCommission) : [];
  const split = commissionLines.length > 0;
  const defaultAccount = (accounts.data || []).find((a) => a.isDefault)?._id || accounts.data?.[0]?._id || '';
  // One bill per supplier: what each supplier charges us
  const supplierTotals = commissionLines.reduce((map, { line }) => {
    if (!line.agent) return map;
    map.set(line.agent, round2((map.get(line.agent) || 0) + Number(line.quantity || 0) * Number(line.costRate || 0)));
    return map;
  }, new Map());
  const supplierCharge = [...supplierTotals.values()].reduce((n, v) => n + v, 0);
  const supplierUpfront = [...supplierTotals.keys()].reduce((n, id) => n + Number(form.supplierPaid[id]?.amount || 0), 0);
  const partyName = (id) => (parties.data || []).find((p) => p._id === id)?.name || 'Supplier';
  const setSupplierPaid = (id, patch) => setForm((f) => ({
    ...f,
    supplierPaid: { ...f.supplierPaid, [id]: { amount: '', account: defaultAccount, ...f.supplierPaid[id], ...patch } },
  }));

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const body = { ...form, items: form.lines.filter((l) => l.item) };
      // The file is uploaded already; send only its id
      body[kind === 'sale' ? 'paymentScreenshot' : 'screenshot'] = form.attachment?._id || null;
      delete body.attachment;
      if (kind === 'purchase') body.invoiceFile = form.invoiceFile?._id || null;
      else delete body.invoiceFile;
      if (kind === 'sale' && !form.isGst) body.items = body.items.map((l) => ({ ...l, taxRate: 0 }));
      if (kind !== 'sale') { delete body.showBankDetails; delete body.isGst; delete body.partyGstin; }
      // Customer address for a GST sale (also saved on the party)
      if (kind === 'sale' && form.isGst) body.billingAddress = { ...form.billing, state: placeOfSupply };
      delete body.billing;
      if (kind === 'sale') {
        // Only the suppliers still on the sale
        body.supplierPaid = Object.fromEntries([...supplierTotals.keys()].map((id) => [id, { amount: Number(form.supplierPaid[id]?.amount || 0), account: form.supplierPaid[id]?.account || defaultAccount }]));
      } else delete body.supplierPaid;
      const saved = voucherId ? await api.put(`${cfg.url}/${voucherId}`, body) : await api.post(cfg.url, body);
      toast.success(`${cfg.single} saved`);
      onSaved(saved);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (paidTyped) return;
    const full = totals.total > 0 ? String(round2(totals.total)) : '';
    if (form.nowAmount !== full) setForm((f) => ({ ...f, nowAmount: full }));
  }, [paidTyped, totals.total, form.nowAmount]);
  const setPaid = (value) => { setPaidTyped(true); setForm((f) => ({ ...f, nowAmount: value })); };

  const isSale = kind === 'sale';
  const customerPaid = Number(form.nowAmount || 0);
  const sections = { details: 1, items: 2, payment: 3, supplier: 4, summary: 5 };

  return (
    <>
      <FormModal title={voucherId ? `Edit ${cfg.single}` : `New ${cfg.single}`} subtitle={split ? 'Commission work: customer side and supplier side' : cfg.subtitle} onClose={onClose} onSubmit={save} saving={saving || !loaded} error={error} maxWidth="max-w-4xl" submitLabel={voucherId ? `Update ${cfg.single}` : `Save ${cfg.single}`}>
        <FormSection number={sections.details} title={`${cfg.single} Details`} tone="blue">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Date" required className={isSale ? '' : 'col-span-2'}><input type="date" className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required /></Field>
            {isSale && <Field label={`Invoice No${serialNo ? ` · Sale #${serialNo}` : ''}`}><input className={COMPUTED_CLASS} value={numberLabel || '…'} readOnly tabIndex={-1} /></Field>}
            <Field label={cfg.partyLabel} required className="col-span-2">
              <div className="flex gap-2">
                <select className="input" value={form.party} onChange={(e) => pickParty(e.target.value)} required>
                  <option value="">Select {cfg.partyLabel.toLowerCase()}</option>
                  {partyOptions.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                  {otherParties.length > 0 && <optgroup label="Other parties">{otherParties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</optgroup>}
                </select>
                <button type="button" className="btn-secondary shrink-0 px-3" onClick={() => setNewParty(true)} title={`New ${cfg.partyLabel.toLowerCase()}`}><Plus size={16} /></button>
              </div>
            </Field>
          </div>
          {isSale && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="GST Sale">
                <label className={`input flex cursor-pointer items-center gap-2.5 ${form.isGst ? 'border-blue-300 bg-blue-50/60' : ''}`}>
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary-600" checked={form.isGst} onChange={(e) => setGst(e.target.checked)} aria-label="GST sale" />
                  <span className="min-w-0 truncate text-slate-600">{form.isGst ? 'GST added on each item, tax invoice' : 'No GST on this sale'}</span>
                </label>
              </Field>
              {/* On phones Notes goes last, so the GST details stay right under the GST tick */}
              <Field label="Notes" className="order-last sm:order-none"><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional" /></Field>
              {form.isGst && (
                <div className="space-y-3 rounded-lg bg-blue-50/60 p-3 ring-1 ring-inset ring-blue-200 sm:col-span-2">
                  {!sellerStateCode && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      Your business state is not set. Add it (or your GSTIN) in <Link to="/settings" className="font-semibold underline">Settings</Link> so the app knows when to charge CGST + SGST or IGST.
                    </p>
                  )}
                  {!form.party ? (
                    <p className="text-xs text-slate-500">Pick the customer to fill in their GSTIN and address.</p>
                  ) : (
                    <>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Customer GSTIN" hint="Leave blank if unregistered. Saved on the customer too.">
                          <input className="input uppercase" value={form.partyGstin} onChange={(e) => setPartyGstin(e.target.value)} placeholder="Unregistered / leave blank" maxLength={15} />
                        </Field>
                        <Field label="Customer state (place of supply)" required hint={gstinState ? 'Set by the GSTIN' : 'Where the customer is'}>
                          <StateSelect value={placeOfSupply} onChange={(v) => setBilling('state', v)} locked={Boolean(gstinState)} required />
                        </Field>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                        <Field label="Address line" required={needsFullAddress} className="col-span-2 sm:col-span-3">
                          <input className="input" value={form.billing.address} onChange={(e) => setBilling('address', e.target.value)} placeholder={needsFullAddress ? 'Building, street, area' : 'Optional'} required={needsFullAddress} />
                        </Field>
                        <Field label="City" required={needsFullAddress} className="sm:col-span-2">
                          <input className="input" value={form.billing.city} onChange={(e) => setBilling('city', e.target.value)} placeholder={needsFullAddress ? '' : 'Optional'} required={needsFullAddress} />
                        </Field>
                        <Field label="PIN" required={needsFullAddress}>
                          <input className="input" value={form.billing.pincode} onChange={(e) => setBilling('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="6 digits" required={needsFullAddress} />
                        </Field>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        {placeOfSupply ? (
                          <>
                            <span className={interState ? 'badge-violet' : 'badge-green'}>{interState ? 'Inter-state · IGST' : 'Same state · CGST + SGST'}</span>
                            <span>Place of supply: <b className="text-slate-800">{stateLabel(placeOfSupply)}</b>{sellerStateCode && <> · You: {stateName(sellerStateCode)}</>}</span>
                          </>
                        ) : <span className="badge-orange">Choose the customer's state</span>}
                        <span className="text-slate-400">· {needsFullAddress ? (form.partyGstin ? 'Full address needed for a GSTIN customer' : `Full address needed from ${money(FULL_ADDRESS_FROM)} taxable value`) : 'Address optional below ' + money(FULL_ADDRESS_FROM)}. Saved on the customer too.</span>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          {!isSale && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Supplier bill / order no."><input className="input" value={form.supplierInvoice} onChange={(e) => setForm({ ...form, supplierInvoice: e.target.value })} placeholder="Optional" /></Field>
              <Field label="Notes"><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional" /></Field>
            </div>
          )}
          {!isSale && (
            <FileAttach
              label="Supplier invoice"
              hint="The bill / invoice the supplier gave you (PDF or photo)"
              value={form.invoiceFile}
              onChange={(f) => setForm((prev) => ({ ...prev, invoiceFile: f }))}
              pdf
            />
          )}
        </FormSection>

        <FormSection
          number={sections.items}
          title={split ? 'Work & What We Charge' : 'Items'}
          tone="emerald"
          hint={split ? 'Customer rate: what the customer pays us per unit. The supplier and their rate go in section 4; the difference is our commission.' : undefined}
          action={<button type="button" className="text-xs font-semibold text-primary-700 hover:underline" onClick={() => setNewItemForLine(form.lines.length - 1)}>+ New item</button>}
        >
          <div className="hidden grid-cols-12 gap-2 px-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:grid">
            <span className={usesGst ? 'col-span-5' : 'col-span-7'}>Item</span><span className="col-span-2">Qty</span><span className="col-span-2">{split ? 'Customer rate' : 'Rate'}</span>{usesGst && <span className="col-span-2">GST</span>}
          </div>
          <div className="space-y-2">
            {form.lines.map((line, index) => {
              const item = itemMap.get(line.item);
              const m = lineMath(line);
              return (
                <div key={index} className="rounded-lg bg-white p-3 ring-1 ring-inset ring-slate-200">
                  <div className="grid grid-cols-12 gap-2">
                    <div className={`col-span-12 ${usesGst ? 'sm:col-span-5' : 'sm:col-span-7'}`}>
                      <select className="input" value={line.item} onChange={(e) => (e.target.value === '__new' ? setNewItemForLine(index) : pickItem(index, e.target.value))} aria-label="Item">
                        <option value="">Select item</option>
                        {(items.data || [])
                          // Own products are only sold; commission work is bought through its sale
                          .filter((i) => isSale || (i.isPurchased !== false && !i.isCommission) || i._id === line.item)
                          .map((i) => <option key={i._id} value={i._id}>{i.name}</option>)}
                        <option value="__new">+ Add new item…</option>
                      </select>
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <input className="input" type="number" step="any" min="0" placeholder="Qty" value={line.quantity} onChange={(e) => setLine(index, { quantity: e.target.value })} aria-label="Quantity" />
                    </div>
                    <div className={`${usesGst ? 'col-span-4' : 'col-span-7'} sm:col-span-2`}>
                      <MoneyInput value={line.rate} onChange={(e) => setLine(index, { rate: e.target.value })} aria-label={item?.isCommission && isSale ? 'Customer rate' : 'Rate'} placeholder={item?.isCommission && isSale ? 'Customer rate' : '0'} />
                    </div>
                    {usesGst && (
                      <div className="col-span-3 sm:col-span-2">
                        <select className="input px-2" value={line.taxRate} onChange={(e) => setLine(index, { taxRate: e.target.value })} aria-label="GST %">
                          {[...new Set([0, 5, 12, 18, 28, Number(line.taxRate) || 0])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{r}%</option>)}
                        </select>
                      </div>
                    )}
                    <div className="col-span-1 flex items-center justify-end">
                      {form.lines.length > 1 && <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, i) => i !== index) }))} aria-label="Remove line"><X size={16} /></button>}
                    </div>
                  </div>
                  {isSale && form.isGst && (line.billText || isApiCallUnit(item)) && (
                    <div className="mt-2 rounded-lg bg-indigo-50/70 p-2 ring-1 ring-inset ring-indigo-100">
                      <label className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-indigo-800">
                        <span>Shown on the GST bill as</span>
                        <span className="font-normal text-indigo-600">Qty 1 · {money(m.amount)} + GST{item?.hsnSac ? ` · HSN/SAC ${item.hsnSac}` : ''}</span>
                      </label>
                      <div className="flex gap-2">
                        <input className="input" value={line.billText} onChange={(e) => setLine(index, { billText: e.target.value })} maxLength={150} placeholder={item ? walletText(item) : 'Wallet Recharge'} aria-label="Text on the bill" />
                        {line.billText
                          ? <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => setLine(index, { billText: '' })} title="Show the item and quantity on the bill instead">Show calls</button>
                          : item && <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => setLine(index, { billText: walletText(item) })}>Wallet recharge</button>}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {line.billText
                          ? <>The bill shows this one line; {qty(Number(line.quantity || 0))} {item?.unit || 'calls'} are still recorded in the app.</>
                          : <>The bill shows {item?.name || 'the item'} × {qty(Number(line.quantity || 0))}.</>}
                      </p>
                    </div>
                  )}
                  {isSale && item?.isCommission && (
                    <div className="mt-2">
                      <Field label="Vehicle No." required hint={Number(line.quantity) > 1 ? 'More than one vehicle? Separate with commas' : undefined}>
                        <input className="input uppercase" value={line.vehicleNo} onChange={(e) => setLine(index, { vehicleNo: e.target.value.toUpperCase() })} placeholder="e.g. CG04AB1234" required />
                      </Field>
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {item ? <>per {item.unit}{isSale && usesGst && (item.hsnSac ? <> · HSN/SAC {item.hsnSac}</> : <> · <span className="font-medium text-amber-700">No HSN/SAC: add it in Items</span></>)}{item.isCommission && <> · <span className="font-medium text-amber-700">Commission work{isSale ? `: customer rate ${money(Number(line.rate || 0))} − supplier rate ${money(Number(line.costRate || 0))} = our commission ${money(Number(line.rate || 0) - Number(line.costRate || 0))} each` : ''}</span></>}{item.isPurchased === false && <> · <span className="font-medium text-emerald-700">Own product, unlimited</span></>}{/* Stock is not checked on sales for now */}{!isSale && item.trackStock && <> · {qty(item.stock)} left</>}
                        {isSale && !item.isCommission && item.avgCost > 0 && line.rate !== '' && <> · cost {money(item.avgCost)}, profit {money((Number(line.rate) - item.avgCost) * Number(line.quantity || 0))}</>}</> : 'Pick an item'}
                    </span>
                    <span className="font-semibold text-slate-800">{money(m.total)}{m.taxAmount > 0 && <span className="font-normal text-slate-500"> (incl. GST {money(m.taxAmount)})</span>}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className="btn-secondary btn-sm" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, blankLine()] }))}><Plus size={14} /> Add line</button>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
              {totals.tax > 0 && (
                <>
                  <span>Subtotal <b className="tabular-nums text-slate-800">{money(totals.subtotal)}</b></span>
                  {isSale
                    ? gstSplit.map(([label, value]) => <span key={label}>{label} <b className="tabular-nums text-slate-800">{money(value)}</b></span>)
                    : <span>GST <b className="tabular-nums text-slate-800">{money(totals.tax)}</b></span>}
                </>
              )}
              <span>{totals.tax > 0 ? 'Grand total' : 'Total'} <b className="tabular-nums text-slate-900">{money(totals.total)}</b></span>
            </div>
          </div>
        </FormSection>

        <FormSection number={sections.payment} title={isSale ? 'Customer Payment' : 'Payment'} tone="indigo" hint={cfg.nowHint}>
          <div className={`grid grid-cols-1 items-end gap-3 ${isSale ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
            <Field label={isSale ? 'Customer bill total (qty × customer rate)' : 'Bill total'}>
              <input className={COMPUTED_CLASS} value={money(totals.total)} readOnly tabIndex={-1} />
            </Field>
            <Field label={isSale ? 'Customer paid now' : 'Paid now'}>
              <MoneyInput value={form.nowAmount} onChange={(e) => setPaid(e.target.value)} className="font-semibold text-emerald-700" />
            </Field>
            {/* Which cash / bank account only matters when money moved */}
            {customerPaid > 0 && (
              <Field label={isSale ? 'Received in' : 'Paid from'} className={isSale ? 'sm:col-span-2' : ''}>
                <AccountSelect accounts={accounts.data} value={form.nowAccount} onChange={(e) => setForm({ ...form, nowAccount: e.target.value })} />
              </Field>
            )}
          </div>
          {isSale && (
            <Field label="Bank details on invoice">
              <label className={`input flex cursor-pointer items-center gap-2.5 ${form.showBankDetails ? 'border-blue-300 bg-blue-50/60' : ''}`}>
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary-600" checked={form.showBankDetails} onChange={(e) => setForm({ ...form, showBankDetails: e.target.checked })} aria-label="Show bank details on invoice" />
                <span className="min-w-0 truncate text-slate-600">{form.showBankDetails ? 'Bank details and UPI QR are shown' : 'Not shown on this invoice'}</span>
              </label>
            </Field>
          )}
          <FileAttach
            label="Payment screenshot"
            hint={isSale ? 'Screenshot of the payment the customer made (UPI, bank transfer ...)' : 'Screenshot of the payment you made (UPI, bank transfer ...)'}
            value={form.attachment}
            onChange={(f) => setForm((prev) => ({ ...prev, attachment: f }))}
          />
          <BalanceStrip label={isSale ? 'Customer still owes' : 'We still owe'} total={totals.total} paid={customerPaid} accountName={accounts.data?.find((a) => a._id === form.nowAccount)?.name} />
        </FormSection>

        {split && (
          <FormSection number={sections.supplier} title="Supplier" tone="amber" hint="Who does the work, what they charge us, and what we paid them upfront. Their purchase bill is made automatically.">
            <div className="space-y-2">
              {commissionLines.map(({ line, index }) => {
                const item = itemMap.get(line.item);
                const charge = round2(Number(line.quantity || 0) * Number(line.costRate || 0));
                return (
                  <div key={index} className="rounded-lg bg-white p-3 ring-1 ring-inset ring-amber-200">
                    <div className="mb-2 text-xs font-semibold text-amber-800">{item?.name} · {qty(Number(line.quantity || 0))} {item?.unit}</div>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <Field label="Supplier who does the work" required className="col-span-2">
                        <div className="flex gap-2">
                          <select className="input" value={line.agent} onChange={(e) => setLine(index, { agent: e.target.value })} required>
                            <option value="">Select supplier</option>
                            {suppliers.filter((p) => p.type !== 'customer' || p._id === line.agent).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                            {suppliers.some((p) => p.type === 'customer' && p._id !== line.agent) && (
                              <optgroup label="Other parties">{suppliers.filter((p) => p.type === 'customer' && p._id !== line.agent).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</optgroup>
                            )}
                          </select>
                          <button type="button" className="btn-secondary shrink-0 px-3" onClick={() => setNewSupplierForLine(index)} title="New supplier"><Plus size={16} /></button>
                        </div>
                      </Field>
                      <Field label="Supplier's rate" required>
                        <MoneyInput value={line.costRate} onChange={(e) => setLine(index, { costRate: e.target.value })} required />
                      </Field>
                      <Field label="Supplier charges us">
                        <input className={COMPUTED_CLASS} value={money(charge)} readOnly tabIndex={-1} />
                      </Field>
                    </div>
                  </div>
                );
              })}
            </div>

            {[...supplierTotals].map(([id, charge]) => {
              const paid = form.supplierPaid[id] || {};
              const elsewhere = supplierPaidElsewhere[id] || 0;
              const upfront = Number(paid.amount || 0);
              return (
                <div key={id} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field label={`Paid upfront to ${partyName(id)}`} hint={elsewhere > 0 ? `${money(elsewhere)} already paid separately in Money Paid` : 'Saved in Money Paid against their bill'} className="sm:col-span-2">
                      <div className="flex gap-2">
                        <MoneyInput value={paid.amount ?? ''} onChange={(e) => setSupplierPaid(id, { amount: e.target.value })} className="font-semibold text-rose-700" />
                        <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => setSupplierPaid(id, { amount: round2(charge - elsewhere) })}>Full</button>
                      </div>
                    </Field>
                    {upfront > 0 && (
                      <Field label="Paid from">
                        <AccountSelect accounts={accounts.data} value={paid.account || defaultAccount} onChange={(e) => setSupplierPaid(id, { account: e.target.value })} />
                      </Field>
                    )}
                  </div>
                  <BalanceStrip label={`We still owe ${partyName(id)}`} total={charge} paid={elsewhere + upfront} />
                </div>
              );
            })}
          </FormSection>
        )}

        {split && (
          <FormSection number={sections.summary} title="Summary" tone="slate">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <SummaryCell label="We charged customer" value={totals.total} />
              <SummaryCell label="Customer paid" value={customerPaid} tone="text-emerald-700" />
              <SummaryCell label="Supplier charged us" value={supplierCharge} />
              <SummaryCell label="Paid supplier upfront" value={supplierUpfront} tone="text-rose-700" />
              <SummaryCell label="Our commission" value={billCommission} strong={billCommission >= 0} tone="text-rose-600" />
            </div>
          </FormSection>
        )}
      </FormModal>

      {newItemForLine !== null && (
        <ItemForm
          purchaseOnly={kind === 'purchase'}
          onClose={() => setNewItemForLine(null)}
          onSaved={async (item) => {
            await items.reload();
            const index = newItemForLine;
            setNewItemForLine(null);
            setLine(index, { item: item._id, rate: item[cfg.rateField], taxRate: item.taxRate, costRate: item.isCommission ? item.purchaseRate : '' });
          }}
        />
      )}
      {newSupplierForLine !== null && (
        <PartyForm
          defaultType="supplier"
          onClose={() => setNewSupplierForLine(null)}
          onSaved={async (party) => {
            await parties.reload();
            const index = newSupplierForLine;
            setNewSupplierForLine(null);
            setLine(index, { agent: party._id });
          }}
        />
      )}
      {newParty && (
        <PartyForm
          defaultType={cfg.partyType}
          onClose={() => setNewParty(false)}
          onSaved={async (party) => { await parties.reload(); setNewParty(false); setForm((f) => ({ ...f, party: party._id, partyGstin: party.gstin || '', billing: partyBilling(party) })); }}
        />
      )}
    </>
  );
}

// Sales / purchases list: the first item, and "+N more" for the rest (all of them on hover)
function ItemsCell({ lines }) {
  const name = (l) => `${l.itemName}${l.vehicleNo ? ` (${l.vehicleNo})` : ''}`;
  // "1,500 qty @ ₹3.50"
  const qtyRate = (l) => `${qty(l.quantity)} qty @ ${money(l.rate)}`;
  const [first, ...rest] = lines;
  if (!first) return <span className="text-slate-300">—</span>;
  return (
    <div className="text-sm text-slate-700" title={lines.map((l) => `${name(l)}: ${qtyRate(l)}`).join('\n')}>
      <div className="truncate font-medium text-slate-800">{name(first)}</div>
      <div className="truncate text-xs text-slate-500 tabular-nums">{qtyRate(first)}</div>
      {first.agent && <div className="truncate text-[11px] text-blue-700">via {first.agent.name} · earn {money(first.amount - first.costAmount)}</div>}
      {rest.length > 0 && <div className="text-[11px] font-medium text-slate-400">+{rest.length} more item{rest.length > 1 ? 's' : ''}</div>}
    </div>
  );
}

// Sales / purchases list: one clear payment status and one short line under it
function PaymentCell({ v, word }) {
  const via = v.nowAmount > 0 && v.nowAccountName ? ` · ${v.nowAccountName}` : '';
  let badge;
  let line;
  if (v.advanceAmount > 0) {
    badge = <span className="badge-blue">Paid + advance</span>;
    line = `${money(v.advanceAmount)} advance${via}`;
  } else if (v.pendingAmount <= 0) {
    badge = <span className="badge-green">Paid</span>;
    line = v.nowAmount > 0 ? `In full${via}` : `${word[0].toUpperCase()}${word.slice(1)} later`;
  } else if (v.settledAmount > 0) {
    badge = <span className="badge-orange">{money(v.pendingAmount)} due</span>;
    line = `${money(v.settledAmount)} ${word}${via}`;
  } else {
    badge = <span className="badge-gray">Credit</span>;
    line = `${money(v.pendingAmount)} due`;
  }
  return (
    <>
      {badge}
      <div className="mt-1 text-xs text-slate-500">{line}</div>
    </>
  );
}

export default function Vouchers({ kind }) {
  const cfg = KIND[kind];
  const [params, setParams] = useSearchParams();
  const [range, setRange] = useState({ from: '', to: '', preset: 'all' });
  const { data, loading, error, reload } = useApi(cfg.url, { from: range.from, to: range.to });
  const [editing, setEditing] = useState(params.get('new') ? 'new' : null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const rows = (data || []).filter((v) => `${cfg.label(v)} ${v.serialNo ? `#${v.serialNo}` : ''} ${v.party?.name} ${v.items.map((l) => `${l.itemName} ${l.vehicleNo || ''}`).join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  const sum = (f) => rows.reduce((s, v) => s + v[f], 0);

  const close = () => {
    setEditing(null);
    if (params.get('new')) setParams({}, { replace: true });
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`${cfg.url}/${deleting._id}`);
      toast.success(`${cfg.single} deleted`);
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
      <PageHeader title={cfg.title} subtitle={cfg.subtitle}>
        <button type="button" className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> New {cfg.single}</button>
      </PageHeader>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard icon={Receipt} label={`Total ${cfg.title.toLowerCase()}`} value={money(sum('totalAmount'))} hint={`${rows.length} entries`} tone="blue" />
        <StatCard icon={CheckCircle2} label={kind === 'sale' ? 'Received' : 'Paid'} value={money(sum('settledAmount'))} tone="green" />
        <StatCard icon={Clock} label="Pending" value={money(sum('pendingAmount'))} tone={sum('pendingAmount') > 0 ? 'orange' : 'slate'} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder={kind === 'sale' ? 'Search number, party, item' : 'Search bill no., supplier, item'} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <DateFilter value={range} onChange={setRange} />
      </div>

      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="table-wrap">
        <table className="table min-w-[720px]">
          <thead>
            <tr>
              <th>Date</th>
              <th>{cfg.partyLabel}</th>
              <th>Items</th>
              <th className="num">Amount</th>
              <th>Payment</th>
              <th className="w-32" />
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => {
              const file = kind === 'sale' ? v.paymentScreenshot : v.screenshot;
              const isGstSale = kind === 'sale' && (v.isGst || v.taxAmount > 0);
              return (
                <tr key={v._id}>
                  <td className="whitespace-nowrap">
                    {/* Date first: it matters most; the number sits under it */}
                    <div className="font-semibold text-slate-900">{fmtDate(v[cfg.dateField])}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                      {cfg.label(v) && <span>{cfg.label(v)}</span>}
                      {kind === 'sale' && v.serialNo ? <span className="text-slate-400">· Sale #{v.serialNo}</span> : null}
                      {isGstSale && <span className="rounded bg-violet-50 px-1 text-[10px] font-bold text-violet-700 ring-1 ring-inset ring-violet-200">GST</span>}
                    </div>
                    {v.fromSale && <Link to="/sales" className="mt-0.5 inline-block text-[11px] font-semibold text-primary-700 hover:underline" title="Supplier bill made by a commission sale">From {v.fromSale.invoiceNo}</Link>}
                  </td>
                  <td>
                    <div className="font-medium text-slate-800">{v.party?.name}</div>
                    {v.party?.mobile && <div className="mt-0.5 text-xs text-slate-500">{v.party.mobile}</div>}
                  </td>
                  <td className="max-w-[240px]">
                    <ItemsCell lines={v.items} />
                  </td>
                  <td className="num">
                    <div className="font-semibold text-slate-900">{money(v.totalAmount)}</div>
                    {v.taxAmount > 0 && <div className="mt-0.5 text-[11px] text-slate-400">incl. GST {money(v.taxAmount)}</div>}
                  </td>
                  <td className="whitespace-nowrap">
                    <PaymentCell v={v} word={kind === 'sale' ? 'received' : 'paid'} />
                  </td>
                  <td>
                    <div className="flex items-center justify-end">
                      {v.invoiceFile?._id && <button type="button" className="icon-btn hover:text-primary-700" onClick={() => openAttachment(v.invoiceFile)} title="Open supplier invoice" aria-label="Open supplier invoice"><FileCheck2 size={15} /></button>}
                      {file?._id && <button type="button" className="icon-btn hover:text-primary-700" onClick={() => openAttachment(file)} title="Open payment screenshot" aria-label="Open payment screenshot"><Paperclip size={15} /></button>}
                      {v.fromSale ? (
                        <Link to="/sales" className="pl-1 text-xs font-semibold text-primary-700 hover:underline" title="Made by a commission sale. Edit that sale.">Edit sale</Link>
                      ) : (
                        <>
                          {kind === 'sale' && <a href={invoicePdfUrl(v._id)} target="_blank" rel="noreferrer" className="icon-btn hover:text-primary-700" title="Invoice PDF" aria-label="Invoice PDF"><FileText size={15} /></a>}
                          <button type="button" className="icon-btn" onClick={() => setEditing(v._id)} aria-label="Edit"><Pencil size={15} /></button>
                          <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(v)} aria-label="Delete"><Trash2 size={15} /></button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!loading && !rows.length && <Empty text={`No ${cfg.title.toLowerCase()} in this period`} />}
      </div>

      {editing && <VoucherForm kind={kind} voucherId={editing === 'new' ? null : editing} onClose={close} onSaved={() => { close(); reload(); }} />}
      {deleting && (
        <ConfirmModal
          title={`Delete ${kind === 'sale' ? cfg.label(deleting) : 'purchase'}?`}
          message={`This ${cfg.single.toLowerCase()} of ${money(deleting.totalAmount)} will be deleted, with the money ${kind === 'sale' ? 'received' : 'paid'} with it${deleting.items.some((l) => l.agent) ? ' and the supplier bills of its commission work' : ''}. Money entered separately against it stays, just not linked to this bill.`}
          onCancel={() => setDeleting(null)}
          onConfirm={remove}
          busy={busy}
        />
      )}
    </>
  );
}
