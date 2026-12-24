import { hydrateLocalDatabase, queryLocalSnapshotGet, setPersistentCachedGet } from './local-db';
import {
  enqueueWebMutation,
  flushWebOfflineQueue,
  getCachedApiGet,
  getWebApiBaseUrl,
  pullWebSnapshot,
  setCachedApiGet,
} from './offline-sync';

const ACCESS_KEY = 'dgyard_access_token';
const REFRESH_KEY = 'dgyard_refresh_token';
const USER_KEY = 'dgyard_user_session';
const PLATFORM_RETURN_KEY = 'dgyard_platform_return_session';
export const OFFLINE_SESSION_TOKEN = 'OFFLINE_MODE';
let webRefreshInFlight: Promise<string | null> | null = null;
let serverWakeupInFlight: Promise<boolean> | null = null;
let serverWakingState = false;
const serverWakingListeners = new Set<(waking: boolean) => void>();

function setServerWakingState(next: boolean) {
  if (serverWakingState === next) return;
  serverWakingState = next;
  serverWakingListeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // ignore listener error
    }
  });
}

export function isServerWaking(): boolean {
  return serverWakingState;
}

export function subscribeToServerWaking(cb: (waking: boolean) => void): () => void {
  serverWakingListeners.add(cb);
  return () => {
    serverWakingListeners.delete(cb);
  };
}

function isColdStartStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

async function pingHealthOnce(baseUrl: string, timeoutMs = 8000): Promise<boolean> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

export async function waitForWebServerWakeup(baseUrl = getWebApiBaseUrl()): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  if (serverWakeupInFlight) {
    return serverWakeupInFlight;
  }

  serverWakeupInFlight = (async () => {
    setServerWakingState(true);
    const deadline = Date.now() + 55_000;
    try {
      while (Date.now() < deadline) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          return false;
        }
        const ok = await pingHealthOnce(baseUrl, 8000);
        if (ok) return true;
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }
      return false;
    } finally {
      setServerWakingState(false);
      serverWakeupInFlight = null;
    }
  })();

  return serverWakeupInFlight;
}

export async function warmUpWebApiServer(): Promise<void> {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return;
  }
  const baseUrl = getWebApiBaseUrl();
  let bannerTimer: number | null = window.setTimeout(() => {
    setServerWakingState(true);
  }, 1800);

  const ok = await pingHealthOnce(baseUrl, 8000);
  if (bannerTimer !== null) {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }

  if (ok) {
    if (!serverWakeupInFlight) setServerWakingState(false);
    return;
  }

  await waitForWebServerWakeup(baseUrl);
}

async function refreshWebAccessToken(
  baseUrl: string,
  failedToken: string | null,
): Promise<string | null> {
  if (webRefreshInFlight) return webRefreshInFlight;
  webRefreshInFlight = (async () => {
    try {
      const current = getStoredTokens();
      if (!current.refreshToken || current.refreshToken === OFFLINE_SESSION_TOKEN) return null;
      if (
        failedToken &&
        current.accessToken &&
        current.accessToken !== failedToken &&
        current.accessToken !== OFFLINE_SESSION_TOKEN
      ) {
        return current.accessToken;
      }
      const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
      if (refreshRes.status === 401 || refreshRes.status === 403) {
        clearStoredSession();
        return null;
      }
      if (!refreshRes.ok) return null;
      const refreshed = (await refreshRes.json()) as {
        accessToken: string;
        refreshToken: string;
        user?: unknown;
      };
      setStoredSession(refreshed.accessToken, refreshed.refreshToken, refreshed.user);
      return refreshed.accessToken;
    } catch {
      return null;
    } finally {
      webRefreshInFlight = null;
    }
  })();
  return webRefreshInFlight;
}

export interface PlatformReturnSession {
  accessToken: string;
  refreshToken: string;
  user: unknown;
  targetCompanyName?: string;
  targetMemberName?: string;
  targetRoleName?: string;
}

export function getPlatformReturnSession(): PlatformReturnSession | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(PLATFORM_RETURN_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PlatformReturnSession>;
    if (typeof parsed.accessToken === 'string' && typeof parsed.refreshToken === 'string' && parsed.user) {
      return parsed as PlatformReturnSession;
    }
    return null;
  } catch {
    return null;
  }
}

export function setPlatformReturnSession(session: PlatformReturnSession) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(PLATFORM_RETURN_KEY, JSON.stringify(session));
}

export function clearPlatformReturnSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(PLATFORM_RETURN_KEY);
}

export function getStoredTokens() {
  if (typeof window === 'undefined') return { accessToken: null, refreshToken: null };
  return {
    accessToken: localStorage.getItem(ACCESS_KEY),
    refreshToken: localStorage.getItem(REFRESH_KEY),
  };
}

export function setStoredSession(accessToken: string, refreshToken: string, user?: unknown) {
  localStorage.setItem(ACCESS_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
  if (user !== undefined) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }
}

