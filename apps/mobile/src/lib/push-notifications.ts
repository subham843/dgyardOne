import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { mobileApiFetch } from './api';
import type { MobileModuleKey } from './types';

const PUSH_TOKEN_STORAGE_KEY = 'dgyard_mobile_push_token';

export interface PushRegistrationStatus {
  state: 'ACTIVE' | 'PERMISSION_DENIED' | 'UNSUPPORTED_DEVICE' | 'NEEDS_FIREBASE_FCM' | 'ERROR';
  mode?: 'EXPO' | 'FCM_DIRECT';
  detail: string;
  tokenPreview?: string;
}

let handlerConfigured = false;
let activeRegisteredToken: string | null = null;
let handledColdStartResponseId: string | null = null;
const recentDeliveredIds = new Set<string>();
const recentDeliveredSigs = new Set<string>();

let lastPushStatus: PushRegistrationStatus = {
  state: 'NEEDS_FIREBASE_FCM',
  detail: 'Checking notification registration...',
};

const TARGET_TO_MODULE: Record<string, MobileModuleKey> = {
  orders: 'orders',
  deliveries: 'deliveries',
  sales: 'sales',
  collections: 'collections',
  purchases: 'purchases',
  inventory: 'inventory',
  attendance: 'attendance',
  staff: 'staff',
  notifications: 'notifications',
  settings: 'settings',
};

export function makeNotificationSignature(title?: string | null, body?: string | null): string {
  return `${(title ?? '').trim()}::${(body ?? '').trim()}`;
}

export function recordNotificationSeen(
  notificationId?: string | null,
  title?: string | null,
  body?: string | null,
) {
  if (notificationId && notificationId.trim()) {
    recentDeliveredIds.add(notificationId.trim());
  }
  const sig = makeNotificationSignature(title, body);
  if (sig !== '::') {
    recentDeliveredSigs.add(sig);
  }
}

export function mapNotificationTargetToModule(targetScreen?: string | null): MobileModuleKey {
  if (targetScreen && TARGET_TO_MODULE[targetScreen]) {
    return TARGET_TO_MODULE[targetScreen];
  }
  return 'notifications';
}

export function getPushRegistrationStatus(): PushRegistrationStatus {
  return lastPushStatus;
}

export function configureForegroundNotifications() {
  if (handlerConfigured) return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  } catch {
    // Safe fallback if native notification module is unavailable
  }
}

export async function ensureAndroidNotificationChannel() {
  configureForegroundNotifications();
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('dgyard_alerts', {
      name: 'D.G.Yard One Alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#4F46E5',
    });
  }
}

export async function getAlreadyDeliveredKeys(): Promise<{
  ids: Set<string>;
  sigs: Set<string>;
}> {
  const ids = new Set<string>(recentDeliveredIds);
  const sigs = new Set<string>(recentDeliveredSigs);

  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    for (const item of presented) {
      const content = item.request.content;
      const data = (content.data ?? {}) as { notificationId?: string | null };
      if (data.notificationId) ids.add(String(data.notificationId));
      const sig = makeNotificationSignature(content.title, content.body);
      if (sig !== '::') sigs.add(sig);
    }
  } catch {
    // Ignore if unavailable on current platform/emulator
  }

  try {
    const lastRes = await Notifications.getLastNotificationResponseAsync();
    if (lastRes) {
      const content = lastRes.notification.request.content;
      const data = (content.data ?? {}) as { notificationId?: string | null };
      if (data.notificationId) ids.add(String(data.notificationId));
      const sig = makeNotificationSignature(content.title, content.body);
      if (sig !== '::') sigs.add(sig);
    }
  } catch {
    // Ignore
  }

  return { ids, sigs };
}

export async function getInitialNotificationTap(): Promise<{
  moduleKey: MobileModuleKey;
  notificationId: string | null;
} | null> {
  try {
    const response = await Notifications.getLastNotificationResponseAsync();
    if (!response) return null;
    const reqId = response.notification.request.identifier;
    if (handledColdStartResponseId === reqId) return null;
    handledColdStartResponseId = reqId;

    const content = response.notification.request.content;
    const data = (content.data ?? {}) as {
      targetScreen?: string | null;
      notificationId?: string | null;
    };
    recordNotificationSeen(data.notificationId ?? null, content.title, content.body);

    return {
      moduleKey: mapNotificationTargetToModule(data.targetScreen),
      notificationId: data.notificationId ?? null,
    };
  } catch {
    return null;
  }
}

export async function presentLocalAlertNotification(params: {
  notificationId?: string | null;
  title: string;
  body: string;
  imageUrl?: string | null;
  eventType?: string;
  targetScreen?: string | null;
}) {
  try {
    await ensureAndroidNotificationChannel();
    recordNotificationSeen(params.notificationId ?? null, params.title, params.body);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: params.title,
        body: params.body,
        ...(params.imageUrl
          ? {
              attachments: [
                {
                  identifier: params.notificationId || 'alert-img',
                  url: params.imageUrl,
                  type: 'image',
                },
              ],
            }
          : {}),
        data: {
          notificationId: params.notificationId ?? null,
          imageUrl: params.imageUrl ?? null,
          eventType: params.eventType ?? 'SYSTEM_ALERT',
          targetScreen: params.targetScreen ?? 'notifications',
        },
      },
      trigger: Platform.OS === 'android' ? { channelId: 'dgyard_alerts' } : null,
    });
  } catch {
    // Ignore if device notification permission was declined
  }
}

