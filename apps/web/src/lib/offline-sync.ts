import {
  getActiveTenantScope,
  getDesktopSyncQueueMirror,
  getLocalSnapshot,
  getPersistentCachedGet,
  hydrateLocalDatabase,
  mergeSyncPullSnapshot,
  queryLocalSnapshotGet,
  saveDesktopSyncMetaMirror,
  saveDesktopSyncQueueMirror,
  setPersistentCachedGet,
  type SyncPullSnapshot,
} from './local-db';

const QUEUE_KEY = 'dgyard_web_sync_queue';
const AUTO_SYNC_KEY = 'dgyard_web_auto_sync';
const LAST_SYNC_KEY = 'dgyard_web_last_sync';
const CACHE_PREFIX = 'dgyard_web_get_cache:';
const API_URL_OVERRIDE_KEY = 'dgyard_web_api_url';

function scopedQueueKey(): string | null {
  const scope = getActiveTenantScope();
  return scope ? `${QUEUE_KEY}:${scope}` : null;
}

function scopedLastSyncKey(): string | null {
  const scope = getActiveTenantScope();
  return scope ? `${LAST_SYNC_KEY}:${scope}` : null;
}

export function clearWebApiCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(CACHE_PREFIX) || k === QUEUE_KEY || k === LAST_SYNC_KEY)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage access errors
  }
}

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

export const SYNC_CHANGE_EVENT = 'dgyard:sync-state-changed';

export type SyncEventType =
  | 'CREATE_DEALER'
  | 'CREATE_SUPPLIER'
  | 'CREATE_PRODUCT'
  | 'CREATE_ORDER'
  | 'CREATE_SALES_INVOICE'
  | 'CREATE_PURCHASE_BILL'
  | 'CREATE_PAYMENT'
  | 'START_VISIT'
  | 'CHECK_IN'
  | 'CHECK_OUT';

const ROUTE_TO_SYNC_EVENT: Array<{
  method: 'POST';
  path: string;
  eventType: SyncEventType;
}> = [
  { method: 'POST', path: '/dealers', eventType: 'CREATE_DEALER' },
  { method: 'POST', path: '/suppliers', eventType: 'CREATE_SUPPLIER' },
  { method: 'POST', path: '/masters/products', eventType: 'CREATE_PRODUCT' },
  { method: 'POST', path: '/orders', eventType: 'CREATE_ORDER' },
  { method: 'POST', path: '/sales/invoices', eventType: 'CREATE_SALES_INVOICE' },
  { method: 'POST', path: '/purchases/bills', eventType: 'CREATE_PURCHASE_BILL' },
  { method: 'POST', path: '/collections', eventType: 'CREATE_PAYMENT' },
  { method: 'POST', path: '/visits/start', eventType: 'START_VISIT' },
  { method: 'POST', path: '/attendance/check-in', eventType: 'CHECK_IN' },
  { method: 'POST', path: '/attendance/check-out', eventType: 'CHECK_OUT' },
];

export interface SyncPushResponse {
  serverTime: string;
  appliedCount: number;
  duplicateCount: number;
  failedCount: number;
  idMap: Record<string, string>;
  results: Array<{
    clientRequestId: string;
    eventType: string;
    status: 'APPLIED' | 'DUPLICATE_SKIPPED' | 'FAILED';
    entityId?: string | null;
    documentNumber?: string | null;
    error?: string;
  }>;
}

function emitSyncChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_CHANGE_EVENT));
  }
}

