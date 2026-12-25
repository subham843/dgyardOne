'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  CalendarClock,
  CheckCircle2,
  Clock,
  Compass,
  LogIn,
  LogOut,
  Package,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Store,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  PERMISSIONS,
  getIstDateString,
  hasAnyPermission,
  isStaffAttendanceEligible,
  resolveStaffAttendancePhase,
  type StaffAttendancePhase,
} from '@dgyard/shared';
import {
  CashflowHealthCard,
  RevenueTrendChart,
  type DashboardTrendPoint,
} from '@/components/dashboard-charts';
import { ErpShell } from '@/components/erp-shell';
import {
  AnimatedCountValue,
  AnimatedInrValue,
  DashboardSkeleton,
  MotionModal,
} from '@/components/motion-primitives';
import { apiFetch, apiFetchWithOfflineQueue, readInstantCache } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

type RangePreset = 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom';

interface DashboardSummary {
  range: { preset: RangePreset; from: string; to: string };
  kpis: {
    totalSales: number;
    totalOrders: number;
    totalPurchase: number;
    totalCollection: number;
    dealerOutstanding: number;
    supplierOutstanding: number;
    totalStockValue: number;
    lowStockProductsCount: number;
    nearExpiryProductsCount: number;
    todayStaffAttendance: number;
    totalActiveStaff: number;
    staffCurrentlyOnDuty: number;
    dealerVisitsCount: number;
    pendingOrdersCount: number;
    pendingDeliveriesCount: number;
  };
  trend?: DashboardTrendPoint[];
}

const PRESETS: Array<{ key: RangePreset; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'this_week', label: 'This Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'custom', label: 'Custom Range' },
];

