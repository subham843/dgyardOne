import NetInfo from '@react-native-community/netinfo';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import type { MobileSessionUser } from './types';

const ACCESS_KEY = 'dgyard_mobile_access_token';
const REFRESH_KEY = 'dgyard_mobile_refresh_token';
const USER_KEY = 'dgyard_mobile_user';
const API_URL_KEY = 'dgyard_mobile_api_url';
export const OFFLINE_MOBILE_TOKEN = 'OFFLINE_MODE';

const DEFAULT_API_URL =
  (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ||
  'http://10.0.2.2:4000/api/v1';

let memoryApiUrl: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let mobileWakeupInFlight: Promise<boolean> | null = null;
let mobileServerWaking = false;
const sessionExpiredListeners = new Set<() => void>();
const sessionUserUpdatedListeners = new Set<(user: MobileSessionUser) => void>();
const mobileWakingListeners = new Set<(waking: boolean) => void>();

function setMobileServerWaking(next: boolean) {
  if (mobileServerWaking === next) return;
  mobileServerWaking = next;
  mobileWakingListeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // ignore listener error
    }
  });
}

export function subscribeToMobileServerWaking(cb: (waking: boolean) => void): () => void {
  mobileWakingListeners.add(cb);
  cb(mobileServerWaking);
  return () => {
    mobileWakingListeners.delete(cb);
  };
}

async function isMobileInternetReachable(): Promise<boolean> {
  try {
    const net = await NetInfo.fetch();
    return Boolean(net.isConnected && net.isInternetReachable !== false);
  } catch {
    return true;
  }
}

async function pingMobileHealthOnce(baseUrl: string, timeoutMs = 8000): Promise<boolean> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'DGYardOne-Mobile/1.0 (Android)',
      },
      signal: controller?.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export async function waitForMobileServerWakeup(baseUrl?: string): Promise<boolean> {
  if (!(await isMobileInternetReachable())) {
    return false;
  }
  if (mobileWakeupInFlight) {
    return mobileWakeupInFlight;
  }

  const targetBase = baseUrl || (await getApiBaseUrl());
  mobileWakeupInFlight = (async () => {
    setMobileServerWaking(true);
    const deadline = Date.now() + 48_000;
    try {
      while (Date.now() < deadline) {
        if (!(await isMobileInternetReachable())) {
          return false;
        }
        const ok = await pingMobileHealthOnce(targetBase, 8000);
        if (ok) return true;
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }
      return false;
    } finally {
      setMobileServerWaking(false);
      mobileWakeupInFlight = null;
    }
  })();

  return mobileWakeupInFlight;
}

export async function warmUpMobileServer(): Promise<void> {
  if (!(await isMobileInternetReachable())) return;
  const baseUrl = await getApiBaseUrl();
  let bannerTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    setMobileServerWaking(true);
  }, 1800);

  const ok = await pingMobileHealthOnce(baseUrl, 8000);
  if (bannerTimer !== null) {
    clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  if (ok) {
    if (!mobileWakeupInFlight) setMobileServerWaking(false);
    return;
  }
  await waitForMobileServerWakeup(baseUrl);
}

export function subscribeToSessionExpired(cb: () => void): () => void {
  sessionExpiredListeners.add(cb);
  return () => {
    sessionExpiredListeners.delete(cb);
  };
}

export function subscribeToSessionUserUpdated(cb: (user: MobileSessionUser) => void): () => void {
  sessionUserUpdatedListeners.add(cb);
  return () => {
    sessionUserUpdatedListeners.delete(cb);
  };
}

