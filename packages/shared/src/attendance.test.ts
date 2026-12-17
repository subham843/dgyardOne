import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getIstDateString,
  hasWorkingHoursEnded,
  resolveStaffAttendancePhase,
} from './attendance';
import { PERMISSIONS } from './roles';

test('getIstDateString and hasWorkingHoursEnded calculate IST boundaries accurately', () => {
  // 2026-12-01 14:29 UTC === 19:59 IST (before 20:00)
  const beforeEnd = new Date('2026-12-01T14:29:00.000Z');
  assert.equal(getIstDateString(beforeEnd), '2026-12-01');
  assert.equal(hasWorkingHoursEnded(beforeEnd, '20:00'), false);

  // 2026-12-01 14:31 UTC === 20:01 IST (after 20:00)
  const afterEnd = new Date('2026-12-01T14:31:00.000Z');
  assert.equal(hasWorkingHoursEnded(afterEnd, '20:00'), true);
});

test('resolveStaffAttendancePhase enforces Check-In on login and Check-Out after working hours for staff only', () => {
  const owner = { roleCode: 'OWNER', permissions: [PERMISSIONS.ATTENDANCE_SELF] };
  const salesRep = { roleCode: 'SALES_REP', permissions: [PERMISSIONS.ATTENDANCE_SELF] };
  const accountant = { roleCode: 'ACCOUNTANT', permissions: [] };
  const afterShift = new Date('2026-12-01T15:00:00.000Z'); // 20:30 IST
  const duringShift = new Date('2026-12-01T06:00:00.000Z'); // 11:30 IST

  // Owner is never gated
  assert.equal(
    resolveStaffAttendancePhase({ user: owner, now: duringShift }).promptType,
    'NONE',
  );

  // Any non-OWNER department/staff triggers CHECK_IN regardless of department permissions
  assert.equal(
    resolveStaffAttendancePhase({ user: accountant, now: duringShift }).promptType,
    'CHECK_IN',
  );

  // Staff not checked in yet -> CHECK_IN popup
  assert.equal(
    resolveStaffAttendancePhase({ user: salesRep, now: duringShift }).promptType,
    'CHECK_IN',
  );

  // Staff checked in during working hours -> NONE
  assert.equal(
    resolveStaffAttendancePhase({
      user: salesRep,
      todayRecord: { checkInAt: '2026-12-01T04:00:00.000Z', checkOutAt: null },
      workingHoursEnd: '20:00',
      now: duringShift,
    }).promptType,
    'NONE',
  );

  // Staff checked in, working hours ended, not checked out -> CHECK_OUT
  assert.equal(
    resolveStaffAttendancePhase({
      user: salesRep,
      todayRecord: { checkInAt: '2026-12-01T04:00:00.000Z', checkOutAt: null },
      workingHoursEnd: '20:00',
      now: afterShift,
    }).promptType,
    'CHECK_OUT',
  );

  // Staff checked out offline locally -> NONE
  assert.equal(
    resolveStaffAttendancePhase({
      user: salesRep,
      localCheckInDate: '2026-12-01',
      localCheckOutDate: '2026-12-01',
      workingHoursEnd: '20:00',
      now: afterShift,
    }).promptType,
    'NONE',
  );
});
