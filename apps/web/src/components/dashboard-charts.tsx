'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';

export interface DashboardTrendPoint {
  date: string;
  label: string;
  sales: number;
  collections: number;
}

function compactInr(val: number): string {
  if (val >= 100000) return `₹${(val / 100000).toFixed(1)}L`;
  if (val >= 1000) return `₹${(val / 1000).toFixed(1)}K`;
  return `₹${Math.round(val)}`;
}

export function RevenueTrendChart({ trend }: { trend: DashboardTrendPoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const safeTrend = useMemo(
    () =>
      trend.length > 0
        ? trend
        : [
            { date: '1', label: 'Mon', sales: 0, collections: 0 },
            { date: '2', label: 'Tue', sales: 0, collections: 0 },
            { date: '3', label: 'Wed', sales: 0, collections: 0 },
            { date: '4', label: 'Thu', sales: 0, collections: 0 },
            { date: '5', label: 'Fri', sales: 0, collections: 0 },
            { date: '6', label: 'Sat', sales: 0, collections: 0 },
            { date: '7', label: 'Sun', sales: 0, collections: 0 },
          ],
    [trend],
  );

  const maxVal = useMemo(() => {
    const m = Math.max(
      100,
      ...safeTrend.flatMap((t) => [t.sales, t.collections]),
    );
    return m * 1.15;
  }, [safeTrend]);

  const total7dSales = safeTrend.reduce((acc, p) => acc + p.sales, 0);
  const total7dCollections = safeTrend.reduce((acc, p) => acc + p.collections, 0);
  const activePoint = hoveredIdx !== null ? safeTrend[hoveredIdx] : null;

  return (
    <div className="ios-glass-card rounded-3xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            7-Day Cashflow Velocity
          </div>
          <h3 className="mt-0.5 text-base font-extrabold tracking-tight text-slate-900">
            Sales vs Collections Trend
          </h3>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
            Sales ({compactInr(total7dSales)})
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Collected ({compactInr(total7dCollections)})
          </span>
        </div>
      </div>

      {/* Hover readout pill */}
      <div className="mt-3 flex h-7 items-center">
        {activePoint ? (
          <motion.div
            key={activePoint.date}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-3 rounded-full border border-indigo-100 bg-indigo-50/75 px-3 py-1 text-[11px] font-semibold text-slate-800"
          >
            <span className="text-indigo-700">{activePoint.label} ({activePoint.date})</span>
            <span>Sales: ₹{activePoint.sales.toLocaleString('en-IN')}</span>
            <span className="text-emerald-700">
              Collected: ₹{activePoint.collections.toLocaleString('en-IN')}
            </span>
          </motion.div>
        ) : (
          <div className="text-[11px] font-medium text-slate-400">
            Hover over any day bar to inspect exact billing &amp; receipt totals
          </div>
        )}
      </div>

      {/* Responsive Animated Dual Bar Chart */}
      <div className="mt-3 grid grid-cols-7 items-end gap-2.5 pt-2">
        {safeTrend.map((point, idx) => {
          const salesPct = Math.max(4, Math.min(100, (point.sales / maxVal) * 100));
          const collPct = Math.max(4, Math.min(100, (point.collections / maxVal) * 100));
          const isHovered = hoveredIdx === idx;
          return (
            <div
              key={point.date}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`flex cursor-pointer flex-col items-center rounded-2xl px-1.5 py-2 transition-colors ${
                isHovered ? 'bg-slate-100/80' : ''
              }`}
            >
              <div className="flex h-36 w-full items-end justify-center gap-1.5">
                <motion.div
                  initial={{ height: 0, opacity: 0.4 }}
                  animate={{ height: `${salesPct}%`, opacity: 1 }}
                  transition={{
                    duration: 0.55,
                    delay: idx * 0.04,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="w-3 rounded-t-lg bg-gradient-to-t from-indigo-600 to-violet-500 shadow-sm sm:w-4"
                  title={`Sales: ₹${point.sales.toLocaleString('en-IN')}`}
                />
                <motion.div
                  initial={{ height: 0, opacity: 0.4 }}
                  animate={{ height: `${collPct}%`, opacity: 1 }}
                  transition={{
                    duration: 0.55,
                    delay: idx * 0.04 + 0.06,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="w-3 rounded-t-lg bg-gradient-to-t from-emerald-500 to-teal-400 shadow-sm sm:w-4"
                  title={`Collected: ₹${point.collections.toLocaleString('en-IN')}`}
                />
              </div>
              <div className="mt-2 text-[11px] font-bold text-slate-600">{point.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CashflowHealthCard({
  totalSales,
  totalCollection,
  dealerOutstanding,
  todayAttendance,
  totalActiveStaff,
  staffOnDuty,
  showAttendanceStats = true,
}: {
  totalSales: number;
  totalCollection: number;
  dealerOutstanding: number;
  todayAttendance: number;
  totalActiveStaff: number;
  staffOnDuty: number;
  showAttendanceStats?: boolean;
}) {
  const attendancePct =
    totalActiveStaff > 0 ? Math.min(100, Math.round((todayAttendance / totalActiveStaff) * 100)) : 0;
  const recoveryBase = Math.max(1, totalCollection + dealerOutstanding);
  const recoveryPct = Math.min(100, Math.round((totalCollection / recoveryBase) * 100));
  const salesCollectPct =
    totalSales > 0 ? Math.min(100, Math.round((totalCollection / totalSales) * 100)) : 0;

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset = circumference - (attendancePct / 100) * circumference;

  return (
    <div className="ios-glass-card flex flex-col justify-between rounded-3xl p-5">
      <div>
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
          {showAttendanceStats ? 'Team & Liquidity Pulse' : 'Liquidity Pulse'}
        </div>
        <h3 className="mt-0.5 text-base font-extrabold tracking-tight text-slate-900">
          Operational Health
        </h3>
      </div>

      {/* Animated SVG Attendance Ring */}
      {showAttendanceStats && (
        <div className="my-4 flex items-center gap-4 rounded-2xl border border-slate-100 bg-slate-50/75 p-3.5">
          <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
            <svg className="h-20 w-20 -rotate-90" viewBox="0 0 84 84">
              <circle
                cx="42"
                cy="42"
                r={radius}
                fill="none"
                stroke="#e2e8f0"
                strokeWidth="8"
              />
              <motion.circle
                cx="42"
                cy="42"
                r={radius}
                fill="none"
                stroke="url(#dgyardRingGrad)"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset: strokeOffset }}
                transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
              />
              <defs>
                <linearGradient id="dgyardRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#163a32" />
                  <stop offset="100%" stopColor="#c85a32" />
                </linearGradient>
              </defs>
            </svg>
            <span className="absolute text-xs font-extrabold tabular-nums text-slate-900">
              {attendancePct}%
            </span>
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-800">Staff Presence Today</div>
            <div className="mt-0.5 text-lg font-extrabold tabular-nums text-indigo-700">
              {todayAttendance} / {totalActiveStaff}
            </div>
            <div className="text-[11px] font-medium text-emerald-600">
              {staffOnDuty} actively on duty
            </div>
          </div>
        </div>
      )}

      {/* Animated Progress Bars */}
      <div className="space-y-3">
        <div>
          <div className="mb-1 flex justify-between text-[11px] font-semibold">
            <span className="text-slate-600">Period Collection vs Sales</span>
            <span className="tabular-nums text-slate-900">{salesCollectPct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${salesCollectPct}%` }}
              transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500"
            />
          </div>
        </div>

        <div>
          <div className="mb-1 flex justify-between text-[11px] font-semibold">
            <span className="text-slate-600">Receivable Clearance Share</span>
            <span className="tabular-nums text-slate-900">{recoveryPct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${recoveryPct}%` }}
              transition={{ duration: 0.65, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
