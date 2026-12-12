import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, ShoppingCart, ArrowDownLeft, ArrowUpRight, TrendingUp, Wallet, HandCoins, Receipt, PiggyBank, Handshake } from 'lucide-react';
import { money, qty, rangePreset } from '../utils/format';
import { useApi, StatCard, DateFilter, Empty } from '../components/ui';
import { VoucherForm } from './Vouchers';
import { MoneyForm } from './Money';
import { ExpenseForm } from './Expenses';

// Quick add buttons: each opens its popup right here on the dashboard
const QUICK = [
  { key: 'sale', label: 'Add Sale', icon: FileText, cls: 'from-blue-600 to-blue-700' },
  { key: 'purchase', label: 'Add Purchase', icon: ShoppingCart, cls: 'from-amber-500 to-orange-600' },
  { key: 'receipt', label: 'Money Received', icon: ArrowDownLeft, cls: 'from-emerald-500 to-emerald-700' },
  { key: 'payment', label: 'Money Paid', icon: ArrowUpRight, cls: 'from-rose-500 to-rose-700' },
  { key: 'expense', label: 'Add Expense', icon: Wallet, cls: 'from-slate-600 to-slate-800' },
];

function QuickAddPopup({ which, onClose, onSaved }) {
  if (which === 'sale' || which === 'purchase') return <VoucherForm kind={which} voucherId={null} onClose={onClose} onSaved={onSaved} />;
  if (which === 'receipt' || which === 'payment') return <MoneyForm kind={which} initial={null} onClose={onClose} onSaved={onSaved} />;
  if (which === 'expense') return <ExpenseForm initial={null} onClose={onClose} onSaved={onSaved} />;
  return null;
}

