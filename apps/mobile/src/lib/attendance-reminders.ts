import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { isStaffAttendanceEligible, type StaffAttendancePhase } from '@dgyard/shared';
import { ensureAndroidNotificationChannel } from './push-notifications';
import type { MobileSessionUser } from './types';

function parseHHMM(raw?: string | null, fallback = '09:00'): { hour: number; minute: number } {
  const clean = (raw || fallback).trim();
  const src = /^\d{1,2}:\d{2}$/.test(clean) ? clean : fallback;
  const [h, m] = src.split(':').map(Number);
  return {
    hour: Math.max(0, Math.min(23, Number.isFinite(h) ? h : 9)),
    minute: Math.max(0, Math.min(59, Number.isFinite(m) ? m : 0)),
  };
}

function formatTime12h(raw?: string | null, fallback = '09:00'): string {
  const { hour, minute } = parseHHMM(raw, fallback);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

function reminderIdsForMember(memberId: string) {
  return {
    upcoming: `dgyard-att-upcoming-${memberId}`,
    late: `dgyard-att-late-${memberId}`,
    checkout: `dgyard-att-checkout-${memberId}`,
  };
}

export async function cancelLocalAttendanceReminders(memberId?: string | null): Promise<void> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const prefix = memberId ? `dgyard-att-` : 'dgyard-att-';
    for (const item of scheduled) {
      if (
        item.identifier.startsWith(prefix) &&
        (!memberId || item.identifier.endsWith(memberId))
      ) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => {});
      }
    }
  } catch {
    // ignore if scheduled notifications unavailable
  }
}

/**
 * Schedules on-device personalized check-in (15 min before shift start + once when late)
 * and check-out alerts using the staff member's name and assigned shift timings.
 * Automatically cancelled once the staff marks Check-In / Check-Out or signs out.
 */
export async function syncLocalAttendanceReminders(params: {
  user: MobileSessionUser | null;
  attendancePhase: StaffAttendancePhase;
  shiftStart: string;
  shiftEnd: string;
}): Promise<void> {
  const { user, attendancePhase, shiftStart, shiftEnd } = params;
  if (!user || !isStaffAttendanceEligible(user)) {
    await cancelLocalAttendanceReminders(user?.memberId);
    return;
  }

  try {
    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') return;
    await ensureAndroidNotificationChannel();

    await cancelLocalAttendanceReminders(user.memberId);

    const ids = reminderIdsForMember(user.memberId);
    const now = new Date();
    const channelProp = Platform.OS === 'android' ? { channelId: 'dgyard_alerts' } : {};
    const startParsed = parseHHMM(shiftStart, '09:00');
    const endParsed = parseHHMM(shiftEnd, '20:00');

    const startToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      startParsed.hour,
      startParsed.minute,
      0,
      0,
    );
    const endToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      endParsed.hour,
      endParsed.minute,
      0,
      0,
    );

    const startLabel = formatTime12h(shiftStart, '09:00');
    const endLabel = formatTime12h(shiftEnd, '20:00');

    if (!attendancePhase.checkedIn && !attendancePhase.checkedOut) {
      const upcomingDate = new Date(startToday.getTime() - 15 * 60 * 1000);
      if (upcomingDate.getTime() > Date.now() + 10_000) {
        await Notifications.scheduleNotificationAsync({
          identifier: ids.upcoming,
          content: {
            title: `Check-In Time Soon • ${user.fullName}`,
            body: `Hi ${user.fullName}, your check-in time is at ${startLabel}. Please mark your attendance Check-In on time.`,
            data: { targetScreen: 'attendance', eventType: 'ATTENDANCE_CHECKIN_UPCOMING' },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: upcomingDate,
            ...channelProp,
          },
        });
      }

      const lateDate = new Date(startToday.getTime() + 16 * 60 * 1000);
      if (lateDate.getTime() > Date.now() + 10_000) {
        await Notifications.scheduleNotificationAsync({
          identifier: ids.late,
          content: {
            title: `Late Check-In Alert • ${user.fullName}`,
            body: `Hi ${user.fullName}, you are already late for your ${startLabel} shift. Please mark your Check-In immediately.`,
            data: { targetScreen: 'attendance', eventType: 'ATTENDANCE_CHECKIN_LATE' },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: lateDate,
            ...channelProp,
          },
        });
      }
      return;
    }

    if (attendancePhase.checkedIn && !attendancePhase.checkedOut) {
      const checkoutDate = new Date(endToday.getTime() + 5 * 60 * 1000);
      if (checkoutDate.getTime() > Date.now() + 10_000) {
        await Notifications.scheduleNotificationAsync({
          identifier: ids.checkout,
          content: {
            title: `Shift Ended • ${user.fullName}`,
            body: `Hi ${user.fullName}, your shift (${endLabel}) has ended. Please mark your Check-Out now.`,
            data: { targetScreen: 'attendance', eventType: 'ATTENDANCE_CHECKOUT_REMINDER' },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: checkoutDate,
            ...channelProp,
          },
        });
      }
    }
  } catch {
    // Best-effort local alarm backup; server cron also dispatches FCM push
  }
}
