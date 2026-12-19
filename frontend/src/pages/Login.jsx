import { useState } from 'react';
import { Code2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', mobile: '', email: '', password: '', login: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'login') await login(form.login, form.password);
      else {
        await register({ name: form.name, mobile: form.mobile, email: form.email, password: form.password });
        // Back to Sign in with the new mobile number ready; only the password is left to type
        setForm({ name: '', mobile: '', email: '', password: '', login: form.mobile.trim() });
        setMode('login');
        setNotice('Account created. Sign in with your password.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 via-primary-50 to-slate-100 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-600 to-primary-800 text-white shadow-lg shadow-primary-700/30"><Code2 size={26} /></span>
          <h1 className="text-xl font-bold text-slate-900">Expense Management</h1>
          <p className="text-sm text-slate-500">Purchases, sales and money for your software business</p>
        </div>
        <form onSubmit={submit} className="card space-y-4">
          <div className="flex rounded-lg bg-slate-100 p-1">
            {[['login', 'Sign in'], ['register', 'Create account']].map(([key, label]) => (
              <button key={key} type="button" onClick={() => { setMode(key); setError(''); setNotice(''); }} className={`flex-1 rounded-md py-1.5 text-sm font-semibold ${mode === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{label}</button>
            ))}
          </div>
          {notice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}
          {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          {mode === 'login' ? (
            <div>
              <label className="label">Mobile number or email</label>
              <input className="input" name="login" value={form.login} onChange={set} autoFocus required />
            </div>
          ) : (
            <>
              <div>
                <label className="label">Business name</label>
                <input className="input" name="name" value={form.name} onChange={set} autoFocus required placeholder="e.g. Software Bytes" />
              </div>
              <div>
                <label className="label">Mobile number</label>
                <input className="input" name="mobile" value={form.mobile} onChange={set} required inputMode="tel" />
              </div>
              <div>
                <label className="label">Email (optional)</label>
                <input className="input" type="email" name="email" value={form.email} onChange={set} />
              </div>
            </>
          )}
          <div>
            <label className="label">Password</label>
            <input className="input" type="password" name="password" value={form.password} onChange={set} required minLength={mode === 'register' ? 6 : undefined} />
          </div>
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        </form>
      </div>
    </div>
  );
}
