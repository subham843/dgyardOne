import { WEEK_DAYS, type WeekDay } from './enums';
import { PERMISSIONS, type PermissionCode } from './roles';

export function getIstDateString(now: Date = new Date(), utcOffsetMinutes = 330): string {
  const ist = new Date(now.getTime() + utcOffsetMinutes * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getIstWeekday(date: Date, utcOffsetMinutes = 330): WeekDay {
  const ist = new Date(date.getTime() + utcOffsetMinutes * 60 * 1000);
  return WEEK_DAYS[ist.getUTCDay()];
}

function parseHHMM(hhmm: string | null | undefined, fallbackH: number, fallbackM = 0): number {
  const parts = (hhmm || '').split(':').map(Number);
  const h = Number.isFinite(parts[0]) ? parts[0] : fallbackH;
  const m = Number.isFinite(parts[1]) ? parts[1] : fallbackM;
  return h * 60 + m;
}

export function computeExpectedShiftMinutes(
  shiftStartHHMM = '09:00',
  shiftEndHHMM = '20:00',
): number {
  const startMin = parseHHMM(shiftStartHHMM, 9, 0);
  const endMin = parseHHMM(shiftEndHHMM, 20, 0);
  if (endMin >= startMin) return endMin - startMin;
  return 24 * 60 - startMin + endMin;
}

export function computeWorkedAndOvertimeMinutes(
  checkInAt: Date,
  checkOutAt: Date,
  shiftEndHHMM = '20:00',
  utcOffsetMinutes = 330,
  shiftStartHHMM?: string,
): { workedMinutes: number; overtimeMinutes: number } {
  const workedMinutes = Math.max(
    0,
    Math.round((checkOutAt.getTime() - checkInAt.getTime()) / 60_000),
  );
  const endMinutes = parseHHMM(shiftEndHHMM, 20, 0);

  const outIst = new Date(checkOutAt.getTime() + utcOffsetMinutes * 60 * 1000);
  const outMinutes = outIst.getUTCHours() * 60 + outIst.getUTCMinutes();
  const rawOutOvertime = Math.max(0, outMinutes - endMinutes);
  if (shiftStartHHMM) {
    const expectedShiftMinutes = computeExpectedShiftMinutes(shiftStartHHMM, shiftEndHHMM);
    const netOvertime =
      expectedShiftMinutes > 0
        ? Math.min(rawOutOvertime, Math.max(0, workedMinutes - expectedShiftMinutes))
        : rawOutOvertime;
    return { workedMinutes, overtimeMinutes: netOvertime };
  }
  return { workedMinutes, overtimeMinutes: rawOutOvertime };
}

export function hasWorkingHoursEnded(
  now: Date = new Date(),
  endHHMM = '20:00',
  utcOffsetMinutes = 330,
): boolean {
  const parts = (endHHMM || '20:00').split(':').map(Number);
  const eh = Number.isFinite(parts[0]) ? parts[0] : 20;
  const em = Number.isFinite(parts[1]) ? parts[1] : 0;
  const endMinutes = eh * 60 + em;

  const ist = new Date(now.getTime() + utcOffsetMinutes * 60 * 1000);
  const currentMinutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return currentMinutes >= endMinutes;
}

export function isStaffAttendanceEligible(
  user: { roleCode: string; permissions: readonly PermissionCode[] } | null | undefined,
): boolean {
  if (!user) return false;
  return user.roleCode !== 'OWNER' && user.permissions.includes(PERMISSIONS.ATTENDANCE_SELF);
}

export interface StaffAttendancePhase {
  isStaff: boolean;
  checkedIn: boolean;
  checkedOut: boolean;
  workingHoursEnded: boolean;
  promptType: 'CHECK_IN' | 'CHECK_OUT' | 'NONE';
}

export function resolveStaffAttendancePhase(params: {
  user: { roleCode: string; permissions: readonly PermissionCode[] } | null | undefined;
  todayRecord?: { checkInAt?: string | null; checkOutAt?: string | null } | null;
  localCheckInDate?: string | null;
  localCheckOutDate?: string | null;
  workingHoursEnd?: string | null;
  now?: Date;
}): StaffAttendancePhase {
  const isStaff = isStaffAttendanceEligible(params.user);
  if (!isStaff) {
    return {
      isStaff: false,
      checkedIn: false,
      checkedOut: false,
      workingHoursEnded: false,
      promptType: 'NONE',
    };
  }

  const now = params.now ?? new Date();
  const todayIst = getIstDateString(now);
  const checkedIn =
    Boolean(params.todayRecord?.checkInAt) || params.localCheckInDate === todayIst;
  const checkedOut =
    Boolean(params.todayRecord?.checkOutAt) || params.localCheckOutDate === todayIst;
  const workingHoursEnded = hasWorkingHoursEnded(now, params.workingHoursEnd || '20:00');

  let promptType: 'CHECK_IN' | 'CHECK_OUT' | 'NONE' = 'NONE';
  if (!checkedIn) {
    promptType = 'CHECK_IN';
  } else if (!checkedOut && workingHoursEnded) {
    promptType = 'CHECK_OUT';
  }

  return {
    isStaff: true,
    checkedIn,
    checkedOut,
    workingHoursEnded,
    promptType,
  };
}
