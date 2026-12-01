import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { mobileApiFetch } from './api';

export interface AppReleaseInfo {
  latestVersion: string;
  minVersion: string | null;
  apkUrl: string | null;
  releaseNotes: string | null;
  forceUpdate: boolean;
  updatedAt: string | null;
}

export interface MobileUpdateCheckResult {
  currentVersion: string;
  otaReady: boolean;
  apkUpdate: {
    latestVersion: string;
    apkUrl: string | null;
    releaseNotes: string | null;
    forceUpdate: boolean;
  } | null;
}

export function getCurrentMobileVersion(): string {
  return Constants.expoConfig?.version || '0.1.0';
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

export async function checkMobileUpdates(): Promise<MobileUpdateCheckResult> {
  const currentVersion = getCurrentMobileVersion();
  let otaReady = false;

  try {
    if (!__DEV__ && Updates.isEnabled) {
      const check = await Updates.checkForUpdateAsync();
      if (check.isAvailable) {
        const fetched = await Updates.fetchUpdateAsync();
        if (fetched.isNew) {
          otaReady = true;
        }
      }
    }
  } catch {
    // OTA check skipped safely in dev / offline / self-hosted builds
  }

  let apkUpdate: MobileUpdateCheckResult['apkUpdate'] = null;
  try {
    const release = await mobileApiFetch<AppReleaseInfo>('/business/app-release');
    if (release?.latestVersion && compareVersions(release.latestVersion, currentVersion) > 0) {
      const belowMin = Boolean(
        release.minVersion && compareVersions(release.minVersion, currentVersion) > 0,
      );
      apkUpdate = {
        latestVersion: release.latestVersion,
        apkUrl: release.apkUrl,
        releaseNotes: release.releaseNotes,
        forceUpdate: Boolean(release.forceUpdate || belowMin),
      };
    }
  } catch {
    // Ignore transient release check failure
  }

  return { currentVersion, otaReady, apkUpdate };
}

export async function applyOtaReload(): Promise<void> {
  try {
    await Updates.reloadAsync();
  } catch {
    // Ignore in dev client
  }
}
