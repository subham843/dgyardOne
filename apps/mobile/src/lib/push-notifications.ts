import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { mobileApiFetch } from './api';
import type { MobileModuleKey } from './types';

let handlerConfigured = false;
let activeRegisteredToken: string | null = null;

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
};

export function mapNotificationTargetToModule(targetScreen?: string | null): MobileModuleKey {
  if (targetScreen && TARGET_TO_MODULE[targetScreen]) {
    return TARGET_TO_MODULE[targetScreen];
  }
  return 'notifications';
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

export async function registerDevicePushToken(): Promise<string | null> {
  try {
    configureForegroundNotifications();

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('dgyard_alerts', {
        name: 'CosmoTrack ERP Alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#4F46E5',
        sound: 'default',
      });
    }

    if (!Device.isDevice) {
      return null;
    }

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }
    if (finalStatus !== 'granted') {
      return null;
    }

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;

    const pushRes = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    const token = pushRes.data;
    if (!token) return null;

    activeRegisteredToken = token;
    await mobileApiFetch('/notifications/push-token', {
      method: 'POST',
      body: JSON.stringify({
        token,
        platform: Platform.OS,
        deviceName: Device.modelName || Device.deviceName || undefined,
      }),
    }).catch(() => {});

    return token;
  } catch {
    // Gracefully skip if Expo projectId or FCM google-services.json is not yet present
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
