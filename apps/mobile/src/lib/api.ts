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
  user: MobileSessionUser,
): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_KEY, accessToken),
    SecureStore.setItemAsync(REFRESH_KEY, refreshToken),
    SecureStore.setItemAsync(USER_KEY, JSON.stringify(user)),
  ]);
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

async function tryRefresh(baseUrl: string, refreshToken: string): Promise<string | null> {
  if (!refreshToken || refreshToken === OFFLINE_MOBILE_TOKEN) return null;
  try {
    const res = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      accessToken: string;
      refreshToken: string;
      user: MobileSessionUser;
    };
    await saveStoredSession(data.accessToken, data.refreshToken, data.user);
    return data.accessToken;
  } catch {
    return null;
  }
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
    'Content-Type': 'application/json',
    ...(token && token !== OFFLINE_MOBILE_TOKEN ? { Authorization: `Bearer ${token}` } : {}),
    ...((options.headers as Record<string, string>) || {}),
  });

  let res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: buildHeaders(accessToken),
  });

  if (res.status === 401 && refreshToken && !path.startsWith('/auth/')) {
    const nextToken = await tryRefresh(baseUrl, refreshToken);
    if (nextToken) {
      res = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers: buildHeaders(nextToken),
      });
    } else {
      await clearStoredSession();
    }
  }

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(errBody.message)) msg = errBody.message.join(', ');
      else if (errBody.message) msg = errBody.message;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }

  if (res.status === 204) return null as T;
  const rawText = await res.text();
  if (!rawText.trim()) return null as T;
  return JSON.parse(rawText) as T;
}
