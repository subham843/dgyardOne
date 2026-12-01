export interface DesktopLocalState {
  version: number;
  snapshot: Record<string, unknown> | null;
  getCache: Record<string, unknown>;
  queue: unknown[];
  meta: {
    lastSyncAt: string | null;
    autoSync: boolean;
  };
  hasOfflineUsers: boolean;
  dbFilePath?: string;
}

export interface DesktopOfflineAuthResult {
  ok: boolean;
  reason?: string;
  user?: unknown;
  savedAt?: string;
}

export interface DgyardDesktopBridge {
  isDesktop: boolean;
  platform: string;
  db?: {
    getState: () => Promise<DesktopLocalState>;
    saveSnapshot: (snapshot: unknown) => Promise<{ ok: boolean; lastSyncAt: string | null }>;
    setCacheEntry: (key: string, value: unknown) => Promise<{ ok: boolean }>;
    setQueue: (queue: unknown[]) => Promise<{ ok: boolean; count: number }>;
    setMeta: (
      patch: Record<string, unknown>,
    ) => Promise<{ lastSyncAt: string | null; autoSync: boolean }>;
    saveAuth: (
      identifier: string,
      password: string,
      user: unknown,
    ) => Promise<{ ok: boolean }>;
    verifyOfflineLogin: (
      identifier: string,
      password: string,
    ) => Promise<DesktopOfflineAuthResult>;
  };
}

declare global {
  interface Window {
    dgyardDesktop?: DgyardDesktopBridge;
  }
}

export {};
