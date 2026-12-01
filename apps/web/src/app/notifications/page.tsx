'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';

interface NotificationRow {
  id: string;
  eventType: string;
  title: string;
  body: string;
  targetScreen?: string | null;
  readAt: string | null;
  createdAt: string;
}

const ROUTE_MAP: Record<string, string> = {
  orders: '/orders',
  deliveries: '/deliveries',
  sales: '/sales',
  collections: '/collections',
  purchases: '/purchases',
  inventory: '/inventory',
  attendance: '/attendance',
  staff: '/staff',
};

export default function NotificationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await apiFetch<NotificationRow[]>('/notifications');
      setItems(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id: string) {
    await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
    await load();
  }

  async function markAll() {
    await apiFetch('/notifications/mark-all-read', { method: 'POST' });
    await load();
  }

  return (
    <ErpShell
      title="Notifications"
      subtitle="Business alerts for attendance, visits, orders, collections & inventory"
    >
      <div className="mb-4 flex justify-end">
        <button
          type="button"
          onClick={() => void markAll()}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Mark All Read
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="space-y-2">
        {items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No notifications yet.
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`flex items-center justify-between rounded-xl border p-4 ${
                n.readAt ? 'border-slate-200 bg-white' : 'border-blue-200 bg-blue-50/50'
              }`}
            >
              <div>
                <div className="text-sm font-semibold text-slate-900">{n.title}</div>
                <div className="text-xs text-slate-600">{n.body}</div>
                <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-400">
                  <span>{new Date(n.createdAt).toLocaleString('en-IN')}</span>
                  {n.targetScreen && ROUTE_MAP[n.targetScreen] && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.readAt) void markRead(n.id);
                        router.push(ROUTE_MAP[n.targetScreen!]);
                      }}
                      className="font-semibold text-indigo-600 hover:underline"
                    >
                      Open {n.targetScreen} →
                    </button>
                  )}
                </div>
              </div>
              {!n.readAt && (
                <button
                  type="button"
                  onClick={() => void markRead(n.id)}
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </ErpShell>
  );
}