function formatInr(val?: number | null): string {
  const n = Number(val ?? 0);
  const safe = Number.isFinite(n) ? n : 0;
  return `₹${safe.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [preset, setPreset] = useState<RangePreset>('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [shiftHours, setShiftHours] = useState({ start: '09:00', end: '20:00' });
  const [attPhase, setAttPhase] = useState<StaffAttendancePhase>({
    isStaff: false,
    checkedIn: false,
    checkedOut: false,
    workingHoursEnded: false,
    promptType: 'NONE',
  });
  const [attModal, setAttModal] = useState<'CHECK_IN' | 'CHECK_OUT' | null>(null);
  const [attBusy, setAttBusy] = useState(false);
  const [attError, setAttError] = useState<string | null>(null);
  const [attNotice, setAttNotice] = useState<string | null>(null);

  const evaluateStaffAttendance = useCallback(async () => {
    if (!isStaffAttendanceEligible(user)) {
      setAttPhase({
        isStaff: false,
        checkedIn: false,
        checkedOut: false,
        workingHoursEnded: false,
        promptType: 'NONE',
      });
      return;
    }

    let localIn: string | null = null;
    let localOut: string | null = null;
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(`dgyard_web_att_${user!.memberId}`);
        if (raw) {
          const parsed = JSON.parse(raw) as { checkInDate?: string; checkOutDate?: string };
          localIn = parsed.checkInDate ?? null;
          localOut = parsed.checkOutDate ?? null;
        }
      } catch {
        // ignore
      }
    }

    let endHHMM = '20:00';
    let startHHMM = '09:00';
    let todayRecord: { checkInAt?: string | null; checkOutAt?: string | null } | null = null;
    try {
      const [attRes, prefRes] = await Promise.allSettled([
        apiFetch<{
          records: Array<{ memberId: string; checkInAt: string | null; checkOutAt: string | null }>;
        }>('/attendance/dashboard'),
        apiFetch<{ workingHoursStart?: string; workingHoursEnd?: string }>('/business/preferences'),
      ]);
      if (attRes.status === 'fulfilled') {
        todayRecord = attRes.value.records.find((r) => r.memberId === user!.memberId) ?? null;
        if (todayRecord?.checkInAt && !todayRecord.checkOutAt && typeof window !== 'undefined') {
          try {
            const key = `dgyard_web_att_${user!.memberId}`;
            const prev = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, string>;
            if (prev.checkOutDate) {
              localStorage.setItem(
                key,
                JSON.stringify({ checkInDate: prev.checkInDate || getIstDateString() }),
              );
              localOut = null;
            }
          } catch {
            // ignore storage sync errors
          }
        }
      }
      if (prefRes.status === 'fulfilled') {
        startHHMM = prefRes.value.workingHoursStart || startHHMM;
        endHHMM = prefRes.value.workingHoursEnd || endHHMM;
      }
    } catch {
      // Offline fallback continues cleanly
    }

    setShiftHours({ start: startHHMM, end: endHHMM });
    const phase = resolveStaffAttendancePhase({
      user,
      todayRecord,
      localCheckInDate: localIn,
      localCheckOutDate: localOut,
      workingHoursEnd: endHHMM,
    });
    setAttPhase(phase);

    if (typeof window !== 'undefined') {
      try {
        const todayIst = getIstDateString();
        if (
          phase.promptType === 'CHECK_IN' &&
          sessionStorage.getItem(`att_in_dismissed_${todayIst}`) !== '1'
        ) {
          setAttModal('CHECK_IN');
        } else if (
          phase.promptType === 'CHECK_OUT' &&
          sessionStorage.getItem(`att_out_shown_${todayIst}`) !== '1'
        ) {
          sessionStorage.setItem(`att_out_shown_${todayIst}`, '1');
          setAttModal('CHECK_OUT');
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [user]);

  useEffect(() => {
    void evaluateStaffAttendance();
    const timer = window.setInterval(() => {
      void evaluateStaffAttendance();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [evaluateStaffAttendance]);

  async function handleWebAttendance(mode: 'CHECK_IN' | 'CHECK_OUT') {
    if (!user) return;
    setAttBusy(true);
    setAttError(null);
    setAttNotice(null);
    try {
      const coords = await new Promise<{ latitude: number; longitude: number }>((resolve) => {
        if (typeof navigator !== 'undefined' && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
            () => resolve({ latitude: 0, longitude: 0 }),
            { timeout: 5000 },
          );
        } else {
          resolve({ latitude: 0, longitude: 0 });
        }
      });

      const res = await apiFetchWithOfflineQueue(
        mode === 'CHECK_IN' ? '/attendance/check-in' : '/attendance/check-out',
        'POST',
        {
          latitude: coords.latitude,
          longitude: coords.longitude,
          ...(mode === 'CHECK_IN' ? { deviceInfo: 'D.G.Yard One Web/Desktop' } : {}),
        },
        mode === 'CHECK_IN' ? 'Staff Check-In' : 'Staff Check-Out',
      );

      const todayIst = getIstDateString();
      if (typeof window !== 'undefined') {
        const key = `dgyard_web_att_${user.memberId}`;
        const prev = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, string>;
        const next =
          mode === 'CHECK_IN'
            ? { ...prev, checkInDate: todayIst }
            : { ...prev, checkInDate: prev.checkInDate || todayIst, checkOutDate: todayIst };
        localStorage.setItem(key, JSON.stringify(next));
      }

      setAttModal(null);
      setAttNotice(
        res.queuedOffline
          ? `${mode === 'CHECK_IN' ? 'Check-In' : 'Check-Out'} queued offline for sync.`
          : mode === 'CHECK_IN'
            ? 'Duty Check-In recorded successfully.'
            : 'Duty Check-Out recorded successfully.',
      );
      await evaluateStaffAttendance();
    } catch (err) {
      setAttError(err instanceof Error ? err.message : 'Attendance failed');
    } finally {
      setAttBusy(false);
    }
  }

  async function handleRequestReopenFromDashboard() {
    setAttBusy(true);
    setAttError(null);
    setAttNotice(null);
    try {
      const res = await apiFetch<{ message?: string }>('/attendance/request-reopen', {
        method: 'POST',
        body: JSON.stringify({
          reason: 'Checked out accidentally before completing shift',
        }),
      });
      setAttNotice(
        res?.message ||
          'Reopen request sent to your Administrator. Your duty will reset once approved.',
      );
    } catch (err) {
      setAttError(err instanceof Error ? err.message : 'Unable to send reopen request.');
    } finally {
      setAttBusy(false);
    }
  }

  const loadSummary = useCallback(async () => {
    if (!user) return;
    if (preset === 'custom' && (!from || !to)) return;
    setError(null);
    const params = new URLSearchParams({ preset });
    if (preset === 'custom') {
      params.set('from', from);
      params.set('to', to);
    }
    const path = `/dashboard/summary?${params.toString()}`;
    const cached = readInstantCache<DashboardSummary>(path);
    if (cached) {
      setSummary(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const data = await apiFetch<DashboardSummary>(path);
      setSummary(data);
    } catch (err) {
      if (!cached) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard metrics');
      }
    } finally {
      setLoading(false);
    }
  }, [preset, from, to, user]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const k = summary?.kpis;
  const userPerms = user?.permissions ?? [];
  const canViewSales = hasAnyPermission(userPerms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]);
  const canCreateSale = userPerms.includes(PERMISSIONS.SALES_CREATE);
  const canViewCollections = hasAnyPermission(userPerms, [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.COLLECTIONS_CREATE]);
  const canViewDealers = hasAnyPermission(userPerms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]);
  const canViewInventory = userPerms.includes(PERMISSIONS.INVENTORY_VIEW);
  const canViewOrders = hasAnyPermission(userPerms, [PERMISSIONS.ORDERS_BOOK, PERMISSIONS.ORDERS_VIEW_ALL, PERMISSIONS.ORDERS_VIEW_OWN]);
  const canBookOrder = userPerms.includes(PERMISSIONS.ORDERS_BOOK);
  const canViewPurchases = userPerms.includes(PERMISSIONS.PURCHASE_VIEW);
  const canViewSuppliers = userPerms.includes(PERMISSIONS.SUPPLIERS_VIEW);
  const canViewProducts = userPerms.includes(PERMISSIONS.PRODUCTS_VIEW);
  const canViewDeliveries = userPerms.includes(PERMISSIONS.DELIVERY_VIEW);
  const canViewTeamAttendance = userPerms.includes(PERMISSIONS.ATTENDANCE_VIEW_ALL);
  const canViewVisits = hasAnyPermission(userPerms, [PERMISSIONS.VISITS_VIEW_ALL, PERMISSIONS.VISITS_SELF]);
  const canViewReports = hasAnyPermission(userPerms, [
    PERMISSIONS.REPORTS_SALES,
    PERMISSIONS.REPORTS_INVENTORY,
    PERMISSIONS.REPORTS_FINANCIAL,
    PERMISSIONS.REPORTS_STAFF,
  ]);
  const canViewTrends = hasAnyPermission(userPerms, [
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.COLLECTIONS_VIEW,
    PERMISSIONS.ACCOUNTING_VIEW,
    PERMISSIONS.REPORTS_SALES,
    PERMISSIONS.REPORTS_FINANCIAL,
  ]);
  const canViewCashflow = hasAnyPermission(userPerms, [
    PERMISSIONS.ACCOUNTING_VIEW,
    PERMISSIONS.REPORTS_FINANCIAL,
    PERMISSIONS.ATTENDANCE_VIEW_ALL,
  ]);

  const roleCode = user?.roleCode ?? 'OWNER';
  const roleHeroConfig: Record<
    string,
    { badge: string; heading: string; subtitle: string; gradient: string }
  > = {
    OWNER: {
      badge: 'Owner Command Center',
      heading:
        loading || !k
          ? 'Loading business overview...'
          : `${formatInr(k.totalSales)} Sales • ${formatInr(k.totalCollection)} Collected`,
      subtitle:
        loading || !k
          ? 'Syncing live billing, stock, and team operations.'
          : `${k.pendingOrdersCount} pending order(s), ${k.pendingDeliveriesCount} pending delivery(s), ${k.lowStockProductsCount} low-stock alert(s)`,
      gradient: 'from-slate-900 via-emerald-950 to-slate-900',
    },
    ACCOUNTANT: {
      badge: 'Accounts & GST Desk',
      heading:
        loading || !k
          ? 'Loading accounts overview...'
          : `${formatInr(k.totalCollection)} Collected • ${formatInr(k.totalPurchase)} Purchases`,
      subtitle:
        loading || !k
          ? 'Syncing invoices, payables, receivables, and ledgers.'
          : `Party Dues: ${formatInr(k.dealerOutstanding)} • Supplier Payable: ${formatInr(k.supplierOutstanding)}`,
      gradient: 'from-slate-900 via-slate-800 to-emerald-950',
    },
    SALES_MANAGER: {
      badge: 'Sales Manager Hub',
      heading:
        loading || !k
          ? 'Loading sales team overview...'
          : `${formatInr(k.totalSales)} Sales • ${k.totalOrders} Order(s)`,
      subtitle:
        loading || !k
          ? 'Syncing order approvals, party dues, and field activity.'
          : `${k.pendingOrdersCount} pending order approval(s) • ${k.dealerVisitsCount} field visit(s)`,
      gradient: 'from-slate-900 via-teal-950 to-slate-900',
    },
    SALES_REP: {
      badge: 'Field Sales Executive Workspace',
      heading: `Welcome, ${user?.fullName || 'Executive'}`,
      subtitle:
        loading || !k
          ? 'Mark your Check-In to start field visits, dealer orders, and collections.'
          : `${k.dealerVisitsCount} field visit(s) logged • ${k.totalOrders} order(s) active`,
      gradient: 'from-emerald-950 via-teal-900 to-slate-900',
    },
    TELECALLER: {
      badge: 'Order Booking Desk',
      heading: `Order Desk • ${user?.fullName || 'Operator'}`,
      subtitle:
        loading || !k
          ? 'Ready to book party orders and verify live stock rates.'
          : `${k.pendingOrdersCount} pending order(s) • ${k.lowStockProductsCount} low-stock item(s)`,
      gradient: 'from-slate-900 via-indigo-950 to-slate-900',
    },
    STORE_MANAGER: {
      badge: 'Store & Dispatch Hub',
      heading:
        loading || !k
          ? 'Loading warehouse & stock...'
          : `${formatInr(k.totalStockValue)} Stock Value • ${k.pendingDeliveriesCount} Dispatches`,
      subtitle:
        loading || !k
          ? 'Syncing batches, low stock, and pending dispatches.'
          : `${k.lowStockProductsCount} low stock • ${k.nearExpiryProductsCount} near expiry • ${k.pendingOrdersCount} orders to pack`,
      gradient: 'from-slate-900 via-amber-950 to-slate-900',
    },
  };
  const activeHero = roleHeroConfig[roleCode] ?? roleHeroConfig.OWNER;

  const isFieldOrDeskOnly = roleCode === 'SALES_REP' || roleCode === 'TELECALLER';

  const primaryCards = k
    ? [
        ...(canViewSales && !isFieldOrDeskOnly
          ? [
              {
                label: 'Total Sales',
                rawValue: k.totalSales,
                href: '/sales',
                tone: 'text-slate-900',
                iconBg: 'bg-indigo-50 text-indigo-600',
                icon: TrendingUp,
              },
            ]
          : []),
        ...(canViewCollections && roleCode !== 'SALES_REP'
          ? [
              {
                label: 'Collections',
                rawValue: k.totalCollection,
                href: '/collections',
                tone: 'text-emerald-700',
                iconBg: 'bg-emerald-50 text-emerald-600',
                icon: Wallet,
              },
            ]
          : []),
        ...(canViewDealers && roleCode !== 'SALES_REP'
          ? [
              {
                label: userPerms.includes(PERMISSIONS.DEALERS_VIEW)
                  ? 'Dealer Receivables'
                  : 'Customer Dues',
                rawValue: k.dealerOutstanding,
                href: '/dealers',
                tone: 'text-amber-700',
                iconBg: 'bg-amber-50 text-amber-600',
                icon: Store,
              },
            ]
          : []),
        ...(canViewInventory && !isFieldOrDeskOnly
          ? [
              {
                label: 'Stock Value',
                rawValue: k.totalStockValue,
                href: '/inventory',
                tone: 'text-slate-900',
                iconBg: 'bg-cyan-50 text-cyan-600',
                icon: Boxes,
              },
            ]
          : []),
      ]
    : [];

  const actionChips = k
    ? [
        ...(canViewOrders
          ? [{ label: 'Orders', value: String(k.totalOrders), href: '/orders', icon: ShoppingBag, badge: k.pendingOrdersCount > 0 ? `${k.pendingOrdersCount} Pending` : null, tone: 'text-indigo-700 bg-indigo-50 border-indigo-200' }]
          : []),
        ...(canViewPurchases
          ? [{ label: 'Purchases', value: formatInr(k.totalPurchase), href: '/purchases', icon: ShoppingCart, badge: null, tone: 'text-sky-700 bg-sky-50 border-sky-200' }]
          : []),
        ...(canViewSuppliers
          ? [{ label: 'Supplier Payable', value: formatInr(k.supplierOutstanding), href: '/suppliers', icon: Receipt, badge: null, tone: 'text-rose-700 bg-rose-50 border-rose-200' }]
          : []),
        ...(canViewInventory
          ? [
              { label: 'Low Stock', value: String(k.lowStockProductsCount), href: '/inventory', icon: AlertTriangle, badge: null, tone: k.lowStockProductsCount > 0 ? 'text-amber-800 bg-amber-50 border-amber-200' : 'text-slate-600 bg-slate-50 border-slate-200' },
              { label: 'Near Expiry', value: String(k.nearExpiryProductsCount), href: '/inventory', icon: CalendarClock, badge: null, tone: k.nearExpiryProductsCount > 0 ? 'text-rose-800 bg-rose-50 border-rose-200' : 'text-slate-600 bg-slate-50 border-slate-200' },
            ]
          : []),
        ...(canViewDeliveries
          ? [{ label: 'Deliveries Pending', value: String(k.pendingDeliveriesCount), href: '/deliveries', icon: Truck, badge: null, tone: 'text-orange-800 bg-orange-50 border-orange-200' }]
          : []),
        ...(canViewTeamAttendance
          ? [{ label: 'Staff Attendance', value: `${k.todayStaffAttendance}/${k.totalActiveStaff}`, href: '/attendance', icon: Users, badge: `${k.staffCurrentlyOnDuty} On Duty`, tone: 'text-violet-800 bg-violet-50 border-violet-200' }]
          : []),
        ...(canViewVisits
          ? [{ label: 'Dealer Visits', value: String(k.dealerVisitsCount), href: '/visits', icon: Compass, badge: null, tone: 'text-teal-800 bg-teal-50 border-teal-200' }]
          : []),
      ]
    : [];

function renderRoleHeroSvg(roleCode: string) {
  if (roleCode === 'OWNER') {
    return (
      <svg viewBox="0 0 120 96" className="h-20 w-24 shrink-0 drop-shadow-md" aria-hidden="true">
        <defs>
          <linearGradient id="ownerGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6EE7B7" />
            <stop offset="100%" stopColor="#F3A683" />
          </linearGradient>
        </defs>
        <rect x="8" y="8" width="104" height="80" rx="18" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.16)" />
        <rect x="24" y="52" width="12" height="22" rx="4" fill="rgba(255,255,255,0.35)" />
        <rect x="42" y="40" width="12" height="34" rx="4" fill="rgba(255,255,255,0.55)" />
        <rect x="60" y="46" width="12" height="28" rx="4" fill="rgba(255,255,255,0.45)" />
        <rect x="78" y="26" width="14" height="48" rx="5" fill="url(#ownerGrad)" />
        <path d="M24 38 L48 28 L66 34 L86 18" fill="none" stroke="#6EE7B7" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="86" cy="18" r="4" fill="#FDE68A" />
      </svg>
    );
  }
  if (roleCode === 'ACCOUNTANT') {
    return (
      <svg viewBox="0 0 120 96" className="h-20 w-24 shrink-0 drop-shadow-md" aria-hidden="true">
        <rect x="10" y="8" width="100" height="80" rx="18" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.16)" />
        <rect x="26" y="20" width="48" height="58" rx="8" fill="rgba(255,255,255,0.16)" />
        <line x1="36" y1="34" x2="64" y2="34" stroke="#99F6E4" strokeWidth="3" strokeLinecap="round" />
        <line x1="36" y1="45" x2="58" y2="45" stroke="rgba(255,255,255,0.65)" strokeWidth="3" strokeLinecap="round" />
        <line x1="36" y1="56" x2="62" y2="56" stroke="rgba(255,255,255,0.5)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="82" cy="58" r="16" fill="#6EE7B7" />
        <text x="82" y="64" textAnchor="middle" fill="#0F172A" fontSize="16" fontWeight="800">₹</text>
      </svg>
    );
  }
  if (roleCode === 'SALES_MANAGER') {
    return (
      <svg viewBox="0 0 120 96" className="h-20 w-24 shrink-0 drop-shadow-md" aria-hidden="true">
        <rect x="10" y="8" width="100" height="80" rx="18" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.16)" />
        <circle cx="60" cy="36" r="13" fill="#99F6E4" />
        <path d="M36 72 C36 58 84 58 84 72" fill="rgba(255,255,255,0.22)" />
        <circle cx="32" cy="44" r="8" fill="rgba(255,255,255,0.4)" />
        <circle cx="88" cy="44" r="8" fill="rgba(255,255,255,0.4)" />
        <path d="M74 22 L92 16 L88 30" fill="none" stroke="#FDE68A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (roleCode === 'SALES_REP') {
    return (
      <svg viewBox="0 0 120 96" className="h-20 w-24 shrink-0 drop-shadow-md" aria-hidden="true">
        <rect x="10" y="8" width="100" height="80" rx="18" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.16)" />
        <path d="M28 66 Q58 58 84 30" fill="none" stroke="#FDBA74" strokeWidth="3" strokeDasharray="5 5" strokeLinecap="round" />
        <circle cx="28" cy="66" r="6" fill="#6EE7B7" />
        <path d="M84 18 C75 18 69 25 69 33 C69 44 84 56 84 56 C84 56 99 44 99 33 C99 25 93 18 84 18 Z" fill="#FDBA74" />
        <circle cx="84" cy="33" r="5" fill="#7C2D12" />
      </svg>
    );
  }
  if (roleCode === 'STORE_MANAGER') {
    return (
      <svg viewBox="0 0 120 96" className="h-20 w-24 shrink-0 drop-shadow-md" aria-hidden="true">
        <rect x="10" y="8" width="100" height="80" rx="18" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.16)" />
        <rect x="24" y="42" width="32" height="30" rx="6" fill="rgba(255,255,255,0.28)" stroke="rgba(255,255,255,0.45)" />
        <rect x="62" y="42" width="32" height="30" rx="6" fill="rgba(255,255,255,0.22)" stroke="rgba(255,255,255,0.4)" />
        <rect x="43" y="20" width="34" height="26" rx="6" fill="#FDE68A" />
        <path d="M52 33 L58 39 L69 28" fill="none" stroke="#362B22" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 96" className="h-20 w-24 shrink-0 drop-shadow-md" aria-hidden="true">
      <rect x="10" y="8" width="100" height="80" rx="18" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.16)" />
      <path d="M38 52 V44 A22 22 0 0 1 82 44 V52" fill="none" stroke="#C7D2FE" strokeWidth="5" strokeLinecap="round" />
      <rect x="30" y="46" width="12" height="22" rx="5" fill="#A5B4FC" />
      <rect x="78" y="46" width="12" height="22" rx="5" fill="#A5B4FC" />
      <path d="M78 68 C78 75 68 77 60 77" fill="none" stroke="#6EE7B7" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

  return (
    <ErpShell
      title={
        roleCode === 'SALES_REP'
          ? 'Field Executive Home'
          : roleCode === 'STORE_MANAGER'
            ? 'Store & Dispatch Home'
            : roleCode === 'ACCOUNTANT'
              ? 'Accounts Home'
              : roleCode === 'TELECALLER'
                ? 'Order Desk Home'
                : roleCode === 'SALES_MANAGER'
                  ? 'Sales Manager Home'
                  : 'Owner Home'
      }
      subtitle={`${user?.business.name ?? 'Workspace'} • ${user?.roleName ?? ''}`}
    >
      {/* Hero Summary & Role Quick Launch Strip */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className={`mb-6 overflow-hidden rounded-3xl bg-gradient-to-r ${activeHero.gradient} p-6 text-white shadow-xl shadow-slate-950/15`}
      >
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="flex items-center gap-4">
            {renderRoleHeroSvg(roleCode)}
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold tracking-wide text-emerald-200 backdrop-blur-md">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {activeHero.badge}
              </div>
              <h2 className="mt-2.5 text-xl font-bold tracking-tight sm:text-2xl">
                {activeHero.heading}
              </h2>
              <p className="mt-1 text-xs text-slate-300">{activeHero.subtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {roleCode === 'SALES_REP' && (
              <Link
                href="/visits"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-sm transition-transform hover:-translate-y-0.5 hover:bg-emerald-50"
              >
                <span>Start Field Visit</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-emerald-700" />
              </Link>
            )}
            {roleCode === 'STORE_MANAGER' && (
              <>
                <Link
                  href="/inventory"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-sm transition-transform hover:-translate-y-0.5 hover:bg-emerald-50"
                >
                  <span>Stock &amp; Batches</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-emerald-700" />
                </Link>
                <Link
                  href="/deliveries"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md transition-all hover:bg-white/25"
                >
                  <span>Deliveries</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </>
            )}
            {roleCode !== 'SALES_REP' && roleCode !== 'STORE_MANAGER' && canCreateSale && (
              <Link
                href="/sales"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-sm transition-transform hover:-translate-y-0.5 hover:bg-indigo-50"
              >
                <span>New Sale Invoice</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-indigo-600" />
              </Link>
            )}
            {(!canCreateSale || roleCode === 'SALES_REP' || roleCode === 'TELECALLER' || roleCode === 'SALES_MANAGER') &&
              canBookOrder &&
              roleCode !== 'STORE_MANAGER' && (
                <Link
                  href="/order-booking"
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold shadow-sm transition-all ${
                    roleCode === 'TELECALLER' || !canCreateSale
                      ? 'bg-white text-slate-900 hover:bg-indigo-50'
                      : 'bg-white/15 text-white backdrop-blur-md hover:bg-white/25'
                  }`}
                >
                  <span>Book New Order</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              )}
            {roleCode === 'ACCOUNTANT' && (
              <Link
                href="/accounts"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md transition-all hover:bg-white/25"
              >
                <span>Accounts &amp; Cash Book</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            )}
            {roleCode !== 'SALES_REP' && roleCode !== 'TELECALLER' && canViewPurchases && (
              <Link
                href="/purchases"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md transition-all hover:bg-white/25"
              >
                <span>Smart Bill Scan</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            )}
            {canViewProducts && (
              <Link
                href="/products"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md transition-all hover:bg-white/25"
              >
                <span>{userPerms.includes(PERMISSIONS.PRODUCTS_MANAGE) ? 'Products & Brands' : 'Item Rates'}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </div>
      </motion.div>

      {/* Staff Attendance Check-In / End-of-Shift Check-Out Banner */}
      {attNotice && (
        <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          {attNotice}
        </div>
      )}
      {attPhase.isStaff && (
        <div
          className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-sm ${
            attPhase.promptType === 'CHECK_OUT'
              ? 'border-amber-200 bg-amber-50/90'
              : attPhase.promptType === 'CHECK_IN'
                ? 'border-indigo-200 bg-indigo-50/90'
                : 'border-emerald-200 bg-emerald-50/80'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                attPhase.promptType === 'CHECK_OUT'
                  ? 'bg-amber-500 text-white'
                  : attPhase.promptType === 'CHECK_IN'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-emerald-600 text-white'
              }`}
            >
              {attPhase.promptType === 'CHECK_OUT' ? (
                <LogOut className="h-5 w-5" />
              ) : attPhase.promptType === 'CHECK_IN' ? (
                <LogIn className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">
                {attPhase.promptType === 'CHECK_IN'
                  ? 'Duty Check-In Required'
                  : attPhase.promptType === 'CHECK_OUT'
                    ? `Working Hours Completed (${shiftHours.end}) — Check Out Due`
                    : attPhase.checkedOut
                      ? 'Today Duty Completed'
                      : `On Duty (${shiftHours.start} – ${shiftHours.end} IST)`}
              </div>
              <div className="text-xs text-slate-600">
                {attPhase.promptType === 'CHECK_IN'
                  ? 'Mark your attendance Check-In to start today’s shift.'
                  : attPhase.promptType === 'CHECK_OUT'
                    ? 'Working hours have ended. Please mark your Duty Check-Out.'
                    : attPhase.checkedOut
                      ? 'Check-In and Check-Out recorded for today.'
                      : `Check-Out will prompt on your dashboard after ${shiftHours.end} IST.`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(attPhase.promptType === 'CHECK_IN' || attPhase.promptType === 'CHECK_OUT') && (
              <button
                type="button"
                onClick={() => setAttModal(attPhase.promptType as 'CHECK_IN' | 'CHECK_OUT')}
                className={`rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm ${
                  attPhase.promptType === 'CHECK_OUT'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {attPhase.promptType === 'CHECK_OUT' ? 'Check Out Now' : 'Check In Now'}
              </button>
            )}
            {attPhase.checkedOut && (
              <button
                type="button"
                disabled={attBusy}
                onClick={() => void handleRequestReopenFromDashboard()}
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
              >
                {attBusy ? 'Sending...' : 'Accidental Check-Out? Request Reopen'}
              </button>
            )}
            {canViewTeamAttendance && (
              <Link
                href="/attendance"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Attendance Page
              </Link>
            )}
          </div>
        </div>
      )}

      {/* iOS Segmented Control Date Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/80 p-2.5 shadow-sm backdrop-blur-xl">
        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100/90 p-1">
          {PRESETS.map((p) => {
            const active = preset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setPreset(p.key)}
                className={`relative rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="dash-preset-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-white shadow-sm"
                  />
                )}
                <span className="relative z-10">{p.label}</span>
              </button>
            );
          })}
        </div>

        {preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 pr-1">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            />
            <span className="text-xs font-medium text-slate-400">to</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            />
          </div>
        )}
      </div>

      {error && (
        <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <div className="space-y-5">
          {primaryCards.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {primaryCards.map((card, idx) => {
                const CardIcon = card.icon;
                return (
                  <motion.div
                    key={card.label}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.34,
                      delay: idx * 0.05,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.99 }}
                  >
                    <Link
                      href={card.href}
                      className="group block rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm backdrop-blur-xl transition-all duration-200 hover:border-indigo-300 hover:shadow-lg hover:shadow-indigo-950/5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-xs font-semibold text-slate-500">{card.label}</div>
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105 ${card.iconBg}`}
                        >
                          <CardIcon className="h-4 w-4" />
                        </span>
                      </div>
                      <div className={`mt-3 text-2xl font-extrabold tracking-tight ${card.tone}`}>
                        <AnimatedInrValue value={card.rawValue} />
                      </div>
                    </Link>
                  </motion.div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {roleCode === 'SALES_REP' && (
                <>
                  <Link
                    href="/visits"
                    className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 shadow-sm transition hover:border-amber-300 hover:shadow-md"
                  >
                    <div className="text-xs font-bold uppercase tracking-wider text-amber-800">
                      Field Visits
                    </div>
                    <div className="mt-2 text-2xl font-extrabold text-slate-900">
                      {k?.dealerVisitsCount ?? 0} Visits
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Tap to log GPS shop check-in or view today&apos;s route →
                    </div>
                  </Link>
                  <Link
                    href="/order-booking"
                    className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 shadow-sm transition hover:border-emerald-300 hover:shadow-md"
                  >
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                      Dealer Orders
                    </div>
                    <div className="mt-2 text-2xl font-extrabold text-slate-900">
                      {k?.totalOrders ?? 0} Orders
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Book party orders from field catalog →
                    </div>
                  </Link>
                  <Link
                    href="/collections"
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-md"
                  >
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Collect Payment
                    </div>
                    <div className="mt-2 text-lg font-extrabold text-slate-900">
                      Cash / UPI / Cheque
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Record party payment receipt →
                    </div>
                  </Link>
                </>
              )}
              {roleCode === 'TELECALLER' && (
                <>
                  <Link
                    href="/order-booking"
                    className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-md"
                  >
                    <div className="text-xs font-bold uppercase tracking-wider text-indigo-800">
                      Order Desk
                    </div>
                    <div className="mt-2 text-2xl font-extrabold text-slate-900">
                      {k?.totalOrders ?? 0} Orders
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      {k?.pendingOrdersCount ?? 0} pending • Book phone order →
                    </div>
                  </Link>
                  <Link
                    href="/dealers"
                    className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 shadow-sm transition hover:border-amber-300 hover:shadow-md"
                  >
                    <div className="text-xs font-bold uppercase tracking-wider text-amber-800">
                      Party Directory
                    </div>
                    <div className="mt-2 text-lg font-extrabold text-slate-900">
                      Search Parties
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Check dealer details &amp; dues before booking →
                    </div>
                  </Link>
                  <Link
                    href="/products"
                    className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 shadow-sm transition hover:border-emerald-300 hover:shadow-md"
                  >
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                      Item Rates &amp; Stock
                    </div>
                    <div className="mt-2 text-lg font-extrabold text-slate-900">
                      {k?.lowStockProductsCount ?? 0} Low Stock
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Check rate list &amp; stock availability →
                    </div>
                  </Link>
                </>
              )}
            </div>
          )}

          {/* Animated Charts & Operational Health Row */}
          {k && (canViewTrends || canViewCashflow) && !isFieldOrDeskOnly && roleCode !== 'STORE_MANAGER' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {canViewTrends && (
                <div className={canViewCashflow ? 'lg:col-span-2' : 'lg:col-span-3'}>
                  <RevenueTrendChart trend={summary?.trend ?? []} />
                </div>
              )}
              {canViewCashflow && (
                <div className={canViewTrends ? '' : 'lg:col-span-3'}>
                  <CashflowHealthCard
                    totalSales={k.totalSales}
                    totalCollection={k.totalCollection}
                    dealerOutstanding={k.dealerOutstanding}
                    todayAttendance={k.todayStaffAttendance}
                    totalActiveStaff={k.totalActiveStaff}
                    staffOnDuty={k.staffCurrentlyOnDuty}
                    showAttendanceStats={canViewTeamAttendance}
                  />
                </div>
              )}
            </div>
          )}

          {actionChips.length > 0 && (
            <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-4 shadow-sm backdrop-blur-xl">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Operations &amp; Alerts
                </h3>
                {canViewReports && (
                  <Link href="/reports" className="text-xs font-semibold text-indigo-600 hover:underline">
                    View All Reports →
                  </Link>
                )}
              </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {actionChips.map((chip, idx) => {
                const ChipIcon = chip.icon;
                const numericVal = Number(chip.value);
                const isSimpleCount = Number.isInteger(numericVal) && String(numericVal) === chip.value;
                return (
                  <motion.div
                    key={chip.label}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.28,
                      delay: 0.1 + idx * 0.025,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.985 }}
                  >
                    <Link
                      href={chip.href}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-all hover:shadow-sm ${chip.tone}`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-semibold opacity-85">{chip.label}</div>
                        <div className="mt-0.5 text-sm font-extrabold tabular-nums">
                          {isSimpleCount ? <AnimatedCountValue value={numericVal} /> : chip.value}
                        </div>
                        {chip.badge && (
                          <div className="mt-0.5 text-[10px] font-bold opacity-80">{chip.badge}</div>
                        )}
                      </div>
                      <ChipIcon className="h-4 w-4 shrink-0 opacity-75" />
                    </Link>
                  </motion.div>
                );
              })}
            </div>
          </div>
          )}
        </div>
      )}

      <MotionModal
        open={Boolean(attModal && user)}
        onClose={() => setAttModal(null)}
        maxWidthClass="max-w-md"
      >
        {attModal && user && (
          <div className="p-6">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              {attModal === 'CHECK_IN' ? <LogIn className="h-6 w-6" /> : <LogOut className="h-6 w-6 text-amber-600" />}
            </div>
            <h3 className="text-lg font-extrabold text-slate-900">
              {attModal === 'CHECK_IN'
                ? 'Good Morning! Mark Duty Check-In'
                : 'Shift Ended — Mark Duty Check-Out'}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              {attModal === 'CHECK_IN'
                ? `Hi ${user.fullName}, please record your Check-In before starting today’s work (${shiftHours.start} – ${shiftHours.end} IST).`
                : `Hi ${user.fullName}, working hours (${shiftHours.end} IST) have ended. Please confirm to mark your Duty Check-Out now.`}
            </p>
            {attModal === 'CHECK_OUT' && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <strong>Confirmation Notice:</strong> Once checked out, you cannot check in again today unless your Administrator reopens your duty. Early check-out under 4 hours may mark Half-Day.
              </div>
            )}
            {attError && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {attError}
              </div>
            )}
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                disabled={attBusy}
                onClick={() => void handleWebAttendance(attModal)}
                className={`w-full rounded-xl py-2.5 text-xs font-bold text-white shadow-sm disabled:opacity-60 ${
                  attModal === 'CHECK_OUT'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {attBusy
                  ? 'Saving Attendance...'
                  : attModal === 'CHECK_IN'
                    ? 'Check In Now'
                    : 'Confirm & Check Out Now'}
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    const todayIst = getIstDateString();
                    if (attModal === 'CHECK_IN') {
                      sessionStorage.setItem(`att_in_dismissed_${todayIst}`, '1');
                    }
                  } catch {
                    // ignore storage errors
                  }
                  setAttModal(null);
                }}
                className="w-full rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Remind Later
              </button>
            </div>
          </div>
        )}
      </MotionModal>
    </ErpShell>
  );
}
