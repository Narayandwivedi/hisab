import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { Mic, Square, Loader2, Sparkles, Undo2, Trash2, Plus, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import api from '../utils/api';
import { money, round2 } from '../utils/format';
import { useApi, Modal, Field } from './ui';

const KINDS = {
  sale: { label: 'Sale', url: '/sales', partyType: 'customer', nowLabel: 'Received now', no: (r) => r.invoiceNo || `INV-${r.invoiceNumber}` },
  purchase: { label: 'Purchase', url: '/purchases', partyType: 'supplier', nowLabel: 'Paid now', no: (r) => `PUR-${r.purchaseNumber}` },
  receipt: { label: 'Money Received', url: '/receipts', partyType: 'customer', no: (r) => `REC-${r.receiptNumber}` },
  payment: { label: 'Money Paid', url: '/payments', partyType: 'supplier', no: (r) => `PAY-${r.paymentNumber}` },
  expense: { label: 'Expense', url: '/expenses', no: (r) => `EXP-${r.expenseNumber}` },
};

const EXAMPLES = {
  en: ['RTO Sarthi sale 1, 5000 rs to Sharma Motors, all paid', 'Received 2000 from Ramesh in cash', 'Expense 1200 hosting paid to Hostinger', 'Paid 3000 to Gupshup from bank'],
  hi: ['शर्मा मोटर्स को RTO सारथी 1, 5000 रुपये, पूरा पेमेंट हो गया', 'रमेश से 2000 कैश मिले', '500 का बिजली बिल खर्चा', 'Gupshup को 3000 बैंक से दिए'],
};

const readSetting = (key, fallback) => {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
};
const writeSetting = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
};

// Same rounding as the backend: amount, then GST on it
const lineTotal = (l) => {
  const amount = round2(Number(l.quantity || 0) * Number(l.rate || 0));
  return round2(amount + round2((amount * Number(l.taxRate || 0)) / 100));
};

// Lets the list pages refresh after a voice entry is saved or undone
const announce = () => window.dispatchEvent(new Event('voice:saved'));

const SILENCE_MS = 4000; // stop this long after the user stops talking
const NO_SPEECH_MS = 10000; // give up if nothing is said at all
const MAX_MS = 30000; // one entry at a time

// Watches mic loudness. Learns the room's background noise so a fan or traffic doesn't count as talking.
function watchSilence(stream, ctx, { onSilence, onTick }) {
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const startedAt = performance.now();
  let lastVoice = startedAt;
  let floor = 0.01;
  const state = { heard: false };

  const id = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);
    const now = performance.now();
    if (rms > Math.max(0.015, floor * 3)) {
      state.heard = true;
      lastVoice = now;
    } else {
      floor = floor * 0.95 + rms * 0.05;
    }
    const quietFor = now - lastVoice;
    onTick(state.heard && quietFor > 1000 ? Math.ceil((SILENCE_MS - quietFor) / 1000) : null);
    if ((state.heard && quietFor >= SILENCE_MS) || (!state.heard && now - startedAt >= NO_SPEECH_MS)) onSilence();
  }, 100);

  state.dispose = () => clearInterval(id);
  return state;
}

function useRecorder({ onAudio }) {
  const [recording, setRecording] = useState(false);
  const [sendingIn, setSendingIn] = useState(null); // seconds left before auto-send, while the user is quiet
  const recRef = useRef(null);
  const timerRef = useRef(null);
  const watchRef = useRef(null);

  const stop = () => {
    clearTimeout(timerRef.current);
    watchRef.current?.dispose();
    setSendingIn(null);
    if (recRef.current?.state === 'recording') recRef.current.stop();
  };

  const start = async () => {
    if (!window.isSecureContext) {
      toast.error('Mic needs a secure page: open the app with https:// (not http://). You can type the entry meanwhile.', { autoClose: 5000 });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('This browser cannot record. Type the entry instead.');
      return;
    }
    // Created before the await so it still counts as part of the tap (Safari needs that)
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = AudioCtx ? new AudioCtx() : null;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      ctx?.close();
      toast.error('Microphone blocked. Allow mic access in the browser and try again.');
      return;
    }
    await ctx?.resume().catch(() => {});
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported?.(m));
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    // If the browser won't run audio analysis, fall back to tap-to-stop and always send
    const watch = ctx?.state === 'running' ? watchSilence(stream, ctx, { onSilence: stop, onTick: setSendingIn }) : null;
    watchRef.current = watch;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      watch?.dispose();
      ctx?.close();
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      setSendingIn(null);
      const blob = new Blob(chunks, { type: (rec.mimeType || 'audio/webm').split(';')[0] });
      if (blob.size > 1000 && (!watch || watch.heard)) onAudio(blob);
      else toast.info('Nothing heard. Tap the mic and speak.');
    };
    recRef.current = rec;
    rec.start();
    setRecording(true);
    timerRef.current = setTimeout(stop, MAX_MS);
  };

  useEffect(() => () => stop(), []);
  return { recording, sendingIn, start, stop };
}

