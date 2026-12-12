import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { ArrowLeft, ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Wallet, Trash2 } from 'lucide-react';
import api from '../utils/api';
import { money, fmtDate, rangePreset } from '../utils/format';
import { useApi, PageHeader, Empty, StatCard, DateFilter, ConfirmModal } from '../components/ui';
import { TransferForm } from './Accounts';

// url: where the entry is deleted. what: how the confirm popup names it.
const KINDS = {
  sale: { label: 'Sale', prefix: '', badge: 'badge-green', url: '/sales', what: 'This whole sale' },
  purchase: { label: 'Purchase', prefix: 'PUR-', badge: 'badge-red', url: '/purchases', what: 'This whole purchase' },
  receipt: { label: 'Received', prefix: 'REC-', badge: 'badge-green', url: '/receipts', what: 'This money received entry' },
  payment: { label: 'Paid', prefix: 'PAY-', badge: 'badge-red', url: '/payments', what: 'This money paid entry' },
  expense: { label: 'Expense', prefix: 'EXP-', badge: 'badge-orange', url: '/expenses', what: 'This expense' },
  transfer: { label: 'Transfer', prefix: '', badge: 'badge-blue', url: '/accounts/transfers', what: 'This transfer' },
};

// Every rupee in and out of one cash / bank account for a period, with the balance after each entry
export default function AccountLedger() {
  const { id } = useParams();
  const [range, setRange] = useState({ ...rangePreset('month'), preset: 'month' });
  const { data, loading, error, reload } = useApi(`/reports/account/${id}`, { from: range.from, to: range.to });
  const [transferAccounts, setTransferAccounts] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  // The API sends oldest first (that is how the balance runs); show the newest on top
  const rows = [...(data?.rows || [])].reverse();
  const periodText = range.from || range.to ? `${range.from ? fmtDate(range.from) : 'Start'} – ${range.to ? fmtDate(range.to) : 'Today'}` : 'All entries';

  const openTransfer = async () => {
    try {
      setTransferAccounts(await api.get('/accounts'));
    } catch (e) {
      toast.error(e.message);
    }
  };

  const removeEntry = async () => {
    setBusy(true);
    try {
      await api.delete(`${KINDS[deleting.kind].url}/${deleting._id}`);
      toast.success(`${KINDS[deleting.kind].label} deleted`);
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
      <Link to="/accounts" className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={14} /> Cash & Bank</Link>
      <PageHeader title={data?.account?.name || 'Account'} subtitle={`Ledger${data?.account ? ` · ${data.account.type.toUpperCase()}` : ''} · ${periodText}`}>
        <button type="button" className="btn-secondary" onClick={openTransfer}><ArrowLeftRight size={16} /> Transfer</button>
      </PageHeader>
      <div className="mb-4"><DateFilter value={range} onChange={setRange} /></div>
      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      {data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard icon={Wallet} label="Opening balance" value={money(data.opening)} hint={range.from ? `Before ${fmtDate(range.from)}` : 'Starting balance'} tone="slate" />
          <StatCard icon={ArrowDownLeft} label="Money in" value={money(data.moneyIn)} tone="green" />
          <StatCard icon={ArrowUpRight} label="Money out" value={money(data.moneyOut)} tone="red" />
          <StatCard icon={Wallet} label="Closing balance" value={money(data.closing)} hint={range.to ? `On ${fmtDate(range.to)}` : 'Balance now'} tone="blue" />
        </div>
      )}
      <div className={`table-wrap ${loading && data ? 'opacity-60' : ''}`}>
        <table className="table">
          <thead><tr><th>Date</th><th>Details</th><th className="num">Money in</th><th className="num">Money out</th><th className="num">Balance</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => {
              const kind = KINDS[r.kind] || { label: r.kind, prefix: '', badge: 'badge-gray' };
              return (
                <tr key={`${r.kind}-${r._id}`}>
                  <td className="whitespace-nowrap">{fmtDate(r.date)}</td>
                  <td>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className={kind.badge}>{kind.label}</span>
                      <span className="font-semibold text-slate-800">{r.party || '-'}</span>
                      {r.number != null && <span className="text-xs text-slate-400">{kind.prefix}{r.number}</span>}
                    </div>
                    {r.notes && <p className="mt-0.5 text-xs text-slate-500">{r.notes}</p>}
                  </td>
                  <td className="num font-semibold text-emerald-700">{r.moneyIn ? money(r.moneyIn) : '-'}</td>
                  <td className="num font-semibold text-rose-600">{r.moneyOut ? money(r.moneyOut) : '-'}</td>
                  <td className={`num font-bold ${r.balance < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{money(r.balance)}</td>
                  <td className="num">
                    {KINDS[r.kind] && (
                      <button type="button" className="icon-btn hover:text-rose-600" title="Delete" aria-label="Delete" onClick={() => setDeleting(r)}><Trash2 size={15} /></button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {data && (
            <tfoot>
              <tr className="bg-slate-50 font-bold">
                <td colSpan={4}>Opening balance{range.from ? ` before ${fmtDate(range.from)}` : ''}</td>
                <td className="num">{money(data.opening)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
        {!loading && !rows.length && <Empty text={data ? `No entries in this period. The balance stays at ${money(data.closing)}.` : 'No entries'} />}
      </div>
      {transferAccounts && (
        <TransferForm accounts={transferAccounts} defaultFromId={id} onClose={() => setTransferAccounts(null)} onSaved={() => { setTransferAccounts(null); reload(); }} />
      )}
      {deleting && (
        <ConfirmModal
          title={`Delete ${KINDS[deleting.kind].label.toLowerCase()}?`}
          message={`${KINDS[deleting.kind].what}${deleting.party ? ` (${deleting.party})` : ''} will be deleted${deleting.kind === 'sale' || deleting.kind === 'purchase' ? ', with its items and the money paid with it' : ` (${money(deleting.moneyIn || deleting.moneyOut)})`}. Balances will be corrected.`}
          onCancel={() => setDeleting(null)}
          onConfirm={removeEntry}
          busy={busy}
        />
      )}
    </>
  );
}
