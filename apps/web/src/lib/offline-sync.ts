export interface WebSyncQueueItem {
  id: string;
  method: 'POST' | 'PATCH';
  path: string;
  body: Record<string, unknown>;
  label: string;
  status: 'PENDING' | 'FAILED';
  errorMessage?: string;
  createdAt: string;
}

const QUEUE_KEY = 'dgyard_web_sync_queue';
const AUTO_SYNC_KEY = 'dgyard_web_auto_sync';
const LAST_SYNC_KEY = 'dgyard_web_last_sync';
const CACHE_PREFIX = 'dgyard_web_get_cache:';
const API_URL_OVERRIDE_KEY = 'dgyard_web_api_url';
export const SYNC_CHANGE_EVENT = 'dgyard-sync-change';

function emitSyncChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SYNC_CHANGE_EVENT));
  }
}

export function getWebApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const custom = localStorage.getItem(API_URL_OVERRIDE_KEY)?.trim();
    if (custom) return custom.replace(/\/+$/, '');
  }
  return (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '');
}

export function setWebApiBaseUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const cleaned = url.trim().replace(/\/+$/, '');
  if (!cleaned) localStorage.removeItem(API_URL_OVERRIDE_KEY);
  else localStorage.setItem(API_URL_OVERRIDE_KEY, cleaned);
  emitSyncChange();
}

export function getCachedApiGet<T>(path: string): T | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(`${CACHE_PREFIX}${path}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function setCachedApiGet(path: string, data: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${CACHE_PREFIX}${path}`, JSON.stringify(data));
  } catch {
    // Ignore localStorage quota overflow on large datasets
  }
}

export function getWebSyncQueue(): WebSyncQueueItem[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(QUEUE_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as WebSyncQueueItem[];
  } catch {
    return [];
  }
}

function saveWebSyncQueue(items: WebSyncQueueItem[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  emitSyncChange();
}

export function getAutoSyncEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const raw = localStorage.getItem(AUTO_SYNC_KEY);
  return raw === null ? true : raw === 'true';
}

export function setAutoSyncEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(AUTO_SYNC_KEY, enabled ? 'true' : 'false');
  emitSyncChange();
}

export function getLastSyncAt(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(LAST_SYNC_KEY);
}

export function setLastSyncAt(iso: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(LAST_SYNC_KEY, iso);
  emitSyncChange();
}

export function enqueueWebMutation(
  method: 'POST' | 'PATCH',
  path: string,
  body: Record<string, unknown>,
  label: string,
): WebSyncQueueItem {
  const id = `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const nextBody = { ...body };
  if ((path === '/orders' || path === '/collections') && !nextBody.clientRequestId) {
    nextBody.clientRequestId = id;
  }
  const item: WebSyncQueueItem = {
    id,
    method,
    path,
    body: nextBody,
    label,
    status: 'PENDING',
    createdAt: new Date().toISOString(),
  };
  const current = getWebSyncQueue();
  saveWebSyncQueue([...current, item]);
  return item;
}

export function removeQueuedItem(id: string): void {
  const filtered = getWebSyncQueue().filter((q) => q.id !== id);
  saveWebSyncQueue(filtered);
}

export function retryFailedQueuedItems(): void {
  const updated = getWebSyncQueue().map((q) => ({
    ...q,
    status: 'PENDING' as const,
    errorMessage: undefined,
  }));
  saveWebSyncQueue(updated);
}

export async function flushWebOfflineQueue(
  sender: (path: string, init: RequestInit) => Promise<unknown>,
  includeFailed = false,
): Promise<{ synced: number; failed: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }

  const queue = getWebSyncQueue();
  if (queue.length === 0) {
    setLastSyncAt(new Date().toISOString());
    return { synced: 0, failed: 0 };
  }

  let synced = 0;
  let failed = 0;
  const remaining: WebSyncQueueItem[] = [];

  for (const item of queue) {
    if (item.status === 'FAILED' && !includeFailed) {
      remaining.push(item);
      continue;
    }
    try {
      await sender(item.path, {
        method: item.method,
        body: JSON.stringify(item.body),
      });
      synced += 1;
    } catch (err) {
      failed += 1;
      remaining.push({
        ...item,
        status: 'FAILED',
        errorMessage: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }

  saveWebSyncQueue(remaining);
  setLastSyncAt(new Date().toISOString());
  return { synced, failed };
}
