import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  Plus, Pencil, Trash2, X, Search, Eye, Printer, Download, ArrowRightLeft, FilePenLine, CheckCircle2, Clock, Send,
  ArrowDownWideNarrow, ArrowUpNarrowWide, ExternalLink, FileText, Building2, Package, Calculator, ScrollText, RotateCcw, Save, Check, ChevronDown,
} from 'lucide-react';
import api from '../utils/api';
import { money, qty, fmtDate, toInputDate, round2 } from '../utils/format';
import { useApi, PageHeader, ConfirmModal, Modal, Empty, DateFilter, Field, StatCard } from '../components/ui';
import { PartyForm } from './Parties';
import { VoucherForm } from './Vouchers';
import StateSelect from '../components/StateSelect';
import { useAuth } from '../context/AuthContext';
import { stateName, stateLabel, stateOfGstin } from '../utils/gstStates';

/* ---------- Shared bits ---------- */

const STATUS = {
  draft: { label: 'Draft', badge: 'badge-gray', text: 'text-slate-600' },
  sent: { label: 'Sent', badge: 'badge-blue', text: 'text-blue-700' },
  accepted: { label: 'Accepted', badge: 'badge-green', text: 'text-emerald-700' },
  rejected: { label: 'Rejected', badge: 'badge-red', text: 'text-rose-700' },
};
const STATUS_KEYS = Object.keys(STATUS);
const GST_RATES = [0, 5, 12, 18, 28];
const BASIC_UNITS = ['Nos', 'Months', 'Years', 'Users', 'Licence', 'Hours', 'Days'];

const apiBase = () => new URL(api.defaults.baseURL || '/api', window.location.origin).toString().replace(/\/+$/, '');
// The saved quotation's PDF, made by the backend (the login cookie goes with it)
const pdfUrl = (id, download = false) => `${apiBase()}/quotations/${id}/pdf${download ? '?download=1' : ''}`;

// Prints a PDF from a hidden frame; where the browser won't allow that, opens it to print from there
const printPdf = (src) => {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.src = src;
  frame.onload = () => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } catch {
      window.open(src, '_blank', 'noopener');
    }
    setTimeout(() => frame.remove(), 60000);
  };
  document.body.appendChild(frame);
};

const addDays = (date, days) => {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toInputDate(d);
};

// Past its valid-until date and still waiting for an answer
const isExpired = (q) => ['draft', 'sent'].includes(q.status) && toInputDate(q.validUntil) < toInputDate();
// Made into a sale (and that sale still exists)
const saleOf = (q) => (q.convertedSale && q.convertedSale.invoiceNo ? q.convertedSale : null);
const partyAddress = (p) => [p?.address, p?.city, p?.pincode].filter(Boolean).join(', ');

/* Amount in words, Indian system (same wording as the PDF) */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim());
const three = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ');
const indian = (n) => {
  if (n === 0) return 'Zero';
  const parts = [];
  if (Math.floor(n / 1e7)) parts.push(`${indian(Math.floor(n / 1e7))} Crore`);
  if (Math.floor((n % 1e7) / 1e5)) parts.push(`${two(Math.floor((n % 1e7) / 1e5))} Lakh`);
  if (Math.floor((n % 1e5) / 1000)) parts.push(`${two(Math.floor((n % 1e5) / 1000))} Thousand`);
  if (n % 1000) parts.push(three(n % 1000));
  return parts.join(' ');
};
const amountInWords = (amount) => {
  const total = round2(Math.max(0, amount));
  const rupees = Math.floor(total);
  const paise = Math.round((total - rupees) * 100);
  return `${indian(rupees)} Rupees${paise ? ` and ${two(paise)} Paise` : ''} Only`;
};

// Mobile: digits only. A saved number like "+91 98765 43210" or "098765 43210" comes in as its 10 digits.
const cleanMobile = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
};
const mobileProblem = (value) => (value && value.length !== 10 ? `Enter all 10 digits of the mobile number (${value.length} entered)` : '');

const blankLine = () => ({ item: '', itemName: '', description: '', hsnSac: '', quantity: 1, unit: 'Nos', rate: '', discount: 0, taxRate: 18 });

const lineMath = (line) => {
  const gross = round2(Number(line.quantity || 0) * Number(line.rate || 0));
  const discountAmount = round2((gross * Math.min(100, Math.max(0, Number(line.discount || 0)))) / 100);
  const amount = round2(gross - discountAmount);
  const taxAmount = round2((amount * Number(line.taxRate || 0)) / 100);
  return { gross, discountAmount, amount, taxAmount, total: round2(amount + taxAmount) };
};

// The wheel over a focused number field changes its value instead of scrolling: let go of the field first
const releaseNumberField = (e) => {
  if (e.target.type === 'number' && e.target === document.activeElement) e.target.blur();
};

const COMPUTED_CLASS = 'input bg-blue-50/70 font-semibold tabular-nums';

function MoneyInput({ value, onChange, className = '', ...rest }) {
  return (
    <div className="relative flex-1">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-slate-400">₹</span>
      <input className={`input pl-7 tabular-nums ${className}`} type="number" step="any" min="0" value={value} onChange={onChange} onFocus={(e) => e.target.select()} placeholder="0" {...rest} />
    </div>
  );
}

/* Quotation editor look: dark navy → royal blue → sky */
const NAVY_GRADIENT = 'bg-gradient-to-br from-[#0b1f3a] via-[#143f86] to-[#1d4ed8]';
const BTN_PRIMARY = `inline-flex items-center justify-center gap-2 rounded-xl ${NAVY_GRADIENT} px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-900/25 transition hover:brightness-110 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/30 disabled:opacity-60`;
const BTN_SOFT = 'inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#0b1f3a] transition hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20 disabled:opacity-50';
// Fields inside the editor: white, subtle blue borders, navy labels
const EDITOR_FIELDS = '[&_.input]:border-blue-200 [&_.input:hover]:border-blue-300 [&_.input:focus]:border-blue-600 [&_.input:focus]:ring-blue-600/15 [&_.label]:text-[#1b2c4a]';
// Products table columns (desktop): # · name & description · HSN · qty · unit · rate · disc · GST · remove.
// The computed amounts sit on a second line, beside the description.
const LINE_GRID = 'lg:grid-cols-[1.75rem_minmax(0,1fr)_5.25rem_4rem_5rem_8rem_3.75rem_4.5rem_1.75rem]';
// Computed amount in a table row: plain right-aligned text on desktop
const ROW_AMOUNT = `${COMPUTED_CLASS} lg:border-transparent! lg:bg-transparent lg:px-1 lg:text-right lg:shadow-none lg:ring-0!`;

