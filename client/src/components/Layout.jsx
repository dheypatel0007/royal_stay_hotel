import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarPlus,
  UserPlus,
  LogIn,
  LogOut,
  BedDouble,
  Users,
  IdCard,
  Receipt,
  CreditCard,
  BookOpen,
  Wallet,
  Sparkles,
  BarChart3,
  DatabaseBackup,
  Settings,
  ShieldCheck,
  LogOut as SignOutIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  KeyRound,
  Globe,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { resolveApiUrl } from '../lib/api';
import { formatDateDDMMYYYY, formatTime12h } from '../lib/istTime';
import SearchBar from './SearchBar';
import GlobalSearchModal from './GlobalSearchModal';
import ChangePasswordModal from './ChangePasswordModal';

const SIDEBAR_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPING'] },
  { to: '/online-requests', label: 'Online Requests', icon: Globe, roles: ['ADMIN', 'RECEPTIONIST'] },
  { to: '/new-booking', label: 'New Booking', icon: CalendarPlus, roles: ['ADMIN', 'RECEPTIONIST'] },
  { to: '/walk-in', label: 'Walk-in Customer', icon: UserPlus, roles: ['ADMIN', 'RECEPTIONIST'] },
  { to: '/check-in', label: 'Check-in', icon: LogIn, roles: ['ADMIN', 'RECEPTIONIST'] },
  { to: '/check-out', label: 'Check-out', icon: LogOut, roles: ['ADMIN', 'RECEPTIONIST'] },
  { to: '/rooms', label: 'Room Management', icon: BedDouble, roles: ['ADMIN', 'RECEPTIONIST'] },
  { to: '/customers', label: 'Customers', icon: Users, roles: ['ADMIN', 'RECEPTIONIST'] },
  { to: '/id-proof-records', label: 'ID Proof Records', icon: IdCard, roles: ['ADMIN', 'RECEPTIONIST'] },
  { to: '/billing', label: 'Billing & Invoices', icon: Receipt, roles: ['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'] },
  { to: '/payments', label: 'Payments', icon: CreditCard, roles: ['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'] },
  { to: '/reception-register', label: 'Reception Register', icon: BookOpen, roles: ['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'] },
  { to: '/daily-cash-report', label: 'Daily Cash Report', icon: Wallet, roles: ['ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'] },
  { to: '/expenses', label: 'Expenses', icon: Receipt, roles: ['ADMIN', 'ACCOUNTANT'] },
  { to: '/housekeeping', label: 'Housekeeping', icon: Sparkles, roles: ['ADMIN', 'HOUSEKEEPING', 'RECEPTIONIST'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, roles: ['ADMIN', 'ACCOUNTANT'] },
  { to: '/backups', label: 'Backup & Restore', icon: DatabaseBackup, roles: ['ADMIN'] },
  { to: '/settings', label: 'Settings', icon: Settings, roles: ['ADMIN'] },
];

