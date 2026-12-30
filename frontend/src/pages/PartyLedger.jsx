import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Wallet, ListOrdered, Scale } from 'lucide-react';
import { money, fmtDate } from '../utils/format';
import { useApi, PageHeader, Empty, StatCard } from '../components/ui';
import { BalanceText } from './Parties';

const KIND = {
  sale: ['badge-blue', 'Sale', 'INV'],
  purchase: ['badge-orange', 'Purchase', ''],
  receipt: ['badge-green', 'Money received', 'REC'],
  payment: ['badge-red', 'Money paid', 'PAY'],
  saleReceipt: ['badge-green', 'Received with sale', ''],
  purchasePayment: ['badge-red', 'Paid with purchase', ''],
};

export default function PartyLedger() {
  const { id } = useParams();
  const { data, loading, error } = useApi(`/reports/party/${id}`);

  return (
    <>
      <Link to="/parties" className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={14} /> Parties</Link>
      <PageHeader title={data?.party?.name || 'Party'} subtitle={[data?.party?.mobile, data?.party?.email].filter(Boolean).join(' · ') || 'Party statement'} />
      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}
      {data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <StatCard icon={Wallet} label="Opening balance" value={<BalanceText value={data.opening} />} tone="slate" />
          <StatCard icon={ListOrdered} label="Entries" value={data.rows.length} tone="blue" />
          <StatCard icon={Scale} label="Closing balance" value={<BalanceText value={data.closing} />} tone={data.closing >= 0 ? 'green' : 'red'} />
        </div>
      )}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Date</th><th>Entry</th><th>Details</th><th className="num">Debit (+)</th><th className="num">Credit (−)</th><th className="num">Balance</th></tr>
          </thead>
          <tbody>
            {data?.rows.map((r) => (
              <tr key={`${r.kind}-${r._id}`}>
                <td className="whitespace-nowrap">{fmtDate(r.date)}</td>
                <td className="whitespace-nowrap"><span className={KIND[r.kind][0]}>{KIND[r.kind][1]}</span> <span className="text-xs text-slate-500">{r.label || (r.number ? `${KIND[r.kind][2]}-${r.number}` : '')}</span></td>
                <td className="max-w-xs truncate text-xs text-slate-600">{r.detail}</td>
                <td className="num">{r.debit ? money(r.debit) : ''}</td>
                <td className="num">{r.credit ? money(r.credit) : ''}</td>
                <td className="num whitespace-nowrap"><BalanceText value={r.balance} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !data?.rows.length && <Empty text="No entries with this party yet" />}
      </div>
    </>
  );
}
