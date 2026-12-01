import {
  enqueueWebMutation,
  flushWebOfflineQueue,
  getCachedApiGet,
  getWebApiBaseUrl,
  setCachedApiGet,
} from './offline-sync';

const ACCESS_KEY = 'dgyard_access_token';
const REFRESH_KEY = 'dgyard_refresh_token';
const USER_KEY = 'dgyard_user_session';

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

function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  return err instanceof Error && /failed to fetch|networkerror|network request/i.test(err.message);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const baseUrl = getWebApiBaseUrl();

  if (method === 'GET' && typeof navigator !== 'undefined' && !navigator.onLine) {
    const cached = getCachedApiGet<T>(path);
    if (cached !== null) return cached;
  }

  const { accessToken } = getStoredTokens();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  } catch (err) {
    if (method === 'GET' && isNetworkError(err)) {
      const cached = getCachedApiGet<T>(path);
      if (cached !== null) return cached;
    }
    throw err;
  }

  if (res.status === 401) {
    const { refreshToken } = getStoredTokens();
    if (refreshToken && !path.startsWith('/auth/')) {
      const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (refreshRes.ok) {
        const refreshed = (await refreshRes.json()) as {
          accessToken: string;
          refreshToken: string;
        };
        setStoredSession(refreshed.accessToken, refreshed.refreshToken);
        headers.set('Authorization', `Bearer ${refreshed.accessToken}`);
        res = await fetch(`${baseUrl}${path}`, { ...options, headers });
      } else {
        clearStoredSession();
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
      const cached = getCachedApiGet<T>(path);
      if (cached !== null) return cached;
    }
    throw new Error(textMsg);
  }

  if (res.status === 204) return undefined as T;
  const parsed = (await res.json()) as T;
  if (method === 'GET') {
    setCachedApiGet(path, parsed);
  }
  return parsed;
}

export async function apiFetchWithOfflineQueue<T>(
  path: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>,
  label: string,
): Promise<{ queuedOffline: false; data: T } | { queuedOffline: true }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueWebMutation(method, path, body, label);
    return { queuedOffline: true };
  }

  try {
    const data = await apiFetch<T>(path, {
      method,
      body: JSON.stringify(body),
    });
    return { queuedOffline: false, data };
  } catch (err) {
    if (isNetworkError(err)) {
      enqueueWebMutation(method, path, body, label);
      return { queuedOffline: true };
    }
    throw err;
  }
}

export async function syncPendingWebQueue(includeFailed = false) {
  return flushWebOfflineQueue((p, init) => apiFetch(p, init), includeFailed);
}
