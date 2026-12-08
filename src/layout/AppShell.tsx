import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Boxes,
  ChevronDown,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ReceiptText,
  Search,
  Settings as SettingsIcon,
  Users,
  X,
} from 'lucide-react';
import { can } from '@/domain/permissions';
import { inventoryTotals, productRows } from '@/domain/selectors';
import type { Permission } from '@/domain/types';
import { useApp } from '@/state/store';
import { ActionsProvider } from '@/features/actions/ActionsProvider';
import { DemoPanel } from '@/features/demo/DemoPanel';
import { Avatar, Badge, IconButton } from '@/ui/primitives';
import { cx } from '@/ui/cx';
import { Logo, LogoMark } from '@/ui/Logo';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  perm?: Permission;
  mobile?: boolean;
}

const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, mobile: true },
  { to: '/products', label: 'Products', icon: Package, mobile: true },
  { to: '/inventory', label: 'Inventory', icon: Boxes, mobile: true },
  { to: '/orders', label: 'Orders', icon: ReceiptText, mobile: true },
  { to: '/reports', label: 'Reports', icon: BarChart3, perm: 'reports.view' },
  { to: '/team', label: 'Team', icon: Users },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

export function AppShell() {
  return (
    <ActionsProvider>
      <ShellInner />
    </ActionsProvider>
  );
}

function ShellInner() {
  const { db, user, logout, switchUser } = useApp();
  const [moreOpen, setMoreOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const location = useLocation();
  const attention = useMemo(() => {
    const t = inventoryTotals(db);
    return t.low.length + t.out.length;
  }, [db]);

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  const nav = NAV.filter((n) => !n.perm || can(db, user, n.perm));
  const activeUsers = db.users.filter((u) => u.status === 'active');

  return (
    <div className="min-h-dvh bg-canvas">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-ctl focus:bg-white focus:px-3 focus:py-2 focus:shadow-pop">
        Skip to content
      </a>

      {/* ---------- Desktop sidebar ---------- */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col bg-brand lg:flex" aria-label="Main navigation">
        <div className="px-4 pb-4 pt-5">
          <Logo tone="light" />
          <div className="mt-4 min-w-0 rounded-ctl bg-brand-800 px-3 py-2">
            <p className="line-clamp-2 text-[13px] font-semibold leading-tight text-white" title={db.business.name}>
              {db.business.name}
            </p>
            <p className="text-xs text-brand-fg">{db.isDemo ? 'Demo workspace' : db.business.location || 'ShelfFlow'}</p>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-3">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                cx(
                  'flex h-10 items-center gap-3 rounded-ctl px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight',
                  isActive ? 'relative bg-brand-800 text-white before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-highlight' : 'text-brand-fg hover:bg-white/5 hover:text-white',
                )
              }
            >
              <n.icon className="h-[18px] w-[18px]" aria-hidden />
              <span className="flex-1">{n.label}</span>
              {n.to === '/inventory' && attention > 0 && (
                <span className="rounded-full bg-highlight px-1.5 text-[11px] font-semibold text-ink" aria-label={`${attention} products need attention`}>
                  {attention}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="space-y-3 border-t border-white/10 p-3">
          <button
            type="button"
            onClick={() => setDemoOpen(true)}
            className="flex w-full items-center gap-2 rounded-ctl border border-dashed border-white/30 px-3 py-2 text-left text-[13px] font-medium text-white hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight"
          >
            <FlaskConical className="h-4 w-4" aria-hidden /> Demo scenarios
          </button>
          <div className="rounded-ctl bg-brand-800 p-2.5">
            <label htmlFor="view-as" className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-brand-fg">
              Demo: view as
            </label>
            <div className="relative mt-1">
              <select
                id="view-as"
                value={user.id}
                onChange={(e) => switchUser(e.target.value)}
                className="h-9 w-full appearance-none rounded-md border border-line bg-white pl-2.5 pr-8 text-[13px] font-medium text-ink focus:outline-none focus:ring-2 focus:ring-highlight"
              >
                {activeUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} · {u.role === 'owner' ? 'Owner' : 'Staff'}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            </div>
          </div>
          <div className="flex items-center gap-2.5 px-1">
            <Avatar name={user.name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-white">{user.name}</p>
              <p className="text-xs text-brand-fg">{user.role === 'owner' ? 'Owner' : 'Staff'}</p>
            </div>
            <button type="button" onClick={logout} aria-label="Sign out" title="Sign out" className="inline-flex h-8 w-8 items-center justify-center rounded-ctl text-brand-fg hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight">
              <LogOut className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      </aside>

      {/* ---------- Top bar ---------- */}
      <header className="sticky top-0 z-20 border-b border-line bg-white/90 backdrop-blur lg:ml-60">
        <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:h-16">
          <div className="flex min-w-0 items-center gap-2.5 lg:hidden">
            <LogoMark className="h-8 w-8" />
            <span className="truncate text-sm font-semibold text-ink">{db.business.name}</span>
          </div>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-1.5">
            {db.isDemo && (
              <Badge tone="info" className="hidden sm:inline-flex">
                Demo data
              </Badge>
            )}
            <Link
              to="/inventory?filter=attention"
              aria-label={`Stock alerts: ${attention} products need attention`}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-ctl text-muted hover:bg-canvas hover:text-ink"
            >
              <Bell className="h-5 w-5" />
              {attention > 0 && <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">{attention}</span>}
            </Link>
            <span className="hidden sm:block lg:hidden">
              <Avatar name={user.name} size="sm" />
            </span>
          </div>
        </div>
      </header>

      <main id="main" className="pb-24 lg:ml-60 lg:pb-10">
        <Outlet />
      </main>

      {/* ---------- Mobile bottom nav ---------- */}
      <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className="grid grid-cols-5">
          {NAV.filter((n) => n.mobile).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) => cx('relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium', isActive ? 'text-primary-text' : 'text-muted')}
            >
              <n.icon className="h-5 w-5" aria-hidden />
              {n.label === 'Dashboard' ? 'Home' : n.label}
              {n.to === '/inventory' && attention > 0 && <span className="absolute right-[calc(50%-18px)] top-2.5 h-2 w-2 rounded-full bg-warning" aria-hidden />}
            </NavLink>
          ))}
          <button type="button" onClick={() => setMoreOpen(true)} className="flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted" aria-haspopup="dialog">
            <Menu className="h-5 w-5" aria-hidden />
            More
          </button>
        </div>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="More">
          <div className="absolute inset-0 animate-fade-in bg-ink/40" onClick={() => setMoreOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 animate-slide-up rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Avatar name={user.name} size="sm" />
                <div>
                  <p className="text-sm font-medium text-ink">{user.name}</p>
                  <p className="text-xs text-muted">{user.role === 'owner' ? 'Owner' : 'Staff'} · {db.business.name}</p>
                </div>
              </div>
              <IconButton label="Close menu" onClick={() => setMoreOpen(false)}>
                <X className="h-5 w-5" />
              </IconButton>
            </div>
            <div className="grid grid-cols-1 divide-y divide-line rounded-card border border-line">
              {nav.filter((n) => !n.mobile).map((n) => (
                <NavLink key={n.to} to={n.to} className="flex h-12 items-center gap-3 px-4 text-sm font-medium text-ink">
                  <n.icon className="h-5 w-5 text-muted" aria-hidden /> {n.label}
                </NavLink>
              ))}
              <button type="button" onClick={() => { setMoreOpen(false); setDemoOpen(true); }} className="flex h-12 items-center gap-3 px-4 text-left text-sm font-medium text-primary-text">
                <FlaskConical className="h-5 w-5" aria-hidden /> Demo scenarios
              </button>
            </div>
            <div className="mt-3 rounded-card border border-line p-3">
              <label htmlFor="view-as-m" className="text-xs font-medium text-muted">
                Demo: view as
              </label>
              <select id="view-as-m" value={user.id} onChange={(e) => switchUser(e.target.value)} className="mt-1 h-11 w-full rounded-ctl border border-line bg-white px-3 text-sm">
                {activeUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} · {u.role === 'owner' ? 'Owner' : 'Staff'}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" onClick={logout} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-ctl text-sm font-medium text-danger-text hover:bg-danger-soft">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      )}

      <DemoPanel open={demoOpen} onClose={() => setDemoOpen(false)} />
    </div>
  );
}

