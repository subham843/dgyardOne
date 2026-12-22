'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  INDUSTRY_PRESETS,
  INDUSTRY_PROFILES,
  PERMISSIONS,
  WEB_SIDEBAR_GROUPS,
  WEB_SIDEBAR_ITEMS,
  hasAnyPermission,
  isModuleEntitled,
  type IndustryProfileCode,
} from '@dgyard/shared';
import {
  Banknote,
  BarChart3,
  Bell,
  BellOff,
  BookOpen,
  Boxes,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  Compass,
  CreditCard,
  Factory,
  FileCheck2,
  FileText,
  Landmark,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Plus,
  Receipt,
  RefreshCw,
  ScanBarcode,
  Search,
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
  apiFetch,
  isOfflineSessionToken,
  pullWebLocalSnapshot,
  syncPendingWebQueue,
} from '@/lib/api-client';
import { getSnapshotCounts } from '@/lib/local-db';
import { useAuth } from '@/lib/auth-context';
import { stripBasePath, withBasePath } from '@/lib/base-path';
import { useBusinessPreferences } from '@/lib/industry-prefs';
import {
  DesktopWorkstationFrame,
  useIsDesktopMode,
} from '@/components/desktop-chrome';
import { LicenseGateOverlay, type LicenseStatusResponse } from '@/components/license-gate';
import type { DesktopLicenseStatus } from '@/types/desktop';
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
  'pos-counter': ScanBarcode,
  quotations: FileText,
  'delivery-challans': FileCheck2,
  'order-management': ClipboardList,
  'order-booking': ShoppingBag,
  'sales-billing': Receipt,
  'purchase-management': ShoppingCart,
  inventory: Boxes,
  manufacturing: Factory,
  'products-brands': Sparkles,
  dealers: Store,
  suppliers: Factory,
  collections: Wallet,
  khata: BookOpen,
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

const SIDEBAR_SCROLL_KEY = 'dgyard_sidebar_scroll_v1';
let savedSidebarScrollTop = 0;

function readSavedSidebarScroll(): number {
  if (savedSidebarScrollTop > 0) return savedSidebarScrollTop;
  if (typeof window === 'undefined') return 0;
  try {
    const val = Number(sessionStorage.getItem(SIDEBAR_SCROLL_KEY) || '0');
    if (Number.isFinite(val) && val > 0) {
      savedSidebarScrollTop = val;
      return val;
    }
  } catch {
    // ignore storage failures
  }
  return 0;
}

