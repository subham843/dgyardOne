import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { mobileApiFetch } from './api';
import type { MobileModuleKey } from './types';

export interface PushRegistrationStatus {
  state: 'ACTIVE' | 'PERMISSION_DENIED' | 'UNSUPPORTED_DEVICE' | 'NEEDS_FIREBASE_FCM' | 'ERROR';
  mode?: 'EXPO' | 'FCM_DIRECT';
  detail: string;
  tokenPreview?: string;
}

let handlerConfigured = false;
let activeRegisteredToken: string | null = null;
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
      name: 'CosmoTrack ERP Alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#4F46E5',
    });
  }
}

export async function presentLocalAlertNotification(params: {
  notificationId?: string | null;
  title: string;
  body: string;
  eventType?: string;
  targetScreen?: string | null;
}) {
  try {
    await ensureAndroidNotificationChannel();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: params.title,
        body: params.body,
        data: {
          notificationId: params.notificationId ?? null,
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
  if (!activeRegisteredToken) return;
  const token = activeRegisteredToken;
  activeRegisteredToken = null;
  try {
    await mobileApiFetch('/notifications/push-token/remove', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  } catch {
    // Best-effort cleanup during logout
  }
}

export function subscribeToNotificationResponses(
  onNavigate: (moduleKey: MobileModuleKey, notificationId?: string | null) => void,
) {
  configureForegroundNotifications();
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = (response.notification.request.content.data ?? {}) as {
      targetScreen?: string | null;
      notificationId?: string | null;
    };
    const mod = mapNotificationTargetToModule(data.targetScreen);
    onNavigate(mod, data.notificationId ?? null);
  });
  return () => sub.remove();
}
