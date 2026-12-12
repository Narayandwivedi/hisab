import { useState } from 'react';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, Search, Ruler } from 'lucide-react';
import api from '../utils/api';
import { useApi, PageHeader, FormModal, ConfirmModal, Empty, Field } from '../components/ui';

export function UnitForm({ initial, onClose, onSaved }) {
  const [form, setForm] = useState({ name: initial?.name || '', description: initial?.description || '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const saved = initial?._id ? await api.put(`/units/${initial._id}`, form) : await api.post('/units', form);
      toast.success(initial?._id ? 'Unit updated' : 'Unit added');
      onSaved(saved);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal title={initial?._id ? 'Edit Unit' : 'New Unit'} subtitle="What one quantity of an item means" onClose={onClose} onSubmit={save} saving={saving} error={error} maxWidth="max-w-md">
      <Field label="Unit name" required hint="e.g. API call, Licence, Month, User, GB">
        <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus required />
      </Field>
      <Field label="Description">
        <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g. One copy of our software" />
      </Field>
      {initial?._id && initial.itemCount > 0 && (
        <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700">Renaming also changes it on the {initial.itemCount} item{initial.itemCount > 1 ? 's' : ''} using it. Old bills keep the old name.</p>
      )}
    </FormModal>
  );
}

export default function Units() {
  const { data, loading, error, reload } = useApi('/units');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const rows = (data || []).filter((u) => `${u.name} ${u.description}`.toLowerCase().includes(search.toLowerCase()));

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/units/${deleting._id}`);
      toast.success('Unit deleted');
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
      <PageHeader title="Units" subtitle="How you count what you sell: per API call, per licence, per month…">
        <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={16} /> New Unit</button>
      </PageHeader>
      <div className="relative mb-3 max-w-xs">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" placeholder="Search units" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      <div className="table-wrap">
        <table className="table min-w-[480px]">
          <thead><tr><th>Unit</th><th>Description</th><th className="num">Items using it</th><th className="w-20" /></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u._id}>
                <td className="font-semibold text-slate-900">{u.name}</td>
                <td className="text-xs text-slate-500">{u.description}</td>
                <td className="num">{u.itemCount ? <span className="badge-blue">{u.itemCount}</span> : <span className="text-xs text-slate-400">—</span>}</td>
                <td>
                  <div className="flex justify-end">
                    <button type="button" className="icon-btn" onClick={() => setEditing(u)} aria-label="Edit"><Pencil size={15} /></button>
                    <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDeleting(u)} aria-label="Delete"><Trash2 size={15} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !rows.length && (
          <Empty text={search ? 'No unit matches your search' : 'No units yet'}>
            {!search && <button type="button" className="btn-primary btn-sm" onClick={() => setEditing({})}><Ruler size={14} /> Add unit</button>}
          </Empty>
        )}
      </div>
      {editing && <UnitForm initial={editing._id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {deleting && <ConfirmModal title="Delete unit?" message={`"${deleting.name}" will be deleted.`} onCancel={() => setDeleting(null)} onConfirm={remove} busy={busy} />}
    </>
  );
}