function writeSavedSidebarScroll(top: number): void {
  const safeTop = Math.max(0, Math.round(top));
  savedSidebarScrollTop = safeTop;
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(SIDEBAR_SCROLL_KEY, String(safeTop));
  } catch {
    // ignore storage failures
  }
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function ErpShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const {
    user,
    loading,
    companies,
    platformReturnSession,
    returnToPlatformAdmin,
    refreshCompanies,
    switchCloudCompany,
    createCloudCompany,
    logout,
    updateSessionSubscription,
  } = useAuth();
  const [returningToAdmin, setReturningToAdmin] = useState(false);
  const isDesktopMode = useIsDesktopMode();
  const { prefs: industryPrefs } = useBusinessPreferences();
  const pathname = usePathname();
  const router = useRouter();
  const desktopNavRef = useRef<HTMLElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [companyTab, setCompanyTab] = useState<'list' | 'create'>('list');
  const [companyBusy, setCompanyBusy] = useState(false);
  const [companyError, setCompanyError] = useState<string | null>(null);
  const [newCompanyForm, setNewCompanyForm] = useState<{
    businessName: string;
    legalName: string;
    gstin: string;
    city: string;
    state: string;
    industryType: IndustryProfileCode;
  }>({
    businessName: '',
    legalName: '',
    gstin: '',
    city: '',
    state: '',
    industryType: 'GENERAL_TRADING',
  });
  const [desktopLicense, setDesktopLicense] = useState<DesktopLicenseStatus | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [syncQueue, setSyncQueue] = useState<WebSyncQueueItem[]>([]);
  const [autoSync, setAutoSync] = useState(true);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [apiUrlDraft, setApiUrlDraft] = useState('');
  const [urlSavedFlash, setUrlSavedFlash] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [localCounts, setLocalCounts] = useState(() => getSnapshotCounts());
  const [offlineAuthNotice, setOfflineAuthNotice] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [bellOpen, setBellOpen] = useState(false);
  const [notifMuted, setNotifMuted] = useState(false);
  const [browserPushPerm, setBrowserPushPerm] = useState<string>('default');
  const [liveToast, setLiveToast] = useState<{
    id: string;
    title: string;
    body: string;
    targetScreen?: string | null;
  } | null>(null);
  const seenNotifIdsRef = React.useRef<Set<string> | null>(null);
  const activeNotifScopeRef = React.useRef<string | null>(null);
  const [notifications, setNotifications] = useState<
    Array<{
      id: string;
      eventType: string;
      title: string;
      body: string;
      targetScreen?: string | null;
      readAt: string | null;
      createdAt: string;
    }>
  >([]);

  const resolveNotificationHref = React.useCallback((targetScreen?: string | null) => {
    const map: Record<string, string> = {
      orders: '/orders',
      deliveries: '/deliveries',
      sales: '/sales',
      collections: '/collections',
      purchases: '/purchases',
      inventory: '/inventory',
      attendance: '/attendance',
      staff: '/staff',
    };
    return (targetScreen && map[targetScreen]) || '/notifications';
  }, []);

  const playNotificationChime = React.useCallback(() => {
    if (notifMuted || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const playTone = (freq: number, offset: number, dur: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + offset);
        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.06, now + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + dur + 0.02);
      };
      playTone(659.25, 0, 0.22);
      playTone(880, 0.11, 0.34);
    } catch {
      // Ignore WebAudio autoplay restrictions cleanly
    }
  }, [notifMuted]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setNotifMuted(localStorage.getItem('dgyard_notif_muted') === '1');
    if ('Notification' in window) {
      setBrowserPushPerm(Notification.permission);
    }
  }, []);

  useEffect(() => {
    const nextScope = user ? `${user.business.id}:${user.memberId}` : null;
    activeNotifScopeRef.current = nextScope;
    seenNotifIdsRef.current = null;
    setNotifications([]);
    setLiveToast(null);
  }, [user?.business?.id, user?.memberId]);

  const loadNotifications = React.useCallback(async () => {
    if (!user || isOfflineSessionToken()) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const reqScope = `${user.business.id}:${user.memberId}`;
    try {
      const rows = await apiFetch<
        Array<{
          id: string;
          eventType: string;
          title: string;
          body: string;
          targetScreen?: string | null;
          readAt: string | null;
          createdAt: string;
        }>
      >('/notifications');
      if (activeNotifScopeRef.current !== reqScope) return;
      const list = Array.isArray(rows) ? rows : [];
      setNotifications(list);

      if (seenNotifIdsRef.current === null) {
        seenNotifIdsRef.current = new Set(list.map((r) => r.id));
        return;
      }

      const freshUnread = list.filter(
        (r) => !r.readAt && !seenNotifIdsRef.current!.has(r.id),
      );
      for (const r of list) seenNotifIdsRef.current.add(r.id);

      if (freshUnread.length > 0) {
        const latest = freshUnread[0];
        setLiveToast({
          id: latest.id,
          title: latest.title,
          body: latest.body,
          targetScreen: latest.targetScreen,
        });
        playNotificationChime();
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            const deskNotif = new Notification(latest.title, { body: latest.body });
            deskNotif.onclick = () => {
              window.focus();
              router.push(resolveNotificationHref(latest.targetScreen));
              deskNotif.close();
            };
          } catch {
            // Ignore browser Notification exceptions
          }
        }
      }
    } catch {
      // Ignore background notification fetch failures
    }
  }, [user, playNotificationChime, resolveNotificationHref, router]);

  useEffect(() => {
    if (!liveToast) return;
    const t = window.setTimeout(() => setLiveToast(null), 5500);
    return () => window.clearTimeout(t);
  }, [liveToast]);

  useEffect(() => {
    if (!user) return;
    void loadNotifications();
    const timer = window.setInterval(() => {
      void loadNotifications();
    }, 15_000);
    const onFocus = () => {
      void loadNotifications();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [user, loadNotifications]);

  useEffect(() => {
    if (bellOpen) void loadNotifications();
  }, [bellOpen, loadNotifications]);

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  async function markNotificationRead(id: string) {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)),
    );
    try {
      await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
    } catch {
      // Ignore transient failure
    }
  }

  async function markAllNotificationsRead() {
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? now })));
    try {
      await apiFetch('/notifications/mark-all-read', { method: 'POST' });
    } catch {
      // Ignore transient failure
    }
  }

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
      if (typeof window !== 'undefined' && !window.dgyardDesktop?.isDesktop) {
        if (!stripBasePath(window.location.pathname).startsWith('/login')) {
          window.location.replace(withBasePath('/login/'));
        }
      } else {
        router.replace('/login/');
      }
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    async function syncLicenseState() {
      const desktopLic = typeof window !== 'undefined' ? window.dgyardDesktop?.license : undefined;
      if (desktopLic) {
        const localStatus = await desktopLic.getStatus().catch(() => null);
        if (!cancelled && localStatus) setDesktopLicense(localStatus);
      }
      if (typeof navigator !== 'undefined' && navigator.onLine && !isOfflineSessionToken()) {
        try {
          const live = await apiFetch<LicenseStatusResponse>('/licensing/status');
          if (cancelled) return;
          updateSessionSubscription(live.subscription);
          if (desktopLic && live.publicKeyPem) {
            await desktopLic.syncPublicKey(live.publicKeyPem).catch(() => {});
            if (live.activeLicense?.signedToken) {
              const activated = await desktopLic
                .activateOffline(live.activeLicense.signedToken, live.publicKeyPem)
                .catch(() => null);
              if (!cancelled && activated?.ok && activated.status) {
                setDesktopLicense(activated.status);
              }
            }
          }
        } catch {
          // ignore transient offline/network error
        }
      }
    }
    void syncLicenseState();
    return () => {
      cancelled = true;
    };
  }, [user?.business?.id, updateSessionSubscription]);

  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteQuery('');
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'F8') {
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

  useIsomorphicLayoutEffect(() => {
    if (loading || !user) return;
    const restore = (navEl: HTMLElement | null) => {
      if (!navEl || navEl.clientHeight <= 0) return;
      const saved = readSavedSidebarScroll();
      if (saved > 0) {
        navEl.scrollTop = saved;
      }
      const activeEl = navEl.querySelector<HTMLElement>('[data-nav-active="true"]');
      if (activeEl) {
        const navRect = navEl.getBoundingClientRect();
        const itemRect = activeEl.getBoundingClientRect();
        if (itemRect.top < navRect.top || itemRect.bottom > navRect.bottom) {
          activeEl.scrollIntoView({ block: 'nearest' });
          writeSavedSidebarScroll(navEl.scrollTop);
        }
      }
    };
    restore(desktopNavRef.current);
    if (mobileOpen) {
      restore(mobileNavRef.current);
    }
  }, [loading, user, pathname, mobileOpen]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('dgyard_sidebar_collapsed_v1');
      if (saved) setCollapsedGroups(JSON.parse(saved));
    } catch {
      // ignore storage failures
    }
  }, []);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4">
        <img
          src={withBasePath('/dgyard-one-logo.png')}
          alt="D.G.Yard One"
          className="h-14 w-14 rounded-2xl object-cover shadow-xl shadow-indigo-500/20 animate-pulse"
        />
        <div className="text-center">
          <div className="text-base font-extrabold tracking-tight text-slate-900">
            D.G.Yard One
          </div>
          <div className="text-[11px] font-semibold text-indigo-600">Universal Business ERP</div>
          <div className="mt-1 text-xs text-slate-500">Preparing your workspace...</div>
        </div>
      </div>
    );
  }

  const userPermissions = Array.isArray(user.permissions) ? user.permissions : [];
  const visibleNavItems = WEB_SIDEBAR_ITEMS.filter((item) => {
    if (!hasAnyPermission(userPermissions, item.anyOfPermissions)) return false;
    if (!isModuleEntitled(user.subscription?.enabledModules, item.key)) return false;
    if (item.featureFlag === 'enableBomProduction' && !industryPrefs.enableBomProduction) {
      return false;
    }
    return true;
  });

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        sessionStorage.setItem('dgyard_sidebar_collapsed_v1', JSON.stringify(next));
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  const renderNavContent = (navRef: React.RefObject<HTMLElement>, layoutScope: string) => (
    <div className="flex h-full flex-col bg-white/85 backdrop-blur-2xl border-r border-slate-200/75">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 px-4 py-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Link href="/dashboard" className="shrink-0 group">
            <img
              src={withBasePath('/dgyard-one-logo.png')}
              alt="D.G.Yard One"
              className="h-10 w-10 rounded-2xl object-cover shadow-md shadow-indigo-500/15 transition-transform duration-200 group-hover:scale-105"
            />
          </Link>
          <div className="min-w-0 flex-1">
            <Link
              href="/dashboard"
              className="block truncate text-sm font-extrabold tracking-tight text-slate-900 hover:text-indigo-700"
            >
              D.G.Yard One
            </Link>
            {!user.business.id.startsWith('offline-') && !isOfflineSessionToken() ? (
              <button
                type="button"
                onClick={() => {
                  setCompanyError(null);
                  setCompanyTab('list');
                  setCompanyModalOpen(true);
                  void refreshCompanies();
                }}
                title="Switch or create company"
                className="mt-0.5 inline-flex max-w-full items-center gap-1 rounded-lg bg-indigo-50/80 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                <span className="truncate max-w-[130px]">{user.business.name}</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </button>
            ) : (
              <div className="truncate text-[11px] font-semibold text-indigo-600 max-w-[155px]">
                {user.business.name}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav
        ref={navRef}
        onScroll={(e) => {
          if (e.currentTarget.clientHeight > 0) {
            writeSavedSidebarScroll(e.currentTarget.scrollTop);
          }
        }}
        className="flex-1 overflow-y-auto px-3 py-3 space-y-4"
      >
        {WEB_SIDEBAR_GROUPS.map((grp) => {
          const items = visibleNavItems.filter((i) => i.group === grp.key);
          if (items.length === 0) return null;
          const hasActiveItem = items.some((i) => pathname === i.href || pathname === `${i.href}/`);
          const isCollapsed = Boolean(collapsedGroups[grp.key]) && !hasActiveItem;
          return (
            <div key={grp.key}>
              <button
                type="button"
                onClick={() => toggleGroup(grp.key)}
                className="mb-1 flex w-full items-center justify-between rounded-lg px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:bg-slate-100/70 hover:text-slate-600"
              >
                <span>{grp.label}</span>
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
              {!isCollapsed && (
              <div className="space-y-0.5">
                {items.map((item) => {
                  const active = pathname === item.href || pathname === `${item.href}/`;
                  const IconComp = NAV_ICON_MAP[item.key] || LayoutDashboard;
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      data-nav-active={active ? 'true' : undefined}
                      onClick={() => {
                        if (navRef.current && navRef.current.clientHeight > 0) {
                          writeSavedSidebarScroll(navRef.current.scrollTop);
                        }
                        setMobileOpen(false);
                      }}
                      className={`group relative flex items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium transition-colors duration-150 ${
                        active
                          ? 'text-white'
                          : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={`web-sidebar-active-pill-${layoutScope}`}
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 shadow-md shadow-indigo-500/20"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-2.5 min-w-0">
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
                      {active && <ChevronRight className="relative z-10 h-3.5 w-3.5 shrink-0 opacity-80" />}
                    </Link>
                  );
                })}
              </div>
              )}
            </div>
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
        {userPermissions.includes(PERMISSIONS.SETTINGS_MANAGE) && (
          <Link
            href="/portal"
            onClick={() => {
              if (navRef.current && navRef.current.clientHeight > 0) {
                writeSavedSidebarScroll(navRef.current.scrollTop);
              }
              setMobileOpen(false);
            }}
            className="mb-2 flex w-full items-center justify-between rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/80"
          >
            <span className="flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>License &amp; Devices</span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 opacity-70" />
          </Link>
        )}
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

  const bellWidget = (
    <div className="relative">
      <button
        type="button"
        onClick={() => setBellOpen((prev) => !prev)}
        className={
          isDesktopMode
            ? 'relative inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-300/80 bg-white/90 text-slate-600 hover:border-[#0071E3]/60 hover:text-[#0071E3]'
            : 'relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-600 shadow-sm hover:border-indigo-300 hover:text-indigo-600'
        }
        aria-label="Notifications"
        title="Activity Notifications"
      >
        <Bell className={isDesktopMode ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white shadow-sm">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {bellOpen && (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => setBellOpen(false)}
              aria-hidden="true"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="absolute right-0 top-10 z-50 w-80 sm:w-96 origin-top-right overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-2xl backdrop-blur-xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
                <div>
                  <div className="text-xs font-bold text-slate-900">Notifications</div>
                  <div className="text-[11px] text-slate-500">
                    {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !notifMuted;
                      setNotifMuted(next);
                      if (typeof window !== 'undefined') {
                        localStorage.setItem('dgyard_notif_muted', next ? '1' : '0');
                      }
                    }}
                    title={notifMuted ? 'Unmute alert sound' : 'Mute alert sound'}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
                  >
                    {notifMuted ? (
                      <BellOff className="h-3.5 w-3.5 text-amber-600" />
                    ) : (
                      <Bell className="h-3.5 w-3.5 text-indigo-600" />
                    )}
                  </button>
                  {browserPushPerm === 'default' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof window !== 'undefined' && 'Notification' in window) {
                          void Notification.requestPermission().then((perm) =>
                            setBrowserPushPerm(perm),
                          );
                        }
                      }}
                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                    >
                      Desktop Alerts
                    </button>
                  )}
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void markAllNotificationsRead()}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
              </div>
              <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                {notifications.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-500">
                    No activity notifications yet.
                  </div>
                ) : (
                  notifications.slice(0, 12).map((n) => (
                    <div
                      key={n.id}
                      onClick={() => {
                        if (!n.readAt) void markNotificationRead(n.id);
                        if (n.targetScreen) {
                          setBellOpen(false);
                          router.push(resolveNotificationHref(n.targetScreen));
                        }
                      }}
                      className={`cursor-pointer px-4 py-2.5 transition-colors hover:bg-slate-50 ${
                        n.readAt ? 'bg-white' : 'bg-indigo-50/45'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-900">{n.title}</div>
                        {!n.readAt && (
                          <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-600" />
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-snug text-slate-600">{n.body}</div>
                      <div className="mt-1 text-[10px] text-slate-400">
                        {new Date(n.createdAt).toLocaleString('en-IN')}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-center">
                <Link
                  href="/notifications"
                  onClick={() => setBellOpen(false)}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  View all notifications →
                </Link>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );

  const workspaceBody = (() => {
    const isPlatformRoute = pathname === '/platform' || pathname === '/platform/';
    const desktopBlocked =
      desktopLicense &&
      ['EXPIRED', 'CLOCK_TAMPERED', 'HARDWARE_MISMATCH', 'TAMPERED'].includes(desktopLicense.status);
    const cloudBlocked = Boolean(user.subscription?.isBlocked);
    const shouldLock =
      (cloudBlocked || desktopBlocked) && !(user.isPlatformAdmin && isPlatformRoute);

    if (shouldLock) {
      const reasonTitle =
        desktopLicense?.status === 'CLOCK_TAMPERED'
          ? 'System Clock Tampering Detected'
          : desktopLicense?.status === 'HARDWARE_MISMATCH'
            ? 'Hardware Mismatch — Re-Activation Needed'
            : user.subscription?.status === 'SUSPENDED'
              ? 'Company Subscription Suspended'
              : 'D.G.Yard One License Expired';
      const reasonBody =
        desktopLicense?.reason ||
        (user.subscription?.status === 'SUSPENDED'
          ? 'Access has been temporarily paused by D.G.Yard support. Contact support or activate an updated key.'
          : 'Your software validity period has ended. Enter a renewal License Key or signed .cosmolicense token below without losing any existing company data.');

      return (
        <LicenseGateOverlay
          businessName={user.business.name}
          reasonTitle={reasonTitle}
          reasonBody={reasonBody}
          onActivated={(live, desktop) => {
            if (live) updateSessionSubscription(live.subscription);
            if (desktop) setDesktopLicense(desktop);
          }}
          onSignOut={() => void logout()}
        />
      );
    }

    return (
      <>
        {user.subscription?.isExpiringSoon && user.subscription.daysRemaining !== null && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 print:hidden">
            <div>
              <span className="font-bold">License Notice:</span> {user.business.name}&apos;s{' '}
              <span className="font-semibold">{user.subscription.billingCycle}</span> subscription
              expires in{' '}
              <span className="font-bold">
                {Math.max(0, user.subscription.daysRemaining)} day(s)
              </span>
              .
            </div>
            <Link
              href="/settings"
              className="rounded-lg bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700"
            >
              Renew License
            </Link>
          </div>
        )}
        {children}
      </>
    );
  })();

  return (
    <>
      {isDesktopMode ? (
        <DesktopWorkstationFrame
          title={title}
          subtitle={subtitle}
          pathname={pathname}
          user={user}
          userPermissions={userPermissions}
          visibleNavItems={visibleNavItems}
          navIconMap={NAV_ICON_MAP}
          collapsedGroups={collapsedGroups}
          toggleGroup={toggleGroup}
          desktopNavRef={desktopNavRef}
          readSavedSidebarScroll={readSavedSidebarScroll}
          writeSavedSidebarScroll={writeSavedSidebarScroll}
          isOfflineSession={isOfflineSessionToken()}
          isOnline={isOnline}
          syncing={syncing}
          pendingSyncCount={syncQueue.length}
          desktopLicense={desktopLicense}
          platformReturnSession={Boolean(platformReturnSession)}
          returningToAdmin={returningToAdmin}
          onReturnToPlatformAdmin={() => {
            setReturningToAdmin(true);
            void returnToPlatformAdmin().catch(() => setReturningToAdmin(false));
          }}
          onOpenCompanyModal={() => {
            setCompanyError(null);
            setCompanyTab('list');
            setCompanyModalOpen(true);
            void refreshCompanies();
          }}
          onOpenPalette={() => {
            setPaletteQuery('');
            setPaletteOpen(true);
          }}
          onOpenSyncModal={() => {
            refreshSyncState();
            setSyncModalOpen(true);
          }}
          onRunSync={() => void handleRunSync(false)}
          onNavigate={(href) => router.push(href)}
          onLogout={() => void logout()}
          bellWidget={bellWidget}
        >
          {workspaceBody}
        </DesktopWorkstationFrame>
      ) : (
        <div className="flex min-h-screen print:block print:min-h-0">
      <aside className="hidden w-64 shrink-0 print:hidden lg:sticky lg:top-0 lg:block lg:h-screen">
        {renderNavContent(desktopNavRef, 'desktop')}
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex print:hidden lg:hidden"
          >
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="w-68 max-w-[82vw]"
            >
              {renderNavContent(mobileNavRef, 'mobile')}
            </motion.div>
            <div
              className="flex-1 bg-slate-900/35 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col print:block">
        {platformReturnSession && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-400/30 bg-slate-950 px-4 py-2 text-xs text-white print:hidden sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/25 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-200">
                <ShieldCheck className="h-3 w-3" />
                DGYARDONE Super Admin
              </span>
              <span className="font-semibold text-slate-200">
                Logged in to <b className="text-white">{user.business.name}</b> as{' '}
                <b className="text-emerald-300">{user.fullName}</b> ({user.roleName})
              </span>
            </div>
            <button
              type="button"
              disabled={returningToAdmin}
              onClick={() => {
                setReturningToAdmin(true);
                void returnToPlatformAdmin().catch(() => setReturningToAdmin(false));
              }}
              className="rounded-lg bg-indigo-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm hover:bg-indigo-400 disabled:opacity-60"
            >
              {returningToAdmin ? 'Returning...' : 'Back to DGYARDONE Admin'}
            </button>
          </div>
        )}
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

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => {
                setPaletteQuery('');
                setPaletteOpen(true);
              }}
              className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-medium text-slate-500 shadow-sm hover:border-indigo-300 hover:text-slate-800"
              title="Quick Jump (Ctrl+K)"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span>Quick Jump</span>
              <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
                Ctrl+K
              </kbd>
            </button>

            {userPermissions.includes(PERMISSIONS.SALES_CREATE) && pathname !== '/sales' && (
              <Link
                href="/sales"
                className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Bill</span>
              </Link>
            )}

            {bellWidget}

            <div className="flex items-center gap-1 rounded-full border border-slate-200/90 bg-white/90 p-1 pl-2.5 text-xs shadow-sm">
              <button
                type="button"
                onClick={() => {
                  refreshSyncState();
                  setSyncModalOpen(true);
                }}
                className="flex items-center gap-1.5 pr-1 font-semibold"
                title="Sync Status & Connection"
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
                    {syncQueue.length} Saved
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={syncing || !isOnline}
                onClick={() => void handleRunSync(false)}
                className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-45"
                title={`Sync Now (Auto Sync: ${autoSync ? 'ON' : 'OFF'})`}
              >
                <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{syncing ? 'Syncing' : 'Sync'}</span>
              </button>
            </div>
          </div>
        </header>

        <motion.main
          key={pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="erp-content flex-1 p-4 sm:p-6 lg:p-7 print:block print:p-0 print:[transform:none]"
        >
          {workspaceBody}
        </motion.main>
      </div>
      </div>
      )}

      <AnimatePresence>
        {companyModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm print:hidden"
            onClick={() => !companyBusy && setCompanyModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-lg rounded-3xl border border-slate-200/80 bg-white p-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                    <Building2 className="h-4.5 w-4.5" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Your Companies</h3>
                    <p className="text-[11px] text-slate-500">
                      Switch companies or create a new company with this login
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={companyBusy}
                  onClick={() => setCompanyModalOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {(user.roleCode === 'OWNER' ||
                user.isPlatformAdmin ||
                userPermissions.includes(PERMISSIONS.SETTINGS_MANAGE)) && (
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCompanyError(null);
                      setCompanyTab('list');
                    }}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold ${
                      companyTab === 'list'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Switch Company ({Math.max(companies.length, 1)})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCompanyError(null);
                      setCompanyTab('create');
                    }}
                    className={`inline-flex items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-semibold ${
                      companyTab === 'create'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create New Company
                  </button>
                </div>
              )}

              {companyError && (
                <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {companyError}
                </div>
              )}

              {companyTab === 'list' ? (
                <div className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-1">
                  {(companies.length > 0
                    ? companies
                    : [
                        {
                          memberId: user.memberId,
                          businessId: user.business.id,
                          name: user.business.name,
                          legalName: null,
                          city: null,
                          state: null,
                          gstin: null,
                          roleCode: user.roleCode,
                          roleName: user.roleName,
                          branchName: user.branch?.name ?? null,
                          subscriptionStatus: user.subscription?.status || 'ACTIVE',
                        },
                      ]
                  ).map((comp) => {
                    const isActive = comp.businessId === user.business.id;
                    return (
                      <div
                        key={comp.businessId}
                        className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 ${
                          isActive
                            ? 'border-indigo-300 bg-indigo-50/50'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-slate-900">{comp.name}</div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-500">
                            {[comp.roleName, comp.city, comp.gstin].filter(Boolean).join(' • ')}
                          </div>
                        </div>
                        {isActive ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
                            <Check className="h-3 w-3" />
                            Active
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={companyBusy}
                            onClick={async () => {
                              setCompanyBusy(true);
                              setCompanyError(null);
                              try {
                                await switchCloudCompany(comp.businessId);
                              } catch (err) {
                                setCompanyError(
                                  err instanceof Error ? err.message : 'Unable to switch company',
                                );
                                setCompanyBusy(false);
                              }
                            }}
                            className="shrink-0 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            {companyBusy ? 'Opening...' : 'Switch'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setCompanyBusy(true);
                    setCompanyError(null);
                    try {
                      await createCloudCompany(newCompanyForm);
                    } catch (err) {
                      setCompanyError(
                        err instanceof Error ? err.message : 'Unable to create company',
                      );
                      setCompanyBusy(false);
                    }
                  }}
                  className="mt-4 space-y-3"
                >
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Company Name *
                    </label>
                    <input
                      required
                      value={newCompanyForm.businessName}
                      onChange={(e) =>
                        setNewCompanyForm((p) => ({ ...p, businessName: e.target.value }))
                      }
                      placeholder="e.g. Apex Distributors Pvt Ltd"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Business Type
                      </label>
                      <select
                        value={newCompanyForm.industryType}
                        onChange={(e) =>
                          setNewCompanyForm((p) => ({
                            ...p,
                            industryType: e.target.value as IndustryProfileCode,
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                      >
                        {INDUSTRY_PROFILES.map((code) => (
                          <option key={code} value={code}>
                            {INDUSTRY_PRESETS[code].shortLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        GSTIN (Optional)
                      </label>
                      <input
                        value={newCompanyForm.gstin}
                        onChange={(e) =>
                          setNewCompanyForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))
                        }
                        placeholder="e.g. 10AABCU9603R1ZM"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium uppercase text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        City
                      </label>
                      <input
                        value={newCompanyForm.city}
                        onChange={(e) => setNewCompanyForm((p) => ({ ...p, city: e.target.value }))}
                        placeholder="City"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        State
                      </label>
                      <input
                        value={newCompanyForm.state}
                        onChange={(e) => setNewCompanyForm((p) => ({ ...p, state: e.target.value }))}
                        placeholder="State"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={companyBusy}
                      onClick={() => setCompanyModalOpen(false)}
                      className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={companyBusy}
                      className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700 disabled:opacity-50"
                    >
                      {companyBusy ? 'Creating Company...' : 'Create & Open Company'}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {paletteOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 px-4 pt-20 backdrop-blur-sm"
            onClick={() => setPaletteOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: -6 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-2xl backdrop-blur-xl"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
              <Search className="h-4 w-4 text-indigo-600" />
              <input
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setPaletteOpen(false);
                  if (e.key === 'Enter') {
                    const match = visibleNavItems.find((i) =>
                      i.label.toLowerCase().includes(paletteQuery.trim().toLowerCase()),
                    );
                    if (match) {
                      setPaletteOpen(false);
                      router.push(match.href);
                    }
                  }
                }}
                placeholder="Jump to any page (Sales, Order, Stock, Payroll, Staff...)"
                className="w-full border-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0"
              />
              <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                ESC
              </kbd>
            </div>
            <div className="max-h-72 divide-y divide-slate-50 overflow-y-auto p-1.5">
              {visibleNavItems
                .filter((i) => i.label.toLowerCase().includes(paletteQuery.trim().toLowerCase()))
                .map((item) => {
                  const IconComp = NAV_ICON_MAP[item.key] || LayoutDashboard;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setPaletteOpen(false);
                        router.push(item.href);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <span className="flex items-center gap-2.5">
                        <IconComp className="h-4 w-4 text-slate-400" />
                        <span>{item.label}</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
                    </button>
                  );
                })}
            </div>
          </motion.div>
        </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {syncModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-md"
            onClick={() => setSyncModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 6 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/70 bg-white/95 shadow-2xl backdrop-blur-xl"
            >
            <div className="flex items-center justify-between bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-5 py-3.5 text-xs text-white">
              <div className="flex items-center gap-2">
                <RefreshCw className={`h-4 w-4 text-indigo-300 ${syncing ? 'animate-spin' : ''}`} />
                <span className="font-bold tracking-wide">Data Sync</span>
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
                  Pending Changes ({syncQueue.length})
                </div>
                {syncQueue.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3.5 text-slate-500">
                    All local data is up to date.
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
                  Server Address (Advanced)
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
          </motion.div>
        </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {liveToast && (
          <motion.div
            key={liveToast.id}
            initial={{ opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => {
              void markNotificationRead(liveToast.id);
              const href = resolveNotificationHref(liveToast.targetScreen);
              setLiveToast(null);
              router.push(href);
            }}
            className="fixed right-4 top-16 z-50 w-80 cursor-pointer rounded-2xl border border-indigo-200/90 bg-white/95 p-3.5 shadow-2xl backdrop-blur-xl print:hidden"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Bell className="h-3.5 w-3.5" />
                </span>
                <div className="text-xs font-bold text-slate-900">{liveToast.title}</div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLiveToast(null);
                }}
                className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1 pl-9 text-[11px] leading-snug text-slate-600">{liveToast.body}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