function emitSessionExpired() {
  sessionExpiredListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

function emitSessionUserUpdated(user: MobileSessionUser) {
  sessionUserUpdatedListeners.forEach((cb) => {
    try {
      cb(user);
    } catch {
      // ignore listener errors
    }
  });
}

export async function getApiBaseUrl(): Promise<string> {
  if (memoryApiUrl) return memoryApiUrl;
  const saved = await SecureStore.getItemAsync(API_URL_KEY);
  memoryApiUrl = saved?.trim() || DEFAULT_API_URL;
  return memoryApiUrl;
}

export async function setApiBaseUrl(url: string): Promise<string> {
  const cleaned = url.trim().replace(/\/+$/, '');
  memoryApiUrl = cleaned || DEFAULT_API_URL;
  await SecureStore.setItemAsync(API_URL_KEY, memoryApiUrl);
  return memoryApiUrl;
}

export async function getStoredSession(): Promise<{
  accessToken: string | null;
  refreshToken: string | null;
  user: MobileSessionUser | null;
}> {
  const [accessToken, refreshToken, userRaw] = await Promise.all([
    SecureStore.getItemAsync(ACCESS_KEY),
    SecureStore.getItemAsync(REFRESH_KEY),
    SecureStore.getItemAsync(USER_KEY),
  ]);
  let user: MobileSessionUser | null = null;
  if (userRaw) {
    try {
      user = JSON.parse(userRaw) as MobileSessionUser;
    } catch {
      user = null;
    }
  }
  return { accessToken, refreshToken, user };
}

export async function saveStoredSession(
  accessToken: string,
  refreshToken: string,
  user?: MobileSessionUser | null,
): Promise<void> {
  const writes: Array<Promise<void>> = [
    SecureStore.setItemAsync(ACCESS_KEY, accessToken),
    SecureStore.setItemAsync(REFRESH_KEY, refreshToken),
  ];
  if (user && typeof user === 'object') {
    writes.push(SecureStore.setItemAsync(USER_KEY, JSON.stringify(user)));
  }
  await Promise.all(writes);
}

export async function clearStoredSession(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_KEY),
    SecureStore.deleteItemAsync(REFRESH_KEY),
    SecureStore.deleteItemAsync(USER_KEY),
  ]);
}

export async function isMobileOfflineSession(): Promise<boolean> {
  const { accessToken } = await getStoredSession();
  return accessToken === OFFLINE_MOBILE_TOKEN;
}

export function isMobileNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  return (
    err instanceof Error &&
    /network request failed|failed to fetch|timeout|econnrefused|offline/i.test(err.message)
  );
}

function parseJwtExpiryMs(token: string | null): number | null {
  if (!token || token === OFFLINE_MOBILE_TOKEN) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const atobFn = (globalThis as unknown as { atob?: (s: string) => string }).atob;
    if (typeof atobFn !== 'function') return null;
    const json = JSON.parse(atobFn(`${b64}${pad}`)) as { exp?: number };
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

async function performSingleFlightRefresh(
  baseUrl: string,
  failedAccessToken: string | null,
): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const latest = await getStoredSession();
      if (!latest.refreshToken || latest.refreshToken === OFFLINE_MOBILE_TOKEN) {
        return null;
      }

      // If a parallel call already rotated the token cleanly, reuse the new accessToken.
      if (
        failedAccessToken &&
        latest.accessToken &&
        latest.accessToken !== failedAccessToken &&
        latest.accessToken !== OFFLINE_MOBILE_TOKEN
      ) {
        return latest.accessToken;
      }

      const sendRefresh = () =>
        fetch(`${baseUrl}/auth/refresh`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': 'DGYardOne-Mobile/1.0 (Android)',
          },
          body: JSON.stringify({ refreshToken: latest.refreshToken }),
        });

      let res: Response;
      try {
        res = await sendRefresh();
      } catch {
        const woke = await waitForMobileServerWakeup(baseUrl);
        if (!woke) return null;
        res = await sendRefresh();
      }
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        const woke = await waitForMobileServerWakeup(baseUrl);
        if (woke) {
          res = await sendRefresh();
        }
      }

      if (res.status === 401 || res.status === 403) {
        await clearStoredSession();
        emitSessionExpired();
        return null;
      }

      if (!res.ok) {
        // Keep session intact on transient 5xx / server cold-start errors
        return null;
      }

      const raw = await res.text();
      if (!raw.trim()) return null;
      const data = JSON.parse(raw) as {
        accessToken?: string;
        refreshToken?: string;
        user?: MobileSessionUser;
      };
      if (!data.accessToken || !data.refreshToken) return null;

      const resolvedUser = data.user ?? latest.user;
      await saveStoredSession(data.accessToken, data.refreshToken, resolvedUser);
      if (data.user) {
        emitSessionUserUpdated(data.user);
      }
      return data.accessToken;
    } catch {
      // Never wipe session on transient network/offline failures
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Proactively checks and refreshes an expired/soon-to-expire mobile JWT on cold boot
 * or foreground resume before concurrent screens/polling fan out requests.
 */
export async function ensureMobileSessionFresh(): Promise<MobileSessionUser | null> {
  const session = await getStoredSession();
  if (!session.accessToken || !session.user) return null;
  if (session.accessToken === OFFLINE_MOBILE_TOKEN) return session.user;

  const expMs = parseJwtExpiryMs(session.accessToken);
  const needsRefresh = expMs !== null && expMs - Date.now() < 180_000;
  if (!needsRefresh) return session.user;

  const baseUrl = await getApiBaseUrl();
  await performSingleFlightRefresh(baseUrl, session.accessToken);
  const updated = await getStoredSession();
  return updated.user;
}

const MOBILE_CLIENT_HEADERS: Record<string, string> = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
  'User-Agent': 'DGYardOne-Mobile/1.0 (Android)',
};

