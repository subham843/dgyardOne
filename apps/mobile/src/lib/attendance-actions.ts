import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { getIstDateString } from '@dgyard/shared';
import { requestInAppSelfie } from '../components/SelfieCameraModal';
import { requestForegroundLocationWithDisclosure } from './location-permission';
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

async function resolveCurrentAttendanceCoords(): Promise<{
  latitude: number;
  longitude: number;
  accuracy?: number;
}> {
  const granted = await requestForegroundLocationWithDisclosure(
    'to record and verify your attendance Check-In / Check-Out coordinates',
  );
  if (!granted) {
    throw new Error('Location permission is required for Check-In / Check-Out.');
  }
  let pos: Location.LocationObject | null = null;
  try {
    pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    });
  } catch {
    try {
      pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
    } catch {
      pos = await Location.getLastKnownPositionAsync();
    }
  }
  if (!pos) {
    throw new Error('Unable to read GPS coordinates. Please enable device Location and retry.');
  }
  return {
    latitude: pos.coords.latitude,
    longitude: pos.coords.longitude,
    accuracy: pos.coords.accuracy ?? undefined,
  };
}

export async function performSelfieGpsAttendance(
  type: 'CHECK_IN' | 'CHECK_OUT',
  memberId?: string,
): Promise<AttendanceCaptureResult> {
  const resolvedMemberId = memberId || (await getStoredSession()).user?.memberId || '';
  const coords = await resolveCurrentAttendanceCoords();

  // Uses in-app CameraX / AVFoundation front camera instead of launching an external camera
  // intent, preventing Android 14 low-memory process kills & singleTask auto-close bugs.
  const capturedUri = await requestInAppSelfie(type);
  if (!capturedUri) {
    throw new Error('Selfie capture cancelled.');
  }

  const compressed = await compressAttendancePhoto(capturedUri);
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