export default function Layout({ children }) {
  const { user, settings, online, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [headerQuery, setHeaderQuery] = useState('');
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [nowTick, setNowTick] = useState(() => new Date());

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const t = setInterval(() => setNowTick(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const hasRole = (roles) =>
    roles.includes(user?.role) || (user?.role === 'SUPER_ADMIN' && roles.includes('ADMIN'));

  useEffect(() => {
    function handleKeyDown(e) {
      if (!e.ctrlKey && !e.metaKey) return;
      const key = e.key.toLowerCase();
      if (key === 'n' && ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'].includes(user?.role)) {
        e.preventDefault();
        navigate('/new-booking');
      } else if (key === 'f' && ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'].includes(user?.role)) {
        e.preventDefault();
        setShowGlobalSearch(true);
      } else if (key === 'p' && ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'].includes(user?.role)) {
        if (!window.location.pathname.startsWith('/billing')) {
          e.preventDefault();
          navigate('/billing');
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [navigate, user]);

  const visibleItems = SIDEBAR_ITEMS.filter((item) => hasRole(item.roles));

  function SidebarContent({ isMobile = false }) {
    const isSlim = !isMobile && collapsed;
    return (
      <div className="flex flex-col h-full bg-royal-800 text-white select-none">
        {/* Brand Header */}
        <div className={`px-3.5 py-3.5 border-b border-royal-700/80 flex items-center shrink-0 ${isSlim ? 'justify-center' : 'justify-between gap-2'}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            {settings.logoPath ? (
              <img src={resolveApiUrl(settings.logoPath)} alt="Logo" className="w-9 h-9 rounded-lg object-cover border border-gold-400/50 bg-white shrink-0" />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-gold-500 text-royal-900 font-black flex items-center justify-center text-sm shadow shrink-0">
                RS
              </div>
            )}
            {!isSlim && (
              <div className="min-w-0">
                <div className="text-sm font-extrabold tracking-wide text-gold-400 truncate">
                  {settings.hotelName || 'ROYAL STAY HOTEL'}
                </div>
                <div className="text-[11px] text-slate-300 truncate">Reception Management</div>
              </div>
            )}
          </div>
          {isMobile && (
            <button onClick={() => setMobileOpen(false)} className="p-1.5 rounded-lg hover:bg-white/10">
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto py-2.5 px-2 space-y-0.5">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/dashboard'}
                title={isSlim ? item.label : undefined}
                onClick={() => isMobile && setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center ${isSlim ? 'justify-center px-2' : 'gap-3 px-3'} py-2 rounded-lg text-[13px] font-semibold transition-colors ${
                    isActive
                      ? 'bg-gold-500 text-royal-900 shadow-sm'
                      : 'text-slate-200 hover:bg-royal-700/75 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!isSlim && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        {/* User Profile & Actions */}
        <div className="p-3 border-t border-royal-700/80 space-y-2 bg-royal-900/40 shrink-0">
          {!isSlim && (
            <div className="flex items-center gap-2.5 text-xs text-slate-300 px-1">
              <ShieldCheck className="w-4 h-4 text-gold-400 shrink-0" />
              <div className="min-w-0">
                <div className="font-bold text-white truncate">{user?.name}</div>
                <div className="text-[10px] uppercase tracking-wider text-gold-400">
                  {user?.roleTitle || user?.role}
                </div>
              </div>
            </div>
          )}

          <div className={`flex ${isSlim ? 'flex-col' : ''} gap-1.5`}>
            <button
              type="button"
              onClick={() => setShowChangePassword(true)}
              title="Change Password"
              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              {!isSlim && <span>Password</span>}
            </button>
            <button
              type="button"
              onClick={logout}
              title="Sign Out"
              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold bg-white/10 hover:bg-red-600 text-white transition-colors"
            >
              <SignOutIcon className="w-3.5 h-3.5 shrink-0" />
              {!isSlim && <span>Sign Out</span>}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-[#F4F6F9] text-slate-900">
      {/* Desktop Fixed-Height Collapsible Sidebar (Independent Scroll Only If Needed) */}
      <aside
        className={`no-print hidden lg:flex lg:flex-col lg:h-full shrink-0 shadow-lg border-r border-royal-900 transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-60'
        }`}
      >
        <SidebarContent />
      </aside>

      {/* Mobile Slide-Out Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full shadow-2xl">
            <SidebarContent isMobile />
          </div>
          <div className="flex-1 bg-slate-900/50 backdrop-blur-[1px]" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content Area — Single Clean Independent Scroll Container on Desktop, Natural Scroll on Mobile */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-full">
        <header className="no-print h-14 bg-white border-b border-slate-200 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-3 shrink-0 sticky top-0 z-30">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden shrink-0 p-2 rounded-lg border border-slate-200 text-royal-800 hover:bg-slate-50"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label="Toggle sidebar"
              className="hidden lg:inline-flex shrink-0 p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-royal-800 hover:bg-slate-50 transition-colors"
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>

            <span className="text-[11px] sm:text-xs font-bold px-2.5 py-1 rounded-full bg-royal-50 text-royal-800 border border-royal-100 truncate max-w-[165px] sm:max-w-none">
              {formatDateDDMMYYYY(nowTick)} &bull; {formatTime12h(nowTick)} IST
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-1 justify-end max-w-xl min-w-0">
            {['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'].includes(user?.role) && (
              <div className="w-full max-w-md min-w-0 hidden sm:block">
                <SearchBar
                  compact
                  value={headerQuery}
                  onChange={setHeaderQuery}
                  onSubmit={() => setShowGlobalSearch(true)}
                  placeholder="Global search: guest, mobile, room, booking, invoice..."
                />
              </div>
            )}
            {['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'ACCOUNTANT'].includes(user?.role) && (
              <button
                type="button"
                onClick={() => setShowGlobalSearch(true)}
                className="sm:hidden btn-secondary h-9 px-2.5 text-xs"
              >
                Search
              </button>
            )}

            <span
              className={`hidden md:inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                online
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {online ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              {online ? 'Supabase Live' : 'Offline — Read Only'}
            </span>
          </div>
        </header>

        {!online && (
          <div className="no-print bg-rose-600 text-white px-4 py-2 text-xs font-bold text-center">
            Internet connection lost. Offline mode active — bookings, check-in/out, and payments are disabled until connection returns.
          </div>
        )}

        <main className="flex-1 lg:overflow-y-auto p-3.5 sm:p-5 bg-[#F4F6F9]">
          <div className="w-full min-w-0">{children}</div>
        </main>
      </div>

      {showGlobalSearch && (
        <GlobalSearchModal
          initialQuery={headerQuery}
          onClose={() => {
            setShowGlobalSearch(false);
            setHeaderQuery('');
          }}
        />
      )}

      {(user?.mustChangePassword || showChangePassword) && (
        <ChangePasswordModal
          forced={Boolean(user?.mustChangePassword)}
          onClose={() => setShowChangePassword(false)}
        />
      )}
    </div>
  );
}