function DraftEditor({ draft, setDraft, lists }) {
  const cfg = KINDS[draft.kind];
  const set = (name, value) => setDraft((d) => ({ ...d, [name]: value }));
  const setLine = (i, patch) => setDraft((d) => {
    const lines = d.lines.map((l, j) => (j === i ? { ...l, ...patch } : l));
    const total = round2(lines.reduce((s, l) => s + lineTotal(l), 0));
    // Keep "fully paid" fully paid when a rate changes
    const nowAmount = d.nowAmount && Number(d.nowAmount) >= Number(d.total) ? total : Math.min(Number(d.nowAmount || 0), total);
    return { ...d, lines, total, nowAmount };
  });
  const pickItem = (i, id) => {
    const item = lists.items.find((x) => x._id === id);
    setLine(i, item
      ? { item: id, itemName: item.name, taxRate: item.taxRate || 0, isCommission: Boolean(item.isCommission), rate: Number(lists.lineRate(i)) || (draft.kind === 'sale' ? item.saleRate : item.purchaseRate) }
      : { item: '' });
  };
  const parties = lists.parties.filter((p) => !cfg.partyType || p.type === 'both' || p.type === cfg.partyType);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Entry">
          <select className="input" value={draft.kind} onChange={(e) => set('kind', e.target.value)}>
            {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        <Field label="Date"><input type="date" className="input" value={draft.date} onChange={(e) => set('date', e.target.value)} /></Field>
      </div>

      {draft.kind !== 'expense' && (
        <Field label={cfg.partyType === 'customer' ? 'Customer' : 'Supplier'} required hint={draft.newParty && draft.partyName ? `"${draft.partyName}" is new: it will be added to Parties` : ''}>
          <select
            className="input"
            value={draft.party || (draft.newParty ? '__new' : '')}
            onChange={(e) => (e.target.value === '__new'
              ? setDraft((d) => ({ ...d, party: '', newParty: true }))
              : setDraft((d) => ({ ...d, party: e.target.value, newParty: false, partyName: lists.parties.find((p) => p._id === e.target.value)?.name || '' })))}
          >
            <option value="">Select</option>
            {parties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            <option value="__new">+ New party{draft.partyName && draft.newParty ? `: ${draft.partyName}` : ''}</option>
          </select>
          {draft.newParty && (
            <input className="input mt-2" placeholder="New party name" value={draft.partyName || ''} onChange={(e) => set('partyName', e.target.value)} />
          )}
        </Field>
      )}

      {(draft.kind === 'sale' || draft.kind === 'purchase') && (
        <div className="space-y-2">
          {(draft.lines || []).map((l, i) => (
            <div key={i} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <div className="flex items-center gap-2">
                <select className="input flex-1" value={l.item} onChange={(e) => pickItem(i, e.target.value)}>
                  <option value="">{l.itemName ? `"${l.itemName}" not found: pick item` : 'Pick item'}</option>
                  {lists.items.filter((x) => draft.kind === 'sale' || (x.isPurchased !== false && !x.isCommission)).map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                </select>
                <button type="button" className="icon-btn hover:text-rose-600" onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((_, j) => j !== i) }))} aria-label="Remove line"><Trash2 size={16} /></button>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Field label="Qty"><input type="number" min="0" step="any" className="input" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></Field>
                <Field label="Rate"><input type="number" min="0" step="any" className="input" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></Field>
                <Field label="Total"><p className="py-2 text-sm font-semibold tabular-nums text-slate-900">{money(lineTotal(l))}</p></Field>
              </div>
              {draft.kind === 'sale' && l.isCommission && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Field label="Supplier who does it">
                    <select className="input" value={l.agent || ''} onChange={(e) => setLine(i, { agent: e.target.value })}>
                      <option value="">Select</option>
                      {lists.parties.filter((p) => p.type !== 'customer').map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Supplier rate"><input type="number" min="0" step="any" className="input" value={l.costRate ?? ''} onChange={(e) => setLine(i, { costRate: e.target.value })} /></Field>
                </div>
              )}
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => setDraft((d) => ({ ...d, lines: [...(d.lines || []), { item: '', itemName: '', quantity: 1, rate: 0, taxRate: 0 }] }))}><Plus size={14} /> Add line</button>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bill total"><p className="py-2 text-base font-bold tabular-nums text-slate-900">{money(draft.total)}</p></Field>
            <Field label={cfg.nowLabel} hint={Number(draft.nowAmount) >= Number(draft.total) && draft.total > 0 ? 'Fully paid' : Number(draft.nowAmount) > 0 ? 'Part paid' : 'On credit'}>
              <input type="number" min="0" step="any" className="input" value={draft.nowAmount} onChange={(e) => set('nowAmount', e.target.value)} />
            </Field>
          </div>
        </div>
      )}

      {(draft.kind === 'receipt' || draft.kind === 'payment' || draft.kind === 'expense') && (
        <Field label="Amount" required><input type="number" min="0" step="any" className="input" value={draft.amount ?? ''} onChange={(e) => set('amount', e.target.value)} /></Field>
      )}

      {draft.kind === 'expense' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Expense type" required>
            <select className="input" value={draft.expenseType || ''} onChange={(e) => set('expenseType', e.target.value)}>
              <option value="">Select</option>
              {lists.types.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Paid to"><input className="input" value={draft.paidTo || ''} onChange={(e) => set('paidTo', e.target.value)} /></Field>
        </div>
      )}

      {(draft.kind !== 'sale' && draft.kind !== 'purchase') || Number(draft.nowAmount) > 0 ? (
        <Field label="Cash / bank account">
          <select className="input" value={draft.account || ''} onChange={(e) => set('account', e.target.value)}>
            <option value="">Select</option>
            {lists.accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
          </select>
        </Field>
      ) : null}

      <Field label="Notes"><input className="input" value={draft.notes || ''} onChange={(e) => set('notes', e.target.value)} /></Field>
    </div>
  );
}

// What still stops this draft from being saved (checked again after the user edits it)
const problems = (d) => {
  const out = [];
  if (!KINDS[d.kind]) return ['Pick what kind of entry this is'];
  if (d.kind !== 'expense' && !d.party && !(d.newParty && String(d.partyName || '').trim())) out.push(KINDS[d.kind].partyType === 'customer' ? 'Customer' : 'Supplier');
  if (d.kind === 'sale' || d.kind === 'purchase') {
    if (!d.lines?.length) out.push('At least one item');
    d.lines?.forEach((l, i) => {
      if (!l.item) out.push(`Item on line ${i + 1}`);
      if (!(Number(l.quantity) > 0)) out.push(`Quantity on line ${i + 1}`);
      if (d.kind === 'sale' && l.isCommission && !l.agent) out.push(`Supplier on line ${i + 1}`);
    });
    if (Number(d.nowAmount) > 0 && !d.account) out.push('Account');
  } else {
    if (!(Number(d.amount) > 0)) out.push('Amount');
    if (!d.account) out.push('Account');
  }
  if (d.kind === 'expense' && !d.expenseType) out.push('Expense type');
  return out;
};

export default function VoiceAssistant() {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState(() => readSetting('voice.lang', 'en'));
  const [autoSave, setAutoSave] = useState(() => readSetting('voice.autoSave', '1') === '1');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(''); // 'hearing' | 'thinking' | 'saving'
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(null); // { label, url, id, partyId }
  const [error, setError] = useState('');

  const parties = useApi(open ? '/parties' : null);
  const items = useApi(open ? '/items' : null);
  const accounts = useApi(open ? '/accounts' : null);
  const types = useApi(open ? '/expense-types' : null);
  const lists = {
    parties: parties.data || [], items: items.data || [], accounts: accounts.data || [], types: types.data || [],
    lineRate: (i) => draft?.lines?.[i]?.rate,
  };

  // The mic in the mobile top bar opens this too
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('voice:open', show);
    return () => window.removeEventListener('voice:open', show);
  }, []);

  useEffect(() => writeSetting('voice.lang', lang), [lang]);
  useEffect(() => writeSetting('voice.autoSave', autoSave ? '1' : '0'), [autoSave]);

  const reset = () => { setDraft(null); setSaved(null); setError(''); setText(''); };

  const save = async (d) => {
    const left = problems(d);
    if (left.length) { setError(`Still needed: ${left.join(', ')}`); return; }
    const cfg = KINDS[d.kind];
    setBusy('saving');
    setError('');
    let createdParty = null;
    try {
      let party = d.party;
      if (d.kind !== 'expense' && !party) {
        createdParty = await api.post('/parties', { name: d.partyName.trim(), type: cfg.partyType });
        party = createdParty._id;
      }
      let body;
      if (d.kind === 'sale' || d.kind === 'purchase') {
        body = {
          party,
          date: d.date,
          items: d.lines.map((l) => ({ item: l.item, quantity: l.quantity, rate: l.rate, taxRate: l.taxRate, ...(l.isCommission && d.kind === 'sale' ? { agent: l.agent, costRate: l.costRate } : {}) })),
          nowAmount: Number(d.nowAmount) || 0,
          nowAccount: d.account,
          notes: d.notes,
        };
      } else if (d.kind === 'expense') {
        body = { date: d.date, expenseType: d.expenseType, amount: d.amount, taxRate: 0, account: d.account, paidTo: d.paidTo, item: d.item || '', notes: d.notes };
      } else {
        body = { party, account: d.account, amount: d.amount, date: d.date, notes: d.notes };
      }
      const row = await api.post(cfg.url, body);
      setSaved({ label: `${cfg.label} ${cfg.no(row)}`, url: cfg.url, id: row._id, partyId: createdParty?._id || null });
      setDraft(null);
      setText('');
      toast.success(`${cfg.label} saved`);
      announce();
    } catch (e) {
      // Don't leave a new party behind when the entry itself failed
      if (createdParty) await api.delete(`/parties/${createdParty._id}`).catch(() => {});
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const understand = async (spoken) => {
    const said = String(spoken ?? text).trim();
    if (!said) return;
    setBusy('thinking');
    setError('');
    setSaved(null);
    try {
      const d = await api.post('/voice/parse', { text: said });
      setDraft(d);
      setBusy('');
      if (d.kind !== 'unknown' && autoSave && !d.missing?.length && (!d.newParty || d.defaultParty)) await save(d);
    } catch (e) {
      setError(e.message);
      setBusy('');
    }
  };

  const recorder = useRecorder({
    onAudio: async (blob) => {
      setBusy('hearing');
      setError('');
      try {
        const { text: heard } = await api.post(`/voice/transcribe?lang=${lang}`, blob, { headers: { 'Content-Type': blob.type || 'audio/webm' } });
        if (!heard) { setBusy(''); setError('Could not hear any words. Try again closer to the mic.'); return; }
        setText(heard);
        await understand(heard);
      } catch (e) {
        setError(e.message);
        setBusy('');
      }
    },
  });

  const undo = async () => {
    if (!saved) return;
    setBusy('saving');
    try {
      await api.delete(`${saved.url}/${saved.id}`);
      if (saved.partyId) await api.delete(`/parties/${saved.partyId}`).catch(() => {});
      toast.info(`${saved.label} removed`);
      setSaved(null);
      announce();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const close = () => { recorder.stop(); setOpen(false); };
  const left = draft && draft.kind !== 'unknown' ? problems(draft) : [];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ bottom: 'max(1.25rem, calc(env(safe-area-inset-bottom) + 1rem))' }}
        className="fixed right-4 z-40 flex h-14 w-14 sm:right-5 items-center justify-center rounded-full bg-gradient-to-br from-primary-600 to-primary-800 text-white shadow-lg shadow-primary-700/40 transition hover:scale-105"
        aria-label="Voice entry"
        title="Voice entry"
      >
        <Mic size={24} />
      </button>

      {open && (
        <Modal
          title="Voice Entry"
          subtitle="Say a sale, purchase, money received / paid or an expense"
          onClose={close}
          footer={draft && draft.kind !== 'unknown' ? (
            <>
              <button type="button" className="btn-secondary" onClick={reset}>Discard</button>
              <button type="button" className="btn-primary" disabled={!!busy} onClick={() => save(draft)}>{busy === 'saving' ? 'Saving…' : `Save ${KINDS[draft.kind].label}`}</button>
            </>
          ) : null}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex rounded-lg bg-slate-100 p-0.5">
                {[['en', 'English'], ['hi', 'हिंदी']].map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setLang(k)} className={`rounded-md px-3 py-1 text-xs font-semibold transition ${lang === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{label}</button>
                ))}
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                <input type="checkbox" checked={autoSave} onChange={(e) => setAutoSave(e.target.checked)} className="h-4 w-4 accent-primary-600" />
                Save automatically when complete
              </label>
            </div>

            <div className="flex flex-col items-center gap-2 py-2">
              <button
                type="button"
                disabled={busy === 'hearing' || busy === 'thinking' || busy === 'saving'}
                onClick={() => (recorder.recording ? recorder.stop() : recorder.start())}
                className={`relative flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg transition disabled:opacity-60 ${recorder.recording ? 'bg-rose-600 shadow-rose-600/40' : 'bg-primary-600 shadow-primary-600/40 hover:bg-primary-700'}`}
                aria-label={recorder.recording ? 'Stop recording' : 'Start recording'}
              >
                {recorder.recording && <span className="absolute inset-0 animate-ping rounded-full bg-rose-500/40" />}
                {busy && busy !== 'saving' ? <Loader2 size={32} className="animate-spin" /> : recorder.recording ? <Square size={28} /> : <Mic size={32} />}
              </button>
              <p className="text-xs font-medium text-slate-500">
                {recorder.recording && recorder.sendingIn ? `Sending in ${recorder.sendingIn}… keep talking to add more` : recorder.recording ? 'Listening… stops by itself when you pause' : busy === 'hearing' ? 'Hearing…' : busy === 'thinking' ? 'Understanding…' : busy === 'saving' ? 'Saving…' : `Tap and speak in ${lang === 'hi' ? 'Hindi' : 'English'}`}
              </p>
            </div>

            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); understand(); }}>
              <input className="input flex-1" placeholder={lang === 'hi' ? 'या यहाँ लिखें…' : 'Or type it here…'} value={text} onChange={(e) => setText(e.target.value)} />
              <button type="submit" className="btn-secondary" disabled={!text.trim() || !!busy}><Sparkles size={16} /> Go</button>
            </form>

            {!draft && !saved && !error && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Try saying</p>
                {EXAMPLES[lang].map((ex) => (
                  <button key={ex} type="button" onClick={() => { setText(ex); understand(ex); }} className="block w-full rounded-lg bg-slate-50 px-3 py-2 text-left text-xs text-slate-600 ring-1 ring-slate-200 hover:bg-primary-50 hover:text-primary-700">"{ex}"</button>
                ))}
              </div>
            )}

            {error && (
              <p className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" /> <span className="flex-1">{error}</span>
                <button type="button" onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button>
              </p>
            )}

            {saved && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800"><CheckCircle2 size={18} /> {saved.label} saved</p>
                <div className="flex shrink-0 gap-2">
                  <Link to="/activity" onClick={close} className="btn-secondary btn-sm">View</Link>
                  <button type="button" className="btn-secondary btn-sm" onClick={undo} disabled={!!busy}><Undo2 size={14} /> Undo</button>
                </div>
              </div>
            )}

            {draft?.kind === 'unknown' && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                Didn't catch what to enter. Say it like: "<i>{EXAMPLES[lang][0]}</i>"
              </p>
            )}

            {draft && draft.kind !== 'unknown' && (
              <div className="space-y-3 border-t border-slate-200 pt-4">
                {draft.summary && <p className="text-sm font-medium text-slate-800">{draft.summary}</p>}
                {left.length > 0 && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">Please fill: {left.join(', ')}</p>
                )}
                <DraftEditor draft={draft} setDraft={setDraft} lists={lists} />
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
