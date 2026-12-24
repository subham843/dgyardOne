import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { getIstDateString, hasWorkingHoursEnded } from '@dgyard/shared';
import { mobileApiFetch } from '../lib/api';
import { performSelfieGpsAttendance } from '../lib/attendance-actions';
import {
  clearLocalCheckOutMark,
  getLocalAttendanceMark,
  type LocalAttendanceState,
} from '../lib/offline-db';
import { isDeviceOnline } from '../lib/sync-engine';
import { COLORS, RADIUS, commonStyles } from '../lib/theme';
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
  onAttendanceUpdated,
}: {
  user: MobileSessionUser;
  onQueueUpdated: () => Promise<void>;
  onAttendanceUpdated?: () => Promise<void>;
}) {
  const [todayRecord, setTodayRecord] = useState<AttendanceRow | null>(null);
  const [localMark, setLocalMark] = useState<LocalAttendanceState | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ latitude: number; longitude: number; accuracy?: number } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [shiftEnd, setShiftEnd] = useState('20:00');
  const [reopenReason, setReopenReason] = useState('');
  const [requestingReopen, setRequestingReopen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadToday = useCallback(async () => {
    const local = await getLocalAttendanceMark(user.memberId);
    setLocalMark(local);
    try {
      const online = await isDeviceOnline();
      if (!online) return;
      const res = await mobileApiFetch<{
        myShift?: { shiftEnd?: string };
        records: AttendanceRow[];
      }>('/attendance/dashboard');
      if (res.myShift?.shiftEnd) setShiftEnd(res.myShift.shiftEnd);
      const mine = res.records.find((r) => r.memberId === user.memberId) ?? null;
      setTodayRecord(mine);
      const todayIstStr = getIstDateString();
      if (mine?.checkInAt && !mine.checkOutAt && local.checkOutDate === todayIstStr) {
        await clearLocalCheckOutMark(user.memberId, todayIstStr);
        setLocalMark({ ...local, checkOutDate: null, checkOutAt: null });
      }
    } catch {
      // ignore offline
    }
  }, [user.memberId]);

  useEffect(() => {
    void loadToday();
  }, [loadToday]);

  const todayIst = getIstDateString();
  const isCheckedIn = Boolean(todayRecord?.checkInAt) || localMark?.checkInDate === todayIst;
  const isCheckedOut = Boolean(todayRecord?.checkOutAt) || localMark?.checkOutDate === todayIst;

  async function submitAttendance(type: 'CHECK_IN' | 'CHECK_OUT') {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await performSelfieGpsAttendance(type, user.memberId);
      setPreviewUri(res.previewUri);
      setCoords(res.coords);
      setSuccess(res.message);
      await loadToday();
      await onQueueUpdated();
      await onAttendanceUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attendance failed');
    } finally {
      setBusy(false);
    }
  }

  function handleCheckOutPress() {
    const checkInIso = todayRecord?.checkInAt || localMark?.checkInAt;
    const workedMins = checkInIso
      ? Math.max(0, Math.round((Date.now() - new Date(checkInIso).getTime()) / 60_000))
      : 0;
    const shiftEnded = hasWorkingHoursEnded(new Date(), shiftEnd);
    const isEarly = !shiftEnded || (checkInIso !== undefined && workedMins < 240);

    Alert.alert(
      isEarly ? 'Confirm Early Check-Out' : 'Confirm Duty Check-Out',
      isEarly
        ? `Warning: Your shift ends at ${shiftEnd} IST. Checking out early (under 4 hours of duty) may mark today as Half-Day and stop location tracking. Are you sure you want to check out now?`
        : 'Are you sure you want to mark today’s Duty Check-Out now? Once checked out, only your Administrator can reopen duty.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Yes, Check Out',
          style: 'destructive',
          onPress: () => void submitAttendance('CHECK_OUT'),
        },
      ],
    );
  }

  async function handleRequestReopen() {
    setError(null);
    setSuccess(null);
    const online = await isDeviceOnline();
    if (!online) {
      setError('Internet connection is required to send a reopen request to your Administrator.');
      return;
    }
    setRequestingReopen(true);
    try {
      const res = await mobileApiFetch<{ message?: string }>('/attendance/request-reopen', {
        method: 'POST',
        body: JSON.stringify({
          reason:
            reopenReason.trim() ||
            'Checked out accidentally before finishing today’s duty',
        }),
      });
      setReopenReason('');
      setSuccess(
        res?.message ||
          'Reopen request sent to your Administrator. Your duty will reset once approved.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reopen request.');
    } finally {
      setRequestingReopen(false);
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
            {todayRecord?.status ?? (isCheckedIn ? 'CHECKED_IN' : 'Not Checked In Yet')}
          </Text>
        </Text>
        {(todayRecord?.checkInAt || (localMark?.checkInDate === todayIst && localMark?.checkInAt)) ? (
          <Text style={styles.meta}>
            Check-In:{' '}
            {new Date(todayRecord?.checkInAt || localMark!.checkInAt!).toLocaleTimeString('en-IN')}
          </Text>
        ) : null}
        {(todayRecord?.checkOutAt || (localMark?.checkOutDate === todayIst && localMark?.checkOutAt)) ? (
          <Text style={styles.meta}>
            Check-Out:{' '}
            {new Date(todayRecord?.checkOutAt || localMark!.checkOutAt!).toLocaleTimeString('en-IN')}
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
              GPS: {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)} • WebP Compressed Ready
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.btnRow}>
        <TouchableOpacity
          onPress={() => void submitAttendance('CHECK_IN')}
          disabled={busy || isCheckedIn}
          style={[
            commonStyles.primaryBtn,
            {
              flex: 1,
              backgroundColor: COLORS.emerald,
              opacity: busy || isCheckedIn ? 0.5 : 1,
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
          onPress={handleCheckOutPress}
          disabled={busy || !isCheckedIn || isCheckedOut}
          style={[
            commonStyles.primaryBtn,
            {
              flex: 1,
              backgroundColor: COLORS.amber,
              opacity: busy || !isCheckedIn || isCheckedOut ? 0.5 : 1,
            },
          ]}
        >
          <Text style={commonStyles.primaryBtnText}>Selfie Check-Out</Text>
        </TouchableOpacity>
      </View>

      {isCheckedIn && isCheckedOut ? (
        <View style={styles.reopenCard}>
          <Text style={styles.reopenTitle}>Accidental Check-Out?</Text>
          <Text style={styles.reopenSub}>
            If you checked out by mistake before completing your shift, send a request to your Administrator to reopen today&apos;s duty.
          </Text>
          <TextInput
            value={reopenReason}
            onChangeText={setReopenReason}
            placeholder="Optional note (e.g. Checked out by mistake)"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
          <TouchableOpacity
            onPress={() => void handleRequestReopen()}
            disabled={requestingReopen}
            style={[
              commonStyles.primaryBtn,
              { backgroundColor: COLORS.primary, opacity: requestingReopen ? 0.65 : 1 },
            ]}
          >
            {requestingReopen ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>Request Admin to Reopen Duty</Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  meta: { fontSize: 13, color: COLORS.muted, marginTop: 3 },
  preview: { width: '100%', height: 220, borderRadius: 10, backgroundColor: '#e2e8f0' },
  btnRow: { flexDirection: 'row', gap: 10 },
  reopenCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: '#FCD34D',
    padding: 14,
    gap: 8,
  },
  reopenTitle: { fontSize: 13.5, fontWeight: '800', color: '#78350F' },
  reopenSub: { fontSize: 12, color: '#92400E', lineHeight: 17 },
});
