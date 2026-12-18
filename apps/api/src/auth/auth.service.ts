import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import {
  PERMISSIONS,
  computeSubscriptionHealth,
  type LicenseBillingCycle,
  type LicensePlanTier,
  type PermissionCode,
  type SubscriptionStatus,
  type UserRoleCode,
} from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { provisionWorkspaceInTransaction } from '../licensing/workspace-provisioner';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  assertLoginAllowed,
  clearFailedLogins,
  recordFailedLogin,
} from './login-rate-limiter';

export interface LoginInput {
  identifier: string; // mobile or email
  password: string;
  deviceName?: string;
  platform?: string;
  ipAddress?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  async login(input: LoginInput) {
    const trimmed = input.identifier.trim();
    const rateKey = `${input.ipAddress ?? 'local'}:${trimmed.toLowerCase()}`;
    assertLoginAllowed(rateKey);

    const profile = await this.prisma.profile.findFirst({
      where: {
        OR: [{ mobile: trimmed }, { email: trimmed.toLowerCase() }],
      },
      include: {
        memberships: {
          where: { isActive: true },
          include: {
            business: true,
            branch: true,
            godown: true,
            role: {
              include: {
                rolePermissions: { include: { permission: true } },
              },
            },
          },
        },
      },
    });

    if (!profile || !profile.isActive) {
      recordFailedLogin(rateKey);
      throw new UnauthorizedException('Invalid credentials or inactive account');
    }

    const validPassword = await bcrypt.compare(input.password, profile.passwordHash);
    if (!validPassword) {
      recordFailedLogin(rateKey);
      throw new UnauthorizedException('Invalid credentials or inactive account');
    }

    clearFailedLogins(rateKey);

    const membership = profile.memberships.find((m) => m.business.isActive);
    if (!membership) {
      throw new UnauthorizedException('No active business membership found');
    }

    const sessionResponse = await this.buildSessionResponse(profile, membership, {
      deviceName: input.deviceName,
      platform: input.platform,
      ipAddress: input.ipAddress,
    });

    await this.prisma.profile.update({
      where: { id: profile.id },
      data: { lastLoginAt: new Date() },
    });

    await this.auditService.record({
      businessId: membership.businessId,
      memberId: membership.id,
      action: 'AUTH_LOGIN',
      entityType: 'Profile',
      entityId: profile.id,
      ipAddress: input.ipAddress,
    });

    if (membership.role.code !== 'OWNER') {
      const platformLabel = input.platform?.trim() || input.deviceName?.trim() || 'App';
      void this.notificationsService?.notifyRoles({
        businessId: membership.businessId,
        roleCodes: ['OWNER'],
        excludeMemberId: membership.id,
        eventType: 'STAFF_LOGIN',
        title: `Staff Login • ${profile.fullName}`,
        body: `${profile.fullName} (${membership.role.name}) logged in via ${platformLabel}.`,
        targetScreen: 'staff',
      });
    }

    return sessionResponse;
  }

  async listCompanies(profileId: string) {
    const memberships = await this.prisma.businessMember.findMany({
      where: {
        profileId,
        isActive: true,
        business: { isActive: true },
      },
      include: {
        business: true,
        branch: true,
        role: true,
      },
      orderBy: { joinedAt: 'asc' },
    });

    return memberships.map((m) => ({
      memberId: m.id,
      businessId: m.business.id,
      name: m.business.name,
      legalName: m.business.legalName,
      city: m.business.city,
      state: m.business.state,
      gstin: m.business.gstin,
      industryType: m.business.industryType,
      roleCode: m.role.code,
      roleName: m.role.name,
      branchName: m.branch?.name ?? null,
      subscriptionStatus: m.business.subscriptionStatus,
    }));
  }

