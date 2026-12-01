'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PermissionCode, UserRoleCode } from '@dgyard/shared';
import {
  apiFetch,
  clearStoredSession,
  getStoredTokens,
  getStoredUser,
  setStoredSession,
} from './api-client';

export interface SessionUser {
  profileId: string;
  memberId: string;
  fullName: string;
  mobile: string;
  email: string | null;
  roleCode: UserRoleCode;
  roleName: string;
  business: { id: string; name: string; tagline: string | null };
  branch: { id: string; name: string; code: string } | null;
  godown: { id: string; name: string; code: string } | null;
  permissions: PermissionCode[];
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    const cached = getStoredUser<SessionUser>();
    const { accessToken } = getStoredTokens();
    if (cached && accessToken) {
      setUser(cached);
    }
    setLoading(false);
  }, []);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const data = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: SessionUser;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          password,
          platform: 'WEB',
          deviceName: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 80) : 'Web',
        }),
      });
      setStoredSession(data.accessToken, data.refreshToken, data.user);
      setUser(data.user);
      router.replace('/dashboard');
    },
    [router],
  );

  const logout = useCallback(async () => {
    const { refreshToken } = getStoredTokens();
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: refreshToken ?? undefined }),
      });
    } catch {
      // Ignore network errors on logout
    }
    clearStoredSession();
    setUser(null);
    router.replace('/login');
  }, [router]);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
