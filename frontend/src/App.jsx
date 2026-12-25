import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Items from './pages/Items';
import Parties from './pages/Parties';
import Units from './pages/Units';
import Expenses from './pages/Expenses';
import ExpenseTypes from './pages/ExpenseTypes';
import PartyLedger from './pages/PartyLedger';
import Accounts from './pages/Accounts';
import AccountLedger from './pages/AccountLedger';
import Vouchers from './pages/Vouchers';
import Quotations from './pages/Quotations';
import Documents from './pages/Documents';
import Notes from './pages/Notes';
import Money from './pages/Money';
import Settings from './pages/Settings';
import ActivityCenter from './pages/ActivityCenter';
import Leads from './pages/Leads';

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading…</div>;
  return user ? children : <Navigate to="/login" replace />;
}

export default function App() {
  const { user, loading } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={!loading && user ? <Navigate to="/" replace /> : <Login />} />
      <Route element={<Protected><Layout /></Protected>}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/activity" element={<ActivityCenter />} />
        <Route path="/leads" element={<Leads />} />
        <Route path="/quotations" element={<Quotations />} />
        <Route path="/sales"element={<Vouchers key="sale" kind="sale" />} />
        <Route path="/purchases" element={<Vouchers key="purchase" kind="purchase" />} />
        <Route path="/money-received" element={<Money key="receipt" kind="receipt" />} />
        <Route path="/money-paid" element={<Money key="payment" kind="payment" />} />
        <Route path="/items" element={<Items />} />
        <Route path="/units" element={<Units />} />
        <Route path="/expenses" element={<Expenses />} />
        <Route path="/expense-types" element={<ExpenseTypes />} />
        <Route path="/parties" element={<Parties />} />
        <Route path="/parties/:id" element={<PartyLedger />} />
        <Route path="/accounts" element={<Accounts />} />
        <Route path="/accounts/:id" element={<AccountLedger />} />
        <Route path="/documents" element={<Documents />} />
        <Route path="/notes" element={<Notes />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
