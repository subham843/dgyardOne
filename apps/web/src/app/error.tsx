'use client';

import React, { useEffect } from 'react';
import { withBasePath } from '@/lib/base-path';

const CHUNK_RELOAD_KEY = 'dgyard_chunk_reload_once';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err || '');
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    msg,
  );
}

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isChunkLoadError(error)) {
      try {
        const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
        if (Date.now() - last > 15_000) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    }
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-lg">
        <h2 className="text-lg font-extrabold text-slate-900">Workspace Interrupted</h2>
        <p className="mt-2 text-xs text-slate-600">
          Your page needed a fresh reload after signing out or updating. Click below to continue cleanly.
        </p>
        <div className="mt-5 flex items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') window.location.reload();
              else reset();
            }}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Reload Page
          </button>
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') window.location.replace(withBasePath('/login/'));
            }}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Go to Sign In
          </button>
        </div>
      </div>
    </div>
  );
}