export function getStoredUser<T>(): T | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function clearStoredSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

export function isOfflineSessionToken(): boolean {
  const { accessToken } = getStoredTokens();
  return accessToken === OFFLINE_SESSION_TOKEN;
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  return err instanceof Error && /failed to fetch|networkerror|network request|load failed/i.test(err.message);
}

function getLocalFallbackForPath<T>(path: string): T | null {
  return queryLocalSnapshotGet<T>(path) ?? getCachedApiGet<T>(path);
}

/**
 * Reads instant local snapshot/cache synchronously for zero-wait UI hydration
 * before the background API refresh resolves.
 */
export function readInstantCache<T>(path: string): T | null {
  if (typeof window === 'undefined') return null;
  // Prefer exact previously-fetched HTTP response shape first, falling back to normalized snapshot
  return getCachedApiGet<T>(path) ?? queryLocalSnapshotGet<T>(path);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const baseUrl = getWebApiBaseUrl();

  await hydrateLocalDatabase();

  const { accessToken } = getStoredTokens();
  const isOfflineMode = accessToken === OFFLINE_SESSION_TOKEN && !path.startsWith('/auth/');

  if (method === 'GET' && ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineMode)) {
    const cached = getLocalFallbackForPath<T>(path);
    if (cached !== null) return cached;
  }

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken && accessToken !== OFFLINE_SESSION_TOKEN) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  const runFetch = async (): Promise<Response> => {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, { ...options, headers });
    } catch (err) {
      if (isNetworkError(err) && (typeof navigator === 'undefined' || navigator.onLine)) {
        const woke = await waitForWebServerWakeup(baseUrl);
        if (woke) {
          return fetch(`${baseUrl}${path}`, { ...options, headers });
        }
      }
      throw err;
    }

    if (
      isColdStartStatus(response.status) &&
      (typeof navigator === 'undefined' || navigator.onLine)
    ) {
      const woke = await waitForWebServerWakeup(baseUrl);
      if (woke) {
        response = await fetch(`${baseUrl}${path}`, { ...options, headers });
      }
    }
    return response;
  };

  let res: Response;
  try {
    res = await runFetch();
  } catch (err) {
    if (method === 'GET' && isNetworkError(err)) {
      const cached = getLocalFallbackForPath<T>(path);
      if (cached !== null) return cached;
    }
    throw err;
  }

  if (res.status === 401) {
    const { refreshToken } = getStoredTokens();
    if (refreshToken && refreshToken !== OFFLINE_SESSION_TOKEN && !path.startsWith('/auth/')) {
      const nextToken = await refreshWebAccessToken(baseUrl, accessToken);
      if (nextToken) {
        headers.set('Authorization', `Bearer ${nextToken}`);
        res = await runFetch();
      }
    }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const message =
      (errBody as { message?: string | string[] }).message ||
      `Request failed (${res.status})`;
    const textMsg = Array.isArray(message) ? message.join(', ') : message;
    if (
      method === 'GET' &&
      (res.status === 503 || /database.*unreachable|can't reach database/i.test(textMsg))
    ) {
      const cached = getLocalFallbackForPath<T>(path);
      if (cached !== null) return cached;
    }
    throw new Error(textMsg);
  }

  if (res.status === 204) return null as T;
  const rawText = await res.text();
  if (!rawText.trim()) {
    return null as T;
  }
  const parsed = JSON.parse(rawText) as T;
  if (method === 'GET') {
    setCachedApiGet(path, parsed);
    void setPersistentCachedGet(path, parsed);
  }
  return parsed;
}

export async function apiFetchWithOfflineQueue<T>(
  path: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>,
  label: string,
): Promise<{ queuedOffline: false; data: T } | { queuedOffline: true; tempId: string }> {
  const tempId =
    (typeof body.tempId === 'string' && body.tempId) ||
    `offline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (
    isOfflineSessionToken() ||
    (typeof navigator !== 'undefined' && !navigator.onLine)
  ) {
    const item = enqueueWebMutation(method, path, { ...body, tempId }, label);
    return { queuedOffline: true, tempId: (item.body.tempId as string) || tempId };
  }

  try {
    const data = await apiFetch<T>(path, {
      method,
      body: JSON.stringify(body),
    });
    return { queuedOffline: false, data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (isNetworkError(err) || /database.*unreachable|can't reach database|503/i.test(msg)) {
      const item = enqueueWebMutation(method, path, { ...body, tempId }, label);
      return { queuedOffline: true, tempId: (item.body.tempId as string) || tempId };
    }
    throw err;
  }
}

export async function syncPendingWebQueue(includeFailed = false) {
  return flushWebOfflineQueue((p, init) => apiFetch(p, init), includeFailed);
}

export async function pullWebLocalSnapshot(forceFull = false) {
  return pullWebSnapshot((p, init) => apiFetch(p, init), forceFull);
}
