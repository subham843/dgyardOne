import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { mobileApiFetch } from './api';

export const PLAY_STORE_APP_URL =
  'https://play.google.com/store/apps/details?id=com.dgyard.erp';
export const PRIVACY_POLICY_URL = 'https://dgyard.com/dgyardone/privacy/';
export const ACCOUNT_DELETION_URL =
  'https://dgyard.com/dgyardone/privacy/#delete-account';

export interface AppReleaseInfo {
  latestVersion: string;
  minVersion: string | null;
  releaseNotes: string | null;
  forceUpdate: boolean;
  updatedAt: string | null;
}

export interface MobileUpdateCheckResult {
  currentVersion: string;
  otaReady: boolean;
  storeUpdate: {
    latestVersion: string;
    storeUrl: string;
    releaseNotes: string | null;
    forceUpdate: boolean;
  } | null;
}

export function getCurrentMobileVersion(): string {
  return Constants.expoConfig?.version || '0.2.16';
}

export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export async function checkAndFetchOtaOnly(): Promise<boolean> {
  try {
    if (!__DEV__ && Updates.isEnabled) {
      const check = await Updates.checkForUpdateAsync();
      if (check.isAvailable) {
        const fetched = await Updates.fetchUpdateAsync();
        return Boolean(fetched.isNew);
      }
    }
  } catch {
    // OTA check skipped safely in dev / offline / self-hosted builds
  }
  return false;
}

export async function checkMobileUpdates(opts?: {
  skipOta?: boolean;
}): Promise<MobileUpdateCheckResult> {
  const currentVersion = getCurrentMobileVersion();
  const otaReady = opts?.skipOta ? false : await checkAndFetchOtaOnly();

  let storeUpdate: MobileUpdateCheckResult['storeUpdate'] = null;
  try {
    const release = await mobileApiFetch<AppReleaseInfo>('/business/app-release');
    if (release?.latestVersion && compareVersions(release.latestVersion, currentVersion) > 0) {
      const belowMin = Boolean(
        release.minVersion && compareVersions(release.minVersion, currentVersion) > 0,
      );
      storeUpdate = {
        latestVersion: release.latestVersion,
        storeUrl: PLAY_STORE_APP_URL,
        releaseNotes: release.releaseNotes,
        forceUpdate: Boolean(release.forceUpdate || belowMin),
      };
    }
  } catch {
    // Ignore transient release check failure
  }

  return { currentVersion, otaReady, storeUpdate };
}

export async function applyOtaReload(): Promise<void> {
  try {
    await Updates.reloadAsync();
  } catch {
    // Ignore in dev client
  }
}
