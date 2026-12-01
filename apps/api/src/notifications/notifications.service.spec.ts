import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { AttendanceService } from '../attendance/attendance.service';
import { NotificationsService } from './notifications.service';

describe('NotificationsService & Attendance checkout alerts', () => {
  it('deactivates old member ownership when registering a shared device token', async () => {
    const updateManyCalls: unknown[] = [];
    const upsertCalls: unknown[] = [];

    const prismaStub = {
      devicePushToken: {
        updateMany: async (args: unknown) => {
          updateManyCalls.push(args);
          return { count: 1 };
        },
        upsert: async (args: unknown) => {
          upsertCalls.push(args);
          return { id: 'tok-1' };
        },
      },
    } as never;

    const svc = new NotificationsService(prismaStub);
    await svc.registerPushToken({
      businessId: 'biz-1',
      memberId: 'mem-2',
      token: 'fcm_token_abc',
      platform: 'android-fcm',
      deviceName: 'Pixel',
    });

    assert.equal(updateManyCalls.length, 1);
    assert.deepEqual(updateManyCalls[0], {
      where: {
        token: 'fcm_token_abc',
        memberId: { not: 'mem-2' },
        isActive: true,
      },
      data: { isActive: false },
    });
    assert.equal(upsertCalls.length, 1);
  });

  it('dispatches both Expo Push tokens and direct Android FCM v1 tokens', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const prevEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      project_id: 'cosmotrack-test',
      client_email: 'fcm@cosmotrack-test.iam.gserviceaccount.com',
      private_key: privatePem,
    });

    const fetchCalls: Array<{ url: string; body?: string }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      fetchCalls.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'mock-oauth-token', expires_in: 3600 }), {
          status: 200,
        });
      }
      if (url.includes('fcm.googleapis.com')) {
        return new Response(JSON.stringify({ name: 'projects/cosmotrack-test/messages/1' }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ data: [{ status: 'ok' }] }), { status: 200 });
    }) as typeof fetch;

    try {
      const prismaStub = {
        businessMember: {
          findMany: async () => [{ id: 'owner-1' }],
        },
        notification: {
          createMany: async () => ({ count: 1 }),
        },
        devicePushToken: {
          findMany: async () => [
            { token: 'ExponentPushToken[expo-abc]', memberId: 'owner-1' },
            { token: 'raw-fcm-device-token-xyz', memberId: 'owner-1' },
          ],
          updateMany: async () => ({ count: 0 }),
        },
      } as never;

      const svc = new NotificationsService(prismaStub);
      await svc.notifyRoles({
        businessId: 'biz-1',
        roleCodes: ['OWNER'],
        eventType: 'STAFF_CHECK_OUT',
        title: 'Staff Check-Out • Ravi',
        body: 'Ravi checked out',
        targetScreen: 'staff',
      });

      await new Promise((r) => setTimeout(r, 25));

      assert.ok(fetchCalls.some((c) => c.url.includes('exp.host/--/api/v2/push/send')));
      assert.ok(fetchCalls.some((c) => c.url.includes('oauth2.googleapis.com/token')));
      const fcmCall = fetchCalls.find((c) =>
        c.url.includes('fcm.googleapis.com/v1/projects/cosmotrack-test/messages:send'),
      );
      assert.ok(fcmCall);
      assert.ok(fcmCall.body?.includes('raw-fcm-device-token-xyz'));
      assert.ok(fcmCall.body?.includes('dgyard_alerts'));
      assert.ok(fcmCall.body?.includes('notification_icon'));
      assert.ok(fcmCall.body?.includes('#4F46E5'));
      const fcmParsed = JSON.parse(fcmCall.body || '{}') as {
        message?: { data?: { notificationId?: string }; android?: { notification?: { tag?: string } } };
      };
      assert.ok(fcmParsed.message?.data?.notificationId);
      assert.equal(fcmParsed.message?.data?.notificationId, fcmParsed.message?.android?.notification?.tag);
    } finally {
      globalThis.fetch = origFetch;
      if (prevEnv === undefined) {
        delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      } else {
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevEnv;
      }
    }
  });

  it('notifies both staff and Admin/Managers on check-out', async () => {
    const roleNotifications: unknown[] = [];
    const safeNotifications: unknown[] = [];

    const prismaStub = {
      business: { findUnique: async () => ({ workingHoursEnd: '20:00', photoRetentionDays: 45 }) },
      businessMember: { findUnique: async () => ({ shiftStart: '09:00', shiftEnd: '20:00' }) },
      staffAttendance: {
        findUnique: async () => ({
          id: 'att-1',
          checkInAt: new Date(Date.now() - 8 * 60 * 60 * 1000),
          checkOutAt: null,
          status: 'PRESENT',
        }),
        update: async (args: { data: Record<string, unknown> }) => ({ id: 'att-1', ...args.data }),
      },
    } as never;

    const r2Stub = { isConfigured: () => false } as never;
    const retentionStub = {} as never;
    const auditStub = {} as never;
    const notifStub = {
      notifyRoles: async (payload: unknown) => {
        roleNotifications.push(payload);
        return { count: 1 };
      },
      notifySafe: async (payload: unknown) => {
        safeNotifications.push(payload);
        return null;
      },
    } as never;

    const svc = new AttendanceService(prismaStub, r2Stub, retentionStub, auditStub, notifStub);
    await svc.checkOut(
      {
        profileId: 'p-1',
        memberId: 'staff-1',
        businessId: 'biz-1',
        fullName: 'Ravi Kumar',
        mobile: '9999999999',
        roleCode: 'SALES_REP',
        branchId: null,
        godownId: null,
        permissions: [],
      },
      { latitude: 28.6, longitude: 77.2 },
    );

    assert.equal(roleNotifications.length, 1);
    assert.equal((roleNotifications[0] as { eventType: string }).eventType, 'STAFF_CHECK_OUT');
    assert.equal(safeNotifications.length, 1);
    assert.equal((safeNotifications[0] as { memberId: string }).memberId, 'staff-1');
    assert.equal(
      (safeNotifications[0] as { eventType: string }).eventType,
      'SELF_CHECK_OUT_CONFIRMED',
    );
  });
});
