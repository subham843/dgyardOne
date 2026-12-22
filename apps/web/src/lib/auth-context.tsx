'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PermissionCode, SubscriptionHealth, UserRoleCode } from '@dgyard/shared';
import { withBasePath } from './base-path';
import {
  OFFLINE_SESSION_TOKEN,
  apiFetch,
  clearPlatformReturnSession,
  clearStoredSession,
  getPlatformReturnSession,
  getStoredTokens,
  getStoredUser,
  isNetworkError,
  pullWebLocalSnapshot,
  setPlatformReturnSession,
  setStoredSession,
  type PlatformReturnSession,
} from './api-client';
import {
  hydrateLocalDatabase,
  resetLocalBrowserCacheAndRehydrate,
  saveOfflineLoginCredentials,
  verifyOfflineLoginCredentials,
} from './local-db';
import { clearWebApiCaches, initOfflineSyncState } from './offline-sync';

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

export interface CloudCompanyOption {
  memberId: string;
  businessId: string;
  name: string;
  legalName: string | null;
  city: string | null;
  state: string | null;
  gstin: string | null;
  industryType?: string | null;
  roleCode: UserRoleCode;
  roleName: string;
  branchName: string | null;
  subscriptionStatus: string;
}

export interface CreateCloudCompanyInput {
  businessName: string;
  legalName?: string;
  gstin?: string;
  city?: string;
  state?: string;
  industryType?: string;
}

