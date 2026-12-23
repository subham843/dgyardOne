'use client';

import React, { useEffect } from 'react';
import { withBasePath } from '@/lib/base-path';

const CHUNK_RELOAD_KEY = 'dgyard_global_chunk_reload_once';

export default function GlobalErrorBoundary({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const msg = error?.message || '';
    if (/ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module/i.test(msg)) {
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
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', background: '#f8fafc', margin: 0 }}>
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            style={{
              maxWidth: '420px',
              width: '100%',
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: '16px',
              padding: '24px',
              textAlign: 'center',
              boxShadow: '0 10px 25px rgba(15,23,42,0.08)',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
              D.G.Yard One
            </h2>
            <p style={{ marginTop: '8px', fontSize: '13px', color: '#475569' }}>
              This page needs a quick refresh to resume smoothly.
            </p>
            <div style={{ marginTop: '18px', display: 'flex', gap: '10px', justifyContent: 'center' }}>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{
                  background: '#163a32',
                  color: '#fff',
                  border: 0,
                  borderRadius: '10px',
                  padding: '9px 16px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Reload Page
              </button>
              <button
                type="button"
                onClick={() => window.location.replace(withBasePath('/login/'))}
                style={{
                  background: '#fff',
                  color: '#334155',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  padding: '9px 16px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Sign In
              </button>
            </div>
          </div>
        </div>
      </body>
    </html>
  );
}
