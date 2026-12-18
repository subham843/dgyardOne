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

export interface DesktopLicenseStatus {
  activated: boolean;
  valid: boolean;
  status:
    | 'ACTIVE'
    | 'EXPIRED'
    | 'UNLICENSED'
    | 'HARDWARE_MISMATCH'
    | 'CLOCK_TAMPERED'
    | 'TAMPERED';
  hardwareCode: string;
  reason?: string;
  licenseKey?: string;
  businessId?: string;
  businessName?: string;
  planTier?: string;
  billingCycle?: string;
  maxUsers?: number;
  maxDevices?: number;
  expiresAt?: string | null;
  daysRemaining?: number | null;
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
  license?: {
    getStatus: () => Promise<DesktopLicenseStatus>;
    getHardwareCode: () => Promise<string>;
    syncPublicKey: (publicKeyPem: string) => Promise<{ ok: boolean }>;
    activateOffline: (
      signedToken: string,
      publicKeyPem?: string,
    ) => Promise<{ ok: boolean; error?: string; status?: DesktopLicenseStatus }>;
    clear: () => Promise<{ ok: boolean }>;
  };
  dataCenter?: {
    getInfo: () => Promise<DesktopDataCenterInfo>;
    listCompanies: () => Promise<DesktopCompanyState>;
    createCompany: (payload: {
      name: string;
      gstin?: string;
      city?: string;
      industryType?: string;
      mode?: string;
      seedSnapshot?: Record<string, unknown>;
      offlineAuth?: {
        identifier: string;
        password: string;
        user: unknown;
      };
    }) => Promise<DesktopDataCenterInfo & { ok: boolean; company: DesktopCompanyEntry }>;
    switchCompany: (
      companyId: string,
    ) => Promise<DesktopDataCenterInfo & { ok: boolean; company: DesktopCompanyEntry }>;
    browseDataPath: () => Promise<DesktopDataCenterInfo & { ok: boolean; canceled?: boolean }>;
    openDataFolder: () => Promise<{ ok: boolean; dataDir: string }>;
    saveEncryptedBackup: (
      payload: unknown,
      password?: string,
      businessName?: string,
    ) => Promise<{
      ok: boolean;
      canceled?: boolean;
      filePath?: string;
      sizeBytes?: number;
      backups?: DesktopLocalBackupEntry[];
    }>;
    saveQuickBackup: (
      payload: unknown,
      password?: string,
      businessName?: string,
    ) => Promise<{
      ok: boolean;
      filePath?: string;
      sizeBytes?: number;
      backups?: DesktopLocalBackupEntry[];
    }>;
    pickAndDecryptBackup: (password?: string) => Promise<{
      ok: boolean;
      canceled?: boolean;
      needPassword?: boolean;
      error?: string;
      filePath?: string;
      backup?: Record<string, unknown>;
    }>;
    readBackupFile: (
      filePath: string,
      password?: string,
    ) => Promise<{
      ok: boolean;
      needPassword?: boolean;
      error?: string;
      filePath?: string;
      backup?: Record<string, unknown>;
    }>;
  };
  dsc?: {
    listCerts: () => Promise<{
      supported: boolean;
      certificates: DesktopDscCertificate[];
      error?: string;
    }>;
    exportSignedPdf: (payload: {
      defaultFilename: string;
      thumbprint: string;
      signerName?: string;
      reason?: string;
      location?: string;
      preset?: string;
      customWidthMm?: number;
      customHeightMm?: number;
      landscape?: boolean;
    }) => Promise<{
      ok: boolean;
      canceled?: boolean;
      filePath?: string;
      sizeBytes?: number;
      error?: string;
    }>;
  };
  pdf?: {
    prepareShare: (payload: {
      filename: string;
      pdfBase64: string;
      revealInFolder?: boolean;
    }) => Promise<{
      ok: boolean;
      filePath?: string;
      copiedToClipboard?: boolean;
      error?: string;
    }>;
  };
  windowControls?: {
    getMeta: () => Promise<{ appVersion: string; platform: string; maximized: boolean }>;
    minimize: () => Promise<{ ok: boolean }>;
    maximizeToggle: () => Promise<{ maximized: boolean }>;
    close: () => Promise<{ ok: boolean }>;
    onMaximizedChanged: (cb: (maximized: boolean) => void) => () => void;
  };
  ota?: {
    getStatus: () => Promise<{
      source: string;
      activeVersion: string | null;
      pendingVersion: string | null;
      updateReady: boolean;
    }>;
    checkNow: () => Promise<{ updated: boolean; version?: string; error?: string }>;
    applyAndReload: () => Promise<{ applied: boolean; version?: string }>;
    onUpdateReady: (cb: (status: { updateReady: boolean; pendingVersion?: string | null }) => void) => () => void;
  };
}

export interface DesktopDscCertificate {
  thumbprint: string;
  commonName: string;
  subject: string;
  issuer: string;
  serialNumber: string;
  validFrom: string;
  validTo: string;
  providerName: string;
  isHardwareToken: boolean;
}

export interface DesktopLocalBackupEntry {
  name: string;
  filePath: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface DesktopCompanyEntry {
  id: string;
  name: string;
  gstin: string | null;
  city: string | null;
  industryType: string;
  mode: string;
  folderPath: string;
  createdAt: string;
  isDefault?: boolean;
}

export interface DesktopCompanyState {
  rootDataDir: string;
  activeCompanyId: string;
  companies: DesktopCompanyEntry[];
}

export interface DesktopDataCenterInfo {
  dataDir: string;
  rootDataDir?: string;
  backupsDir: string;
  dbFilePath: string;
  licenseFilePath: string;
  activeCompanyId?: string;
  activeCompanyName?: string;
  companies?: DesktopCompanyEntry[];
  backups: DesktopLocalBackupEntry[];
}

declare global {
  interface Window {
    dgyardDesktop?: DgyardDesktopBridge;
  }
}

export {};
