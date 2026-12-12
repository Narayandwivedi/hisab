import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, FileText, ShoppingCart, ArrowDownLeft, ArrowUpRight,
  Boxes, Users, Landmark, Settings, LogOut, Menu, X, Code2, Ruler, Wallet, Tags, Mic, Activity,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import VoiceAssistant from './VoiceAssistant';

const navGroups = [
  {
    label: 'Overview',
    items: [
      { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/activity', icon: Activity, label: 'Activity Center' },
    ],
  },
  {
    label: 'Entries',
    items: [
      { to: '/sales', icon: FileText, label: 'Sales' },
      { to: '/purchases', icon: ShoppingCart, label: 'Purchases' },
      { to: '/money-received', icon: ArrowDownLeft, label: 'Money Received' },
      { to: '/money-paid', icon: ArrowUpRight, label: 'Money Paid' },
      { to: '/expenses', icon: Wallet, label: 'Expenses' },
    ],
  },
  {
    label: 'Masters',
    items: [
      { to: '/items', icon: Boxes, label: 'Items & Services' },
      { to: '/units', icon: Ruler, label: 'Units' },
      { to: '/expense-types', icon: Tags, label: 'Expense Types' },
      { to: '/parties', icon: Users, label: 'Parties' },
      { to: '/accounts', icon: Landmark, label: 'Cash & Bank' },
    ],
  },
];

const NavItem = ({ to, icon: Icon, label }) => (
  <NavLink
    to={to}
    end={to === '/'}
    className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-all ${
      isActive ? 'bg-primary-600 text-white shadow-md shadow-primary-600/25' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`}
  >
    {({ isActive }) => (
      <>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
          isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500 group-hover:bg-white group-hover:text-primary-600'
        }`}>
          <Icon size={18} />
        </span>
        <span className="truncate">{label}</span>
      </>
    )}
  </NavLink>
);

// Longer names get a slightly smaller font, so they take fewer lines
const nameSize = (name) => {
  if (name.length > 40) return 'text-[11px]';
  if (name.length > 20) return 'text-xs';
  return 'text-sm';
};

// The sidebar shows the full name on as many lines as it needs.
// compact: the fixed-height phone top bar, which has room for two lines.
function Logo({ name, compact = false }) {
  const title = name || 'My Business';
  return (
    <Link to="/" title={title} className="flex min-w-0 flex-1 items-center gap-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary-600 to-primary-800 text-white shadow-md shadow-primary-700/30">
        <Code2 size={20} />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className={`wrap-anywhere font-bold leading-tight text-slate-900 ${nameSize(title)} ${compact ? 'line-clamp-2' : 'block'}`}>{title}</span>
        <span className={`block text-[11px] leading-tight text-slate-500 ${compact ? 'truncate' : 'mt-0.5'}`}>Expense Management</span>
      </span>
    </Link>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  const content = (
    <div className="flex h-full flex-col">
      {/* Capped so an extremely long name scrolls here instead of pushing the menu off screen */}
      <div className="flex max-h-[30vh] shrink-0 items-start justify-between gap-2 overflow-y-auto px-4 pb-4 pt-5">
        <Logo name={user?.name} />
        <button type="button" className="icon-btn shrink-0 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
      </div>
      <div className="mx-5 h-px bg-slate-200" />
      <div className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {navGroups.map((group) => (
          <div key={group.label}>
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">{group.label}</p>
            <nav className="space-y-1">{group.items.map((item) => <NavItem key={item.to} {...item} />)}</nav>
          </div>
        ))}
      </div>
      <div className="space-y-1 border-t border-slate-200 p-3">
        <NavItem to="/settings" icon={Settings} label="Settings" />
        <button type="button" onClick={logout} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100"><LogOut size={17} /></span>
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[250px] border-r border-slate-200 bg-white lg:block">{content}</aside>

      <div className={`fixed inset-0 z-[60] lg:hidden ${open ? '' : 'pointer-events-none'}`}>
        <div className={`absolute inset-0 bg-slate-900/50 transition-opacity ${open ? 'opacity-100' : 'opacity-0'}`} onClick={() => setOpen(false)} />
        <aside className={`absolute inset-y-0 left-0 w-[270px] max-w-[85vw] bg-white shadow-2xl transition-transform ${open ? 'translate-x-0' : '-translate-x-full'}`}>{content}</aside>
      </div>

      <nav className="fixed inset-x-0 top-0 z-20 flex h-14 items-center gap-2 border-b border-slate-200 bg-white/85 px-3 backdrop-blur lg:hidden">
        <button type="button" className="icon-btn text-slate-700" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={22} /></button>
        <Logo name={user?.name} compact />
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('voice:open'))}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-600 text-white shadow-md shadow-primary-600/30 active:scale-95"
          aria-label="Voice entry"
        >
          <Mic size={20} />
        </button>
      </nav>

      <main className="pt-14 lg:ml-[250px] lg:pt-0">
        <div key={location.pathname} className="page-fade-in mx-auto max-w-7xl px-4 py-5 md:px-6 md:py-7">
          <Outlet />
        </div>
      </main>

      <VoiceAssistant />
    </div>
  );
}
