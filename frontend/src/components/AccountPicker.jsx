import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Wallet, Landmark } from 'lucide-react';
import { Field } from './ui';
import { money } from '../utils/format';
import { AccountForm } from '../pages/Accounts';

// Cash or bank (UPI / wallet counts as bank here)
const accountMode = (a) => (a?.type === 'cash' ? 'cash' : 'bank');

// "Where did the money go / come from": Cash or Bank / UPI, then which account, with "+ Add account".
// accounts: the useApi('/accounts') result (reloaded after adding one). bankQuestion: e.g. "Which bank account was it paid from?"
export default function AccountPicker({ accounts, value, onChange, label, bankQuestion = 'Which bank account?' }) {
  const [mode, setMode] = useState(null);
  const [adding, setAdding] = useState(null);
  const all = accounts.data || [];
  const chosen = all.find((a) => a._id === value);
  // Follows the chosen account until the user switches
  const current = mode || (chosen ? accountMode(chosen) : all.length ? 'cash' : null);
  const list = all.filter((a) => accountMode(a) === current);
  const word = current === 'cash' ? 'cash' : 'bank';

  const pickMode = (m) => {
    setMode(m);
    if (accountMode(chosen) === m) return;
    const options = all.filter((a) => accountMode(a) === m);
    onChange((options.find((a) => a.isDefault) || options[0])?._id || '');
  };

  return (
    <>
      <Field label={label} required>
        <div className="grid grid-cols-2 gap-2">
          {[['cash', 'Cash', Wallet], ['bank', 'Bank / UPI', Landmark]].map(([m, text, Icon]) => (
            <button key={m} type="button" onClick={() => pickMode(m)} className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-bold ring-1 ring-inset transition ${current === m ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:ring-indigo-400'}`}>
              <Icon size={16} /> {text}
            </button>
          ))}
        </div>
      </Field>
      {current && (
        <div className="space-y-2 rounded-lg bg-white/70 p-3 ring-1 ring-inset ring-slate-200">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">{current === 'cash' ? 'Which cash account?' : bankQuestion}</span>
            <button type="button" className="text-xs font-semibold text-primary-700 hover:underline" onClick={() => setAdding(current)}>+ Add {word} account</button>
          </div>
          {list.length === 0 ? (
            <p className="text-sm text-slate-500">No {word} account yet. Add one to continue.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {list.map((a) => (
                <button key={a._id} type="button" onClick={() => onChange(a._id)} className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 ring-inset transition ${value === a._id ? 'bg-indigo-50 text-indigo-800 ring-2 ring-indigo-500' : 'bg-white text-slate-700 ring-slate-300 hover:ring-indigo-400'}`}>
                  {value === a._id && <Check size={14} />}{a.name}{a.type === 'upi' && <span className="text-[10px] font-medium text-slate-500">UPI</span>}
                  {a.balance != null && <span className={`text-xs font-medium tabular-nums ${a.balance < 0 ? 'text-rose-600' : 'text-slate-500'}`}>· {money(a.balance)}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {/* Portal so its form isn't nested in the parent form; stop its submit reaching the parent through React */}
      {adding && createPortal(
        <div onSubmit={(e) => e.stopPropagation()}>
          <AccountForm defaultType={adding} onClose={() => setAdding(null)} onSaved={async (a) => { await accounts.reload(); setAdding(null); setMode(accountMode(a)); if (a?._id) onChange(a._id); }} />
        </div>,
        document.body,
      )}
    </>
  );
}
