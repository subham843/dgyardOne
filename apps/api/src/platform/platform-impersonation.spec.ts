import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../auth/auth.service';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard';
import { PlatformService } from './platform.service';

describe('Platform Super-Admin passwordless company/staff login', () => {
  it('blocks non-platform admins via PlatformAdminGuard', () => {
    const guard = new PlatformAdminGuard();
    assert.throws(
      () =>
        guard.canActivate({
          switchToHttp: () => ({
            getRequest: () => ({ user: { isPlatformAdmin: false } }),
          }),
        } as never),
      ForbiddenException,
    );
    assert.equal(
      guard.canActivate({
        switchToHttp: () => ({
          getRequest: () => ({ user: { isPlatformAdmin: true } }),
        }),
      } as never),
      true,
    );
  });

  it('lists Owner first followed by sorted company staff in listBusinessMembers', async () => {
    const prismaStub = {
      business: {
        findUnique: async () => ({
          id: 'biz-1',
          name: 'Glow Co',
          city: 'Ranchi',
          state: 'JH',
          gstin: null,
        }),
      },
      businessMember: {
        findMany: async () => [
          {
            id: 'mem-rep',
            isActive: true,
            profile: {
              id: 'p-rep',
              fullName: 'Amit Sales',
              mobile: '9000000002',
              email: null,
              isActive: true,
              lastLoginAt: null,
            },
            role: { code: 'SALES_REP', name: 'Sales Representative' },
            branch: null,
            godown: null,
          },
          {
            id: 'mem-owner',
            isActive: true,
            profile: {
              id: 'p-owner',
              fullName: 'Zara Owner',
              mobile: '9000000001',
              email: 'owner@glow.in',
              isActive: true,
              lastLoginAt: null,
            },
            role: { code: 'OWNER', name: 'Owner / Super Admin' },
            branch: { id: 'br-1', name: 'Main Branch', code: 'MAIN' },
            godown: null,
          },
        ],
      },
    } as never;

    const svc = new PlatformService(prismaStub, {} as never, {} as never);
    const result = await svc.listBusinessMembers('biz-1');
    assert.equal(result.business.name, 'Glow Co');
    assert.deepEqual(
      result.members.map((m) => m.memberId),
      ['mem-owner', 'mem-rep'],
    );
  });

  it('issues tenant session without credentials and records PLATFORM_ADMIN_IMPERSONATE audit without push spam', async () => {
    const auditRecords: Array<Record<string, unknown>> = [];
    const roleNotifications: unknown[] = [];

    const prismaStub = {
      business: {
        findUnique: async () => ({ id: 'biz-1', name: 'Glow Co', isActive: true }),
      },
      businessMember: {
        findFirst: async () => ({
          id: 'mem-acc',
          businessId: 'biz-1',
          profile: {
            id: 'p-acc',
            fullName: 'Priya Accounts',
            mobile: '9111111111',
            email: 'priya@glow.in',
            isPlatformAdmin: false,
            isActive: true,
          },
          business: {
            id: 'biz-1',
            name: 'Glow Co',
            tagline: null,
            planTier: 'CLOUD',
            billingCycle: 'YEARLY',
            subscriptionStatus: 'ACTIVE',
            subscriptionExpiresAt: null,
            enabledModules: [],
          },
          branch: { id: 'br-1', name: 'Main Branch', code: 'MAIN' },
          godown: null,
          role: {
            code: 'ACCOUNTANT',
            name: 'Accountant',
            rolePermissions: [{ permission: { code: 'sales:view' } }],
          },
        }),
      },
      userSession: {
        create: async () => ({ id: 'sess-1' }),
      },
    } as never;

    const configStub = {
      get: (key: string) =>
        key === 'JWT_ACCESS_SECRET'
          ? 'test-access-secret'
          : key === 'JWT_REFRESH_SECRET'
            ? 'test-refresh-secret'
            : undefined,
    } as never;

    const auditStub = {
      record: async (entry: Record<string, unknown>) => {
        auditRecords.push(entry);
      },
    } as never;

    const notifStub = {
      notifyRoles: async (payload: unknown) => {
        roleNotifications.push(payload);
      },
    } as never;

    const authSvc = new AuthService(
      prismaStub,
      new JwtService({}),
      configStub,
      auditStub,
      notifStub,
    );
    const platformSvc = new PlatformService(prismaStub, {} as never, {} as never, authSvc);

    const session = await platformSvc.impersonateMember({
      businessId: 'biz-1',
      memberId: 'mem-acc',
      adminProfileId: 'admin-p1',
      adminMobile: '8298955009',
      platform: 'WEB',
    });

    assert.ok(session.accessToken);
    assert.ok(session.refreshToken);
    assert.equal(session.user.memberId, 'mem-acc');
    assert.equal(session.user.roleCode, 'ACCOUNTANT');
    assert.equal(session.user.business.name, 'Glow Co');
    assert.equal(roleNotifications.length, 0);
    assert.equal(auditRecords.length, 1);
    assert.equal(auditRecords[0].action, 'PLATFORM_ADMIN_IMPERSONATE');
  });
});
