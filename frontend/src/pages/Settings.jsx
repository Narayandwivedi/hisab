import { useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { Pencil, Building2, Landmark, ImagePlus, Trash2, QrCode } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Field } from '../components/ui';
import UpiQr from '../components/UpiQr';
import StateSelect from '../components/StateSelect';
import { stateLabel, stateOfGstin } from '../utils/gstStates';

const FIELDS = ['name', 'email', 'address', 'gstin', 'state', 'logo', 'accountHolder', 'bankName', 'accountNumber', 'ifsc', 'upiId'];
const fromUser = (user) => Object.fromEntries(FIELDS.map((f) => [f, user?.[f] || '']));

// Shrinks a picked image to at most 400 px so it stays small in the profile (and on every invoice)
const readLogo = (file) => new Promise((resolve, reject) => {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { reject(new Error('Pick a PNG, JPG or WebP image')); return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 400 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    // PNG keeps a transparent background; fall back to JPG if that is too big
    let data = canvas.toDataURL('image/png');
    if (data.length > 600000) data = canvas.toDataURL('image/jpeg', 0.85);
    resolve(data);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image')); };
  img.src = url;
});

const Row = ({ label, value }) => (
  <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4">
    <dt className="w-36 shrink-0 text-xs font-semibold text-slate-500">{label}</dt>
    <dd className={`whitespace-pre-line text-sm ${value ? 'text-slate-900' : 'text-slate-400'}`}>{value || 'Not added'}</dd>
  </div>
);

export default function Settings() {
  const { user, updateProfile } = useAuth();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(fromUser(user));
  const [saving, setSaving] = useState(false);
  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const fileRef = useRef(null);
  const pickLogo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const logo = await readLogo(file);
      setForm((f) => ({ ...f, logo }));
    } catch (err) {
      toast.error(err.message);
    }
  };

  const startEdit = () => {
    setForm(fromUser(user));
    setEditing(true);
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({ ...form, gstin: form.gstin.trim().toUpperCase() });
      toast.success('Profile saved');
      setEditing(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <>
        <PageHeader title="Settings" subtitle="Your business profile. It is printed on every invoice.">
          <button type="button" className="btn-primary" onClick={startEdit}><Pencil size={15} /> Edit profile</button>
        </PageHeader>
        <div className="grid max-w-3xl gap-4">
          <div className="card">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Building2 size={16} className="text-primary-600" /> Business</h2>
              {user?.logo ? <img src={user.logo} alt="Logo" className="h-14 max-w-[160px] object-contain" /> : <span className="text-xs text-slate-400">No logo</span>}
            </div>
            <dl className="divide-y divide-slate-100">
              <Row label="Business name" value={user?.name} />
              <Row label="Mobile" value={user?.mobile} />
              <Row label="Email" value={user?.email} />
              <Row label="GSTIN" value={user?.gstin} />
              <Row label="State" value={stateLabel(user?.state)} />
              <Row label="Address" value={user?.address} />
            </dl>
          </div>
          <div className="card">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-900"><Landmark size={16} className="text-primary-600" /> Bank details on invoices</h2>
            <dl className="divide-y divide-slate-100">
              <Row label="Account holder" value={user?.accountHolder} />
              <Row label="Bank name" value={user?.bankName} />
              <Row label="Account number" value={user?.accountNumber} />
              <Row label="IFSC" value={user?.ifsc} />
              <Row label="UPI ID" value={user?.upiId} />
            </dl>
          </div>
          <div className="card">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-900"><QrCode size={16} className="text-primary-600" /> UPI QR on invoices</h2>
            {user?.upiId ? (
              <div className="flex items-center gap-4">
                <UpiQr upiId={user.upiId} name={user.name} size={120} className="rounded-lg ring-1 ring-slate-200" />
                <p className="text-sm text-slate-600">Customers scan this with any UPI app to pay <b>{user.upiId}</b>. On each invoice the QR also fills in the amount due.</p>
              </div>
            ) : <p className="text-sm text-slate-400">Add your UPI ID to print a pay-by-QR code on every invoice.</p>}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Edit profile" subtitle="Your business details, printed on invoices" />
      <form onSubmit={save} className="card max-w-3xl space-y-4">
        <Field label="Logo" hint="PNG, JPG or WebP. Shown at the top of your invoices.">
          <div className="flex items-center gap-3">
            <div className="flex h-20 w-32 items-center justify-center rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200">
              {form.logo ? <img src={form.logo} alt="Logo" className="max-h-16 max-w-[7.5rem] object-contain" /> : <ImagePlus size={22} className="text-slate-300" />}
            </div>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickLogo} />
            <button type="button" className="btn-secondary btn-sm" onClick={() => fileRef.current?.click()}><ImagePlus size={14} /> {form.logo ? 'Change' : 'Upload logo'}</button>
            {form.logo && <button type="button" className="btn-secondary btn-sm hover:text-rose-600" onClick={() => setForm({ ...form, logo: '' })}><Trash2 size={14} /> Remove</button>}
          </div>
        </Field>
        <Field label="Business name" required><input className="input" name="name" value={form.name} onChange={set} required autoFocus /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mobile" hint="Used to sign in, can't be changed"><input className="input" value={user?.mobile || ''} disabled /></Field>
          <Field label="Email"><input className="input" type="email" name="email" value={form.email} onChange={set} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Your GSTIN" hint="15 characters. Shown on GST invoices.">
            <input
              className="input uppercase"
              name="gstin"
              value={form.gstin}
              onChange={(e) => {
                const gstin = e.target.value.toUpperCase();
                setForm((f) => ({ ...f, gstin, state: stateOfGstin(gstin) || f.state }));
              }}
              maxLength={15}
              placeholder="e.g. 22AAAAA0000A1Z5"
            />
          </Field>
          <Field label="Your state" required hint={stateOfGstin(form.gstin) ? 'Set by your GSTIN' : 'Same state as the customer: CGST + SGST. Other states: IGST.'}>
            <StateSelect value={form.state} onChange={(state) => setForm((f) => ({ ...f, state }))} locked={Boolean(stateOfGstin(form.gstin))} required />
          </Field>
        </div>
        <Field label="Address"><textarea className="input" rows={3} name="address" value={form.address} onChange={set} /></Field>

        <div className="border-t border-slate-200 pt-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Bank details (optional, printed on invoices)</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Account holder name"><input className="input" name="accountHolder" value={form.accountHolder} onChange={set} placeholder="Name on the bank account" /></Field>
            <Field label="Bank name"><input className="input" name="bankName" value={form.bankName} onChange={set} /></Field>
            <Field label="Account number"><input className="input" name="accountNumber" value={form.accountNumber} onChange={set} inputMode="numeric" /></Field>
            <Field label="IFSC"><input className="input uppercase" name="ifsc" value={form.ifsc} onChange={set} /></Field>
            <Field label="UPI ID" hint="A pay-by-QR code is printed on invoices"><input className="input" name="upiId" value={form.upiId} onChange={set} placeholder="name@bank" /></Field>
          </div>
          {/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(form.upiId.trim()) && (
            <div className="mt-3 flex items-center gap-3">
              <UpiQr upiId={form.upiId.trim()} name={form.name} size={96} className="rounded-lg ring-1 ring-slate-200" />
              <p className="text-xs text-slate-500">Scan with your phone to check it opens your UPI app with the right name.</p>
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
          <button type="button" className="btn-secondary" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
        </div>
      </form>
    </>
  );
}