function isSessionUser(value: unknown): value is SessionUser {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SessionUser>;
  return (
    typeof candidate.memberId === 'string' &&
    typeof candidate.fullName === 'string' &&
    typeof candidate.roleName === 'string' &&
    Array.isArray(candidate.permissions) &&
    typeof candidate.business?.id === 'string' &&
    typeof candidate.business.name === 'string'
  );
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  companies: CloudCompanyOption[];
  platformReturnSession: PlatformReturnSession | null;
  refreshCompanies: () => Promise<void>;
  switchCloudCompany: (businessId: string) => Promise<void>;
  createCloudCompany: (input: CreateCloudCompanyInput) => Promise<void>;
  impersonateCompanyMember: (
    businessId: string,
    memberId?: string,
    meta?: { companyName?: string; memberName?: string; roleName?: string },
  ) => Promise<void>;
  returnToPlatformAdmin: () => Promise<void>;
  login: (identifier: string, password: string, redirectTo?: string) => Promise<void>;
  activateOfflineSession: (offlineUser: SessionUser, redirectTo?: string) => Promise<void>;
  logout: (redirectTo?: string) => Promise<void>;
  updateSessionSubscription: (subscription: SubscriptionHealth) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getClientPlatformMeta() {
  const isDesktop = typeof window !== 'undefined' && Boolean(window.dgyardDesktop?.isDesktop);
  return {
    platform: isDesktop ? ('DESKTOP' as const) : ('WEB' as const),
    deviceName: isDesktop
      ? `D.G.Yard One Desktop (${window.dgyardDesktop?.platform})`
      : typeof navigator !== 'undefined'
        ? navigator.userAgent.slice(0, 80)
        : 'Web',
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [companies, setCompanies] = useState<CloudCompanyOption[]>([]);
  const [platformReturnSession, setPlatformReturnSessionState] =
    useState<PlatformReturnSession | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  const refreshCompanies = useCallback(async () => {
    const { accessToken } = getStoredTokens();
    const cached = getStoredUser<SessionUser>();
    if (
      !accessToken ||
      accessToken === OFFLINE_SESSION_TOKEN ||
      !cached ||
      !cached.business?.id ||
      cached.business.id.startsWith('offline-') ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      setCompanies([]);
      return;
    }
    try {
      const list = await apiFetch<CloudCompanyOption[]>('/auth/companies');
      if (Array.isArray(list)) setCompanies(list);
    } catch {
      // ignore offline or transient list fetch errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        await Promise.all([hydrateLocalDatabase(), initOfflineSyncState()]);
        if (!active) return;

        const cached = getStoredUser<SessionUser>();
        const { accessToken } = getStoredTokens();
        setPlatformReturnSessionState(getPlatformReturnSession());
        if (isSessionUser(cached) && accessToken) {
          setUser(cached);
          if (
            accessToken !== OFFLINE_SESSION_TOKEN &&
            typeof navigator !== 'undefined' &&
            navigator.onLine
          ) {
            void pullWebLocalSnapshot(false).catch(() => {});
            void refreshCompanies();
          }
        } else {
          clearStoredSession();
          setUser(null);
        }
      } catch {
        if (active) {
          clearStoredSession();
          setUser(null);
        }
      } finally {
        if (active) setLoading(false);
      }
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
        if (!isSessionUser(data.user)) {
          throw new Error('Sign-in response did not contain a valid user session.');
        }
        clearWebApiCaches();
        setStoredSession(data.accessToken, data.refreshToken, data.user);
        await resetLocalBrowserCacheAndRehydrate(true);
        await saveOfflineLoginCredentials(cleanIdentifier, password, data.user);
        setUser(data.user);
        void pullWebLocalSnapshot(false).catch(() => {});
        void refreshCompanies();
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
          const isPureLocalWorkspace = Boolean(
            isSessionUser(offlineUser) && offlineUser.business.id.startsWith('offline-'),
          );
          if (isSessionUser(offlineUser) && (allowOfflineFallback || isPureLocalWorkspace)) {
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

  const applyCloudCompanySession = useCallback(
    async (
      data: { accessToken: string; refreshToken: string; user: SessionUser },
      redirectTo = '/dashboard',
    ) => {
      if (!isSessionUser(data.user)) {
        throw new Error('Company switch response did not contain a valid user session.');
      }
      clearWebApiCaches();
      setStoredSession(data.accessToken, data.refreshToken, data.user);
      await resetLocalBrowserCacheAndRehydrate(true);
      setUser(data.user);
      void pullWebLocalSnapshot(false).catch(() => {});
      void refreshCompanies();
      if (typeof window !== 'undefined' && window.dgyardDesktop?.isDesktop) {
        router.replace(redirectTo);
      } else if (typeof window !== 'undefined') {
        window.location.assign(withBasePath(redirectTo));
      } else {
        router.replace(redirectTo);
      }
    },
    [refreshCompanies, router],
  );

  const impersonateCompanyMember = useCallback(
    async (
      businessId: string,
      memberId?: string,
      meta?: { companyName?: string; memberName?: string; roleName?: string },
    ) => {
      const existingReturn = getPlatformReturnSession();
      const { accessToken, refreshToken } = getStoredTokens();
      const currentUser = getStoredUser<SessionUser>();
      if (
        !existingReturn &&
        accessToken &&
        refreshToken &&
        accessToken !== OFFLINE_SESSION_TOKEN &&
        currentUser?.isPlatformAdmin
      ) {
        const snapshotReturn: PlatformReturnSession = {
          accessToken,
          refreshToken,
          user: currentUser,
          targetCompanyName: meta?.companyName,
          targetMemberName: meta?.memberName,
          targetRoleName: meta?.roleName,
        };
        setPlatformReturnSession(snapshotReturn);
        setPlatformReturnSessionState(snapshotReturn);
      }

      const clientMeta = getClientPlatformMeta();
      const data = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: SessionUser;
      }>('/platform/impersonate', {
        method: 'POST',
        body: JSON.stringify({
          businessId,
          memberId: memberId || undefined,
          ...clientMeta,
        }),
      });

      const savedBase = getPlatformReturnSession();
      if (savedBase) {
        const nextReturn: PlatformReturnSession = {
          ...savedBase,
          targetCompanyName: data.user.business.name,
          targetMemberName: data.user.fullName,
          targetRoleName: data.user.roleName,
        };
        setPlatformReturnSession(nextReturn);
        setPlatformReturnSessionState(nextReturn);
      }

      await applyCloudCompanySession(data, '/dashboard');
    },
    [applyCloudCompanySession],
  );

  const returnToPlatformAdmin = useCallback(async () => {
    const saved = getPlatformReturnSession();
    if (!saved || !isSessionUser(saved.user)) {
      clearPlatformReturnSession();
      setPlatformReturnSessionState(null);
      router.replace('/dgyardone');
      return;
    }
    clearWebApiCaches();
    setStoredSession(saved.accessToken, saved.refreshToken, saved.user);
    clearPlatformReturnSession();
    setPlatformReturnSessionState(null);
    await resetLocalBrowserCacheAndRehydrate(true);
    setUser(saved.user);
    void refreshCompanies();
    if (typeof window !== 'undefined' && window.dgyardDesktop?.isDesktop) {
      router.replace('/dgyardone');
    } else if (typeof window !== 'undefined') {
      window.location.assign(withBasePath('/dgyardone/'));
    } else {
      router.replace('/dgyardone');
    }
  }, [refreshCompanies, router]);

  const switchCloudCompany = useCallback(
    async (businessId: string) => {
      const { refreshToken } = getStoredTokens();
      const meta = getClientPlatformMeta();
      const data = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: SessionUser;
      }>('/auth/switch-company', {
        method: 'POST',
        body: JSON.stringify({
          businessId,
          refreshToken: refreshToken && refreshToken !== OFFLINE_SESSION_TOKEN ? refreshToken : undefined,
          ...meta,
        }),
      });
      await applyCloudCompanySession(data);
    },
    [applyCloudCompanySession],
  );

  const createCloudCompany = useCallback(
    async (input: CreateCloudCompanyInput) => {
      const { refreshToken } = getStoredTokens();
      const meta = getClientPlatformMeta();
      const data = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: SessionUser;
      }>('/auth/companies', {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          refreshToken: refreshToken && refreshToken !== OFFLINE_SESSION_TOKEN ? refreshToken : undefined,
          ...meta,
        }),
      });
      await applyCloudCompanySession(data);
    },
    [applyCloudCompanySession],
  );

  const activateOfflineSession = useCallback(
    async (offlineUser: SessionUser, redirectTo = '/dashboard') => {
      if (!isSessionUser(offlineUser)) {
        throw new Error('Offline session did not contain a valid user.');
      }
      setStoredSession(OFFLINE_SESSION_TOKEN, OFFLINE_SESSION_TOKEN, offlineUser);
      await resetLocalBrowserCacheAndRehydrate();
      setCompanies([]);
      setUser(offlineUser);
      router.replace(redirectTo);
    },
    [router],
  );

  const logout = useCallback(async (redirectTo = '/login/') => {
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
    clearPlatformReturnSession();
    setPlatformReturnSessionState(null);
    clearWebApiCaches();
    await resetLocalBrowserCacheAndRehydrate(true);
    setCompanies([]);
    const normalizedTarget = redirectTo.endsWith('/') ? redirectTo : `${redirectTo}/`;
    if (typeof window !== 'undefined' && window.dgyardDesktop?.isDesktop) {
      setUser(null);
      router.replace(normalizedTarget);
    } else if (typeof window !== 'undefined') {
      window.location.replace(withBasePath(normalizedTarget));
    } else {
      setUser(null);
      router.replace(normalizedTarget);
    }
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
      value={{
        user,
        loading,
        companies,
        platformReturnSession,
        refreshCompanies,
        switchCloudCompany,
        createCloudCompany,
        impersonateCompanyMember,
        returnToPlatformAdmin,
        login,
        activateOfflineSession,
        logout,
        updateSessionSubscription,
      }}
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
