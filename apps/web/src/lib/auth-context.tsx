'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PermissionCode, SubscriptionHealth, UserRoleCode } from '@dgyard/shared';
import {
  OFFLINE_SESSION_TOKEN,
  apiFetch,
  clearStoredSession,
  getStoredTokens,
  getStoredUser,
  isNetworkError,
  pullWebLocalSnapshot,
  setStoredSession,
} from './api-client';
import {
  hydrateLocalDatabase,
  resetLocalBrowserCacheAndRehydrate,
  saveOfflineLoginCredentials,
  verifyOfflineLoginCredentials,
} from './local-db';
import { initOfflineSyncState } from './offline-sync';

export interface SessionUser {
  profileId: string;
  memberId: string;
  fullName: string;
  mobile: string;
  email: string | null;
  isPlatformAdmin?: boolean;
  roleCode: UserRoleCode;
  roleName: string;
  business: {
    id: string;
    name: string;
    tagline: string | null;
  };
  subscription?: SubscriptionHealth;
  branch: { id: string; name: string; code: string } | null;
  godown: { id: string; name: string; code: string } | null;
  permissions: PermissionCode[];
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  login: (identifier: string, password: string, redirectTo?: string) => Promise<void>;
  activateOfflineSession: (offlineUser: SessionUser, redirectTo?: string) => Promise<void>;
  logout: (redirectTo?: string) => Promise<void>;
  updateSessionSubscription: (subscription: SubscriptionHealth) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      await Promise.all([hydrateLocalDatabase(), initOfflineSyncState()]);
      if (!active) return;

      const cached = getStoredUser<SessionUser>();
      const { accessToken } = getStoredTokens();
      if (cached && accessToken) {
        setUser(cached);
        if (
          accessToken !== OFFLINE_SESSION_TOKEN &&
          typeof navigator !== 'undefined' &&
          navigator.onLine
        ) {
          void pullWebLocalSnapshot(false).catch(() => {});
        }
      }
      setLoading(false);
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (identifier: string, password: string, redirectTo = '/dashboard') => {
      const cleanIdentifier = identifier.trim();
      try {
        const data = await apiFetch<{
          accessToken: string;
          refreshToken: string;
          user: SessionUser;
        }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            identifier: cleanIdentifier,
            password,
            platform: typeof window !== 'undefined' && window.dgyardDesktop?.isDesktop ? 'DESKTOP' : 'WEB',
            deviceName:
              typeof window !== 'undefined' && window.dgyardDesktop?.isDesktop
                ? `D.G.Yard One Desktop (${window.dgyardDesktop.platform})`
                : typeof navigator !== 'undefined'
                  ? navigator.userAgent.slice(0, 80)
                  : 'Web',
          }),
        });
        setStoredSession(data.accessToken, data.refreshToken, data.user);
        await saveOfflineLoginCredentials(cleanIdentifier, password, data.user);
        setUser(data.user);
        void pullWebLocalSnapshot(false).catch(() => {});
        router.replace(redirectTo);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        const allowOfflineFallback =
          isNetworkError(err) || /database.*unreachable|can't reach database|503/i.test(msg);
        const isDesktop = typeof window !== 'undefined' && Boolean(window.dgyardDesktop?.isDesktop);

        if (allowOfflineFallback || isDesktop) {
          const offlineUser = await verifyOfflineLoginCredentials<SessionUser>(
            cleanIdentifier,
            password,
          );
          const isPureLocalWorkspace = Boolean(offlineUser?.business?.id?.startsWith('offline-'));
          if (offlineUser && (allowOfflineFallback || isPureLocalWorkspace)) {
            setStoredSession(OFFLINE_SESSION_TOKEN, OFFLINE_SESSION_TOKEN, offlineUser);
            await hydrateLocalDatabase();
            setUser(offlineUser);
            router.replace(redirectTo);
            return;
          }
          if (allowOfflineFallback) {
            throw new Error(
              'Offline and no saved credentials found on this device. Connect to internet once to sign in and download local data.',
            );
          }
        }
        throw err;
      }
    },
    [router],
  );

  const activateOfflineSession = useCallback(
    async (offlineUser: SessionUser, redirectTo = '/dashboard') => {
      setStoredSession(OFFLINE_SESSION_TOKEN, OFFLINE_SESSION_TOKEN, offlineUser);
      await resetLocalBrowserCacheAndRehydrate();
      setUser(offlineUser);
      router.replace(redirectTo);
    },
    [router],
  );

  const logout = useCallback(async (redirectTo = '/login') => {
    const { refreshToken } = getStoredTokens();
    try {
      if (refreshToken && refreshToken !== OFFLINE_SESSION_TOKEN) {
        await apiFetch('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken }),
        });
      }
    } catch {
      // Ignore network errors on logout
    }
    clearStoredSession();
    setUser(null);
    router.replace(redirectTo);
  }, [router]);

  const updateSessionSubscription = useCallback((subscription: SubscriptionHealth) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, subscription };
      const { accessToken, refreshToken } = getStoredTokens();
      if (accessToken && refreshToken) {
        setStoredSession(accessToken, refreshToken, next);
      }
      return next;
    });
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, login, activateOfflineSession, logout, updateSessionSubscription }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
