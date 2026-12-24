import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PERMISSIONS, type UserRoleCode } from '@dgyard/shared';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { AttendanceService } from './attendance.service';

const adminUser: AuthenticatedUser = {
  profileId: 'prof-owner',
  memberId: 'mem-owner',
  businessId: 'biz-1',
  branchId: null,
  godownId: null,
  roleCode: 'OWNER' as UserRoleCode,
  fullName: 'Owner Admin',
  mobile: '9999999999',
  permissions: [PERMISSIONS.ATTENDANCE_CORRECT, PERMISSIONS.ATTENDANCE_VIEW_ALL],
  isPlatformAdmin: false,
};

const staffUser: AuthenticatedUser = {
  ...adminUser,
  profileId: 'prof-staff',
  memberId: 'mem-staff',
  roleCode: 'SALES_REP' as UserRoleCode,
  fullName: 'Rahul Sharma',
  mobile: '9888888888',
  permissions: [PERMISSIONS.ATTENDANCE_SELF],
};

describe('Attendance check-out reopen & request', () => {
  it('resets accidental early check-out, clears check-out photo, restores PRESENT status, and notifies staff', async () => {
    let deletedPhotosWhere: unknown = null;
    let updatedData: Record<string, unknown> | null = null;
    const notifications: Array<Record<string, unknown>> = [];
    const audits: Array<Record<string, unknown>> = [];

    const checkInAt = new Date('2026-12-24T03:32:00.000Z'); // 09:02 IST (within grace)
    const checkOutAt = new Date('2026-12-24T05:00:00.000Z'); // early check-out

    const prismaMock = {
      staffAttendance: {
        findFirst: async () => ({
          id: 'att-1',
          businessId: 'biz-1',
          memberId: 'mem-staff',
          checkInAt,
          checkOutAt,
          workedMinutes: 88,
          overtimeMinutes: 0,
          status: 'HALF_DAY',
          business: { workingHoursStart: '09:00' },
          member: {
            id: 'mem-staff',
            shiftStart: '09:00',
            profile: { fullName: 'Rahul Sharma' },
          },
        }),
      },
      $transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          attendancePhoto: {
            deleteMany: async (args: { where: unknown }) => {
              deletedPhotosWhere = args.where;
              return { count: 1 };
            },
          },
          staffAttendance: {
            update: async (args: { data: Record<string, unknown> }) => {
              updatedData = args.data;
              return { id: 'att-1', ...args.data };
            },
          },
        }),
    };

    const service = new AttendanceService(
      prismaMock as never,
      {} as never,
      {} as never,
      {
        record: async (entry: Record<string, unknown>) => {
          audits.push(entry);
        },
      } as never,
      {
        notifySafe: async (payload: Record<string, unknown>) => {
          notifications.push(payload);
        },
      } as never,
    );

    const res = await service.reopenCheckOut(adminUser, 'att-1', 'Checked out by mistake');

    assert.equal(res.reopened, true);
    assert.deepEqual(deletedPhotosWhere, {
      attendanceId: 'att-1',
      businessId: 'biz-1',
      photoType: 'CHECK_OUT',
    });
    assert.equal(updatedData?.['checkOutAt'], null);
    assert.equal(updatedData?.['workedMinutes'], 0);
    assert.equal(updatedData?.['status'], 'PRESENT');
    assert.equal(audits[0]?.['action'], 'ATTENDANCE_CHECKOUT_REOPENED');
    assert.equal(notifications[0]?.['eventType'], 'ATTENDANCE_REOPENED');
    assert.equal(notifications[0]?.['title'], 'Duty Check-Out Reopened');
  });

  it('sends English reopen request notification from staff to Admin/Managers', async () => {
    const roleAlerts: Array<Record<string, unknown>> = [];
    const prismaMock = {
      staffAttendance: {
        findUnique: async () => ({
          id: 'att-2',
          memberId: 'mem-staff',
          checkInAt: new Date('2026-12-24T03:35:00.000Z'),
          checkOutAt: new Date('2026-12-24T06:00:00.000Z'),
        }),
      },
    };

    const service = new AttendanceService(
      prismaMock as never,
      {} as never,
      {} as never,
      { record: async () => undefined } as never,
      {
        notifyRoles: async (payload: Record<string, unknown>) => {
          roleAlerts.push(payload);
        },
      } as never,
    );

    const res = await service.requestCheckOutReopen(staffUser, 'Tapped check-out by mistake');
    assert.equal(res.requested, true);
    assert.equal(roleAlerts.length, 1);
    assert.equal(roleAlerts[0]?.['eventType'], 'ATTENDANCE_REOPEN_REQUEST');
    assert.match(String(roleAlerts[0]?.['body']), /Tapped check-out by mistake/);
  });
});
