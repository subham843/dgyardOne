import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { AttendanceService } from '../attendance/attendance.service';
import {
  evaluateCheckInReminderWindow,
  formatShiftTime12h,
} from './notifications.scheduler';
import { NotificationsService, OWNER_ONLY_NOTIFICATION_EVENTS } from './notifications.service';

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

  it('includes rich imageUrl in FCM v1 notification payloads and saves media bytes', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const prevEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      project_id: 'cosmotrack-test',
      client_email: 'fcm@cosmotrack-test.iam.gserviceaccount.com',
      private_key: privatePem,
    });

    const fcmPayloads: string[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'mock-oauth-token', expires_in: 3600 }), {
          status: 200,
        });
      }
      if (url.includes('fcm.googleapis.com') && typeof init?.body === 'string') {
        fcmPayloads.push(init.body);
        return new Response(JSON.stringify({ name: 'projects/cosmotrack-test/messages/2' }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as typeof fetch;

    try {
      const createdMedia: Array<{ mimeType: string; sizeBytes: number }> = [];
      const createdRows: Array<Record<string, unknown>> = [];
      const prismaStub = {
        notificationMedia: {
          create: async (args: { data: { mimeType: string; sizeBytes: number } }) => {
            createdMedia.push({ mimeType: args.data.mimeType, sizeBytes: args.data.sizeBytes });
            return { id: '11111111-1111-1111-1111-111111111111', ...args.data };
          },
        },
        businessMember: {
          findMany: async () => [{ id: 'staff-9' }],
        },
        notification: {
          createMany: async (args: { data: Array<Record<string, unknown>> }) => {
            createdRows.push(...args.data);
            return { count: args.data.length };
          },
        },
        devicePushToken: {
          findMany: async () => [{ token: 'fcm-rich-img-token', memberId: 'staff-9' }],
          updateMany: async () => ({ count: 0 }),
        },
      } as never;

      const svc = new NotificationsService(prismaStub);
      const savedMedia = await svc.saveNotificationMedia(
        'biz-1',
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      );
      assert.equal(savedMedia.mimeType, 'image/png');
      assert.ok(savedMedia.sizeBytes > 0);
      assert.equal(createdMedia.length, 1);

      const bannerUrl = `https://dgyard-one-api.onrender.com/api/v1/notifications/media/${savedMedia.id}`;
      await svc.sendCustomNotification({
        businessId: 'biz-1',
        audience: 'ALL',
        title: 'New Festive Scheme',
        body: 'Flat 10% extra margin on serum orders today!',
        imageUrl: bannerUrl,
        targetScreen: 'orders',
      });

      await new Promise((r) => setTimeout(r, 25));

      assert.equal(createdRows.length, 1);
      assert.equal(createdRows[0].imageUrl, bannerUrl);
      assert.equal(fcmPayloads.length, 1);
      const parsed = JSON.parse(fcmPayloads[0]) as {
        message?: {
          notification?: { image?: string };
          android?: { notification?: { image?: string } };
          data?: { imageUrl?: string };
        };
      };
      assert.equal(parsed.message?.notification?.image, bannerUrl);
      assert.equal(parsed.message?.android?.notification?.image, bannerUrl);
      assert.equal(parsed.message?.data?.imageUrl, bannerUrl);
    } finally {
      globalThis.fetch = origFetch;
      if (prevEnv === undefined) {
        delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      } else {
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevEnv;
      }
    }
  });

  it('blocks stale cross-company push tokens when another company registered the device more recently', async () => {
    const prevEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';

    const deactivatedQueries: unknown[] = [];
    const fetchCalls: string[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL) => {
      fetchCalls.push(String(input));
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as typeof fetch;

    try {
      const prismaStub = {
        businessMember: {
          findMany: async () => [{ id: 'biz1-acc' }],
        },
        notification: {
          createMany: async () => ({ count: 1 }),
        },
        devicePushToken: {
          findMany: async (args: { where?: { businessId?: string } }) => {
            if (args.where?.businessId === 'biz-1') {
              return [
                { token: 'ExponentPushToken[shared-phone]', memberId: 'biz1-acc' },
                { token: 'ExponentPushToken[biz1-only]', memberId: 'biz1-acc' },
              ];
            }
            return [
              { token: 'ExponentPushToken[shared-phone]', businessId: 'biz-2', memberId: 'biz2-owner' },
              { token: 'ExponentPushToken[shared-phone]', businessId: 'biz-1', memberId: 'biz1-acc' },
              { token: 'ExponentPushToken[biz1-only]', businessId: 'biz-1', memberId: 'biz1-acc' },
            ];
          },
          updateMany: async (args: unknown) => {
            deactivatedQueries.push(args);
            return { count: 1 };
          },
        },
      } as never;

      const svc = new NotificationsService(prismaStub);
      await svc.notifyRoles({
        businessId: 'biz-1',
        roleCodes: ['ACCOUNTANT'],
        eventType: 'SALES_INVOICE_CREATED',
        title: 'New Sales Bill',
        body: 'Invoice generated',
      });

      await new Promise((r) => setTimeout(r, 25));

      assert.equal(deactivatedQueries.length, 1);
      assert.deepEqual(deactivatedQueries[0], {
        where: {
          businessId: 'biz-1',
          token: { in: ['ExponentPushToken[shared-phone]'] },
          isActive: true,
        },
        data: { isActive: false },
      });
      assert.equal(fetchCalls.length, 1);
    } finally {
      globalThis.fetch = origFetch;
      if (prevEnv === undefined) {
        delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      } else {
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevEnv;
      }
    }
  });

  it('filters notifyRoles recipients by permissions and multi-member exclusions', async () => {
    const createdRows: Array<Record<string, unknown>> = [];
    const prismaStub = {
      businessMember: {
        findMany: async () => [
          {
            id: 'owner-1',
            role: { code: 'OWNER', rolePermissions: [] },
          },
          {
            id: 'acc-with-perm',
            role: {
              code: 'ACCOUNTANT',
              rolePermissions: [{ permission: { code: 'sales:view' } }],
            },
          },
          {
            id: 'acc-without-perm',
            role: {
              code: 'ACCOUNTANT',
              rolePermissions: [{ permission: { code: 'expenses:view' } }],
            },
          },
        ],
      },
      notification: {
        createMany: async (args: { data: Array<Record<string, unknown>> }) => {
          createdRows.push(...args.data);
          return { count: args.data.length };
        },
      },
      devicePushToken: {
        findMany: async () => [],
      },
    } as never;

    const svc = new NotificationsService(prismaStub);
    const res = await svc.notifyRoles({
      businessId: 'biz-1',
      roleCodes: ['OWNER', 'ACCOUNTANT'],
      excludeMemberIds: ['actor-1', 'booked-by-1'],
      requiredAnyPermissions: ['sales:view'],
      eventType: 'SALES_INVOICE_CREATED',
      title: 'New Sales Bill',
      body: 'Bill posted',
    });

    assert.equal(res.count, 2);
    assert.deepEqual(
      createdRows.map((r) => r.memberId),
      ['owner-1', 'acc-with-perm'],
    );
  });

  it('supports unregistering all active tokens for a member when device token is unavailable', async () => {
    const updateCalls: unknown[] = [];
    const prismaStub = {
      devicePushToken: {
        updateMany: async (args: unknown) => {
          updateCalls.push(args);
          return { count: 2 };
        },
      },
    } as never;

    const svc = new NotificationsService(prismaStub);
    await svc.unregisterPushToken('mem-9', undefined, true);
    assert.deepEqual(updateCalls[0], {
      where: { memberId: 'mem-9', isActive: true },
      data: { isActive: false },
    });
  });

  it('excludes staff-monitoring events for non-OWNER roles in listForUser', async () => {
    const queries: unknown[] = [];
    const prismaStub = {
      notification: {
        findMany: async (args: unknown) => {
          queries.push(args);
          return [];
        },
      },
    } as never;

    const svc = new NotificationsService(prismaStub);
    await svc.listForUser('biz-1', 'mem-staff', 'SALES_MANAGER');
    await svc.listForUser('biz-1', 'mem-owner', 'OWNER');

    assert.equal(queries.length, 2);
    assert.deepEqual(
      (queries[0] as { where: { eventType?: unknown } }).where.eventType,
      { notIn: OWNER_ONLY_NOTIFICATION_EVENTS },
    );
    assert.equal((queries[1] as { where: { eventType?: unknown } }).where.eventType, undefined);
  });

  it('evaluates personalized upcoming check-in and single late check-in windows accurately', () => {
    assert.equal(formatShiftTime12h('09:30'), '9:30 AM');
    assert.equal(formatShiftTime12h('14:05'), '2:05 PM');

    // Shift starts at 09:30 (570 mins): 09:15 (555 mins) triggers UPCOMING
    assert.deepEqual(
      evaluateCheckInReminderWindow({ nowMinutes: 555, shiftStartHHMM: '09:30' }),
      { kind: 'UPCOMING', minutesUntilStart: 15 },
    );

    // 09:35 (5 mins past shiftStart, inside 15-min grace) -> NONE
    assert.deepEqual(
      evaluateCheckInReminderWindow({ nowMinutes: 575, shiftStartHHMM: '09:30' }),
      { kind: 'NONE' },
    );

    // 09:46 (16 mins past shiftStart, past grace) -> LATE
    assert.deepEqual(
      evaluateCheckInReminderWindow({ nowMinutes: 586, shiftStartHHMM: '09:30' }),
      { kind: 'LATE', minutesLate: 16 },
    );
  });
});
