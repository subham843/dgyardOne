'use client';

import React, { useEffect } from 'react';
import { MotionConfig } from 'motion/react';

export function MotionRootProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="always">{children}</MotionConfig>;
}

export function AnimatedInrValue({
  value,
  decimals = 2,
  className = '',
}: {
  value: number;
  decimals?: number;
  className?: string;
}) {
  const safeTarget = Number.isFinite(value) ? value : 0;
  return (
    <span className={`tabular-nums ${className}`}>
      ₹{safeTarget.toLocaleString('en-IN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
    </span>
  );
}

export function AnimatedCountValue({
  value,
  className = '',
}: {
  value: number;
  className?: string;
}) {
  const safeTarget = Number.isFinite(value) ? Math.round(value) : 0;
  return <span className={`tabular-nums ${className}`}>{safeTarget.toLocaleString('en-IN')}</span>;
}

export function MotionModal({
  open,
  onClose,
  children,
  maxWidthClass = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidthClass} rounded-2xl border border-[#E4E1D8] bg-white shadow-xl`}
      >
        {children}
      </div>
    </div>
  );
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`rounded-2xl border border-[#E4E1D8] bg-[#ECEAE3] ${className}`} />;
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <SkeletonBlock key={idx} className="h-28 p-5" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SkeletonBlock className="h-72 lg:col-span-2" />
        <SkeletonBlock className="h-72" />
      </div>
      <SkeletonBlock className="h-44" />
    </div>
  );
}
