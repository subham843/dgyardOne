import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { getIstDateString } from '@dgyard/shared';
import { getStoredSession, mobileApiFetch } from './api';
import {
  enqueueOfflineAction,
  saveLocalAttendanceMark,
} from './offline-db';
import { compressAttendancePhoto } from './photo-compress';
import { isDeviceOnline } from './sync-engine';

export interface AttendanceCaptureResult {
  type: 'CHECK_IN' | 'CHECK_OUT';
  queuedOffline: boolean;
  previewUri: string | null;
  coords: { latitude: number; longitude: number; accuracy?: number };
  message: string;
}

export async function performSelfieGpsAttendance(
  type: 'CHECK_IN' | 'CHECK_OUT',
  memberId?: string,
): Promise<AttendanceCaptureResult> {
  const resolvedMemberId = memberId || (await getStoredSession()).user?.memberId || '';
  const locPerm = await Location.requestForegroundPermissionsAsync();
  if (locPerm.status !== 'granted') {
    throw new Error('Location permission is required for Check-In / Check-Out.');
  }
  const pos = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });
  const coords = {
    latitude: pos.coords.latitude,
    longitude: pos.coords.longitude,
    accuracy: pos.coords.accuracy ?? undefined,
  };

  const camPerm = await ImagePicker.requestCameraPermissionsAsync();
  if (camPerm.status !== 'granted') {
    throw new Error('Camera permission is required for selfie attendance.');
  }

  const shot = await ImagePicker.launchCameraAsync({
    cameraType: ImagePicker.CameraType.front,
    quality: 0.7,
    allowsEditing: false,
  });
  if (shot.canceled || !shot.assets[0]) {
    throw new Error('Selfie capture cancelled.');
  }

  const compressed = await compressAttendancePhoto(shot.assets[0].uri);
  const payload = {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracy: coords.accuracy,
    ...(type === 'CHECK_IN' ? { deviceInfo: `Android-${Platform.Version}` } : {}),
    ...(compressed.base64DataUri ? { photoBase64: compressed.base64DataUri } : {}),
  };

  const todayIst = getIstDateString();
  const online = await isDeviceOnline();
  if (online) {
    try {
      await mobileApiFetch(
        type === 'CHECK_IN' ? '/attendance/check-in' : '/attendance/check-out',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      await saveLocalAttendanceMark(resolvedMemberId, type, todayIst);
      return {
        type,
        queuedOffline: false,
        previewUri: compressed.uri,
        coords,
        message:
          type === 'CHECK_IN'
            ? 'Duty Checked In with Selfie & GPS!'
            : 'Duty Checked Out successfully!',
      };
    } catch {
      // Network/timeout fallback -> queue locally cleanly
    }
  }

  await enqueueOfflineAction(
    type === 'CHECK_IN' ? 'ATTENDANCE_CHECK_IN' : 'ATTENDANCE_CHECK_OUT',
    payload,
  );
  await saveLocalAttendanceMark(resolvedMemberId, type, todayIst);
  return {
    type,
    queuedOffline: true,
    previewUri: compressed.uri,
    coords,
    message: `Saved offline: ${
      type === 'CHECK_IN' ? 'Check-In' : 'Check-Out'
    } queued for sync.`,
  };
}