function GlobalSearch() {
  const { db } = useApp();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const products = productRows(db, true)
      .filter((p) => p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s))
      .slice(0, 5)
      .map((p) => ({ key: p.id, label: p.name, meta: `${p.sku} · ${p.available} available${p.archived ? ' · archived' : ''}`, to: `/products/${p.id}` }));
    const orders = db.orders
      .filter((o) => o.ref.toLowerCase().includes(s) || o.customer.toLowerCase().includes(s))
      .slice(0, 4)
      .map((o) => ({ key: o.id, label: o.customer.trim() ? `${o.ref} · ${o.customer}` : o.ref, meta: o.status, to: `/orders/${o.id}` }));
    return [...products, ...orders];
  }, [q, db]);

  const go = (to: string) => {
    navigate(to);
    setQ('');
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className="relative hidden max-w-md flex-1 sm:block">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls="global-search-results"
        aria-label="Search products or orders"
        placeholder="Search products or orders…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && results[active]) go(results[active]!.to);
          if (e.key === 'Escape') { setQ(''); input.current?.blur(); }
        }}
        className="h-10 w-full rounded-ctl border border-line bg-canvas pl-9 pr-16 text-sm placeholder:text-subtle focus:border-primary focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary-ring"
      />
      <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-line bg-white px-1.5 text-[11px] text-muted">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
      {open && q.trim() && (
        <ul id="global-search-results" role="listbox" className="absolute inset-x-0 top-12 z-40 max-h-80 overflow-auto rounded-card border border-line bg-white p-1 shadow-pop">
          {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No products or orders match “{q}”.</li>}
          {results.map((r, i) => (
            <li key={r.key} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => go(r.to)} className={cx('flex w-full flex-col rounded-md px-3 py-2 text-left', i === active ? 'bg-primary-soft' : 'hover:bg-canvas')}>
                <span className="text-sm font-medium text-ink">{r.label}</span>
                <span className="text-xs capitalize text-muted">{r.meta}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
