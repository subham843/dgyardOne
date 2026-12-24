'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, Server } from 'lucide-react';
import {
  isServerWaking,
  subscribeToServerWaking,
  warmUpWebApiServer,
} from '@/lib/api-client';

export function ServerWakeupBanner() {
  const [waking, setWaking] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setWaking(isServerWaking());
    const unsub = subscribeToServerWaking((next) => {
      setWaking(next);
      if (!next) setElapsedSec(0);
    });
    void warmUpWebApiServer();
    return unsub;
  }, []);

  useEffect(() => {
    if (!waking) return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [waking]);

  if (!waking) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 top-3 z-[120] flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-amber-300 bg-amber-50/95 px-4 py-2 text-xs font-semibold text-amber-950 shadow-lg backdrop-blur"
    >
      <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-700" />
      <Server className="h-3.5 w-3.5 text-amber-700" />
      <span>
        Server start ho raha hai, please wait...
        {elapsedSec > 0 ? ` (${elapsedSec}s)` : ''}
      </span>
    </div>
  );
}
