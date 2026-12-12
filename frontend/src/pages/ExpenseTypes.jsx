import { useState } from 'react';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, Search } from 'lucide-react';
import api from '../utils/api';
import { money } from '../utils/format';
import { useApi, PageHeader, FormModal, ConfirmModal, Empty, Field } from '../components/ui';

export function ExpenseTypeForm({ initial, onClose, onSaved }) {
  const [form, setForm] = useState({ name: initial?.name || '', description: initial?.description || '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const saved = initial?._id ? await api.put(`/expense-types/${initial._id}`, form) : await api.post('/expense-types', form);
      toast.success('Expense type saved');
      onSaved(saved);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal title={initial?._id ? 'Edit Expense Type' : 'New Expense Type'} subtitle="A head you spend on" onClose={onClose} onSubmit={save} saving={saving} error={error} maxWidth="max-w-md">
      <Field label="Name" required hint="e.g. Hosting & Servers, Domains, Salaries">
        <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus required />
      </Field>
      <Field label="Description">
        <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </Field>
    </FormModal>
  );
}

export default function ExpenseTypes() {
  const { data, loading, error, reload } = useApi('/expense-types');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const rows = (data || []).filter((t) => `${t.name} ${t.description}`.toLowerCase().includes(search.toLowerCase()));

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/expense-types/${deleting._id}`);
      toast.success('Expense type deleted');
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
      <PageHeader title="Expense Types" subtitle="Heads your expenses are grouped under">
        <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={16} /> New Type</button>
      </PageHeader>
      <div className="relative mb-3 max-w-xs">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" placeholder="Search types" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="table-wrap">
        <table className="table min-w-[520px]">
          <thead><tr><th>Type</th><th>Description</th><th className="num">Entries</th><th className="num">Total spent</th><th className="w-20" /></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t._id}>
                <td className="font-semibold text-slate-900">{t.name}</td>
                <td className="text-xs text-slate-500">{t.description}</td>
                <td className="num">{t.entryCount || <span className="text-slate-300">—</span>}</td>
                <td className="num font-semibold">{t.totalSpent ? money(t.totalSpent) : <span className="font-normal text-slate-300">—</span>}</td>
                <td>
                  <div className="flex justify-end">
                    <button type="button" className="icon-btn" onClick={() => setEditing(t)} aria-label="Edit"><Pencil size={15} /></button>
                    <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(t)} aria-label="Delete"><Trash2 size={15} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !rows.length && <Empty text="No expense types found" />}
      </div>
      {editing && <ExpenseTypeForm initial={editing._id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {deleting && <ConfirmModal title="Delete expense type?" message={`"${deleting.name}" will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}
