import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import {
  PERMISSIONS,
  computeSubscriptionHealth,
  type PermissionCode,
  type UserRoleCode,
} from '@dgyard/shared';
import { isDbConnectivityError, PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';

export interface JwtPayload {
  sub: string; // profileId
  memberId: string;
  businessId: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly inFlight = new Map<string, Promise<AuthenticatedUser>>();

  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const secret = configService.get<string>('JWT_ACCESS_SECRET');
    if (!secret) {
      throw new Error('JWT_ACCESS_SECRET must be configured');
    }
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const inflightKey = `${payload.memberId}:${payload.businessId}`;
    const existing = this.inFlight.get(inflightKey);
    if (existing) return existing;

    const promise = this.loadAuthenticatedUser(payload).finally(() => {
      this.inFlight.delete(inflightKey);
    });
    this.inFlight.set(inflightKey, promise);
    return promise;
  }

  private async loadAuthenticatedUser(payload: JwtPayload): Promise<AuthenticatedUser> {
    let member;
    try {
      member = await this.prisma.businessMember.findUnique({
        where: { id: payload.memberId },
        include: {
          profile: true,
          business: true,
          role: {
            include: {
              rolePermissions: {
                include: { permission: true },
              },
            },
          },
        },
      });
    } catch (err) {
      if (isDbConnectivityError(err)) {
        throw new ServiceUnavailableException(
          'Database temporarily unreachable. Check internet connection and retry.',
        );
      }
      throw err;
    }

    if (
      !member ||
      !member.isActive ||
      !member.profile.isActive ||
      !member.business.isActive ||
      member.businessId !== payload.businessId
    ) {
      throw new UnauthorizedException('Account is inactive or access revoked');
    }

    const rawPermissions = member.role.rolePermissions.map(
      (rp) => rp.permission.code as PermissionCode,
    );
    const permissions =
      member.role.code !== 'OWNER' && !rawPermissions.includes(PERMISSIONS.ATTENDANCE_SELF)
        ? [...rawPermissions, PERMISSIONS.ATTENDANCE_SELF]
        : rawPermissions;

    const envPlatformAdmins = (process.env.PLATFORM_ADMIN_MOBILES || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const isPlatformAdmin =
      Boolean(member.profile.isPlatformAdmin) || envPlatformAdmins.includes(member.profile.mobile);

    const subscription = computeSubscriptionHealth({
      planTier: member.business.planTier,
      billingCycle: member.business.billingCycle,
      status: member.business.subscriptionStatus,
      expiresAt: member.business.subscriptionExpiresAt,
      enabledModules: member.business.enabledModules,
    });

    return {
      profileId: member.profileId,
      memberId: member.id,
      businessId: member.businessId,
      branchId: member.branchId,
      godownId: member.godownId,
      roleCode: member.role.code as UserRoleCode,
      fullName: member.profile.fullName,
      mobile: member.profile.mobile,
      isPlatformAdmin,
      subscription,
      permissions,
    };
  }
}