  async switchCompany(
    profileId: string,
    input: {
      businessId: string;
      refreshToken?: string;
      deviceName?: string;
      platform?: string;
      ipAddress?: string;
    },
  ) {
    const membership = await this.prisma.businessMember.findFirst({
      where: {
        profileId,
        businessId: input.businessId,
        isActive: true,
        business: { isActive: true },
      },
      include: {
        profile: true,
        business: true,
        branch: true,
        godown: true,
        role: {
          include: {
            rolePermissions: { include: { permission: true } },
          },
        },
      },
    });

    if (!membership || !membership.profile.isActive) {
      throw new ForbiddenException('You do not have active access to this company');
    }

    if (input.refreshToken) {
      await this.logout(profileId, input.refreshToken);
    }

    const sessionResponse = await this.buildSessionResponse(membership.profile, membership, {
      deviceName: input.deviceName,
      platform: input.platform,
      ipAddress: input.ipAddress,
    });

    await this.auditService.record({
      businessId: membership.businessId,
      memberId: membership.id,
      action: 'AUTH_SWITCH_COMPANY',
      entityType: 'Business',
      entityId: membership.businessId,
      ipAddress: input.ipAddress,
    });

    return sessionResponse;
  }

  async createCompany(
    user: AuthenticatedUser,
    input: {
      businessName: string;
      legalName?: string;
      gstin?: string;
      city?: string;
      state?: string;
      industryType?: string;
      phone?: string;
      email?: string;
      refreshToken?: string;
      deviceName?: string;
      platform?: string;
      ipAddress?: string;
    },
  ) {
    const canCreateCompany =
      user.roleCode === 'OWNER' ||
      Boolean(user.isPlatformAdmin) ||
      user.permissions.includes(PERMISSIONS.SETTINGS_MANAGE);
    if (!canCreateCompany) {
      throw new ForbiddenException('Only business owners or admins can create a new company');
    }

    const cleanName = input.businessName.trim();
    if (cleanName.length < 2) {
      throw new BadRequestException('Company name must be at least 2 characters');
    }

    const [profile, sourceBusiness] = await Promise.all([
      this.prisma.profile.findUnique({ where: { id: user.profileId } }),
      this.prisma.business.findUnique({ where: { id: user.businessId } }),
    ]);

    if (!profile || !profile.isActive) {
      throw new UnauthorizedException('User account is inactive');
    }

    const created = await this.prisma.$transaction((tx) =>
      provisionWorkspaceInTransaction(tx, {
        businessName: cleanName,
        legalName: input.legalName,
        gstin: input.gstin,
        city: input.city,
        state: input.state,
        phone: input.phone || profile.mobile,
        industryType: input.industryType || sourceBusiness?.industryType || 'GENERAL_TRADING',
        ownerName: profile.fullName,
        ownerMobile: profile.mobile,
        ownerEmail: input.email?.trim().toLowerCase() || profile.email,
        existingProfileId: profile.id,
        planTier: (sourceBusiness?.planTier as LicensePlanTier) ?? 'CLOUD',
        billingCycle: (sourceBusiness?.billingCycle as LicenseBillingCycle) ?? 'MONTHLY',
        subscriptionStatus:
          (sourceBusiness?.subscriptionStatus as SubscriptionStatus) ?? 'ACTIVE',
        subscriptionStartsAt: sourceBusiness?.subscriptionStartsAt ?? new Date(),
        subscriptionExpiresAt: sourceBusiness?.subscriptionExpiresAt ?? null,
        maxUsers: sourceBusiness?.maxUsers ?? 15,
        maxDevices: sourceBusiness?.maxDevices ?? 5,
        enabledModules: sourceBusiness?.enabledModules ?? [],
      }),
    );

    const membership = await this.prisma.businessMember.findFirst({
      where: {
        profileId: profile.id,
        businessId: created.business.id,
        isActive: true,
      },
      include: {
        business: true,
        branch: true,
        godown: true,
        role: {
          include: {
            rolePermissions: { include: { permission: true } },
          },
        },
      },
    });
    if (!membership) {
      throw new NotFoundException('New company workspace could not be opened');
    }

    if (input.refreshToken) {
      await this.logout(profile.id, input.refreshToken);
    }

    const sessionResponse = await this.buildSessionResponse(profile, membership, {
      deviceName: input.deviceName,
      platform: input.platform,
      ipAddress: input.ipAddress,
    });

    await this.auditService.record({
      businessId: membership.businessId,
      memberId: membership.id,
      action: 'AUTH_CREATE_COMPANY',
      entityType: 'Business',
      entityId: membership.businessId,
      newValues: { businessName: created.business.name },
      ipAddress: input.ipAddress,
    });

    return sessionResponse;
  }