export function getWebApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const custom = localStorage.getItem(API_URL_OVERRIDE_KEY)?.trim();
    if (custom) return custom.replace(/\/+$/, '');
  }
  return (process.env.NEXT_PUBLIC_API_URL || 'https://dgyard-one-api.onrender.com/api/v1').replace(/\/+$/, '');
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
  const scope = getActiveTenantScope();
  if (!scope) return null;

  const fromLocalDb = queryLocalSnapshotGet<T>(path) ?? getPersistentCachedGet<T>(path);
  if (fromLocalDb !== null) return fromLocalDb;

  const raw = localStorage.getItem(`${CACHE_PREFIX}${scope}:${path}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function setCachedApiGet(path: string, data: unknown): void {
  if (typeof window === 'undefined') return;
  const scope = getActiveTenantScope();
  if (!scope) return;
  void setPersistentCachedGet(path, data);
  try {
    localStorage.setItem(`${CACHE_PREFIX}${scope}:${path}`, JSON.stringify(data));
  } catch {
    // Ignore localStorage quota overflow on large datasets
  }
}

export function getWebSyncQueue(): WebSyncQueueItem[] {
  if (typeof window === 'undefined') return [];
  const key = scopedQueueKey();
  if (!key) return [];
  const raw = localStorage.getItem(key);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as WebSyncQueueItem[];
  } catch {
    return [];
  }
}

function saveWebSyncQueue(items: WebSyncQueueItem[]): void {
  if (typeof window === 'undefined') return;
  const key = scopedQueueKey();
  if (!key) return;
  localStorage.setItem(key, JSON.stringify(items));
  void saveDesktopSyncQueueMirror(items);
  emitSyncChange();
}

export async function initOfflineSyncState(): Promise<void> {
  if (typeof window === 'undefined') return;
  await hydrateLocalDatabase();

  const existingLocal = getWebSyncQueue();
  const qKey = scopedQueueKey();
  if (qKey && existingLocal.length === 0) {
    const desktopQueue = await getDesktopSyncQueueMirror<WebSyncQueueItem>();
    if (desktopQueue && desktopQueue.length > 0) {
      localStorage.setItem(qKey, JSON.stringify(desktopQueue));
    }
  }

  try {
    const desktopState = await window.dgyardDesktop?.db?.getState();
    const lsKey = scopedLastSyncKey();
    if (lsKey && desktopState?.meta?.lastSyncAt && !localStorage.getItem(lsKey)) {
      localStorage.setItem(lsKey, desktopState.meta.lastSyncAt);
    }
    if (
      desktopState?.meta?.autoSync !== undefined &&
      localStorage.getItem(AUTO_SYNC_KEY) === null
    ) {
      localStorage.setItem(AUTO_SYNC_KEY, desktopState.meta.autoSync ? 'true' : 'false');
    }
  } catch {
    // ignore
  }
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
  void saveDesktopSyncMetaMirror({ autoSync: enabled });
  emitSyncChange();
}

export function getLastSyncAt(): string | null {
  if (typeof window === 'undefined') return null;
  const key = scopedLastSyncKey();
  return key ? localStorage.getItem(key) : null;
}

export function setLastSyncAt(iso: string): void {
  if (typeof window === 'undefined') return;
  const key = scopedLastSyncKey();
  if (key) localStorage.setItem(key, iso);
  void saveDesktopSyncMetaMirror({ lastSyncAt: iso });
  emitSyncChange();
}

export function enqueueWebMutation(
  method: 'POST' | 'PATCH',
  path: string,
  body: Record<string, unknown>,
  label: string,
): WebSyncQueueItem {
  const queue = getWebSyncQueue();
  const id = `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const item: WebSyncQueueItem = {
    id,
    method,
    path,
    body: {
      ...body,
      clientRequestId: (body.clientRequestId as string | undefined) || id,
    },
    label,
    status: 'PENDING',
    createdAt: new Date().toISOString(),
  };
  queue.push(item);
  saveWebSyncQueue(queue);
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

export function resolveBatchSyncEventType(
  method: 'POST' | 'PATCH',
  path: string,
): SyncEventType | null {
  if (method !== 'POST') return null;
  const basePath = path.split('?')[0].replace(/\/+$/, '');
  const found = ROUTE_TO_SYNC_EVENT.find((r) => r.path === basePath);
  return found?.eventType ?? null;
}

function applyIdMapToValue(value: unknown, idMap: Record<string, string>): unknown {
  if (!idMap || Object.keys(idMap).length === 0) return value;
  if (typeof value === 'string') {
    return idMap[value] ?? value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => applyIdMapToValue(item, idMap));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = applyIdMapToValue(v, idMap);
    }
    return out;
  }
  return value;
}

