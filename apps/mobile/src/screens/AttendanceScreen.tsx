import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { mobileApiFetch } from '../lib/api';
import { enqueueOfflineAction } from '../lib/offline-db';
import { compressAttendancePhoto } from '../lib/photo-compress';
import { isDeviceOnline } from '../lib/sync-engine';
import { COLORS, commonStyles } from '../lib/theme';
import type { MobileSessionUser } from '../lib/types';

interface AttendanceRow {
  id: string;
  memberId: string;
  status: string;
  checkInAt: string | null;
  checkOutAt: string | null;
}

export function AttendanceScreen({
  user,
  onQueueUpdated,
}: {
  user: MobileSessionUser;
  onQueueUpdated: () => Promise<void>;
}) {
  const [todayRecord, setTodayRecord] = useState<AttendanceRow | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ latitude: number; longitude: number; accuracy?: number } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadToday = useCallback(async () => {
    try {
      const online = await isDeviceOnline();
      if (!online) return;
      const res = await mobileApiFetch<{ records: AttendanceRow[] }>('/attendance/dashboard');
      const mine = res.records.find((r) => r.memberId === user.memberId) ?? null;
      setTodayRecord(mine);
    } catch {
      // ignore offline
    }
  }, [user.memberId]);

  useEffect(() => {
    void loadToday();
  }, [loadToday]);

  async function captureSelfieAndGps(): Promise<{
    photo: string | null;
    loc: { latitude: number; longitude: number; accuracy?: number };
  }> {
    const locPerm = await Location.requestForegroundPermissionsAsync();
    if (locPerm.status !== 'granted') {
      throw new Error('Location permission is required for Check-In / Check-Out.');
    }
    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    });
    const loc = {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy ?? undefined,
    };
    setCoords(loc);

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
    setPreviewUri(compressed.uri);
    setPhotoBase64(compressed.base64DataUri);
    return { photo: compressed.base64DataUri, loc };
  }

  async function submitAttendance(type: 'CHECK_IN' | 'CHECK_OUT') {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { photo, loc } = await captureSelfieAndGps();
      const payload = {
        latitude: loc.latitude,
        longitude: loc.longitude,
        accuracy: loc.accuracy,
        ...(type === 'CHECK_IN' ? { deviceInfo: `Android-${Platform.Version}` } : {}),
        ...(photo ? { photoBase64: photo } : {}),
      };

      const online = await isDeviceOnline();
      if (online) {
        await mobileApiFetch(
          type === 'CHECK_IN' ? '/attendance/check-in' : '/attendance/check-out',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          },
        );
        setSuccess(type === 'CHECK_IN' ? 'Checked In with Selfie & GPS!' : 'Checked Out successfully!');
        await loadToday();
      } else {
        await enqueueOfflineAction(
          type === 'CHECK_IN' ? 'ATTENDANCE_CHECK_IN' : 'ATTENDANCE_CHECK_OUT',
          payload,
        );
        setSuccess(`Device offline: ${type === 'CHECK_IN' ? 'Check-In' : 'Check-Out'} queued for sync.`);
      }
      await onQueueUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attendance failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {error ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      ) : null}
      {success ? (
        <View style={commonStyles.successBanner}>
          <Text style={commonStyles.successText}>{success}</Text>
        </View>
      ) : null}

      <View style={commonStyles.card}>
        <Text style={commonStyles.cardTitle}>Today&apos;s Duty Status</Text>
        <Text style={styles.meta}>
          Status:{' '}
          <Text style={{ fontWeight: '800', color: COLORS.text }}>
            {todayRecord?.status ?? 'Not Checked In Yet'}
          </Text>
        </Text>
        {todayRecord?.checkInAt ? (
          <Text style={styles.meta}>
            Check-In: {new Date(todayRecord.checkInAt).toLocaleTimeString('en-IN')}
          </Text>
        ) : null}
        {todayRecord?.checkOutAt ? (
          <Text style={styles.meta}>
            Check-Out: {new Date(todayRecord.checkOutAt).toLocaleTimeString('en-IN')}
          </Text>
        ) : null}
        <Text style={[styles.meta, { marginTop: 6, fontSize: 11 }]}>
          Selfies compress automatically to WebP (~25-45 KB) and auto-purge after 45 days.
        </Text>
      </View>

      {previewUri ? (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Last Captured Selfie</Text>
          <Image source={{ uri: previewUri }} style={styles.preview} />
          {coords ? (
            <Text style={[styles.meta, { marginTop: 6 }]}>
              GPS: {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
              {photoBase64 ? ' • WebP Compressed Ready' : ''}
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.btnRow}>
        <TouchableOpacity
          onPress={() => void submitAttendance('CHECK_IN')}
          disabled={busy || Boolean(todayRecord?.checkInAt)}
          style={[
            commonStyles.primaryBtn,
            {
              flex: 1,
              backgroundColor: COLORS.emerald,
              opacity: busy || todayRecord?.checkInAt ? 0.5 : 1,
            },
          ]}
        >
          {busy ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={commonStyles.primaryBtnText}>Selfie Check-In</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => void submitAttendance('CHECK_OUT')}
          disabled={busy || !todayRecord?.checkInAt || Boolean(todayRecord?.checkOutAt)}
          style={[
            commonStyles.primaryBtn,
            {
              flex: 1,
              backgroundColor: COLORS.amber,
              opacity:
                busy || !todayRecord?.checkInAt || todayRecord?.checkOutAt ? 0.5 : 1,
            },
          ]}
        >
          <Text style={commonStyles.primaryBtnText}>Selfie Check-Out</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  meta: { fontSize: 13, color: COLORS.muted, marginTop: 3 },
  preview: { width: '100%', height: 220, borderRadius: 10, backgroundColor: '#e2e8f0' },
  btnRow: { flexDirection: 'row', gap: 10 },
});