  private async buildSessionResponse(
    profile: {
      id: string;
      fullName: string;
      mobile: string;
      email: string | null;
      isPlatformAdmin: boolean;
    },
    membership: {
      id: string;
      businessId: string;
      business: {
        id: string;
        name: string;
        tagline: string | null;
        planTier: LicensePlanTier;
        billingCycle: LicenseBillingCycle;
        subscriptionStatus: SubscriptionStatus;
        subscriptionExpiresAt: Date | null;
        enabledModules: string[];
      };
      branch: { id: string; name: string; code: string } | null;
      godown: { id: string; name: string; code: string } | null;
      role: {
        code: string;
        name: string;
        rolePermissions: Array<{ permission: { code: string } }>;
      };
    },
    context: { deviceName?: string; platform?: string; ipAddress?: string },
  ) {
    const tokens = await this.issueTokensAndSession({
      profileId: profile.id,
      memberId: membership.id,
      businessId: membership.businessId,
      deviceName: context.deviceName,
      platform: context.platform,
      ipAddress: context.ipAddress,
    });

    const rawPermissions = membership.role.rolePermissions.map(
      (rp) => rp.permission.code as PermissionCode,
    );
    const permissions =
      membership.role.code !== 'OWNER' && !rawPermissions.includes(PERMISSIONS.ATTENDANCE_SELF)
        ? [...rawPermissions, PERMISSIONS.ATTENDANCE_SELF]
        : rawPermissions;

    const envPlatformAdmins = (process.env.PLATFORM_ADMIN_MOBILES || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const isPlatformAdmin =
      Boolean(profile.isPlatformAdmin) || envPlatformAdmins.includes(profile.mobile);

    const subscription = computeSubscriptionHealth({
      planTier: membership.business.planTier,
      billingCycle: membership.business.billingCycle,
      status: membership.business.subscriptionStatus,
      expiresAt: membership.business.subscriptionExpiresAt,
      enabledModules: membership.business.enabledModules,
    });

    return {
      ...tokens,
      user: {
        profileId: profile.id,
        memberId: membership.id,
        fullName: profile.fullName,
        mobile: profile.mobile,
        email: profile.email,
        isPlatformAdmin,
        roleCode: membership.role.code as UserRoleCode,
        roleName: membership.role.name,
        business: {
          id: membership.business.id,
          name: membership.business.name,
          tagline: membership.business.tagline,
        },
        subscription,
        branch: membership.branch
          ? { id: membership.branch.id, name: membership.branch.name, code: membership.branch.code }
          : null,
        godown: membership.godown
          ? { id: membership.godown.id, name: membership.godown.name, code: membership.godown.code }
          : null,
        permissions,
      },
    };
  }

  async refresh(refreshToken: string, ipAddress?: string) {
    let payload: { sub: string; memberId: string; businessId: string; sid: string };
    try {
      payload = await this.jwtService.verifyAsync(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const tokenHash = this.hashToken(refreshToken);
    const session = await this.prisma.userSession.findUnique({
      where: { id: payload.sid },
      include: { profile: true },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt < new Date() ||
      session.refreshTokenHash !== tokenHash ||
      !session.profile.isActive
    ) {
      throw new UnauthorizedException('Session revoked or expired');
    }

    const membership = await this.prisma.businessMember.findFirst({
      where: {
        id: payload.memberId,
        profileId: payload.sub,
        businessId: payload.businessId,
        isActive: true,
        business: { isActive: true },
      },
      include: {
        business: true,
        branch: true,
        godown: true,
        role: {
          include: {
            rolePermissions: { include: { permission: true } },
          },
        },
      },
    });

    if (!membership) {
      throw new UnauthorizedException('Business membership inactive or revoked');
    }

    // Rotate session token cleanly
    await this.prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    return this.buildSessionResponse(session.profile, membership, {
      deviceName: session.deviceName ?? undefined,
      platform: session.platform ?? undefined,
      ipAddress,
    });
  }

  async logout(profileId: string, refreshToken?: string): Promise<void> {
    if (refreshToken) {
      const tokenHash = this.hashToken(refreshToken);
      await this.prisma.userSession.updateMany({
        where: { profileId, refreshTokenHash: tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return;
    }

    await this.prisma.userSession.updateMany({
      where: { profileId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueTokensAndSession(params: {
    profileId: string;
    memberId: string;
    businessId: string;
    deviceName?: string;
    platform?: string;
    ipAddress?: string;
  }) {
    const accessSecret = this.configService.get<string>('JWT_ACCESS_SECRET');
    const refreshSecret = this.configService.get<string>('JWT_REFRESH_SECRET');
    const accessTtl = this.configService.get<string>('JWT_ACCESS_TTL') || '30m';
    const isPersistentDevice = params.platform === 'ANDROID' || params.platform === 'DESKTOP';
    const refreshTtl = isPersistentDevice
      ? '180d'
      : this.configService.get<string>('JWT_REFRESH_TTL') || '30d';

    const sessionId = crypto.randomUUID();
    const ttlDays = isPersistentDevice ? 180 : 30;
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        {
          sub: params.profileId,
          memberId: params.memberId,
          businessId: params.businessId,
        },
        { secret: accessSecret, expiresIn: accessTtl },
      ),
      this.jwtService.signAsync(
        {
          sub: params.profileId,
          memberId: params.memberId,
          businessId: params.businessId,
          sid: sessionId,
        },
        { secret: refreshSecret, expiresIn: refreshTtl },
      ),
    ]);

    await this.prisma.userSession.create({
      data: {
        id: sessionId,
        profileId: params.profileId,
        refreshTokenHash: this.hashToken(refreshToken),
        deviceName: params.deviceName ?? null,
        platform: params.platform ?? null,
        ipAddress: params.ipAddress ?? null,
        expiresAt,
      },
    });

    return { accessToken, refreshToken };
  }

  async issueImpersonatedSession(params: {
    businessId: string;
    memberId?: string;
    adminProfileId: string;
    adminMobile: string;
    deviceName?: string;
    platform?: string;
    ipAddress?: string;
  }) {
    const business = await this.prisma.business.findUnique({
      where: { id: params.businessId },
      select: { id: true, name: true, isActive: true },
    });
    if (!business) {
      throw new NotFoundException('Company not found');
    }
    if (!business.isActive) {
      throw new BadRequestException('Company workspace is inactive');
    }

    const membershipInclude = {
      profile: true,
      business: true,
      branch: true,
      godown: true,
      role: {
        include: {
          rolePermissions: { include: { permission: true } },
        },
      },
    } as const;

    const membership = params.memberId
      ? await this.prisma.businessMember.findFirst({
          where: {
            id: params.memberId,
            businessId: params.businessId,
            isActive: true,
            profile: { isActive: true },
          },
          include: membershipInclude,
        })
      : await this.prisma.businessMember.findFirst({
          where: {
            businessId: params.businessId,
            isActive: true,
            profile: { isActive: true },
            role: { code: 'OWNER' },
          },
          include: membershipInclude,
          orderBy: { joinedAt: 'asc' },
        });

    if (!membership || !membership.profile.isActive) {
      throw new NotFoundException(
        params.memberId
          ? 'Active staff member not found in this company'
          : 'No active Owner / Super Admin found for this company',
      );
    }

    const sessionResponse = await this.buildSessionResponse(membership.profile, membership, {
      deviceName: params.deviceName,
      platform: params.platform,
      ipAddress: params.ipAddress,
    });

    await this.auditService.record({
      businessId: membership.businessId,
      memberId: membership.id,
      action: 'PLATFORM_ADMIN_IMPERSONATE',
      entityType: 'BusinessMember',
      entityId: membership.id,
      newValues: {
        impersonatedByProfileId: params.adminProfileId,
        impersonatedByMobile: params.adminMobile,
        targetMemberId: membership.id,
        targetRoleCode: membership.role.code,
        targetName: membership.profile.fullName,
      },
      ipAddress: params.ipAddress,
    });

    return sessionResponse;
  }
}
