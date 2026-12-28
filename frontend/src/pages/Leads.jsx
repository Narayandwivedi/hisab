import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  Plus, Pencil, Trash2, Search, Tags, UserPlus, CheckCircle2, Sparkles, Undo2, Phone, Mail, MapPin, CalendarClock, Check, X,
} from 'lucide-react';
import api from '../utils/api';
import { fmtDate, toInputDate } from '../utils/format';
import { useApi, PageHeader, Modal, FormModal, FormSection, ConfirmModal, StatCard, Empty, Field } from '../components/ui';
import { PartyForm } from './Parties';

const optional = <span className="text-xs font-normal text-slate-400">(optional)</span>;

const TABS = [
  { key: 'lead', label: 'Leads', hint: 'Still following up' },
  { key: 'converted', label: 'Converted', hint: 'Became customers' },
  { key: 'opportunity', label: 'Opportunities', hint: 'Not now, kept for future business' },
];

const today = () => toInputDate();
const isDue = (date) => date && toInputDate(date) <= today();

/* ---------- Purpose types ---------- */

// A purpose picker with "+ New purpose type" right in the list
function PurposeSelect({ purposes, value, onChange, onAdded }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const add = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const saved = await api.post('/leads/purposes', { name });
      await onAdded?.();
      onChange(saved._id);
      setAdding(false);
      setName('');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (adding) {
    return (
      <div className="flex gap-2">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. WhatsApp API" autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') setAdding(false); }} />
        <button type="button" className="btn-primary btn-sm shrink-0" onClick={add} disabled={saving}><Check size={14} /> Add</button>
        <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => setAdding(false)} aria-label="Cancel"><X size={14} /></button>
      </div>
    );
  }
  return (
    <select className="input" value={value || ''} onChange={(e) => (e.target.value === '__new' ? setAdding(true) : onChange(e.target.value))}>
      <option value="">Not set</option>
      {(purposes || []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
      <option value="__new">+ New purpose type…</option>
    </select>
  );
}

// Add, rename and delete purpose types
function PurposeManager({ onClose, onChanged }) {
  const { data, loading, reload } = useApi('/leads/purposes');
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn, message) => {
    setBusy(true);
    try {
      await fn();
      if (message) toast.success(message);
      await reload();
      onChanged();
      return true;
    } catch (e) {
      toast.error(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e) => {
    e.preventDefault();
    if (newName.trim() && await run(() => api.post('/leads/purposes', { name: newName }), 'Purpose type added')) setNewName('');
  };
  const rename = async () => {
    if (await run(() => api.put(`/leads/purposes/${editing._id}`, { name: editing.name }), 'Purpose type renamed')) setEditing(null);
  };
  const remove = async () => {
    if (await run(() => api.delete(`/leads/purposes/${deleting._id}`), 'Purpose type deleted')) setDeleting(null);
  };

  return (
    <>
      <Modal title="Purpose Types" subtitle="What leads come to you for" onClose={onClose} maxWidth="max-w-md" footer={<button type="button" className="btn-secondary" onClick={onClose}>Done</button>}>
        <form onSubmit={add} className="mb-3 flex gap-2">
          <input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New purpose type, e.g. WhatsApp API" />
          <button type="submit" className="btn-primary shrink-0" disabled={busy || !newName.trim()}><Plus size={15} /> Add</button>
        </form>
        <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
          {(data || []).map((p) => (
            <li key={p._id} className="flex items-center gap-2 px-3 py-2">
              {editing?._id === p._id ? (
                <>
                  <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus
                    onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setEditing(null); }} />
                  <button type="button" className="icon-btn text-emerald-600" onClick={rename} disabled={busy} aria-label="Save"><Check size={16} /></button>
                  <button type="button" className="icon-btn" onClick={() => setEditing(null)} aria-label="Cancel"><X size={16} /></button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{p.name}</span>
                  <span className="text-xs text-slate-400">{p.leadCount} lead{p.leadCount === 1 ? '' : 's'}</span>
                  <button type="button" className="icon-btn" onClick={() => setEditing({ _id: p._id, name: p.name })} aria-label="Rename"><Pencil size={15} /></button>
                  <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(p)} aria-label="Delete"><Trash2 size={15} /></button>
                </>
              )}
            </li>
          ))}
          {!loading && !data?.length && <li className="px-3 py-4 text-center text-sm text-slate-400">No purpose types yet</li>}
        </ul>
      </Modal>
      {deleting && <ConfirmModal title="Delete purpose type?" message={`"${deleting.name}" will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}

/* ---------- Lead form ---------- */

const blankLead = { name: '', company: '', mobile: '', email: '', city: '', purpose: '', notes: '', leadDate: today(), followUpDate: '' };

function LeadForm({ initial, purposes, reloadPurposes, onClose, onSaved }) {
  const [form, setForm] = useState(() => (initial ? {
    ...blankLead,
    ...initial,
    purpose: initial.purpose?._id || initial.purpose || '',
    leadDate: toInputDate(initial.leadDate),
    followUpDate: initial.followUpDate ? toInputDate(initial.followUpDate) : '',
  } : blankLead));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }));

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const body = { name: form.name, company: form.company, mobile: form.mobile, email: form.email, city: form.city, purpose: form.purpose || null, notes: form.notes, leadDate: form.leadDate, followUpDate: form.followUpDate || null };
      if (initial?._id) await api.put(`/leads/${initial._id}`, body);
      else await api.post('/leads', body);
      toast.success(initial?._id ? 'Lead updated' : 'Lead added');
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal title={initial?._id ? 'Edit Lead' : 'New Lead'} subtitle="Someone who asked about your services" onClose={onClose} onSubmit={save} saving={saving} error={error} submitLabel={initial?._id ? 'Update Lead' : 'Save Lead'}>
      <FormSection number={1} title="Who" tone="blue">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Name" required><input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Person's name" autoFocus required autoComplete="off" /></Field>
          <Field label={<>Company {optional}</>}><input className="input" value={form.company} onChange={(e) => set('company', e.target.value)} placeholder="Business name" autoComplete="off" /></Field>
          <Field label="Mobile"><input className="input" type="tel" value={form.mobile} onChange={(e) => set('mobile', e.target.value.replace(/[^\d+ ]/g, ''))} inputMode="tel" maxLength={15} placeholder="10 digits" autoComplete="off" /></Field>
          <Field label={<>Email {optional}</>}><input className="input" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="name@example.com" autoComplete="off" /></Field>
          <Field label={<>City {optional}</>}><input className="input" value={form.city} onChange={(e) => set('city', e.target.value)} placeholder="e.g. Raipur" autoComplete="off" /></Field>
          <Field label="Date" required><input type="date" className="input" value={form.leadDate} onChange={(e) => set('leadDate', e.target.value)} required /></Field>
        </div>
      </FormSection>
      <FormSection number={2} title="Why they came" tone="indigo" hint="The purpose type lets you filter leads later.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Purpose type"><PurposeSelect purposes={purposes} value={form.purpose} onChange={(v) => set('purpose', v)} onAdded={reloadPurposes} /></Field>
          <Field label={<>Follow up on {optional}</>}><input type="date" className="input" value={form.followUpDate} onChange={(e) => set('followUpDate', e.target.value)} /></Field>
        </div>
        <Field label={<>Notes {optional}</>}>
          <textarea className="input min-h-[80px]" value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="What they need, budget, what you told them…" />
        </Field>
      </FormSection>
    </FormModal>
  );
}

/* ---------- Moving a lead ---------- */

// Move to Opportunities (or back to Leads): optional note and follow-up date
function MoveForm({ lead, status, onClose, onSaved }) {
  const [note, setNote] = useState('');
  const [followUpDate, setFollowUpDate] = useState(lead.followUpDate ? toInputDate(lead.followUpDate) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const toOpportunity = status === 'opportunity';

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await api.patch(`/leads/${lead._id}/status`, { status, note, followUpDate: followUpDate || null });
      toast.success(toOpportunity ? 'Moved to Opportunities' : 'Moved back to Leads');
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal
      title={toOpportunity ? 'Move to Opportunities' : 'Back to Leads'}
      subtitle={lead.name}
      onClose={onClose}
      onSubmit={save}
      saving={saving}
      error={error}
      maxWidth="max-w-md"
      submitLabel={toOpportunity ? 'Move to Opportunities' : 'Move to Leads'}
    >
      <p className="text-sm text-slate-600">
        {toOpportunity
          ? 'Not converting now. It stays in Opportunities so you can come back to it for future business.'
          : 'Start following up on this lead again.'}
      </p>
      <Field label={<>{toOpportunity ? 'Why not now' : 'Note'} {optional}</>}>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={toOpportunity ? 'e.g. Budget next quarter' : 'e.g. Called again, interested now'} autoFocus />
      </Field>
      <Field label={<>Follow up on {optional}</>} hint="You'll see it marked when the date comes">
        <input type="date" className="input" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} />
      </Field>
    </FormModal>
  );
}

// Convert: make a new customer from the lead, or link one that already exists
function ConvertForm({ lead, onClose, onSaved }) {
  const parties = useApi('/parties');
  const [mode, setMode] = useState(lead.party ? 'existing' : 'new');
  const [party, setParty] = useState(lead.party?._id || '');
  const [newParty, setNewParty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const customers = (parties.data || []).filter((p) => p.type !== 'supplier' || p._id === party);

  const convert = async (partyId) => {
    setSaving(true);
    setError('');
    try {
      await api.patch(`/leads/${lead._id}/status`, { status: 'converted', party: partyId });
      toast.success(`${lead.name} converted to a customer`);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    if (mode === 'new') setNewParty(true);
    else if (!party) setError('Choose the customer');
    else convert(party);
  };

  if (newParty) {
    return (
      <PartyForm
        initial={{ name: lead.company || lead.name, mobile: lead.mobile, email: lead.email, city: lead.city, type: 'customer' }}
        onClose={() => setNewParty(false)}
        onSaved={(saved) => { setNewParty(false); convert(saved._id); }}
      />
    );
  }

  return (
    <FormModal title="Convert to Customer" subtitle={lead.name} onClose={onClose} onSubmit={submit} saving={saving} error={error} maxWidth="max-w-md" submitLabel={mode === 'new' ? 'Next: customer details' : 'Convert'}>
      <div className="grid grid-cols-2 gap-2">
        {[['new', 'New customer', 'Add them to Parties'], ['existing', 'Existing customer', 'Already in Parties']].map(([key, label, hint]) => (
          <button key={key} type="button" onClick={() => setMode(key)} aria-pressed={mode === key}
            className={`rounded-lg border px-3 py-2 text-left transition ${mode === key ? 'border-primary-600 bg-primary-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}>
            <span className="block text-sm font-semibold">{label}</span>
            <span className={`block text-[11px] ${mode === key ? 'text-primary-100' : 'text-slate-400'}`}>{hint}</span>
          </button>
        ))}
      </div>
      {mode === 'existing' && (
        <Field label="Customer" required>
          <select className="input" value={party} onChange={(e) => setParty(e.target.value)}>
            <option value="">Select customer</option>
            {customers.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          </select>
        </Field>
      )}
      {mode === 'new' && <p className="text-xs text-slate-500">Next, the Add Party form opens with the lead's name, mobile, email and city filled in.</p>}
    </FormModal>
  );
}

/* ---------- A party you're not dealing with now -> Opportunities (used on Parties) ---------- */

export function PartyToOpportunity({ party, onClose, onSaved }) {
  const purposes = useApi('/leads/purposes');
  const [form, setForm] = useState({ purpose: '', note: '', followUpDate: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await api.post(`/leads/from-party/${party._id}`, { purpose: form.purpose || null, note: form.note, followUpDate: form.followUpDate || null });
      toast.success(`${party.name} moved to Opportunities`);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal title="Move to Opportunities" subtitle={party.name} onClose={onClose} onSubmit={save} saving={saving} error={error} maxWidth="max-w-md" submitLabel="Move to Opportunities">
      <p className="text-sm text-slate-600">Not doing business with them now? Keep them in Lead Management → Opportunities for future business. The party and its entries stay as they are.</p>
      <Field label="Purpose type"><PurposeSelect purposes={purposes.data} value={form.purpose} onChange={(v) => setForm({ ...form, purpose: v })} onAdded={purposes.reload} /></Field>
      <Field label={<>Note {optional}</>}><input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. May need a website next year" /></Field>
      <Field label={<>Follow up on {optional}</>}><input type="date" className="input" value={form.followUpDate} onChange={(e) => setForm({ ...form, followUpDate: e.target.value })} /></Field>
    </FormModal>
  );
}

/* ---------- Page ---------- */

export default function Leads() {
  const { data, loading, error, reload } = useApi('/leads');
  const purposes = useApi('/leads/purposes');
  const [tab, setTab] = useState('lead');
  const [purposeFilter, setPurposeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [moving, setMoving] = useState(null);
  const [converting, setConverting] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [managePurposes, setManagePurposes] = useState(false);
  const [busy, setBusy] = useState(false);

  const all = data || [];
  const q = search.trim().toLowerCase();
  // Purpose and search apply to every tab, so the counts follow the filter
  const filtered = all.filter((l) => (!purposeFilter || (purposeFilter === 'none' ? !l.purpose : l.purpose?._id === purposeFilter))
    && (!q || `${l.name} ${l.company} ${l.mobile} ${l.email} ${l.city} ${l.notes}`.toLowerCase().includes(q)));
  const counts = Object.fromEntries(TABS.map((t) => [t.key, filtered.filter((l) => l.status === t.key).length]));
  const rows = filtered
    .filter((l) => l.status === tab)
    // Follow-ups that are due come first
    .sort((a, b) => (isDue(b.followUpDate) - isDue(a.followUpDate)) || new Date(b.leadDate) - new Date(a.leadDate));
  const closed = counts.converted + counts.opportunity;
  const rate = closed + counts.lead > 0 ? Math.round((counts.converted / (closed + counts.lead)) * 100) : 0;
  const due = filtered.filter((l) => l.status !== 'converted' && isDue(l.followUpDate)).length;

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/leads/${deleting._id}`);
      toast.success('Lead deleted');
      setDeleting(null);
      reload();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const done = (close) => () => { close(null); reload(); purposes.reload(); };

  return (
    <>
      <PageHeader title="Lead Management" subtitle="Leads, the ones that became customers, and opportunities for future business">
        <button type="button" className="btn-secondary" onClick={() => setManagePurposes(true)}><Tags size={16} /> Purpose types</button>
        <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={16} /> New lead</button>
      </PageHeader>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={UserPlus} label="Leads" value={counts.lead} hint="Still following up" tone="blue" />
        <StatCard icon={CheckCircle2} label="Converted" value={counts.converted} hint={`${rate}% of all leads`} tone="green" />
        <StatCard icon={Sparkles} label="Opportunities" value={counts.opportunity} hint="For future business" tone="violet" />
        <StatCard icon={CalendarClock} label="Follow-ups due" value={due} hint="Today or earlier" tone={due ? 'orange' : 'slate'} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-slate-100 p-0.5">
          {TABS.map((t) => (
            <button key={t.key} type="button" onClick={() => setTab(t.key)} title={t.hint}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold transition ${tab === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
              {t.label} <span className="ml-0.5 text-xs font-medium text-slate-400">{counts[t.key]}</span>
            </button>
          ))}
        </div>
        <select className="input w-auto" value={purposeFilter} onChange={(e) => setPurposeFilter(e.target.value)} aria-label="Purpose type">
          <option value="">All purposes</option>
          {(purposes.data || []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          <option value="none">Purpose not set</option>
        </select>
        <div className="relative w-full max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search name, mobile, notes" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="table-wrap">
        <table className="table min-w-[760px]">
          <thead>
            <tr>
              <th>Lead</th><th>Contact</th><th>Purpose</th><th>Notes</th>
              <th>{tab === 'converted' ? 'Converted' : tab === 'opportunity' ? 'Follow up' : 'Date / follow up'}</th>
              <th className="w-40" />
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l._id}>
                <td>
                  <div className="font-semibold text-slate-900">{l.name}</div>
                  {l.company && <div className="text-xs text-slate-500">{l.company}</div>}
                  {l.party && <Link to={`/parties/${l.party._id}`} className="text-[11px] font-semibold text-primary-700 hover:underline">Customer: {l.party.name}</Link>}
                </td>
                <td className="text-xs text-slate-600">
                  {l.mobile && <a href={`tel:${l.mobile}`} className="flex items-center gap-1 hover:text-primary-700"><Phone size={12} /> {l.mobile}</a>}
                  {l.email && <a href={`mailto:${l.email}`} className="flex items-center gap-1 hover:text-primary-700"><Mail size={12} /> {l.email}</a>}
                  {l.city && <span className="flex items-center gap-1"><MapPin size={12} /> {l.city}</span>}
                  {!l.mobile && !l.email && !l.city && <span className="text-slate-300">—</span>}
                </td>
                <td>{l.purpose ? <span className="badge-violet">{l.purpose.name}</span> : <span className="text-xs text-slate-300">—</span>}</td>
                <td className="max-w-[240px] whitespace-pre-line text-xs text-slate-500"><div className="line-clamp-3">{l.notes || '—'}</div></td>
                <td className="whitespace-nowrap text-xs">
                  {tab === 'converted' ? (
                    <span className="text-slate-600">{fmtDate(l.statusDate)}</span>
                  ) : (
                    <>
                      {tab === 'lead' && <div className="text-slate-600">{fmtDate(l.leadDate)}</div>}
                      {l.followUpDate
                        ? <div className={isDue(l.followUpDate) ? 'font-semibold text-amber-700' : 'text-slate-500'}>{isDue(l.followUpDate) ? 'Due ' : 'Follow up '}{fmtDate(l.followUpDate)}</div>
                        : tab === 'opportunity' && <span className="text-slate-300">—</span>}
                    </>
                  )}
                </td>
                <td>
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    {l.status !== 'converted' && (
                      <button type="button" className="btn-sm rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100" onClick={() => setConverting(l)}>
                        <CheckCircle2 size={13} className="mr-1 inline" />Convert
                      </button>
                    )}
                    {l.status === 'lead' && (
                      <button type="button" className="icon-btn hover:text-indigo-600" title="Not converting: move to Opportunities" aria-label="Move to Opportunities" onClick={() => setMoving({ lead: l, status: 'opportunity' })}><Sparkles size={15} /></button>
                    )}
                    {l.status !== 'lead' && (
                      <button type="button" className="icon-btn" title="Back to Leads" aria-label="Back to Leads" onClick={() => setMoving({ lead: l, status: 'lead' })}><Undo2 size={15} /></button>
                    )}
                    <button type="button" className="icon-btn" onClick={() => setEditing(l)} aria-label="Edit"><Pencil size={15} /></button>
                    <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(l)} aria-label="Delete"><Trash2 size={15} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !rows.length && (
          <Empty text={tab === 'lead' ? 'No leads here. Add one when someone asks about your services.' : tab === 'converted' ? 'No converted leads yet' : 'No opportunities yet. Leads that don’t convert now can be kept here.'}>
            {tab === 'lead' && <button type="button" className="btn-primary btn-sm" onClick={() => setEditing({})}><Plus size={14} /> New lead</button>}
          </Empty>
        )}
      </div>

      {editing && <LeadForm initial={editing._id ? editing : null} purposes={purposes.data} reloadPurposes={purposes.reload} onClose={() => setEditing(null)} onSaved={done(setEditing)} />}
      {moving && <MoveForm lead={moving.lead} status={moving.status} onClose={() => setMoving(null)} onSaved={done(setMoving)} />}
      {converting && <ConvertForm lead={converting} onClose={() => setConverting(null)} onSaved={() => { setConverting(null); setTab('converted'); reload(); }} />}
      {managePurposes && <PurposeManager onClose={() => setManagePurposes(false)} onChanged={() => { purposes.reload(); reload(); }} />}
      {deleting && <ConfirmModal title="Delete lead?" message={`"${deleting.name}" will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}