export default function Dashboard() {
  const [range, setRange] = useState({ ...rangePreset('month'), preset: 'month' });
  const { data, error, reload } = useApi('/reports/summary', { from: range.from, to: range.to });
  const [adding, setAdding] = useState(null);
  const t = data?.totals;

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {QUICK.map(({ key, label, icon: Icon, cls }) => (
          <button key={key} type="button" onClick={() => setAdding(key)} className={`flex items-center gap-3 rounded-2xl bg-gradient-to-br ${cls} px-4 py-4 text-left text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg`}>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20"><Icon size={20} /></span>
            <span className="text-sm font-semibold">{label}</span>
          </button>
        ))}
      </div>
      {adding && <QuickAddPopup which={adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); reload(); }} />}

      <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <h1 className="text-xl font-bold text-slate-900">Dashboard</h1>
        <DateFilter value={range} onChange={setRange} />
      </div>
      {error && <p className="mb-3 text-sm text-rose-600">{error}</p>}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard icon={FileText} label="Sales" value={money(t?.sales)} tone="blue" />
        <StatCard icon={ShoppingCart} label="Purchases" value={money(t?.purchases)} tone="orange" />
        <StatCard icon={TrendingUp} label="Profit on sales" value={money(t?.grossProfit)} hint={t ? `Sold ${money(t.saleValue)} − cost ${money(t.costOfSold)}` : ''} tone={t?.grossProfit < 0 ? 'red' : 'green'} />
        <StatCard icon={Wallet} label="Expenses" value={money(t?.expenses)} hint={t?.expensesWithGst > t?.expenses ? `${money(t.expensesWithGst)} with GST` : 'Before GST'} tone="red" />
        <StatCard icon={PiggyBank} label="Net profit" value={money(t?.netProfit)} hint="Profit on sales − expenses" tone={t?.netProfit < 0 ? 'red' : 'green'} />
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard icon={Receipt} label="Received / Paid" value={<><span className="text-emerald-700">{money(t?.received)}</span> <span className="text-slate-300">/</span> <span className="text-rose-600">{money(t?.paid)}</span></>} hint="In this period" tone="violet" />
        <StatCard icon={Handshake} label="Commission / broker work" value={money(t?.commission)} hint={`${t?.commissionQty || 0} jobs in this period`} tone="violet" />
        <StatCard icon={HandCoins} label="To receive from customers" value={money(data?.receivable)} hint="All time" tone="green" />
        <StatCard icon={HandCoins} label="To pay suppliers" value={money(data?.payable)} hint="All time" tone="red" />
        <StatCard icon={Wallet} label="Cash & bank balance" value={money(data?.cashInHand)} hint="All accounts" tone="blue" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">Items — stock and profit</h2>
            <Link to="/items" className="text-xs font-semibold text-primary-700 hover:underline">All items</Link>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Item</th><th className="num">Bought</th><th className="num">Sold</th><th className="num">Left</th><th className="num">Avg cost</th><th className="num">Profit</th><th className="num">Expenses</th><th className="num">Net</th></tr></thead>
              <tbody>
                {(data?.items || []).map((i) => (
                  <tr key={i._id}>
                    <td><div className="font-semibold text-slate-900">{i.name}</div><div className="text-[11px] text-slate-500">per {i.unit}</div></td>
                    <td className="num">{qty(i.periodBoughtQty)}</td>
                    <td className="num">{qty(i.periodSoldQty)}<div className="text-[11px] text-slate-500">{money(i.periodSoldAmount)}</div></td>
                    <td className="num">{i.trackStock ? <span className={`font-semibold ${i.stock < 0 ? 'text-rose-600' : ''}`}>{qty(i.stock)}</span> : <span className="text-xs text-slate-400">No limit</span>}</td>
                    <td className="num">{i.trackStock ? money(i.avgCost) : <span className="text-slate-300">—</span>}</td>
                    <td className={`num ${i.periodProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{money(i.periodProfit)}</td>
                    <td className="num text-rose-600">{i.periodExpenses ? money(i.periodExpenses) : <span className="text-slate-300">—</span>}</td>
                    <td className={`num font-semibold ${i.periodNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{money(i.periodNetProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data && !data.items.length && <Empty text="Add your first item to see stock and profit here"><Link to="/items" className="btn-primary btn-sm">Add item</Link></Empty>}
          </div>
        </div>

        <div className="space-y-4">
          <div className="card">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-800">Cash & Bank</h2>
              <Link to="/accounts" className="text-xs font-semibold text-primary-700 hover:underline">Open</Link>
            </div>
            {(data?.accounts || []).map((a) => (
              <Link key={a._id} to={`/accounts/${a._id}`} className="flex justify-between border-b border-slate-100 py-2 text-sm last:border-0 hover:text-primary-700">
                <span>{a.name}</span><span className={`font-semibold tabular-nums ${a.balance < 0 ? 'text-rose-600' : ''}`}>{money(a.balance)}</span>
              </Link>
            ))}
          </div>
          <div className="card">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-800">Expenses by type</h2>
              <Link to="/expenses" className="text-xs font-semibold text-primary-700 hover:underline">Open</Link>
            </div>
            {data?.expensesByType?.length ? data.expensesByType.map((e) => (
              <div key={e._id} className="flex justify-between border-b border-slate-100 py-2 text-sm last:border-0">
                <span className="truncate">{e.name} <span className="text-[11px] text-slate-400">× {e.count}</span></span>
                <span className="font-semibold tabular-nums text-rose-600">{money(e.total)}</span>
              </div>
            )) : <p className="py-2 text-xs text-slate-400">No expenses in this period</p>}
          </div>
          <PartyList title="Customers to collect from" rows={data?.topReceivables} sign={1} />
          <PartyList title="Suppliers to pay" rows={data?.topPayables} sign={-1} />
        </div>
      </div>
    </>
  );
}

function PartyList({ title, rows, sign }) {
  return (
    <div className="card">
      <h2 className="mb-2 text-sm font-bold text-slate-800">{title}</h2>
      {rows?.length ? rows.map((p) => (
        <Link key={p._id} to={`/parties/${p._id}`} className="flex justify-between border-b border-slate-100 py-2 text-sm last:border-0 hover:text-primary-700">
          <span className="truncate">{p.name}</span>
          <span className={`font-semibold tabular-nums ${sign > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{money(p.balance * sign)}</span>
        </Link>
      )) : <p className="py-2 text-xs text-slate-400">Nothing pending</p>}
    </div>
  );
}
