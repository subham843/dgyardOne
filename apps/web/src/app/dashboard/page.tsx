'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  CalendarClock,
  Clock,
  Compass,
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
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';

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
}

const PRESETS: Array<{ key: RangePreset; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'this_week', label: 'This Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'custom', label: 'Custom Range' },
];

function formatInr(val: number): string {
  return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function DashboardPage() {
  const [preset, setPreset] = useState<RangePreset>('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(async () => {
    if (preset === 'custom' && (!from || !to)) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ preset });
      if (preset === 'custom') {
        params.set('from', from);
        params.set('to', to);
      }
      const data = await apiFetch<DashboardSummary>(`/dashboard/summary?${params.toString()}`);
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard metrics');
    } finally {
      setLoading(false);
    }
  }, [preset, from, to]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const k = summary?.kpis;

  const cards = k
    ? [
        {
          label: 'Total Sales',
          value: formatInr(k.totalSales),
          tone: 'text-slate-900',
          iconBg: 'bg-indigo-50 text-indigo-600',
          icon: TrendingUp,
        },
        {
          label: 'Total Orders',
          value: String(k.totalOrders),
          tone: 'text-slate-900',
          iconBg: 'bg-violet-50 text-violet-600',
          icon: ShoppingBag,
        },
        {
          label: 'Total Purchases',
          value: formatInr(k.totalPurchase),
          tone: 'text-slate-900',
          iconBg: 'bg-sky-50 text-sky-600',
          icon: ShoppingCart,
        },
        {
          label: 'Total Collections',
          value: formatInr(k.totalCollection),
          tone: 'text-emerald-700',
          iconBg: 'bg-emerald-50 text-emerald-600',
          icon: Wallet,
        },
        {
          label: 'Dealer Receivables',
          value: formatInr(k.dealerOutstanding),
          tone: 'text-amber-700',
          iconBg: 'bg-amber-50 text-amber-600',
          icon: Store,
        },
        {
          label: 'Supplier Payables',
          value: formatInr(k.supplierOutstanding),
          tone: 'text-rose-700',
          iconBg: 'bg-rose-50 text-rose-600',
          icon: Receipt,
        },
        {
          label: 'Total Stock Value',
          value: formatInr(k.totalStockValue),
          tone: 'text-slate-900',
          iconBg: 'bg-cyan-50 text-cyan-600',
          icon: Boxes,
        },
        {
          label: 'Low Stock Alerts',
          value: String(k.lowStockProductsCount),
          tone: 'text-amber-700',
          iconBg: 'bg-amber-50 text-amber-600',
          icon: AlertTriangle,
        },
        {
          label: 'Near-Expiry Batches',
          value: String(k.nearExpiryProductsCount),
          tone: 'text-rose-700',
          iconBg: 'bg-rose-50 text-rose-600',
          icon: CalendarClock,
        },
        {
          label: "Today's Attendance",
          value: `${k.todayStaffAttendance} / ${k.totalActiveStaff}`,
          tone: 'text-indigo-700',
          iconBg: 'bg-indigo-50 text-indigo-600',
          icon: Users,
        },
        {
          label: 'Staff On Duty',
          value: String(k.staffCurrentlyOnDuty),
          tone: 'text-indigo-700',
          iconBg: 'bg-violet-50 text-violet-600',
          icon: Clock,
        },
        {
          label: 'Dealer Visits',
          value: String(k.dealerVisitsCount),
          tone: 'text-slate-900',
          iconBg: 'bg-teal-50 text-teal-600',
          icon: Compass,
        },
        {
          label: 'Pending Orders',
          value: String(k.pendingOrdersCount),
          tone: 'text-amber-700',
          iconBg: 'bg-amber-50 text-amber-600',
          icon: Package,
        },
        {
          label: 'Pending Deliveries',
          value: String(k.pendingDeliveriesCount),
          tone: 'text-amber-700',
          iconBg: 'bg-orange-50 text-orange-600',
          icon: Truck,
        },
      ]
    : [];

  return (
    <ErpShell
      title="Executive Dashboard"
      subtitle="Live operational metrics calculated directly from verified database records"
    >
      {/* Hero Summary & Quick Launch Strip */}
      <div className="mb-6 overflow-hidden rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950 to-violet-950 p-6 text-white shadow-xl shadow-indigo-950/15">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold tracking-wide text-indigo-200 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              D.G.Yard One Command Center
            </div>
            <h2 className="mt-2.5 text-xl font-bold tracking-tight sm:text-2xl">
              {loading || !k
                ? 'Loading business overview...'
                : `${formatInr(k.totalSales)} Sales • ${formatInr(k.totalCollection)} Collected`}
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              {loading || !k
                ? 'Syncing live billing, inventory, and field performance.'
                : `${k.pendingOrdersCount} pending order(s), ${k.pendingDeliveriesCount} pending delivery(s), and ${k.lowStockProductsCount} low-stock alert(s).`}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href="/sales"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-sm transition-transform hover:-translate-y-0.5 hover:bg-indigo-50"
            >
              <span>New Sale Invoice</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-indigo-600" />
            </Link>
            <Link
              href="/purchases"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md transition-all hover:bg-white/25"
            >
              <span>Smart Bill Scan</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/products"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md transition-all hover:bg-white/25"
            >
              <span>Products &amp; Brands</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* iOS Segmented Control Date Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/80 p-2.5 shadow-sm backdrop-blur-xl">
        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100/90 p-1">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPreset(p.key)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 ${
                preset === p.key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {p.label}
            </button>
          ))}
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-2xl border border-slate-200/70 bg-gradient-to-r from-white via-slate-100 to-white bg-[length:200%_100%] p-5 shadow-sm animate-shimmer"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((card) => {
            const CardIcon = card.icon;
            return (
              <div
                key={card.label}
                className="group rounded-2xl border border-slate-200/80 bg-white/85 p-5 shadow-sm backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-200/80 hover:shadow-lg hover:shadow-indigo-950/5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="text-xs font-semibold text-slate-500">{card.label}</div>
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105 ${card.iconBg}`}
                  >
                    <CardIcon className="h-4 w-4" />
                  </span>
                </div>
                <div className={`mt-3 text-2xl font-extrabold tracking-tight tabular-nums ${card.tone}`}>
                  {card.value}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ErpShell>
  );
}
