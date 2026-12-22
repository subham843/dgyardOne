'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Copy,
  FolderOpen,
  HardDrive,
  Keyboard,
  LogOut,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { PERMISSIONS, WEB_SIDEBAR_GROUPS, WEB_SIDEBAR_ITEMS } from '@dgyard/shared';
import { withBasePath } from '@/lib/base-path';
import type { DesktopLicenseStatus } from '@/types/desktop';

type WebNavItem = (typeof WEB_SIDEBAR_ITEMS)[number];

export function useIsDesktopMode(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.dgyardDesktop?.isDesktop);
  });

  useEffect(() => {
    const active = typeof window !== 'undefined' && Boolean(window.dgyardDesktop?.isDesktop);
    setIsDesktop(active);
    if (active && typeof document !== 'undefined') {
      document.documentElement.classList.add('dgyard-desktop-mode');
    }
  }, []);

  return isDesktop;
}

export function DesktopWindowButtons({ compact = false }: { compact?: boolean }) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const wc = window.dgyardDesktop?.windowControls;
    if (!wc) return;
    let active = true;
    void wc
      .getMeta()
      .then((m) => {
        if (active) setMaximized(Boolean(m.maximized));
      })
      .catch(() => {});
    const unsub = wc.onMaximizedChanged((nextMax) => {
      if (active) setMaximized(nextMax);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const wc = typeof window !== 'undefined' ? window.dgyardDesktop?.windowControls : undefined;
  if (!wc) return null;

  const btnSize = compact ? 'h-8 w-9' : 'h-10 w-11';

  return (
    <div className="desktop-no-drag flex items-center">
      <button
        type="button"
        onClick={() => void wc.minimize()}
        title="Minimize Window"
        aria-label="Minimize Window"
        className={`inline-flex ${btnSize} items-center justify-center text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900`}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() =>
          void wc.maximizeToggle().then((res) => setMaximized(Boolean(res?.maximized)))
        }
        title={maximized ? 'Restore Window' : 'Maximize Window'}
        aria-label={maximized ? 'Restore Window' : 'Maximize Window'}
        className={`inline-flex ${btnSize} items-center justify-center text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900`}
      >
        {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
      </button>
      <button
        type="button"
        onClick={() => void wc.close()}
        title="Close D.G.Yard One"
        aria-label="Close Window"
        className={`inline-flex ${btnSize} items-center justify-center text-slate-600 transition-colors hover:bg-rose-600 hover:text-white`}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

interface DesktopWorkstationFrameProps {
  title: string;
  subtitle?: string;
  pathname: string;
  user: {
    fullName: string;
    roleName: string;
    business: { id: string; name: string };
    branch: { name: string } | null;
    subscription?: {
      billingCycle: string;
      daysRemaining: number | null;
    } | null;
  };
  userPermissions: string[];
  visibleNavItems: WebNavItem[];
  navIconMap: Record<string, React.ComponentType<{ className?: string }>>;
  collapsedGroups: Record<string, boolean>;
  toggleGroup: (key: string) => void;
  desktopNavRef: React.RefObject<HTMLElement>;
  readSavedSidebarScroll: () => number;
  writeSavedSidebarScroll: (top: number) => void;
  isOfflineSession: boolean;
  isOnline: boolean;
  syncing: boolean;
  pendingSyncCount: number;
  desktopLicense: DesktopLicenseStatus | null;
  platformReturnSession: boolean;
  returningToAdmin: boolean;
  onReturnToPlatformAdmin: () => void;
  onOpenCompanyModal: () => void;
  onOpenPalette: () => void;
  onOpenSyncModal: () => void;
  onRunSync: () => void;
  onNavigate: (href: string) => void;
  onLogout: () => void;
  bellWidget: React.ReactNode;
  children: React.ReactNode;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function DesktopWorkstationFrame(props: DesktopWorkstationFrameProps) {
  const {
    title,
    subtitle,
    pathname,
    user,
    userPermissions,
    visibleNavItems,
    navIconMap,
    collapsedGroups,
    toggleGroup,
    desktopNavRef,
    writeSavedSidebarScroll,
    isOfflineSession,
    isOnline,
    syncing,
    pendingSyncCount,
    desktopLicense,
    platformReturnSession,
    returningToAdmin,
    onReturnToPlatformAdmin,
    onOpenCompanyModal,
    onOpenPalette,
    onOpenSyncModal,
    onRunSync,
    onNavigate,
    onLogout,
    bellWidget,
    children,
  } = props;

  const [appVersion, setAppVersion] = useState('0.3.9');
  const [vaultLabel, setVaultLabel] = useState('Local Vault Ready');
  const [clockText, setClockText] = useState('');
  const [otaReadyVersion, setOtaReadyVersion] = useState<string | null>(null);

  useEffect(() => {
    const wc = window.dgyardDesktop?.windowControls;
    if (wc) {
      void wc
        .getMeta()
        .then((m) => {
          if (m?.appVersion) setAppVersion(m.appVersion);
        })
        .catch(() => {});
    }
    const ota = window.dgyardDesktop?.ota;
    let unsubOta = () => {};
    if (ota) {
      void ota
        .getStatus()
        .then((st) => {
          if (st?.updateReady && st.pendingVersion) {
            setOtaReadyVersion(st.pendingVersion);
          }
        })
        .catch(() => {});
      unsubOta = ota.onUpdateReady((st) => {
        if (st?.updateReady && st.pendingVersion) {
          setOtaReadyVersion(st.pendingVersion);
        }
      });
    }
    const dc = window.dgyardDesktop?.dataCenter;
    if (dc) {
      void dc
        .getInfo()
        .then((info) => {
          if (info?.activeCompanyName) {
            setVaultLabel(`Vault: ${info.activeCompanyName}`);
          } else if (info?.dataDir) {
            setVaultLabel(info.dataDir);
          }
        })
        .catch(() => {});
    }

    const updateClock = () => {
      setClockText(
        new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      );
    };
    updateClock();
    const timer = window.setInterval(updateClock, 30_000);
    return () => {
      window.clearInterval(timer);
      unsubOta();
    };
  }, [user.business.id]);

  const canCreateSales = userPermissions.includes(PERMISSIONS.SALES_CREATE);
  const canCreatePurchase = visibleNavItems.some((i) => i.key === 'purchase-management');
  const canViewCollections = visibleNavItems.some((i) => i.key === 'collections');
  const canViewInventory = visibleNavItems.some((i) => i.key === 'inventory');

  const quickDock = [
    canCreateSales ? { label: 'Sales Bill', kbd: 'F8', href: '/sales', tone: 'blue' } : null,
    canCreatePurchase ? { label: 'Purchase', kbd: 'F9', href: '/purchases', tone: 'indigo' } : null,
    canViewCollections ? { label: 'Receipts', kbd: 'Alt+R', href: '/collections', tone: 'emerald' } : null,
    canViewInventory ? { label: 'Stock', kbd: 'Alt+I', href: '/inventory', tone: 'slate' } : null,
  ].filter(Boolean) as Array<{ label: string; kbd: string; href: string; tone: string }>;

  const shortcutStrip = [
    canCreateSales ? { kbd: 'F8', label: 'New Bill', href: '/sales' } : null,
    canCreatePurchase ? { kbd: 'F9', label: 'Purchase', href: '/purchases' } : null,
    { kbd: 'Alt+D', label: 'Home', href: '/dashboard' },
    visibleNavItems.some((i) => i.key === 'order-booking')
      ? { kbd: 'Alt+O', label: 'Order', href: '/order-booking' }
      : null,
    canViewInventory ? { kbd: 'Alt+I', label: 'Stock', href: '/inventory' } : null,
    { kbd: 'Ctrl+K', label: 'Spotlight', action: onOpenPalette },
    { kbd: 'Ctrl+P', label: 'Print', action: () => window.print() },
  ].filter(Boolean) as Array<{ kbd: string; label: string; href?: string; action?: () => void }>;

  const licenseBadgeText = desktopLicense?.activated
    ? desktopLicense.daysRemaining != null
      ? `Licensed • ${Math.max(0, desktopLicense.daysRemaining)}d left`
      : 'Licensed Pro'
    : user.subscription?.daysRemaining != null
      ? `${user.subscription.billingCycle} • ${Math.max(0, user.subscription.daysRemaining)}d`
      : 'Workstation Active';

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#E9EDF4] text-slate-900 print:block print:h-auto print:w-auto print:overflow-visible print:bg-white">
      {/* APPLE-STYLE UNIFIED FRAMELESS WINDOW TITLEBAR */}
      <header className="desktop-drag-region z-40 flex h-10 shrink-0 items-center justify-between gap-3 border-b border-slate-300/80 bg-[#F2F4F8]/95 pl-3 pr-0 backdrop-blur-2xl select-none print:hidden">
        {/* Left: Brand Identity + Company Switcher Capsule */}
        <div className="desktop-no-drag flex min-w-0 items-center gap-2.5">
          <Link href="/dashboard" className="flex items-center gap-2 group">
            <img
              src={withBasePath('/dgyard-one-logo.png')}
              alt="D.G.Yard One"
              className="h-6 w-6 rounded-lg object-cover shadow-sm ring-1 ring-black/10"
            />
            <span className="text-[12.5px] font-bold tracking-tight text-slate-900">
              D.G.Yard One
            </span>
          </Link>

          <span className="h-3.5 w-px bg-slate-300" />

          {!user.business.id.startsWith('offline-') && !isOfflineSession ? (
            <button
              type="button"
              onClick={onOpenCompanyModal}
              title="Switch or Create Company"
              className="inline-flex max-w-[210px] items-center gap-1.5 rounded-md border border-slate-300/80 bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-slate-700 shadow-[0_1px_1px_rgba(0,0,0,0.03)] hover:border-[#0071E3]/50 hover:text-[#0071E3]"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0071E3]" />
              <span className="truncate">{user.business.name}</span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-65" />
            </button>
          ) : (
            <span className="inline-flex max-w-[210px] items-center gap-1.5 rounded-md border border-emerald-300/80 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
              <HardDrive className="h-3 w-3 shrink-0" />
              <span className="truncate">{user.business.name}</span>
            </span>
          )}
        </div>

        {/* Center: History Nav + Apple Spotlight Search Bar */}
        <div className="desktop-no-drag flex items-center gap-2">
          <div className="hidden md:flex items-center rounded-md border border-slate-300/80 bg-white/80 p-0.5">
            <button
              type="button"
              onClick={() => window.history.back()}
              title="Back"
              className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => window.history.forward()}
              title="Forward"
              className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenPalette}
            className="flex w-[240px] lg:w-[340px] items-center justify-between gap-2 rounded-lg border border-slate-300/90 bg-white/95 px-3 py-1 text-[11.5px] text-slate-500 shadow-[inset_0_1px_1px_rgba(0,0,0,0.03)] transition-all hover:border-[#0071E3]/60 hover:text-slate-800"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate">Spotlight — Search bills, parties, stock...</span>
            </span>
            <kbd className="shrink-0 rounded border border-slate-200 bg-slate-100 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-slate-500">
              Ctrl+K
            </kbd>
          </button>
        </div>

        {/* Right: Quick Toolbar + Connection + Bell + Native Window Controls */}
        <div className="desktop-no-drag flex items-center gap-1.5">
          {otaReadyVersion && (
            <button
              type="button"
              onClick={() => void window.dgyardDesktop?.ota?.applyAndReload()}
              title={`Instant UI update (${otaReadyVersion}) downloaded — click to apply now`}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[10.5px] font-bold text-white shadow-sm hover:bg-emerald-700 animate-pulse"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Update Ready • Reload</span>
            </button>
          )}
          <div className="hidden xl:flex items-center gap-1 pr-1">
            {canCreateSales && (
              <Link
                href="/sales"
                className="inline-flex items-center gap-1 rounded-md bg-[#0071E3] px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm hover:bg-[#0062C4]"
              >
                <Plus className="h-3 w-3" />
                <span>Bill</span>
                <span className="opacity-75 font-mono text-[10px]">F8</span>
              </Link>
            )}
            {canCreatePurchase && (
              <Link
                href="/purchases"
                className="inline-flex items-center gap-1 rounded-md border border-slate-300/80 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-slate-400 hover:text-slate-900"
              >
                <span>Purchase</span>
                <span className="text-slate-400 font-mono text-[10px]">F9</span>
              </Link>
            )}
          </div>

          <div className="flex items-center rounded-md border border-slate-300/80 bg-white/90 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="flex items-center gap-1.5 rounded px-2 py-0.5 font-semibold hover:bg-slate-100"
              title="Connection & Local Vault Sync"
            >
              {isOnline ? (
                <Wifi className="h-3 w-3 text-emerald-600" />
              ) : (
                <WifiOff className="h-3 w-3 text-amber-600" />
              )}
              <span className={isOnline ? 'text-emerald-700' : 'text-amber-700'}>
                {isOnline ? 'Online' : 'Offline'}
              </span>
              {pendingSyncCount > 0 && (
                <span className="rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800">
                  {pendingSyncCount}
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={syncing || !isOnline}
              onClick={onRunSync}
              title="Sync Now"
              className="rounded p-1 text-slate-600 hover:bg-slate-100 hover:text-[#0071E3] disabled:opacity-40"
            >
              <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {bellWidget}

          <div className="ml-1 border-l border-slate-300/80">
            <DesktopWindowButtons />
          </div>
        </div>
      </header>

      {/* SUPER ADMIN IMPERSONATION BAR (IF ACTIVE) */}
      {platformReturnSession && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-indigo-400/30 bg-slate-950 px-4 py-1.5 text-xs text-white print:hidden">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded bg-indigo-500/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-200">
              <ShieldCheck className="h-3 w-3" />
              DGYARDONE Super Admin
            </span>
            <span>
              Viewing <b>{user.business.name}</b> as{' '}
              <b className="text-emerald-300">{user.fullName}</b>
            </span>
          </div>
          <button
            type="button"
            disabled={returningToAdmin}
            onClick={onReturnToPlatformAdmin}
            className="rounded-md bg-[#0071E3] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#0062C4] disabled:opacity-60"
          >
            {returningToAdmin ? 'Returning...' : 'Back to DGYARDONE Admin'}
          </button>
        </div>
      )}

      {/* MIDDLE SPLIT-PANE SOFTWARE WORKSPACE */}
      <div className="flex min-h-0 flex-1 overflow-hidden print:block print:overflow-visible">
        {/* LEFT APPLE FINDER VIBRANCY SIDEBAR */}
        <aside className="flex w-[244px] shrink-0 flex-col border-r border-slate-300/80 bg-[#E8ECF3]/95 select-none print:hidden">
          {/* Quick Function Launch Dock */}
          {quickDock.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5 border-b border-slate-300/70 p-2.5">
              {quickDock.map((d) => (
                <button
                  key={d.href}
                  type="button"
                  onClick={() => onNavigate(d.href)}
                  className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition-all ${
                    pathname === d.href || pathname === `${d.href}/`
                      ? 'border-[#0071E3] bg-[#0071E3] text-white shadow-sm'
                      : 'border-slate-300/75 bg-white/85 text-slate-700 hover:border-[#0071E3]/45 hover:bg-white'
                  }`}
                >
                  <span className="truncate text-[11px] font-semibold">{d.label}</span>
                  <span
                    className={`ml-1 rounded px-1 font-mono text-[9.5px] font-bold ${
                      pathname === d.href || pathname === `${d.href}/`
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {d.kbd}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Grouped Finder Module List */}
          <nav
            ref={desktopNavRef}
            onScroll={(e) => {
              if (e.currentTarget.clientHeight > 0) {
                writeSavedSidebarScroll(e.currentTarget.scrollTop);
              }
            }}
            className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-3"
          >
            {WEB_SIDEBAR_GROUPS.map((grp) => {
              const items = visibleNavItems.filter((i) => i.group === grp.key);
              if (items.length === 0) return null;
              const hasActiveItem = items.some(
                (i) => pathname === i.href || pathname === `${i.href}/`,
              );
              const isCollapsed = Boolean(collapsedGroups[grp.key]) && !hasActiveItem;

              return (
                <div key={grp.key}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(grp.key)}
                    className="mb-1 flex w-full items-center justify-between rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 hover:bg-slate-300/40 hover:text-slate-800"
                  >
                    <span>{grp.label}</span>
                    {isCollapsed ? (
                      <ChevronRight className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                  </button>
                  {!isCollapsed && (
                    <div className="space-y-0.5">
                      {items.map((item) => {
                        const active = pathname === item.href || pathname === `${item.href}/`;
                        const IconComp = navIconMap[item.key];
                        return (
                          <Link
                            key={item.key}
                            href={item.href}
                            data-nav-active={active ? 'true' : undefined}
                            onClick={() => {
                              if (desktopNavRef.current && desktopNavRef.current.clientHeight > 0) {
                                writeSavedSidebarScroll(desktopNavRef.current.scrollTop);
                              }
                            }}
                            className={`flex h-8 items-center justify-between rounded-lg px-2.5 text-[12.5px] font-medium transition-colors ${
                              active
                                ? 'bg-[#0071E3] text-white shadow-[0_1px_2px_rgba(0,113,227,0.35)]'
                                : 'text-slate-700 hover:bg-white/65 hover:text-slate-950'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              {IconComp && (
                                <IconComp
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    active ? 'text-white' : 'text-slate-500'
                                  }`}
                                />
                              )}
                              <span className="truncate">{item.label}</span>
                            </span>
                            {active && <ChevronRight className="h-3 w-3 shrink-0 opacity-85" />}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Pinned Operator & Vault Footer */}
          <div className="border-t border-slate-300/80 bg-[#E2E7F0]/90 p-2.5 space-y-1.5">
            <div className="flex items-center gap-2 rounded-lg border border-slate-300/70 bg-white/85 px-2.5 py-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0071E3] text-[10.5px] font-bold text-white">
                {getInitials(user.fullName)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[11.5px] font-bold text-slate-900">
                  {user.fullName}
                </div>
                <div className="truncate text-[10px] font-medium text-slate-500">
                  {user.roleName}
                  {user.branch ? ` • ${user.branch.name}` : ''}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {userPermissions.includes(PERMISSIONS.SETTINGS_MANAGE) ? (
                <Link
                  href="/portal"
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300/80 bg-white/85 px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-white hover:text-[#0071E3]"
                >
                  <ShieldCheck className="h-3 w-3" />
                  <span className="truncate">License</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => void window.dgyardDesktop?.dataCenter?.openDataFolder()}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300/80 bg-white/85 px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-white hover:text-[#0071E3]"
                >
                  <FolderOpen className="h-3 w-3" />
                  <span className="truncate">Data Vault</span>
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300/80 bg-white/85 px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
              >
                <LogOut className="h-3 w-3" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </aside>

        {/* RIGHT MODULE CANVAS PANE */}
        <div className="flex min-w-0 flex-1 flex-col bg-[#F3F5FA] print:block print:bg-white">
          {/* Sub-header Module Bar */}
          <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-slate-200/90 bg-white/90 px-5 backdrop-blur-xl print:hidden">
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Workstation
              </span>
              <span className="text-slate-300">/</span>
              <h1 className="truncate text-[14px] font-bold text-slate-900">{title}</h1>
              {subtitle && (
                <>
                  <span className="hidden md:inline text-slate-300">•</span>
                  <span className="hidden md:inline truncate text-[12px] text-slate-500">
                    {subtitle}
                  </span>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => window.location.reload()}
                title="Refresh Screen"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                title="Print Active Screen (Ctrl+P)"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              >
                <Printer className="h-3 w-3" />
                <span>Print</span>
              </button>
              {canCreateSales && pathname !== '/sales' && (
                <Link
                  href="/sales"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0071E3] px-3 py-1 text-[11px] font-semibold text-white shadow-sm hover:bg-[#0062C4]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Sales Bill</span>
                </Link>
              )}
            </div>
          </div>

          {/* Scrollable Module Content */}
          <motion.main
            key={pathname}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="erp-content flex-1 overflow-y-auto p-5 print:block print:overflow-visible print:p-0 print:[transform:none]"
          >
            {children}
          </motion.main>
        </div>
      </div>

      {/* BOTTOM NATIVE SOFTWARE STATUS BAR + FUNCTION KEYS */}
      <footer className="flex h-7 shrink-0 items-center justify-between gap-3 border-t border-slate-300/80 bg-[#E3E7F0] px-3.5 text-[10.5px] font-medium text-slate-600 select-none print:hidden">
        <button
          type="button"
          onClick={() => void window.dgyardDesktop?.dataCenter?.openDataFolder()}
          title="Open Local PC Company Data Folder"
          className="flex min-w-0 max-w-[260px] items-center gap-1.5 truncate hover:text-[#0071E3]"
        >
          <HardDrive className="h-3 w-3 shrink-0 text-[#0071E3]" />
          <span className="truncate">{vaultLabel}</span>
        </button>

        <div className="hidden lg:flex items-center gap-1.5">
          <Keyboard className="h-3 w-3 text-slate-400" />
          {shortcutStrip.map((sc) => (
            <button
              key={sc.kbd}
              type="button"
              onClick={() => (sc.href ? onNavigate(sc.href) : sc.action?.())}
              className="inline-flex items-center gap-1 rounded border border-slate-300/80 bg-white/75 px-1.5 py-0.2 text-[10px] text-slate-700 hover:border-[#0071E3]/60 hover:bg-white hover:text-[#0071E3]"
            >
              <span className="font-mono font-bold text-[#0071E3]">{sc.kbd}</span>
              <span>{sc.label}</span>
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <span className="rounded bg-white/80 px-1.5 py-0.2 font-semibold text-slate-700 ring-1 ring-slate-300/70">
            {licenseBadgeText}
          </span>
          {clockText && <span className="font-mono text-slate-500">{clockText}</span>}
          <span className="hidden sm:inline font-mono text-slate-500">v{appVersion}</span>
        </div>
      </footer>
    </div>
  );
}