export async function registerDevicePushToken(): Promise<string | null> {
  try {
    await ensureAndroidNotificationChannel();

    if (!Device.isDevice) {
      lastPushStatus = {
        state: 'UNSUPPORTED_DEVICE',
        detail: 'Remote push requires a physical Android phone (emulator skipped).',
      };
      return null;
    }

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }
    if (finalStatus !== 'granted') {
      lastPushStatus = {
        state: 'PERMISSION_DENIED',
        detail: 'Notification permission is denied in Android Settings.',
      };
      return null;
    }

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;

    let token: string | null = null;
    let mode: 'EXPO' | 'FCM_DIRECT' = 'FCM_DIRECT';
    let platform = Platform.OS === 'android' ? 'android-fcm' : Platform.OS;

    if (projectId) {
      const pushRes = await Notifications.getExpoPushTokenAsync({ projectId });
      token = pushRes.data;
      mode = 'EXPO';
      platform = Platform.OS;
    } else {
      const deviceRes = await Notifications.getDevicePushTokenAsync();
      if (typeof deviceRes?.data === 'string' && deviceRes.data.length > 0) {
        token = deviceRes.data;
        mode = 'FCM_DIRECT';
      }
    }

    if (!token) {
      lastPushStatus = {
        state: 'NEEDS_FIREBASE_FCM',
        detail: 'Push token unavailable. Add Firebase google-services.json for closed-app push.',
      };
      return null;
    }

    activeRegisteredToken = token;
    await SecureStore.setItemAsync(PUSH_TOKEN_STORAGE_KEY, token).catch(() => {});
    await mobileApiFetch('/notifications/push-token', {
      method: 'POST',
      body: JSON.stringify({
        token,
        platform,
        deviceName: Device.modelName || Device.deviceName || undefined,
      }),
    });

    lastPushStatus = {
      state: 'ACTIVE',
      mode,
      detail:
        mode === 'EXPO'
          ? 'Remote background/closed-app push active via Expo Push.'
          : 'Remote background/closed-app push active via Direct Android FCM.',
      tokenPreview: `${token.slice(0, 18)}...`,
    };

    return token;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isFirebaseMissing =
      msg.includes('FirebaseApp') ||
      msg.includes('projectId') ||
      msg.includes('DEFAULT') ||
      msg.includes('FIS_AUTH');
    lastPushStatus = {
      state: isFirebaseMissing ? 'NEEDS_FIREBASE_FCM' : 'ERROR',
      detail: isFirebaseMissing
        ? 'App open/background alerts active. Add Firebase google-services.json + backend key for closed-app push.'
        : `Push setup error: ${msg.slice(0, 120)}`,
    };
    return null;
  }
}

export async function unregisterDevicePushToken() {
  let token = activeRegisteredToken;
  if (!token) {
    token = await SecureStore.getItemAsync(PUSH_TOKEN_STORAGE_KEY).catch(() => null);
  }
  if (!token && Platform.OS !== 'web') {
    try {
      const deviceRes = await Notifications.getDevicePushTokenAsync();
      if (typeof deviceRes?.data === 'string' && deviceRes.data.length > 0) {
        token = deviceRes.data;
      }
    } catch {
      // Fall back to member-level deactivation below
    }
  }
  activeRegisteredToken = null;
  recentDeliveredIds.clear();
  recentDeliveredSigs.clear();
  await SecureStore.deleteItemAsync(PUSH_TOKEN_STORAGE_KEY).catch(() => {});
  try {
    await mobileApiFetch('/notifications/push-token/remove', {
      method: 'POST',
      body: JSON.stringify(token ? { token } : { allForMember: true }),
    });
  } catch {
    // Best-effort cleanup during logout
  }
}

export function subscribeToIncomingNotifications(
  onReceived?: (info: {
    notificationId: string | null;
    eventType?: string;
    title?: string | null;
  }) => void,
) {
  configureForegroundNotifications();
  const sub = Notifications.addNotificationReceivedListener((notification) => {
    const content = notification.request.content;
    const data = (content.data ?? {}) as {
      notificationId?: string | null;
      eventType?: string;
    };
    recordNotificationSeen(data.notificationId ?? null, content.title, content.body);
    onReceived?.({
      notificationId: data.notificationId ?? null,
      eventType: data.eventType,
      title: content.title,
    });
  });
  return () => sub.remove();
}

export function subscribeToNotificationResponses(
  onNavigate: (moduleKey: MobileModuleKey, notificationId?: string | null) => void,
) {
  configureForegroundNotifications();
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const content = response.notification.request.content;
    const data = (content.data ?? {}) as {
      targetScreen?: string | null;
      notificationId?: string | null;
    };
    recordNotificationSeen(data.notificationId ?? null, content.title, content.body);
    const mod = mapNotificationTargetToModule(data.targetScreen);
    onNavigate(mod, data.notificationId ?? null);
  });
  return () => sub.remove();
}