export async function pullWebSnapshot(
  sender: (path: string, init: RequestInit) => Promise<unknown>,
  forceFull = false,
): Promise<{ pulled: boolean; serverTime?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { pulled: false };
  }
  await hydrateLocalDatabase();
  const hasSnapshot = getLocalSnapshot() !== null;
  const since = !forceFull && hasSnapshot ? getLastSyncAt() : null;
  const qs = since ? `?since=${encodeURIComponent(since)}` : '';

  const snapshot = (await sender(`/sync/pull${qs}`, {
    method: 'GET',
  })) as SyncPullSnapshot;

  await mergeSyncPullSnapshot(snapshot);
  if (snapshot?.serverTime) {
    setLastSyncAt(snapshot.serverTime);
  } else {
    setLastSyncAt(new Date().toISOString());
  }
  return { pulled: true, serverTime: snapshot?.serverTime };
}

export async function flushWebOfflineQueue(
  sender: (path: string, init: RequestInit) => Promise<unknown>,
  includeFailed = false,
): Promise<{ synced: number; failed: number; pulled: boolean }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failed: 0, pulled: false };
  }

  await initOfflineSyncState();

  const queue = getWebSyncQueue();
  const runnable = queue.filter(
    (q) => q.status === 'PENDING' || (includeFailed && q.status === 'FAILED'),
  );

  let synced = 0;
  let failed = 0;
  const remaining: WebSyncQueueItem[] = queue.filter((q) => !runnable.some((r) => r.id === q.id));

  // Separate queue into batchable `/sync/push` events vs fallback direct REST calls
  const batchEntries: Array<{
    item: WebSyncQueueItem;
    eventType: SyncEventType;
  }> = [];
  const directItems: WebSyncQueueItem[] = [];

  for (const item of runnable) {
    const mappedType = resolveBatchSyncEventType(item.method, item.path);
    if (mappedType) {
      batchEntries.push({ item, eventType: mappedType });
    } else {
      directItems.push(item);
    }
  }

  let latestIdMap: Record<string, string> = {};

  if (batchEntries.length > 0) {
    try {
      const pushRes = (await sender('/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          events: batchEntries.map(({ item, eventType }) => ({
            clientRequestId: (item.body.clientRequestId as string | undefined) || item.id,
            eventType,
            payload: item.body,
          })),
        }),
      })) as SyncPushResponse;

      latestIdMap = pushRes?.idMap || {};
      const resultsById = new Map(
        (pushRes?.results || []).map((r) => [r.clientRequestId, r]),
      );

      for (const { item } of batchEntries) {
        const reqId = (item.body.clientRequestId as string | undefined) || item.id;
        const result = resultsById.get(reqId);
        if (result && (result.status === 'APPLIED' || result.status === 'DUPLICATE_SKIPPED')) {
          synced += 1;
        } else {
          failed += 1;
          remaining.push({
            ...item,
            status: 'FAILED',
            errorMessage: result?.error || 'Batch push rejected item',
          });
        }
      }
    } catch (err) {
      // Fallback if batch push itself failed (network, offline, or auth issue)
      const errMsg = err instanceof Error ? err.message : 'Batch sync failed';
      for (const { item } of batchEntries) {
        failed += 1;
        remaining.push({
          ...item,
          status: 'FAILED',
          errorMessage: errMsg,
        });
      }
    }
  }

  for (const item of directItems) {
    const remappedBody = applyIdMapToValue(item.body, latestIdMap) as Record<string, unknown>;
    try {
      await sender(item.path, {
        method: item.method,
        body: JSON.stringify(remappedBody),
      });
      synced += 1;
    } catch (err) {
      failed += 1;
      remaining.push({
        ...item,
        body: remappedBody,
        status: 'FAILED',
        errorMessage: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }

  // Remap any temp IDs inside remaining failed items so retries pick up real IDs
  const remappedRemaining = remaining.map((item) => ({
    ...item,
    body: applyIdMapToValue(item.body, latestIdMap) as Record<string, unknown>,
  }));
  saveWebSyncQueue(remappedRemaining);

  // Pull latest server changes into IndexedDB + Desktop file store
  let pulled = false;
  try {
    const pullRes = await pullWebSnapshot(sender, false);
    pulled = pullRes.pulled;
  } catch {
    if (synced > 0) {
      setLastSyncAt(new Date().toISOString());
    }
  }

  return { synced, failed, pulled };
}
