'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  MotionConfig,
  animate,
  motion,
  useReducedMotion,
} from 'motion/react';

export function MotionRootProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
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
  const reduced = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState(safeTarget);
  const prevRef = useRef(safeTarget);

  useEffect(() => {
    if (reduced) {
      setDisplay(safeTarget);
      prevRef.current = safeTarget;
      return;
    }
    const fromVal = prevRef.current;
    prevRef.current = safeTarget;
    const controls = animate(fromVal, safeTarget, {
      duration: 0.52,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setDisplay(latest),
    });
    return () => controls.stop();
  }, [safeTarget, reduced]);

  return (
    <span className={`tabular-nums ${className}`}>
      ₹{display.toLocaleString('en-IN', {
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
  const reduced = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? Math.round(value) : 0;
  const [display, setDisplay] = useState(safeTarget);
  const prevRef = useRef(safeTarget);

  useEffect(() => {
    if (reduced) {
      setDisplay(safeTarget);
      prevRef.current = safeTarget;
      return;
    }
    const fromVal = prevRef.current;
    prevRef.current = safeTarget;
    const controls = animate(fromVal, safeTarget, {
      duration: 0.42,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
  }, [safeTarget, reduced]);

  return <span className={`tabular-nums ${className}`}>{display.toLocaleString('en-IN')}</span>;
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

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${maxWidthClass} rounded-3xl border border-slate-200/90 bg-white/95 shadow-2xl backdrop-blur-xl`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return (
    <div
      className={`rounded-2xl border border-slate-200/70 bg-gradient-to-r from-white via-slate-100 to-white bg-[length:200%_100%] animate-shimmer ${className}`}
    />
  );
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