function parseRetryDelayMs(res: Response, attempt: number): number {
  const retryAfter = res.headers?.get?.('Retry-After');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(4500, Math.max(800, Math.round(secs * 1000)));
    }
  }
  return attempt === 0 ? 1200 : 2500;
}

async function readApiErrorMessage(res: Response): Promise<{ msg: string; isApiLockout: boolean }> {
  let msg =
    res.status === 429
      ? 'Too many requests right now (429). Please wait 10-15 seconds and try again.'
      : `Request failed (${res.status})`;
  let isApiLockout = false;
  try {
    const raw = await res.text();
    const trimmed = raw.trim();
    if (trimmed && !trimmed.startsWith('<')) {
      try {
        const errBody = JSON.parse(trimmed) as { message?: string | string[]; error?: string };
        if (Array.isArray(errBody.message) && errBody.message.length > 0) {
          msg = errBody.message.join(', ');
        } else if (typeof errBody.message === 'string' && errBody.message.trim()) {
          msg = errBody.message.trim();
        }
        isApiLockout = /too many failed login attempts/i.test(msg);
      } catch {
        // Non-JSON plain-text error (e.g., Render/Cloudflare proxy 429) keeps friendly message
      }
    }
  } catch {
    // ignore body read failures
  }
  return { msg, isApiLockout };
}

export async function mobileApiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const baseUrl = await getApiBaseUrl();
  const { accessToken, refreshToken } = await getStoredSession();

  if (accessToken === OFFLINE_MOBILE_TOKEN && !path.startsWith('/auth/')) {
    throw new Error('Offline login session active. Re-authenticate online to sync.');
  }

  const buildHeaders = (token: string | null) => ({
    ...MOBILE_CLIENT_HEADERS,
    ...(token && token !== OFFLINE_MOBILE_TOKEN ? { Authorization: `Bearer ${token}` } : {}),
    ...((options.headers as Record<string, string>) || {}),
  });

  const executeFetch = async (token: string | null): Promise<Response> => {
    const runAttempt = async (): Promise<Response> => {
      try {
        const r = await fetch(`${baseUrl}${path}`, {
          ...options,
          headers: buildHeaders(token),
        });
        if (r.status === 502 || r.status === 503 || r.status === 504) {
          const woke = await waitForMobileServerWakeup(baseUrl);
          if (woke) {
            return fetch(`${baseUrl}${path}`, {
              ...options,
              headers: buildHeaders(token),
            });
          }
        }
        return r;
      } catch (err) {
        if (isMobileNetworkError(err)) {
          const woke = await waitForMobileServerWakeup(baseUrl);
          if (woke) {
            return fetch(`${baseUrl}${path}`, {
              ...options,
              headers: buildHeaders(token),
            });
          }
        }
        throw err;
      }
    };

    const maxEdge429Retries = 2;
    for (let attempt = 0; attempt <= maxEdge429Retries; attempt += 1) {
      const response = await runAttempt();
      if (response.status !== 429 || attempt === maxEdge429Retries) {
        return response;
      }
      // Inspect cloned response so we do not retry explicit credential lockouts
      const { isApiLockout } = await readApiErrorMessage(response.clone());
      if (isApiLockout) {
        return response;
      }
      const delayMs = parseRetryDelayMs(response, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return runAttempt();
  };

  let res = await executeFetch(accessToken);

  if (res.status === 401 && refreshToken && !path.startsWith('/auth/')) {
    const nextToken = await performSingleFlightRefresh(baseUrl, accessToken);
    if (nextToken) {
      res = await executeFetch(nextToken);
    }
  }

  if (!res.ok) {
    const { msg } = await readApiErrorMessage(res);
    throw new Error(msg);
  }

  if (res.status === 204) return null as T;
  const rawText = await res.text();
  if (!rawText.trim()) return null as T;
  return JSON.parse(rawText) as T;
}
