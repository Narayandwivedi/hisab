import { useState } from 'react';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, Search, Copy, Check, Eye, EyeOff, Pin, StickyNote } from 'lucide-react';
import api from '../utils/api';
import { useApi, PageHeader, FormModal, ConfirmModal, Empty, Field } from '../components/ui';

// Labels whose value is hidden until the eye is pressed (it still copies without showing)
const SECRET = /pass|pwd|pin\b|otp|secret|token|key|cvv/i;

// "id : api29" → { label: 'id', value: 'api29' }. A line without ":" is plain text.
const parseLine = (line) => {
  const at = line.indexOf(':');
  // "https://..." is a value, not a label
  if (at <= 0 || /^\s*https?$/i.test(line.slice(0, at))) return { value: line.trim() };
  return { label: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
};

// The Clipboard API needs https (or localhost); on a phone over the LAN fall back to the old way
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    el.remove();
  }
}

function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    await copyText(text);
    setDone(true);
    setTimeout(() => setDone(false), 1200);
  };
  return (
    <button type="button" className={`icon-btn shrink-0 ${done ? 'text-emerald-600' : 'hover:text-primary-600'}`} onClick={copy} aria-label={label} title={label}>
      {done ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}

function NoteLine({ line }) {
  const { label, value } = parseLine(line);
  const secret = label && SECRET.test(label);
  const [shown, setShown] = useState(false);
  if (!value) return label ? <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p> : <div className="h-2" />;
  return (
    <div className="group flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50">
      {label && <span className="w-24 shrink-0 truncate text-xs font-medium text-slate-500" title={label}>{label}</span>}
      <span className={`min-w-0 flex-1 break-all text-sm text-slate-900 ${label ? 'font-mono' : ''}`}>
        {secret && !shown ? '••••••••' : value}
      </span>
      {secret && (
        <button type="button" className="icon-btn shrink-0" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide' : 'Show'} title={shown ? 'Hide' : 'Show'}>
          {shown ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      )}
      <CopyButton text={value} label={label ? `Copy ${label}` : 'Copy'} />
    </div>
  );
}

function NoteForm({ initial, onClose, onSaved }) {
  const [form, setForm] = useState({ title: initial?.title || '', body: initial?.body || '', pinned: initial?.pinned || false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const saved = initial?._id ? await api.put(`/notes/${initial._id}`, form) : await api.post('/notes', form);
      toast.success(initial?._id ? 'Note updated' : 'Note saved');
      onSaved(saved);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal title={initial?._id ? 'Edit Note' : 'New Note'} subtitle="Write one thing per line as  name : value  to get a copy button for it" onClose={onClose} onSubmit={save} saving={saving} error={error} maxWidth="max-w-lg">
      <Field label="Note name" required hint="e.g. IDSPay login credential">
        <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus required />
      </Field>
      <Field label="Note" hint="Values of lines named pass / password / pin / otp / key stay hidden until you press the eye">
        <textarea
          className="input min-h-[200px] font-mono text-sm"
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.target.value })}
          placeholder={'url : https://idspay.in/login\nid : api29\npass : 123456'}
          spellCheck={false}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} />
        Pin to the top
      </label>
    </FormModal>
  );
}

export default function Notes() {
  const { data, loading, error, reload } = useApi('/notes');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  // Every word typed must be in the name or the note ("idspay pass" finds the IDSPay note)
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const notes = (data || []).filter((n) => {
    const text = `${n.title}\n${n.body}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/notes/${deleting._id}`);
      toast.success('Note deleted');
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
      <PageHeader title="Notes" subtitle="Logins, IDs and anything else you need to copy quickly">
        <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={16} /> New Note</button>
      </PageHeader>
      <div className="relative mb-4 max-w-md">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" placeholder="Search notes, e.g. idspay" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {notes.map((n) => (
          <div key={n._id} className="card flex flex-col p-4">
            <div className="mb-2 flex items-start gap-2">
              {n.pinned && <Pin size={14} className="mt-1 shrink-0 text-amber-500" />}
              <h2 className="min-w-0 flex-1 break-words font-semibold text-slate-900">{n.title}</h2>
              <div className="flex shrink-0">
                <CopyButton text={`${n.title}\n${n.body}`} label="Copy whole note" />
                <button type="button" className="icon-btn" onClick={() => setEditing(n)} aria-label="Edit" title="Edit"><Pencil size={15} /></button>
                <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(n)} aria-label="Delete" title="Delete"><Trash2 size={15} /></button>
              </div>
            </div>
            <div className="-mx-2 flex-1">
              {n.body.split('\n').map((line, i) => <NoteLine key={i} line={line} />)}
            </div>
            <p className="mt-2 text-[11px] text-slate-400">Updated {new Date(n.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
          </div>
        ))}
      </div>
      {!loading && !notes.length && (
        <div className="table-wrap">
          <Empty text={search ? 'No note matches your search' : 'No notes yet'}>
            {!search && <button type="button" className="btn-primary btn-sm" onClick={() => setEditing({})}><StickyNote size={14} /> Add note</button>}
          </Empty>
        </div>
      )}
      {editing && <NoteForm initial={editing._id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {deleting && <ConfirmModal title="Delete note?" message={`"${deleting.title}" will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}