function QSection({ number, title, icon: Icon, hint, action, children }) {
  return (
    <section className="rounded-2xl border border-blue-100 bg-gradient-to-b from-sky-50 to-blue-50/50 p-4 shadow-[0_1px_2px_rgba(11,31,58,0.04),0_10px_30px_-18px_rgba(29,78,216,0.35)] md:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-md shadow-blue-900/25 ${NAVY_GRADIENT}`}>{number}</span>
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-[15px] font-bold tracking-tight text-[#0b1f3a] md:text-base">
              {title}{Icon && <Icon size={15} className="shrink-0 text-blue-500/70" />}
            </h3>
            {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

const SummaryRow = ({ label, value, minus, plain }) => (
  <div className="flex items-center justify-between gap-3 py-2">
    <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{label}</div>
    <div className={`text-sm font-bold tabular-nums ${minus && value > 0 ? 'text-rose-600' : 'text-[#0b1f3a]'}`}>
      {plain ? value : `${minus && value > 0 ? '− ' : ''}${money(value)}`}
    </div>
  </div>
);

/* Searchable picker for the quotation's Product / Business (RTO Sarthi, CrusherBook, API, Brick Kiln).
   The list opens in a layer over the page, so no card clips it. */
function ProductSelect({ value, options, onChange, label = 'Product / Business', placeholder = 'Select product / business', itemByName = null, invalid = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState(null);
  const button = useRef(null);
  const panel = useRef(null);
  const picked = options.find((o) => o.toLowerCase() === String(value || '').trim().toLowerCase());
  // A name saved on an older quotation that is not one of the products: shown, but not offered
  const legacy = value && !picked ? value : '';
  const term = query.trim().toLowerCase();
  const shown = options.filter((o) => o.toLowerCase().includes(term));

  const place = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(Math.max(r.width, 260), window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    const below = window.innerHeight - r.bottom;
    const up = below < 300 && r.top > below;
    setPos(up ? { left, width, bottom: window.innerHeight - r.top + 6 } : { left, width, top: r.bottom + 6 });
  };

  useEffect(() => {
    if (!open) return undefined;
    place();
    const outside = (e) => { if (!panel.current?.contains(e.target) && !button.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', outside);
    // Follows the button when the form scrolls; scrolling the list itself moves nothing
    const onScroll = (e) => { if (!panel.current?.contains(e.target)) place(); };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  const show = () => {
    setQuery('');
    setActive(Math.max(0, options.indexOf(picked)));
    setOpen(true);
  };
  const choose = (name) => {
    onChange(name);
    setOpen(false);
    button.current?.focus();
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) choose(shown[active]); }
    // Esc closes only this list, not the quotation
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); button.current?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`input flex items-center gap-2 text-left ${open ? 'border-blue-600! ring-4 ring-blue-600/15' : invalid ? 'border-rose-400! ring-4 ring-rose-500/10' : ''}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => { if (!open && ['ArrowDown', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); } }}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {picked || legacy ? (
          <>
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold text-white ${legacy ? 'bg-slate-400' : NAVY_GRADIENT}`}>{(picked || legacy).slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0 flex-1 truncate font-semibold text-[#0b1f3a]">{picked || legacy}</span>
            {legacy && <span className="shrink-0 text-[10px] font-semibold uppercase text-amber-600">Old</span>}
          </>
        ) : <span className="min-w-0 flex-1 truncate text-slate-400">{placeholder}</span>}
        <ChevronDown size={16} className={`shrink-0 text-blue-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && pos && createPortal(
        <div ref={panel} style={pos} className="fixed z-[70] overflow-hidden rounded-2xl bg-white shadow-2xl shadow-blue-950/25 ring-1 ring-blue-100">
          <div className="border-b border-blue-100 bg-gradient-to-r from-sky-50 to-blue-50/60 p-2">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-blue-400" />
              <input
                autoFocus
                className="input min-h-[2.375rem] border-blue-200 py-1.5 pl-9 focus:border-blue-600 focus:ring-blue-600/15"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                onKeyDown={onKey}
                placeholder="Search products…"
                aria-label="Search products"
              />
            </div>
          </div>
          <div role="listbox" aria-label="Products" className="max-h-64 overflow-y-auto p-1.5">
            {shown.map((name, i) => {
              const item = itemByName?.get(name.toLowerCase());
              const selected = name === picked;
              return (
                <button
                  key={name}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(name)}
                  className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition ${i === active ? 'bg-blue-50' : ''} ${selected ? 'ring-1 ring-inset ring-blue-200' : ''}`}
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white shadow-sm shadow-blue-900/20 ${NAVY_GRADIENT}`}>{name.slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[#0b1f3a]">{name}</span>
                    {item && <span className="block truncate text-[11px] text-slate-500">{money(item.saleRate || 0)}{item.unit ? ` / ${item.unit}` : ''} · from Items</span>}
                  </span>
                  {selected && <Check size={16} className="shrink-0 text-blue-700" />}
                </button>
              );
            })}
            {!shown.length && <p className="px-3 py-4 text-center text-sm text-slate-500">{options.length ? `No product matches "${query}"` : 'Loading products…'}</p>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

// One product line. Memoised: typing in a line (or any other field) redraws only what changed.
const LineRow = memo(function LineRow({ line, index, removable, onChange, onItemName, onRemove }) {
  const m = lineMath(line);
  return (
    <div className={`grid grid-cols-12 gap-2 p-3 transition-colors lg:items-start lg:px-3 lg:py-2.5 ${LINE_GRID} ${index % 2 ? 'bg-sky-50/50' : 'bg-white'} hover:bg-blue-50/50`}>
      {/* Phone / tablet: item heading with remove */}
      <div className="col-span-12 flex items-center justify-between lg:hidden">
        <span className="inline-flex items-center gap-2 text-xs font-bold text-blue-800"><span className={`flex h-5 w-5 items-center justify-center rounded-md text-[10px] text-white ${NAVY_GRADIENT}`}>{index + 1}</span>Item {index + 1}</span>
        {removable && <button type="button" className="icon-btn -my-1 hover:bg-rose-50 hover:text-rose-600" onClick={() => onRemove(index)} aria-label={`Remove item ${index + 1}`}><X size={16} /></button>}
      </div>
      {/* Desktop: row number */}
      <div className="hidden h-10 items-center justify-center lg:col-span-1 lg:flex">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-50 text-xs font-bold text-blue-800 ring-1 ring-inset ring-blue-100">{index + 1}</span>
      </div>
      <div className="col-span-12 space-y-1.5 lg:col-span-1 lg:row-span-2">
        <label className="label lg:hidden">Product / Service Name</label>
        <input className="input font-medium" list="quotation-items" value={line.itemName} onChange={(e) => onItemName(index, e.target.value)} placeholder="e.g. CrusherBook annual licence" aria-label="Product / Service Name" />
        <input className="input min-h-[2.25rem] py-1.5 text-xs" value={line.description} onChange={(e) => onChange(index, { description: e.target.value })} placeholder="Description (optional): modules, features, period…" aria-label="Description" />
      </div>
      <div className="col-span-6 sm:col-span-4 lg:col-span-1">
        <label className="label lg:hidden">HSN / SAC</label>
        <input className="input" value={line.hsnSac} onChange={(e) => onChange(index, { hsnSac: e.target.value })} placeholder="998314" aria-label="HSN / SAC" />
      </div>
      <div className="col-span-6 sm:col-span-4 lg:col-span-1">
        <label className="label lg:hidden">Quantity</label>
        <input className="input tabular-nums lg:px-2 lg:text-right" type="number" step="any" min="0" value={line.quantity} onChange={(e) => onChange(index, { quantity: e.target.value })} aria-label="Quantity" />
      </div>
      <div className="col-span-6 sm:col-span-4 lg:col-span-1">
        <label className="label lg:hidden">Unit</label>
        <input className="input lg:px-2" list="quotation-units" value={line.unit} onChange={(e) => onChange(index, { unit: e.target.value })} aria-label="Unit" />
      </div>
      <div className="col-span-6 sm:col-span-4 lg:col-span-1">
        <label className="label lg:hidden">Rate</label>
        <MoneyInput value={line.rate} onChange={(e) => onChange(index, { rate: e.target.value })} className="lg:text-right" aria-label="Rate" />
      </div>
      <div className="col-span-6 sm:col-span-4 lg:col-span-1">
        <label className="label lg:hidden">Discount %</label>
        <input className="input tabular-nums lg:px-2 lg:text-right" type="number" step="any" min="0" max="100" value={line.discount} onFocus={(e) => e.target.select()} onChange={(e) => onChange(index, { discount: e.target.value })} aria-label="Discount %" />
      </div>
      <div className="col-span-6 sm:col-span-4 lg:col-span-1">
        <label className="label lg:hidden">GST %</label>
        <select className="input px-2" value={line.taxRate} onChange={(e) => onChange(index, { taxRate: e.target.value })} aria-label="GST %">
          {[...new Set([...GST_RATES, Number(line.taxRate) || 0])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{r}%</option>)}
        </select>
      </div>
      <div className="contents lg:col-[3/-2] lg:row-start-2 lg:flex lg:gap-3">
        <div className="col-span-4 lg:flex lg:min-w-0 lg:flex-1 lg:items-center">
          <label className="label lg:mb-0 lg:shrink-0 lg:text-xs lg:font-medium">Taxable</label>
          <input className={ROW_AMOUNT} value={money(m.amount)} readOnly tabIndex={-1} aria-label="Taxable amount" />
        </div>
        <div className="col-span-4 lg:flex lg:min-w-0 lg:flex-1 lg:items-center">
          <label className="label lg:mb-0 lg:shrink-0 lg:text-xs lg:font-medium">GST Amt</label>
          <input className={`${ROW_AMOUNT} text-slate-600`} value={money(m.taxAmount)} readOnly tabIndex={-1} aria-label="GST amount" />
        </div>
        <div className="col-span-4 lg:flex lg:min-w-0 lg:flex-1 lg:items-center">
          <label className="label lg:mb-0 lg:shrink-0 lg:text-xs lg:font-medium">Total</label>
          <input className={`${ROW_AMOUNT} font-bold text-blue-800`} value={money(m.total)} readOnly tabIndex={-1} aria-label="Line total" />
        </div>
      </div>
      {/* Desktop: remove */}
      <div className="hidden h-10 items-center justify-center lg:col-start-9 lg:row-start-1 lg:flex">
        {removable && <button type="button" className="icon-btn p-1.5 hover:bg-rose-50 hover:text-rose-600" onClick={() => onRemove(index)} aria-label={`Remove item ${index + 1}`} title="Remove item"><Trash2 size={15} /></button>}
      </div>
      {m.discountAmount > 0 && <p className="col-span-12 text-[11px] text-slate-500 lg:col-[2/-2] lg:-mt-1">{money(m.gross)} − {qty(Number(line.discount))}% discount ({money(m.discountAmount)}) = {money(m.amount)} taxable</p>}
    </div>
  );
});

const StatePicker = memo(StateSelect);

// Saved parties. The full list is added just after the popup is on screen, so a long one doesn't hold it up.
const PartySelect = memo(function PartySelect({ value, parties, full, onPick }) {
  const shown = parties.filter((p) => p._id === value || (full && p.type !== 'supplier'));
  return (
    <select className="input min-w-0" value={value} onChange={(e) => onPick(e.target.value)}>
      <option value="">New party (fill in below)</option>
      {shown.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
    </select>
  );
});

const NameOptions = memo(function NameOptions({ id, names }) {
  return <datalist id={id}>{names.map((n) => <option key={n} value={n} />)}</datalist>;
});
const NONE = [];

// A PDF shown in a popup, with the actions that go with it
function PdfModal({ title, subtitle, src, onClose, children }) {
  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} maxWidth="max-w-4xl" footer={<div className="flex w-full flex-wrap justify-end gap-2">{children}</div>}>
      <div className="-mx-5 -my-4 bg-slate-100">
        <iframe title={title} src={src} className="h-[70vh] w-full border-0" />
      </div>
      <a href={src} target="_blank" rel="noreferrer" className="mt-6 inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:underline sm:hidden"><ExternalLink size={12} /> Open PDF in a new tab</a>
    </Modal>
  );
}

/* ---------- The quotation form ---------- */

// masters: items, parties, units and businesses, loaded once by the page (see useMasters)
export function QuotationForm({ quotationId, masters, onClose, onSaved }) {
  const { user } = useAuth();
  const { items, parties, units, businessList } = masters;
  // The long choice lists are filled in right after the first paint
  const [listsReady, setListsReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => startTransition(() => setListsReady(true)), 50);
    return () => clearTimeout(timer);
  }, []);
  const today = toInputDate();
  const emptyForm = () => ({
    business: '', businessOther: '', referenceNo: '', quotationDate: today, validUntil: addDays(today, 15), status: 'draft',
    party: '', saveParty: true, customerName: '', contactPerson: '', customerMobile: '', customerEmail: '', customerGstin: '',
    customerAddress: '', customerState: '', placeOfSupply: '', lines: [blankLine()], advanceAmount: '',
    paymentTerms: '', deliveryTerms: '', validityText: '', terms: '', notes: '',
  });
  const [form, setForm] = useState(emptyForm);
  // The form as it was loaded (editing), for Reset
  const original = useRef(null);
  const [resetCount, setResetCount] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [number, setNumber] = useState('');
  const [converted, setConverted] = useState(null);
  const [loaded, setLoaded] = useState(!quotationId);
  // Place of supply follows the customer's state until it is changed by hand
  const [posTouched, setPosTouched] = useState(Boolean(quotationId));
  // Terms start from the last quotation (for the same product) until they are typed in
  const termsTouched = useRef(Boolean(quotationId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [newParty, setNewParty] = useState(false);

  // Product / Business choices: RTO Sarthi, CrusherBook, API, Brick Kiln
  const standard = businessList.data?.standard || [];
  const business = form.business;
  const [businessMissing, setBusinessMissing] = useState(false);
  // Mobile message shows once the field is left (or on Save)
  const [mobileTouched, setMobileTouched] = useState(false);
  const mobileError = mobileProblem(form.customerMobile);

  useEffect(() => {
    if (!quotationId) return;
    api.get(`/quotations/${quotationId}`).then((q) => {
      setNumber(q.quotationNo);
      setConverted(saleOf(q));
      original.current = {
        business: q.business || '', businessOther: '', referenceNo: q.referenceNo || '',
        quotationDate: toInputDate(q.quotationDate), validUntil: toInputDate(q.validUntil), status: q.status,
        party: q.party?._id || '', saveParty: false,
        customerName: q.customerName, contactPerson: q.contactPerson || '', customerMobile: cleanMobile(q.customerMobile),
        customerEmail: q.customerEmail || '', customerGstin: q.customerGstin || '', customerAddress: q.customerAddress || '',
        customerState: q.customerState || '', placeOfSupply: q.placeOfSupply || '',
        lines: q.items.map((l) => ({
          item: l.item ? String(l.item) : '', itemName: l.itemName, description: l.description || '', hsnSac: l.hsnSac || '',
          quantity: l.quantity, unit: l.unit || '', rate: l.rate, discount: l.discount || 0, taxRate: l.taxRate || 0,
        })),
        advanceAmount: q.advanceAmount || '',
        paymentTerms: q.paymentTerms || '', deliveryTerms: q.deliveryTerms || '', validityText: q.validityText || '', terms: q.terms || '', notes: q.notes || '',
      };
      setForm(original.current);
      setLoaded(true);
    }).catch((e) => setError(e.message));
  }, [quotationId]);

  // New quotation: its number, and the terms of the last quotation for this product (or any)
  useEffect(() => {
    if (quotationId) return undefined;
    let live = true;
    api.get('/quotations/next-number', { params: { business } }).then((r) => {
      if (!live) return;
      setNumber(r.quotationNo);
      if (!termsTouched.current) setForm((f) => ({ ...f, ...r.last }));
    }).catch(() => {});
    return () => { live = false; };
  }, [quotationId, business, resetCount]);

  const itemByName = useMemo(() => new Map((items.data || []).map((i) => [i.name.toLowerCase(), i])), [items.data]);
  const itemNames = useMemo(() => (listsReady ? [...new Set((items.data || []).map((i) => i.name))] : NONE), [items.data, listsReady]);
  const lineUnits = form.lines.map((l) => l.unit).join('\n');
  const unitNames = useMemo(() => [...new Set([...BASIC_UNITS, ...(units.data || []).map((u) => u.name), ...lineUnits.split('\n').filter(Boolean)])], [units.data, lineUnits]);

  const set = useCallback((patch) => setForm((f) => ({ ...f, ...patch })), []);
  const setTerms = (patch) => { termsTouched.current = true; set(patch); };
  const setLine = useCallback((index, patch) => setForm((f) => ({ ...f, lines: f.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)) })), []);
  const removeLine = useCallback((index) => setForm((f) => ({ ...f, lines: f.lines.filter((_, i) => i !== index) })), []);
  // Typing the exact name of an item from Items fills its rate, unit, HSN and GST
  const setItemName = useCallback((index, value) => {
    const item = itemByName.get(value.trim().toLowerCase());
    setForm((f) => ({
      ...f,
      lines: f.lines.map((l, i) => (i !== index ? l : item
        ? { ...l, itemName: item.name, item: item._id, rate: l.rate === '' ? item.saleRate : l.rate, unit: item.unit || l.unit, hsnSac: item.hsnSac || l.hsnSac, taxRate: item.taxRate ?? l.taxRate, description: l.description || item.description || '' }
        : { ...l, itemName: value, item: '' })),
    }));
  }, [itemByName]);

  // Customer state: the GSTIN's when there is one
  const gstinState = stateOfGstin(form.customerGstin);
  const customerState = gstinState || form.customerState;
  const placeOfSupply = posTouched ? form.placeOfSupply : customerState;
  const sellerState = user?.state || stateOfGstin(user?.gstin);
  const interState = Boolean(placeOfSupply && sellerState && placeOfSupply !== sellerState);

  const pickParty = useCallback((id, party) => {
    const p = party || (parties.data || []).find((x) => x._id === id);
    setForm((f) => ({
      ...f,
      party: id,
      // A party picked: its details (kept up to date when saving). "New party": keep what was typed.
      ...(p ? {
        customerName: p.name, contactPerson: p.contactPerson || '', customerMobile: cleanMobile(p.mobile), customerEmail: p.email || '',
        customerGstin: p.gstin || '', customerAddress: partyAddress(p), customerState: p.state || '',
      } : {}),
    }));
  }, [parties.data]);
  const setCustomerState = useCallback((v) => set({ customerState: v }), [set]);
  const setPlaceOfSupply = useCallback((v) => { setPosTouched(true); set({ placeOfSupply: v }); }, [set]);

  const totals = useMemo(() => form.lines.reduce((t, l) => {
    const m = lineMath(l);
    return {
      quantity: round2(t.quantity + Number(l.quantity || 0)), subtotal: round2(t.subtotal + m.gross), discount: round2(t.discount + m.discountAmount),
      taxable: round2(t.taxable + m.amount), tax: round2(t.tax + m.taxAmount), total: round2(t.total + m.total),
    };
  }, { quantity: 0, subtotal: 0, discount: 0, taxable: 0, tax: 0, total: 0 }), [form.lines]);
  const cgst = interState ? 0 : round2(totals.tax / 2);
  const advance = Math.max(0, Number(form.advanceAmount || 0));
  const balance = round2(totals.total - advance);

  const body = () => ({
    ...form,
    business,
    party: form.party || null,
    customerState,
    placeOfSupply,
    quotationNo: number,
    items: form.lines.filter((l) => l.itemName.trim()),
  });

  const save = async (e) => {
    e?.preventDefault();
    if (!business) {
      setBusinessMissing(true);
      setError('Choose the product / business in Quotation Details');
      document.getElementById('quotation-business')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (mobileError) {
      setMobileTouched(true);
      setError(mobileError);
      document.getElementById('quotation-mobile')?.focus();
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = quotationId ? await api.put(`/quotations/${quotationId}`, body()) : await api.post('/quotations', body());
      toast.success(`Quotation ${saved.quotationNo} saved`);
      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // The PDF as it would print, without saving
  const showPreview = async () => {
    setPreviewing(true);
    setError('');
    try {
      const res = await fetch(`${apiBase()}/quotations/preview`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Could not make the preview');
      setPreview(URL.createObjectURL(await res.blob()));
    } catch (err) {
      setError(err.message);
    } finally {
      setPreviewing(false);
    }
  };
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  // Reset: back to the loaded quotation (editing) or a fresh one
  const reset = () => {
    setForm(original.current || emptyForm());
    setPosTouched(Boolean(quotationId));
    termsTouched.current = Boolean(quotationId);
    setError('');
    setConfirmReset(false);
    setResetCount((n) => n + 1);
  };

  // Esc closes the editor, unless a popup is open over it (that popup closes instead)
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !preview && !newParty && !confirmReset && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [preview, newParty, confirmReset, onClose]);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const formId = 'quotation-form';
  const title = quotationId ? `Edit Quotation ${number}` : 'Create Quotation';
  const saveLabel = saving ? 'Saving…' : quotationId ? 'Update Quotation' : 'Save Quotation';
  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0b1f3a]/60 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        {/* No backdrop-blur here: it makes the browser blur the whole page again on every scrolled frame */}
        <div className="flex max-h-[96vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl shadow-blue-950/40 sm:rounded-3xl">
          {/* Header: icon, title, number, Preview and Save */}
          <div className="relative shrink-0 overflow-hidden bg-gradient-to-r from-[#0b1f3a] via-[#0f2d5c] to-[#1d4ed8] px-4 py-3.5 text-white md:px-6 md:py-4">
            <div className="pointer-events-none absolute -right-10 -top-24 h-56 w-56 rounded-full bg-sky-400/25 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 left-1/3 h-40 w-72 rounded-full bg-blue-500/20 blur-3xl" />
            <div className="relative flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/25 md:h-12 md:w-12"><FilePenLine size={22} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <h2 className="truncate text-lg font-bold tracking-tight md:text-xl">{title}</h2>
                  {!quotationId && number && <span className="hidden shrink-0 rounded-full bg-sky-300/15 px-2.5 py-0.5 text-xs font-semibold text-sky-100 ring-1 ring-inset ring-sky-200/30 sm:inline">{number}</span>}
                </div>
                <p className="truncate text-xs text-blue-100/80 md:text-sm">{business ? `Quotation for ${business}` : 'One quotation maker for all your products and services'}</p>
              </div>
              <button type="button" className="hidden items-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-inset ring-white/25 transition hover:bg-white/20 disabled:opacity-60 md:inline-flex" onClick={showPreview} disabled={previewing || !loaded}><Eye size={16} />Preview</button>
              <button type="submit" form={formId} className="hidden items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-[#0b1f3a] shadow-lg shadow-blue-950/30 transition hover:bg-sky-50 disabled:opacity-60 sm:inline-flex" disabled={saving || !loaded}><Save size={16} />{saveLabel}</button>
              <button type="button" className="rounded-lg p-1.5 text-white/90 transition hover:bg-white/15 md:p-2" onClick={onClose} aria-label="Close"><X size={22} /></button>
            </div>
          </div>

          <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain bg-white p-3 sm:p-4 md:p-6 ${EDITOR_FIELDS}`} onWheel={releaseNumberField}>
            <form id={formId} onSubmit={save} className="space-y-4 md:space-y-5">
              {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}

              <QSection number={1} title="Quotation Details" icon={FileText}>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                  <Field label="Product / Business" required className="col-span-2">
                    <div id="quotation-business">
                      <ProductSelect value={form.business} options={standard} invalid={businessMissing && !form.business}
                        onChange={(b) => { set({ business: b }); setBusinessMissing(false); setError(''); }} />
                    </div>
                  </Field>
                  <Field label="Quotation No"><input className={`${COMPUTED_CLASS} text-blue-800`} value={number || '…'} readOnly tabIndex={-1} /></Field>
                  <Field label="Status">
                    <select className="input" value={form.status} onChange={(e) => set({ status: e.target.value })} disabled={Boolean(converted)}>
                      {STATUS_KEYS.map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
                    </select>
                  </Field>
                  <Field label="Quotation Date" required>
                    <input type="date" className="input" value={form.quotationDate} required onChange={(e) => setForm((f) => ({ ...f, quotationDate: e.target.value, validUntil: f.validUntil < e.target.value ? addDays(e.target.value, 15) : f.validUntil }))} />
                  </Field>
                  <Field label="Valid Until" required>
                    <input type="date" className="input" value={form.validUntil} min={form.quotationDate} required onChange={(e) => set({ validUntil: e.target.value })} />
                  </Field>
                  <Field label="Reference No" className="col-span-2">
                    <input className="input" value={form.referenceNo} onChange={(e) => set({ referenceNo: e.target.value })} placeholder="Customer's enquiry / PO no. (optional)" />
                  </Field>
                </div>
                {converted && <p className="text-xs text-slate-600">Made into sale <Link to="/sales" className="font-semibold text-blue-700 hover:underline">{converted.invoiceNo}</Link>, so it stays Accepted.</p>}
              </QSection>

              <QSection number={2} title="Party Details" icon={Building2} hint="Pick a saved party, or fill in a new one.">
                <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                  <Field label="Saved party">
                    <div className="flex gap-2">
                      <PartySelect value={form.party} parties={parties.data || NONE} full={listsReady} onPick={pickParty} />
                      <button type="button" className={`${BTN_SOFT} shrink-0 px-3 py-0`} onClick={() => setNewParty(true)} title="Add party with full details"><Plus size={16} /></button>
                    </div>
                  </Field>
                  <Field label="Party details">
                    <label className={`input flex cursor-pointer items-center gap-2.5 ${form.saveParty ? 'border-blue-300! bg-blue-50/80' : ''}`}>
                      <input type="checkbox" className="h-4 w-4 shrink-0 accent-blue-700" checked={form.saveParty} onChange={(e) => set({ saveParty: e.target.checked })} />
                      <span className="min-w-0 truncate text-slate-700">{form.party ? 'Update this party with the details below' : 'Save this party for future quotations'}</span>
                    </label>
                  </Field>
                  <Field label="Party / Company Name" required>
                    <input className="input" value={form.customerName} onChange={(e) => set({ customerName: e.target.value })} required />
                  </Field>
                  <Field label="Contact Person">
                    <input className="input" value={form.contactPerson} onChange={(e) => set({ contactPerson: e.target.value })} placeholder="Optional" />
                  </Field>
                  <Field label="Mobile Number" hint={mobileTouched && mobileError ? undefined : 'Optional · 10 digits'}>
                    <input id="quotation-mobile" className={`input tabular-nums tracking-wide ${mobileTouched && mobileError ? 'border-rose-400! ring-4 ring-rose-500/10' : ''}`} value={form.customerMobile}
                      onChange={(e) => { set({ customerMobile: e.target.value.replace(/\D/g, '').slice(0, 10) }); if (error === mobileError) setError(''); }}
                      onBlur={() => setMobileTouched(true)} inputMode="numeric" autoComplete="tel-national" maxLength={10} placeholder="10-digit mobile number"
                      aria-invalid={Boolean(mobileTouched && mobileError)} />
                    {mobileTouched && mobileError && <p className="mt-1 text-[11px] font-semibold text-rose-600">{mobileError}</p>}
                  </Field>
                  <Field label="Email Address">
                    <input className="input" type="email" value={form.customerEmail} onChange={(e) => set({ customerEmail: e.target.value })} placeholder="Optional" />
                  </Field>
                </div>
                <Field label="Billing Address">
                  <textarea className="input min-h-[60px]" rows={2} value={form.customerAddress} onChange={(e) => set({ customerAddress: e.target.value })} placeholder="Optional" />
                </Field>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-7">
                  <Field label="GST Number (GSTIN)" className="col-span-2">
                    <input className="input uppercase placeholder:normal-case" value={form.customerGstin} maxLength={15} placeholder="Unregistered / leave blank"
                      onChange={(e) => set({ customerGstin: e.target.value.toUpperCase(), customerState: stateOfGstin(e.target.value) || form.customerState })} />
                  </Field>
                  <Field label="State" className="col-span-2" hint={gstinState ? 'Set by the GSTIN' : undefined}>
                    <StatePicker value={customerState} onChange={setCustomerState} locked={Boolean(gstinState)} />
                  </Field>
                  <Field label="State Code"><input className={COMPUTED_CLASS} value={customerState || '—'} readOnly tabIndex={-1} /></Field>
                  <Field label="Place of Supply" className="col-span-1 sm:col-span-2">
                    <StatePicker value={placeOfSupply} onChange={setPlaceOfSupply} placeholder="Same as state" />
                  </Field>
                </div>
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/70 px-3 py-2 text-xs text-slate-600 ring-1 ring-inset ring-blue-100">
                  {placeOfSupply
                    ? <><span className={interState ? 'badge-blue' : 'badge-green'}>{interState ? 'Inter-state · IGST' : 'Same state · CGST + SGST'}</span><span>Place of supply: <b className="text-[#0b1f3a]">{stateLabel(placeOfSupply)}</b>{sellerState && <> · You: {stateName(sellerState)}</>}</span></>
                    : <span className="text-slate-500">Choose the state to decide CGST + SGST or IGST.</span>}
                  {!sellerState && totals.tax > 0 && <span className="badge-orange">Add your business state in <Link to="/settings" className="underline">Settings</Link> for the right tax split</span>}
                </div>
              </QSection>

              <QSection number={3} title="Products & Services" icon={Package} hint="Type a product or service; names from Items fill in their rate, unit, HSN and GST."
                action={<span className="hidden shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-200 sm:inline">{form.lines.length} item{form.lines.length === 1 ? '' : 's'}</span>}>
                <NameOptions id="quotation-items" names={itemNames} />
                <NameOptions id="quotation-units" names={unitNames} />
                <div className="overflow-hidden rounded-xl border border-blue-100 bg-white shadow-sm">
                  <div className={`hidden gap-2 bg-gradient-to-r from-[#0b1f3a] via-[#122f63] to-[#1e40af] px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-blue-100 lg:grid ${LINE_GRID}`}>
                    <div className="text-center">#</div><div>Product / Service</div><div>HSN / SAC</div><div className="text-right">Qty</div><div>Unit</div>
                    <div className="text-right">Rate</div><div className="text-right">Disc %</div><div>GST</div><div />
                  </div>
                  <div className="divide-y divide-blue-100/80">
                    {form.lines.map((line, index) => (
                      <LineRow key={index} line={line} index={index} removable={form.lines.length > 1} onChange={setLine} onItemName={setItemName} onRemove={removeLine} />
                    ))}
                  </div>
                  <div className="border-t border-blue-100 bg-sky-50/40 p-2.5">
                    <button type="button" className="inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 transition hover:border-blue-400 hover:bg-blue-50 sm:w-auto" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, blankLine()] }))}><Plus size={16} />Add item</button>
                  </div>
                </div>
              </QSection>

              <QSection number={4} title="Amount" icon={Calculator}>
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                  <div className="flex flex-col gap-3">
                    <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                      <Field label="Advance Payment" hint="Asked with the order (optional)">
                        <MoneyInput value={form.advanceAmount} onChange={(e) => set({ advanceAmount: e.target.value })} max={totals.total} />
                      </Field>
                      <Field label="Balance Amount"><input className={`${COMPUTED_CLASS} ${balance < 0 ? 'text-rose-600' : 'text-blue-800'}`} value={money(balance)} readOnly tabIndex={-1} /></Field>
                    </div>
                    {balance < 0 && <p className="text-xs font-medium text-rose-600">Advance can't be more than the grand total.</p>}
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        ['Items', String(form.lines.filter((l) => l.itemName.trim()).length)],
                        ['Total GST', money(totals.tax)],
                        ['Valid until', form.validUntil ? fmtDate(form.validUntil) : '—'],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-xl bg-white px-3 py-2.5 ring-1 ring-inset ring-blue-100">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{k}</div>
                          <div className="mt-0.5 truncate text-sm font-bold tabular-nums text-[#0b1f3a]">{v}</div>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-1 flex-col justify-between gap-4 rounded-xl bg-white px-4 py-3.5 text-xs leading-relaxed text-slate-600 ring-1 ring-inset ring-blue-100">
                      <p><span className="font-semibold text-[#0b1f3a]">Tax:</span> {interState ? 'IGST, because the place of supply is in another state.' : placeOfSupply ? 'CGST + SGST, because the place of supply is your own state.' : 'Choose the state in Party Details to decide CGST + SGST or IGST.'}</p>
                      {/* Payment split */}
                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold">
                          <span className="text-blue-800">Advance {money(advance)}{totals.total > 0 && ` · ${Math.round(Math.min(100, (advance / totals.total) * 100))}%`}</span>
                          <span className="text-slate-500">Balance {money(Math.max(0, balance))}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-blue-100">
                          <div className={`h-full rounded-full transition-all ${NAVY_GRADIENT}`} style={{ width: `${totals.total > 0 ? Math.min(100, (advance / totals.total) * 100) : 0}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                  {/* Amount summary */}
                  <div className="overflow-hidden rounded-2xl bg-white shadow-[0_12px_32px_-16px_rgba(11,31,58,0.35)] ring-1 ring-blue-100">
                    <div className="divide-y divide-blue-50 px-4 py-1">
                      <SummaryRow label="Total Quantity" value={qty(totals.quantity)} plain />
                      <SummaryRow label="Subtotal" value={totals.subtotal} />
                      <SummaryRow label="Total Discount" value={totals.discount} minus />
                      <SummaryRow label="Taxable Amount" value={totals.taxable} />
                      {interState
                        ? <SummaryRow label="IGST" value={totals.tax} />
                        : <><SummaryRow label="CGST" value={cgst} /><SummaryRow label="SGST" value={round2(totals.tax - cgst)} /></>}
                    </div>
                    <div className={`relative overflow-hidden px-4 py-4 text-white ${NAVY_GRADIENT}`}>
                      <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-sky-400/25 blur-2xl" />
                      <div className="relative flex items-center justify-between gap-3">
                        <div className="text-[11px] font-medium uppercase tracking-wider text-sky-200">Grand Total</div>
                        <div className="text-2xl font-extrabold tracking-tight tabular-nums md:text-[1.75rem]">{money(totals.total)}</div>
                      </div>
                      <p className="relative mt-1.5 border-t border-white/15 pt-1.5 text-xs text-sky-100/90"><span className="font-semibold text-white">In words:</span> {amountInWords(totals.total)}</p>
                    </div>
                  </div>
                </div>
              </QSection>

              <QSection number={5} title="Terms & Notes" icon={ScrollText} hint="A new quotation starts with the terms of your last one for the same product.">
                <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                  <Field label="Payment Terms"><textarea className="input min-h-[64px]" rows={2} value={form.paymentTerms} onChange={(e) => setTerms({ paymentTerms: e.target.value })} placeholder="e.g. 50% advance, balance on installation" /></Field>
                  <Field label="Delivery / Service Terms"><textarea className="input min-h-[64px]" rows={2} value={form.deliveryTerms} onChange={(e) => setTerms({ deliveryTerms: e.target.value })} placeholder="e.g. Setup and training within 7 days" /></Field>
                </div>
                <Field label="Validity"><input className="input" value={form.validityText} onChange={(e) => setTerms({ validityText: e.target.value })} placeholder={`e.g. Prices valid until ${fmtDate(form.validUntil)}`} /></Field>
                <div className="grid gap-x-4 gap-y-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                  <Field label="Terms & Conditions"><textarea className="input min-h-[96px]" rows={4} value={form.terms} onChange={(e) => setTerms({ terms: e.target.value })} placeholder="One term per line" /></Field>
                  <Field label="Notes"><textarea className="input min-h-[96px]" rows={4} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Optional, printed on the quotation" /></Field>
                </div>
              </QSection>
            </form>
          </div>

          {/* Footer actions */}
          <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-blue-100 bg-gradient-to-r from-sky-50/80 to-blue-50/60 p-3 sm:flex sm:items-center sm:gap-3 md:px-6">
            <button type="button" className={`${BTN_SOFT} border-transparent bg-transparent text-slate-600 hover:border-blue-200 hover:text-[#0b1f3a]`} onClick={() => setConfirmReset(true)} disabled={!loaded}><RotateCcw size={15} />Reset</button>
            <button type="button" className={`${BTN_SOFT} sm:ml-auto`} onClick={onClose}>Cancel</button>
            <button type="button" className={BTN_SOFT} onClick={showPreview} disabled={previewing || !loaded}><Eye size={16} /> {previewing ? 'Preparing…' : 'Preview'}</button>
            <button type="submit" form={formId} className={`${BTN_PRIMARY} sm:px-8`} disabled={saving || !loaded}><Save size={16} />{saveLabel}</button>
          </div>
        </div>
      </div>

      {preview && (
        <PdfModal title={`Preview · ${number}`} subtitle="Not saved yet" src={preview} onClose={() => setPreview(null)}>
          <button type="button" className="btn-secondary btn-sm" onClick={() => printPdf(preview)}><Printer size={14} /> Print</button>
          <a className="btn-secondary btn-sm" href={preview} download={`${number}.pdf`}><Download size={14} /> Download</a>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setPreview(null)}><Pencil size={14} /> Keep editing</button>
          <button type="button" className="btn-primary btn-sm" onClick={() => { setPreview(null); save(); }} disabled={saving}>Save Quotation</button>
        </PdfModal>
      )}
      {confirmReset && (
        <ConfirmModal
          title="Reset this quotation?"
          message={quotationId ? 'All changes since you opened it will be undone.' : 'Everything you have filled in will be cleared.'}
          confirmLabel="Reset"
          onCancel={() => setConfirmReset(false)}
          onConfirm={reset}
        />
      )}
      {newParty && (
        <PartyForm
          defaultType="customer"
          initial={form.party ? undefined : { name: form.customerName, mobile: form.customerMobile, email: form.customerEmail, address: form.customerAddress, gstin: form.customerGstin, state: customerState, contactPerson: form.contactPerson, type: 'customer' }}
          onClose={() => setNewParty(false)}
          onSaved={async (party) => { await parties.reload(); setNewParty(false); pickParty(party._id, party); }}
        />
      )}
    </>
  );
}

// Sale lines from a quotation: the discount goes into the rate, so the sale comes to the same amount.
// Lines typed in without an item from Items are left for the item to be picked on the sale.
const saleLines = (q) => q.items.map((l) => {
  const rate = l.quantity ? l.amount / l.quantity : l.rate;
  const r2 = round2(rate);
  return { item: l.item ? String(l.item) : '', quantity: l.quantity, rate: round2(r2 * l.quantity) === round2(l.amount) ? r2 : Math.round(rate * 10000) / 10000, taxRate: l.taxRate || 0 };
});

/* ---------- The list ---------- */

// Draft / Sent past valid-until count as Expired here
const shownStatus = (q) => (isExpired(q) ? 'expired' : q.status);

const MASTERS_MAX_AGE = 5 * 60 * 1000;

// What the quotation form chooses from. Loaded once with the page and kept, so the popup opens with it ready.
function useMasters() {
  const items = useApi('/items');
  const parties = useApi('/parties');
  const units = useApi('/units');
  const businessList = useApi('/quotations/businesses');
  const loadedAt = useRef(0);
  useEffect(() => { loadedAt.current = Date.now(); }, []);
  const reload = () => {
    loadedAt.current = Date.now();
    [items, parties, units, businessList].forEach((m) => m.reload());
  };
  // On opening the form: load again (behind it) only when the lists are old or one failed to load
  const refresh = () => {
    const failed = [items, parties, units, businessList].some((m) => m.error);
    if (failed || Date.now() - loadedAt.current > MASTERS_MAX_AGE) reload();
  };
  return { items, parties, units, businessList, reload, refresh };
}

// Memoised: opening, typing in or closing the popup leaves the table behind it alone
const QuotationRows = memo(function QuotationRows({ rows, onView, onEdit, onDelete, onStatus, onConvert }) {
  return rows.map((q) => {
    const sale = saleOf(q);
    const expiredNow = isExpired(q);
    return (
      <tr key={q._id}>
        <td className="whitespace-nowrap">
          <button type="button" className="font-semibold text-slate-900 hover:text-primary-700 hover:underline" onClick={() => onView(q)}>{q.quotationNo}</button>
          {q.referenceNo && <div className="text-xs text-slate-400">Ref {q.referenceNo}</div>}
        </td>
        <td className="whitespace-nowrap">{fmtDate(q.quotationDate)}<div className={`text-xs ${expiredNow ? 'font-semibold text-rose-600' : 'text-slate-400'}`}>Valid till {fmtDate(q.validUntil)}</div></td>
        <td className="max-w-[200px]">
          <div className="truncate font-medium text-slate-800">{q.customerName}</div>
          {q.contactPerson && <div className="truncate text-xs text-slate-500">{q.contactPerson}</div>}
          {/* Narrower screens: mobile here instead of its own column */}
          {q.customerMobile && <div className="text-xs text-slate-500 2xl:hidden">{q.customerMobile}</div>}
        </td>
        <td className="hidden whitespace-nowrap 2xl:table-cell">{q.customerMobile || <span className="text-slate-300">—</span>}</td>
        <td className="max-w-[170px]">
          {q.business ? <span className="badge-blue max-w-full truncate">{q.business}</span> : <span className="text-slate-300">—</span>}
          <div className="truncate text-xs text-slate-500">{q.items.length} item{q.items.length === 1 ? '' : 's'}</div>
        </td>
        <td className="num font-semibold">{money(q.totalAmount)}{q.advanceAmount > 0 && <div className="text-xs font-normal text-slate-500">Advance {money(q.advanceAmount)}</div>}</td>
        <td className="whitespace-nowrap">
          {sale ? (
            <div className="space-y-1">
              <span className="badge-green">Accepted</span>
              <div><Link to="/sales" className="badge-violet" title="Made into this sale">Sale {sale.invoiceNo}</Link></div>
            </div>
          ) : (
            <div className="space-y-1">
              <select className={`input min-h-0 w-auto py-1 pl-2 pr-7 text-xs font-semibold ${STATUS[q.status].text}`} value={q.status} onChange={(e) => onStatus(q, e.target.value)} aria-label={`Status of ${q.quotationNo}`}>
                {STATUS_KEYS.map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
              </select>
              {expiredNow && <div><span className="badge-red">Expired</span></div>}
            </div>
          )}
        </td>
        <td>
          <div className="flex justify-end">
            {q.status === 'accepted' && !sale && <button type="button" className="icon-btn text-primary-700 hover:bg-primary-50" onClick={() => onConvert(q)} title="Convert to sale" aria-label="Convert to sale"><ArrowRightLeft size={15} /></button>}
            <button type="button" className="icon-btn" onClick={() => onView(q)} title="Preview" aria-label="Preview"><Eye size={15} /></button>
            <a href={pdfUrl(q._id, true)} className="icon-btn hover:text-primary-700" title="Download PDF" aria-label="Download PDF"><Download size={15} /></a>
            <button type="button" className="icon-btn" onClick={() => onEdit(q._id)} title="Edit" aria-label="Edit"><Pencil size={15} /></button>
            <button type="button" className="icon-btn hover:text-rose-600" onClick={() => onDelete(q)} title="Delete" aria-label="Delete"><Trash2 size={15} /></button>
          </div>
        </td>
      </tr>
    );
  });
});

export default function Quotations() {
  const [range, setRange] = useState({ from: '', to: '', preset: 'all' });
  const [statusFilter, setStatusFilter] = useState('');
  const [businessFilter, setBusinessFilter] = useState('');
  const [newestFirst, setNewestFirst] = useState(true);
  const { data, loading, error, reload } = useApi('/quotations', { from: range.from, to: range.to });
  const masters = useMasters();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  // Convert to sale: a party for someone new first (partyFor), then the sale form (saleFrom)
  const [partyFor, setPartyFor] = useState(null);
  const [saleFrom, setSaleFrom] = useState(null);

  const openForm = (id) => { masters.refresh(); setEditing(id); };
  const openFormRef = useRef(openForm);
  useEffect(() => { openFormRef.current = openForm; });
  const editRow = useCallback((id) => openFormRef.current(id), []);

  const all = data || NONE;
  const businesses = [...new Set(all.map((q) => q.business).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const term = search.trim().toLowerCase();
  const rows = useMemo(() => all
    .filter((q) => (!statusFilter || shownStatus(q) === statusFilter) && (!businessFilter || q.business === businessFilter)
      && (!term || `${q.quotationNo} ${q.referenceNo || ''} ${q.customerName} ${q.contactPerson || ''} ${q.customerMobile} ${q.business || ''} ${q.items.map((l) => l.itemName).join(' ')}`.toLowerCase().includes(term)))
    .sort((a, b) => {
      // By day, then by number within the day
      const d = toInputDate(a.quotationDate).localeCompare(toInputDate(b.quotationDate)) || a.quotationNumber - b.quotationNumber;
      return newestFirst ? -d : d;
    }), [all, statusFilter, businessFilter, term, newestFirst]);
  const sumOf = (list) => list.reduce((s, q) => s + q.totalAmount, 0);
  const open = all.filter((q) => (q.status === 'draft' || q.status === 'sent') && !isExpired(q));
  const accepted = all.filter((q) => q.status === 'accepted');
  const expired = all.filter(isExpired);
  const countOf = (key) => all.filter((q) => shownStatus(q) === key).length;

  const setStatus = useCallback(async (q, status) => {
    try {
      await api.patch(`/quotations/${q._id}/status`, { status });
      toast.success(`${q.quotationNo} marked ${STATUS[status].label}`);
      reload();
    } catch (e) {
      toast.error(e.message);
    }
  }, [reload]);

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/quotations/${deleting._id}`);
      toast.success('Quotation deleted');
      setDeleting(null);
      reload();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const startConvert = useCallback(async (q) => {
    setViewing(null);
    if (q.party) { setSaleFrom({ quotation: q, party: String(q.party._id || q.party) }); return; }
    // Someone new: use the party with the same name if there is one, else add them as a customer first
    try {
      const parties = await api.get('/parties');
      const match = parties.find((p) => p.name.trim().toLowerCase() === q.customerName.trim().toLowerCase());
      if (match) setSaleFrom({ quotation: q, party: match._id });
      else setPartyFor(q);
    } catch (e) {
      toast.error(e.message);
    }
  }, []);

  const finishConvert = async (sale) => {
    const { quotation } = saleFrom;
    setSaleFrom(null);
    try {
      await api.post(`/quotations/${quotation._id}/convert`, { sale: sale._id });
      toast.success(`${quotation.quotationNo} is now sale ${sale.invoiceNo}`);
    } catch (e) {
      toast.error(`Sale saved, but linking it to the quotation failed: ${e.message}`);
    }
    reload();
    masters.reload();
  };

  const pills = [['', 'All', all.length], ...STATUS_KEYS.map((k) => [k, STATUS[k].label, countOf(k)]), ['expired', 'Expired', countOf('expired')]];

  return (
    <>
      <PageHeader title="Quotation Maker" subtitle="Quotations for RTO Sarthi, CrusherBook, API and Brick Kiln">
        <button type="button" className="btn-primary" onClick={() => openForm('new')}><Plus size={16} /> Create Quotation</button>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={FilePenLine} label="Total quoted" value={money(sumOf(all))} hint={`${all.length} quotations`} tone="blue" />
        <StatCard icon={Send} label="Waiting for reply" value={money(sumOf(open))} hint={`${open.length} draft / sent`} tone={open.length ? 'orange' : 'slate'} />
        <StatCard icon={CheckCircle2} label="Accepted" value={money(sumOf(accepted))} hint={`${accepted.length} accepted`} tone="green" />
        <StatCard icon={Clock} label="Expired" value={money(sumOf(expired))} hint={`${expired.length} past valid-until`} tone={expired.length ? 'red' : 'slate'} />
      </div>

      <div className="mb-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:max-w-xs">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search number, party, mobile, product" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="input w-auto min-h-0 py-2 text-sm" value={businessFilter} onChange={(e) => setBusinessFilter(e.target.value)} aria-label="Filter by product / business">
            <option value="">All products</option>
            {businesses.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setNewestFirst((v) => !v)} title="Sort by date">
            {newestFirst ? <ArrowDownWideNarrow size={14} /> : <ArrowUpNarrowWide size={14} />} {newestFirst ? 'Newest first' : 'Oldest first'}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap rounded-lg bg-slate-100 p-0.5">
            {pills.map(([key, label, count]) => (
              <button key={key || 'all'} type="button" onClick={() => setStatusFilter(key)} className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${statusFilter === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                {label} <span className="text-slate-400">{count}</span>
              </button>
            ))}
          </div>
          <DateFilter value={range} onChange={setRange} />
        </div>
      </div>

      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Quotation No</th><th>Date</th><th>Party</th><th className="hidden 2xl:table-cell">Mobile</th><th>Product / Business</th><th className="num">Grand Total</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            <QuotationRows rows={rows} onView={setViewing} onEdit={editRow} onDelete={setDeleting} onStatus={setStatus} onConvert={startConvert} />
          </tbody>
        </table>
        {!loading && !rows.length && (
          <Empty text={all.length ? 'No quotations match these filters' : 'No quotations yet'}>
            {!all.length && <button type="button" className="btn-primary btn-sm" onClick={() => openForm('new')}><Plus size={14} /> Create Quotation</button>}
          </Empty>
        )}
      </div>

      {/* Popups open inside this wrapper, which is always here: adding one straight after the table
          makes the browser work out the style of every table cell again */}
      <div className="contents">
        {editing && <QuotationForm quotationId={editing === 'new' ? null : editing} masters={masters} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); masters.parties.reload(); }} />}
        {viewing && (
          <PdfModal title={`Quotation ${viewing.quotationNo}`} subtitle={`${viewing.customerName}${viewing.business ? ` · ${viewing.business}` : ''} · ${money(viewing.totalAmount)}`} src={pdfUrl(viewing._id)} onClose={() => setViewing(null)}>
            <button type="button" className="btn-secondary btn-sm" onClick={() => printPdf(pdfUrl(viewing._id))}><Printer size={14} /> Print</button>
            <a className="btn-secondary btn-sm" href={pdfUrl(viewing._id, true)}><Download size={14} /> Download PDF</a>
            <button type="button" className="btn-secondary btn-sm" onClick={() => { openForm(viewing._id); setViewing(null); }}><Pencil size={14} /> Edit</button>
            {viewing.status === 'accepted' && !saleOf(viewing) && <button type="button" className="btn-primary btn-sm" onClick={() => startConvert(viewing)}><ArrowRightLeft size={14} /> Convert to Sale</button>}
          </PdfModal>
        )}
        {deleting && (
          <ConfirmModal
            title={`Delete ${deleting.quotationNo}?`}
            message={`This quotation for ${deleting.customerName} (${money(deleting.totalAmount)}) will be deleted.${saleOf(deleting) ? ` Sale ${saleOf(deleting).invoiceNo} made from it stays.` : ''}`}
            onCancel={() => setDeleting(null)}
            onConfirm={remove}
            busy={busy}
          />
        )}
        {partyFor && (
          <PartyForm
            defaultType="customer"
            initial={{ name: partyFor.customerName, mobile: partyFor.customerMobile, email: partyFor.customerEmail, address: partyFor.customerAddress, gstin: partyFor.customerGstin, state: partyFor.customerState, contactPerson: partyFor.contactPerson, type: 'customer' }}
            onClose={() => setPartyFor(null)}
            onSaved={(party) => { const q = partyFor; setPartyFor(null); masters.parties.reload(); toast.info(`${party.name} added to parties`); setSaleFrom({ quotation: q, party: party._id }); }}
          />
        )}
        {saleFrom && (
          <VoucherForm
            kind="sale"
            voucherId={null}
            prefill={{
              party: saleFrom.party,
              isGst: saleFrom.quotation.items.some((l) => l.taxRate > 0),
              notes: `From quotation ${saleFrom.quotation.quotationNo}`,
              lines: saleLines(saleFrom.quotation),
            }}
            onClose={() => { setSaleFrom(null); masters.reload(); }}
            onSaved={finishConvert}
          />
        )}
      </div>
    </>
  );
}
