import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { performSelfieGpsAttendance } from '../lib/attendance-actions';
import { COLORS, RADIUS, SHADOWS, commonStyles } from '../lib/theme';

export function AttendancePromptModal({
  visible,
  mode,
  staffName,
  workingHoursStart = '09:00',
  workingHoursEnd = '20:00',
  onCompleted,
  onOpenAttendanceTab,
  onDismiss,
}: {
  visible: boolean;
  mode: 'CHECK_IN' | 'CHECK_OUT';
  staffName: string;
  workingHoursStart?: string;
  workingHoursEnd?: string;
  onCompleted: (type: 'CHECK_IN' | 'CHECK_OUT') => Promise<void>;
  onOpenAttendanceTab: () => void;
  onDismiss: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isCheckIn = mode === 'CHECK_IN';

  async function runAttendanceAction() {
    setBusy(true);
    setError(null);
    try {
      await performSelfieGpsAttendance(mode);
      await onCompleted(mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attendance failed');
    } finally {
      setBusy(false);
    }
  }

  function handleAction() {
    if (isCheckIn) {
      void runAttendanceAction();
      return;
    }
    Alert.alert(
      'Confirm Duty Check-Out',
      'Are you sure you want to check out for today? Once checked out, only your Administrator can reopen duty.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, Check Out', style: 'destructive', onPress: () => void runAttendanceAction() },
      ],
    );
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View
            style={[
              styles.iconBadge,
              { backgroundColor: isCheckIn ? COLORS.primarySoft : COLORS.amberSoft },
            ]}
          >
            <Text
              style={[
                styles.iconGlyph,
                { color: isCheckIn ? COLORS.primary : COLORS.amber },
              ]}
            >
              {isCheckIn ? '✓' : '◷'}
            </Text>
          </View>

          <Text style={styles.title}>
            {isCheckIn ? 'Duty Check-In Required' : 'Working Hours Complete — Check Out'}
          </Text>
          <Text style={styles.subtitle}>
            {isCheckIn
              ? `Welcome ${staffName}! Please mark your Selfie + GPS Check-In first to begin your shift.`
              : `Hi ${staffName}, today's working hours (${workingHoursStart} – ${workingHoursEnd}) have ended. Please mark your Duty Check-Out.`}
          </Text>

          <View style={styles.shiftPill}>
            <Text style={styles.shiftTxt}>
              Shift Hours: {workingHoursStart} – {workingHoursEnd} IST
            </Text>
          </View>

          {error ? (
            <View style={[commonStyles.errorBanner, { width: '100%' }]}>
              <Text style={commonStyles.errorText}>{error}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            onPress={() => void handleAction()}
            disabled={busy}
            style={[
              commonStyles.primaryBtn,
              {
                width: '100%',
                backgroundColor: isCheckIn ? COLORS.primary : COLORS.amber,
                opacity: busy ? 0.7 : 1,
              },
            ]}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>
                {isCheckIn
                  ? 'Capture Selfie & Check In Now'
                  : 'Capture Selfie & Check Out Now'}
              </Text>
            )}
          </TouchableOpacity>

          <View style={styles.footerRow}>
            <TouchableOpacity onPress={onOpenAttendanceTab} style={styles.secBtn}>
              <Text style={styles.secBtnTxt}>Open Attendance Page</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onDismiss} style={styles.laterBtn}>
              <Text style={styles.laterTxt}>Remind Later</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.56)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 390,
    backgroundColor: '#FFFFFF',
    borderRadius: 26,
    padding: 22,
    alignItems: 'center',
    gap: 12,
    ...SHADOWS.floating,
  },
  iconBadge: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconGlyph: { fontSize: 28, fontWeight: '800' },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.text,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 13,
    color: COLORS.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
  shiftPill: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  shiftTxt: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  footerRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
    marginTop: 2,
  },
  secBtn: {
    flex: 1,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primarySoft,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secBtnTxt: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  laterBtn: {
    flex: 1,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 11,
    alignItems: 'center',
  },
  laterTxt: { fontSize: 12, fontWeight: '600', color: COLORS.muted },
});
