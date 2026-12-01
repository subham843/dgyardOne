'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { WEB_SIDEBAR_ITEMS, hasAnyPermission } from '@dgyard/shared';
import {
  Banknote,
  BarChart3,
  Bell,
  Boxes,
  ChevronRight,
  ClipboardList,
  Clock,
  Compass,
  CreditCard,
  Factory,
  Landmark,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Truck,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  isOfflineSessionToken,
  pullWebLocalSnapshot,
  syncPendingWebQueue,
} from '@/lib/api-client';
import { getSnapshotCounts } from '@/lib/local-db';
import { useAuth } from '@/lib/auth-context';
import {
  SYNC_CHANGE_EVENT,
  getAutoSyncEnabled,
  getLastSyncAt,
  getWebApiBaseUrl,
  getWebSyncQueue,
  removeQueuedItem,
  retryFailedQueuedItems,
  setAutoSyncEnabled,
  setWebApiBaseUrl,
  type WebSyncQueueItem,
} from '@/lib/offline-sync';

const NAV_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  'order-management': ClipboardList,
  'order-booking': ShoppingBag,
  'sales-billing': Receipt,
  'purchase-management': ShoppingCart,
  inventory: Boxes,
  'products-brands': Sparkles,
  dealers: Store,
  suppliers: Factory,
  collections: Wallet,
  accounts: Landmark,
  staff: Users,
  attendance: Clock,
  payroll: Banknote,
  'live-tracking': MapPin,
  'field-visits': Compass,
  delivery: Truck,
  expenses: CreditCard,
  reports: BarChart3,
  notifications: Bell,
  settings: Settings,
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ErpShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [syncQueue, setSyncQueue] = useState<WebSyncQueueItem[]>([]);
  const [autoSync, setAutoSync] = useState(true);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [apiUrlDraft, setApiUrlDraft] = useState('');
  const [urlSavedFlash, setUrlSavedFlash] = useState(false);
  const [localCounts, setLocalCounts] = useState(() => getSnapshotCounts());
  const [offlineAuthNotice, setOfflineAuthNotice] = useState(false);

  const refreshSyncState = React.useCallback(() => {
    setSyncQueue(getWebSyncQueue());
    setAutoSync(getAutoSyncEnabled());
    setLastSyncAt(getLastSyncAt());
    setApiUrlDraft(getWebApiBaseUrl());
    setLocalCounts(getSnapshotCounts());
    setOfflineAuthNotice(isOfflineSessionToken());
  }, []);

  const handleRunSync = React.useCallback(
    async (retryFailed = false) => {
      if (!user || syncing) return;
      if (isOfflineSessionToken()) {
        setOfflineAuthNotice(true);
        return;
      }
      setSyncing(true);
      try {
        if (retryFailed) retryFailedQueuedItems();
        await syncPendingWebQueue(retryFailed);
      } finally {
        setSyncing(false);
        refreshSyncState();
      }
    },
    [user, syncing, refreshSyncState],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOnline(navigator.onLine);
    refreshSyncState();

    const onOnline = () => {
      setIsOnline(true);
      if (getAutoSyncEnabled() && user && !isOfflineSessionToken()) {
        void handleRunSync(false);
      }
    };
    const onOffline = () => setIsOnline(false);
    const onSyncChange = () => refreshSyncState();

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener(SYNC_CHANGE_EVENT, onSyncChange);

    const interval = window.setInterval(() => {
      if (navigator.onLine && getAutoSyncEnabled() && user && !isOfflineSessionToken()) {
        void pullWebLocalSnapshot(false)
          .then(() => refreshSyncState())
          .catch(() => {});
      }
    }, 180_000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(SYNC_CHANGE_EVENT, onSyncChange);
      window.clearInterval(interval);
    };
  }, [user, refreshSyncState, handleRunSync]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F8') {
        e.preventDefault();
        router.push('/sales');
      } else if (e.key === 'F9') {
        e.preventDefault();
        router.push('/purchases');
      } else if (e.altKey) {
        const k = e.key.toLowerCase();
        const routeMap: Record<string, string> = {
          d: '/dashboard',
          o: '/order-booking',
          s: '/sales',
          p: '/purchases',
          i: '/inventory',
          m: '/products',
          l: '/dealers',
          r: '/collections',
        };
        if (routeMap[k]) {
          e.preventDefault();
          router.push(routeMap[k]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-500 text-white shadow-xl shadow-indigo-500/25 animate-pulse">
          <Sparkles className="h-7 w-7" />
        </div>
        <div className="text-center">
          <div className="text-base font-bold tracking-tight text-slate-900">D.G.Yard One</div>
          <div className="mt-0.5 text-xs text-slate-500">Preparing your workspace...</div>
        </div>
      </div>
    );
  }

  const visibleNavItems = WEB_SIDEBAR_ITEMS.filter((item) =>
    hasAnyPermission(user.permissions, item.anyOfPermissions),
  );

  const navContent = (
    <div className="flex h-full flex-col bg-white/85 backdrop-blur-2xl border-r border-slate-200/75">
      <div className="flex items-center justify-between border-b border-slate-200/60 px-4 py-4">
        <Link href="/dashboard" className="flex items-center gap-3 group">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-500 text-white shadow-md shadow-indigo-500/25 transition-transform duration-200 group-hover:scale-105">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-extrabold tracking-tight text-slate-900">
                D.G.Yard
              </span>
              <span className="rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                One
              </span>
            </div>
            <div className="truncate text-[11px] font-medium text-slate-500 max-w-[155px]">
              {user.business.name}
            </div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {visibleNavItems.map((item) => {
          const active = pathname === item.href || pathname === `${item.href}/`;
          const IconComp = NAV_ICON_MAP[item.key] || LayoutDashboard;
          return (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`group flex items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-150 ${
                active
                  ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-500/20'
                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100/90 text-slate-500 group-hover:bg-white group-hover:text-indigo-600 group-hover:shadow-sm'
                  }`}
                >
                  <IconComp className="h-3.5 w-3.5" />
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {active && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-80" />}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-200/60 p-3">
        <div className="mb-2.5 rounded-2xl border border-slate-200/80 bg-gradient-to-b from-slate-50/90 to-white p-3 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-xs font-bold text-white shadow-sm">
              {getInitials(user.fullName)}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-slate-900">{user.fullName}</div>
              <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-indigo-600">
                <ShieldCheck className="h-3 w-3 shrink-0" />
                <span className="truncate">{user.roleName}</span>
              </div>
            </div>
          </div>
          {user.branch && (
            <div className="mt-2 rounded-lg bg-slate-100/75 px-2 py-1 text-[11px] font-medium text-slate-600">
              Branch: {user.branch.name}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-64 shrink-0 print:hidden lg:sticky lg:top-0 lg:block lg:h-screen">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex print:hidden lg:hidden">
          <div className="w-68 max-w-[82vw] animate-ios-scale-in">{navContent}</div>
          <div
            className="flex-1 bg-slate-900/35 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200/70 bg-white/75 px-4 py-3 backdrop-blur-xl print:hidden sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-slate-200/80 bg-white p-2 text-slate-600 shadow-sm hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                {title}
              </h1>
              {subtitle && (
                <p className="truncate text-[11px] font-medium text-slate-500 sm:text-xs">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            <div className="flex items-center gap-1 rounded-full border border-slate-200/90 bg-white/90 p-1 pl-2.5 text-xs shadow-sm">
              <button
                type="button"
                onClick={() => {
                  refreshSyncState();
                  setSyncModalOpen(true);
                }}
                className="flex items-center gap-1.5 pr-1 font-semibold"
                title="Open Sync Center & Server Connection"
              >
                <span className="relative flex h-2 w-2">
                  <span
                    className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                      isOnline ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  <span
                    className={`relative inline-flex h-2 w-2 rounded-full ${
                      isOnline ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                </span>
                {isOnline ? (
                  <Wifi className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 text-amber-600" />
                )}
                <span className={isOnline ? 'text-emerald-700' : 'text-amber-700'}>
                  {isOnline ? 'Online' : 'Offline'}
                </span>
                {syncQueue.length > 0 && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                    {syncQueue.length} Pending
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={syncing || !isOnline}
                onClick={() => void handleRunSync(false)}
                className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700 disabled:opacity-45"
                title={`Sync Now (Auto Sync: ${autoSync ? 'ON' : 'OFF'})`}
              >
                <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{syncing ? 'Syncing' : 'Sync'}</span>
              </button>
            </div>

            <div className="hidden text-right md:block">
              <div className="text-xs font-semibold text-slate-700">
                {user.godown ? `Godown: ${user.godown.name}` : 'All Godowns'}
              </div>
              <div className="mt-0.5 flex items-center justify-end gap-1 font-mono text-[10px] text-slate-400">
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">F8 Sales</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                  F9 Purchase
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                  Alt+O Order
                </span>
              </div>
            </div>
          </div>
        </header>

        <main className="erp-content flex-1 p-4 sm:p-6 lg:p-7 animate-ios-fade-up print:p-0">
          {children}
        </main>
      </div>

      {syncModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-md">
          <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/70 bg-white/95 shadow-2xl animate-ios-scale-in">
            <div className="flex items-center justify-between bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-5 py-3.5 text-xs text-white">
              <div className="flex items-center gap-2">
                <RefreshCw className={`h-4 w-4 text-indigo-300 ${syncing ? 'animate-spin' : ''}`} />
                <span className="font-bold tracking-wide">Offline Sync &amp; Server Center</span>
              </div>
              <button
                type="button"
                onClick={() => setSyncModalOpen(false)}
                className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/20"
              >
                Close
              </button>
            </div>
            <div className="space-y-4 p-5 text-xs">
              <div className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5">
                <div>
                  <div className="font-bold text-slate-900">
                    Automatic Sync When Reconnected
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Last synced:{' '}
                    {lastSyncAt ? new Date(lastSyncAt).toLocaleString('en-IN') : 'Not yet'}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSync}
                  onClick={() => {
                    setAutoSyncEnabled(!autoSync);
                    refreshSyncState();
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    autoSync ? 'bg-indigo-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      autoSync ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3 text-center">
                <div>
                  <div className="text-sm font-extrabold text-indigo-700">{localCounts.products}</div>
                  <div className="text-[10px] font-medium text-slate-600">Products</div>
                </div>
                <div>
                  <div className="text-sm font-extrabold text-indigo-700">{localCounts.dealers}</div>
                  <div className="text-[10px] font-medium text-slate-600">Dealers</div>
                </div>
                <div>
                  <div className="text-sm font-extrabold text-indigo-700">{localCounts.salesInvoices}</div>
                  <div className="text-[10px] font-medium text-slate-600">Invoices</div>
                </div>
                <div>
                  <div className="text-sm font-extrabold text-indigo-700">{localCounts.payments}</div>
                  <div className="text-[10px] font-medium text-slate-600">Payments</div>
                </div>
              </div>

              {offlineAuthNotice && isOnline && (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] text-amber-800">
                  <span>Signed in offline. Sign in online once to upload queued data.</span>
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700"
                  >
                    Re-Sign In
                  </button>
                </div>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={syncing || !isOnline}
                  onClick={() => void handleRunSync(false)}
                  className="flex-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 font-semibold text-white shadow-md shadow-indigo-500/20 hover:from-indigo-700 hover:to-violet-700 disabled:opacity-50"
                >
                  {syncing ? 'Syncing...' : 'Sync Now'}
                </button>
                <button
                  type="button"
                  disabled={syncing || !isOnline}
                  onClick={() => void handleRunSync(true)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Retry Failed
                </button>
              </div>

              <div>
                <div className="mb-1.5 font-bold text-slate-800">
                  Offline Pending Queue ({syncQueue.length})
                </div>
                {syncQueue.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3.5 text-slate-500">
                    All local entries are synced with the central database.
                  </div>
                ) : (
                  <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200">
                    {syncQueue.map((item) => (
                      <div key={item.id} className="flex items-center justify-between px-3.5 py-2.5">
                        <div>
                          <div className="font-semibold text-slate-800">
                            {item.label} ({item.status})
                          </div>
                          {item.errorMessage && (
                            <div className="text-[10px] text-rose-600">{item.errorMessage}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeQueuedItem(item.id)}
                          className="font-medium text-rose-600 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200/80 pt-3.5">
                <label className="mb-1.5 block font-bold text-slate-800">
                  API Server Endpoint URL
                </label>
                <div className="flex gap-2">
                  <input
                    value={apiUrlDraft}
                    onChange={(e) => setApiUrlDraft(e.target.value)}
                    placeholder="http://localhost:4000/api/v1"
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setWebApiBaseUrl(apiUrlDraft);
                      setUrlSavedFlash(true);
                      setTimeout(() => setUrlSavedFlash(false), 1800);
                    }}
                    className="rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
                  >
                    {urlSavedFlash ? 'Saved' : 'Save URL'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
