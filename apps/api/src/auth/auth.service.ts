import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import {
  computeSubscriptionHealth,
  type PermissionCode,
  type UserRoleCode,
} from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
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

    const tokens = await this.issueTokensAndSession({
      profileId: profile.id,
      memberId: membership.id,
      businessId: membership.businessId,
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
        roleCodes: ['OWNER', 'SALES_MANAGER'],
        eventType: 'STAFF_LOGIN',
        title: `Staff Login • ${profile.fullName}`,
        body: `${profile.fullName} (${membership.role.name}) logged in via ${platformLabel}.`,
        targetScreen: 'staff',
      });
    }

    const permissions = membership.role.rolePermissions.map(
      (rp) => rp.permission.code as PermissionCode,
    );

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

    // Rotate session token
    await this.prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    return this.issueTokensAndSession({
      profileId: payload.sub,
      memberId: payload.memberId,
      businessId: payload.businessId,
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
    const accessTtl = this.configService.get<string>('JWT_ACCESS_TTL') || '15m';
    const refreshTtl = this.configService.get<string>('JWT_REFRESH_TTL') || '7d';

    const sessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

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
}
