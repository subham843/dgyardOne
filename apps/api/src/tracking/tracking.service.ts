import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { isWithinWorkingHours } from './working-hours';

@Injectable()
export class TrackingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async updateConsent(user: AuthenticatedUser, locationConsent: boolean) {
    const updated = await this.prisma.businessMember.update({
      where: { id: user.memberId },
      data: { locationConsent },
      select: { id: true, locationConsent: true },
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'LOCATION_CONSENT_UPDATED',
      entityType: 'BusinessMember',
      entityId: user.memberId,
      newValues: { locationConsent },
    });

    if (!locationConsent) {
      await this.notifications.notifyRoles({
        businessId: user.businessId,
        roleCodes: ['OWNER', 'SALES_MANAGER'],
        excludeMemberId: user.memberId,
        eventType: 'LOCATION_SHARING_STOPPED',
        title: `Location Sharing Stopped • ${user.fullName}`,
        body: `${user.fullName} disabled location sharing.`,
        targetScreen: 'staff',
      });
    }

    return updated;
  }

  async ingestLocationPings(
    user: AuthenticatedUser,
    pings: Array<{
      latitude: number;
      longitude: number;
      accuracy?: number;
      recordedAt: string;
    }>,
  ) {
    const [business, member] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: user.businessId } }),
      this.prisma.businessMember.findUnique({ where: { id: user.memberId } }),
    ]);

    if (!member?.locationConsent) {
      throw new BadRequestException(
        'Location sharing consent is not enabled for this staff account',
      );
    }

    const start = member?.shiftStart || business?.workingHoursStart || '09:00';
    const end = member?.shiftEnd || business?.workingHoursEnd || '20:00';

    const todayIstDate = (() => {
      const now = new Date();
      const ist = new Date(now.getTime() + 330 * 60 * 1000);
      return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
    })();
    const activeShift = await this.prisma.staffAttendance.findUnique({
      where: {
        memberId_attendanceDate: {
          memberId: user.memberId,
          attendanceDate: todayIstDate,
        },
      },
      select: { checkInAt: true, checkOutAt: true },
    });
    const isCheckedInOnDuty = Boolean(activeShift?.checkInAt && !activeShift?.checkOutAt);

    const validPings = pings.filter((p) => {
      const dt = new Date(p.recordedAt);
      if (Number.isNaN(dt.getTime())) return false;
      return isCheckedInOnDuty || isWithinWorkingHours(dt, start, end);
    });

    if (validPings.length === 0) {
      return { accepted: 0, skippedOutsideWorkingHours: pings.length };
    }

    await this.prisma.staffLocationLog.createMany({
      data: validPings.map((p) => ({
        businessId: user.businessId,
        memberId: user.memberId,
        latitude: p.latitude,
        longitude: p.longitude,
        accuracy: p.accuracy ?? null,
        recordedAt: new Date(p.recordedAt),
      })),
    });

    return {
      accepted: validPings.length,
      skippedOutsideWorkingHours: pings.length - validPings.length,
    };
  }

  async getTeamLiveLocations(businessId: string, dateStr?: string) {
    const targetDate = dateStr ? new Date(`${dateStr}T00:00:00.000Z`) : new Date();
    const ist = new Date(targetDate.getTime() + 330 * 60 * 1000);
    const dayStart = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60 * 1000,
    );
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000 - 1);
    const attDateOnly = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
    );

    const members = await this.prisma.businessMember.findMany({
      where: {
        businessId,
        isActive: true,
        role: { code: { not: 'OWNER' } },
      },
      include: {
        profile: { select: { fullName: true, mobile: true, avatarUrl: true } },
        role: { select: { name: true, code: true } },
        attendances: {
          where: { attendanceDate: attDateOnly },
          take: 1,
        },
        locationLogs: {
          where: { recordedAt: { gte: dayStart, lte: dayEnd } },
          orderBy: { recordedAt: 'asc' },
        },
        dealerVisits: {
          where: { checkInAt: { gte: dayStart, lte: dayEnd } },
          include: { dealer: { select: { shopName: true } } },
          orderBy: { checkInAt: 'asc' },
        },
        bookedOrders: {
          where: { orderDate: { gte: dayStart, lte: dayEnd }, status: { not: 'CANCELLED' } },
          select: { id: true, totalAmount: true },
        },
        collectedPayments: {
          where: { paymentDate: { gte: dayStart, lte: dayEnd }, status: 'POSTED' },
          select: { id: true, amount: true },
        },
      },
      orderBy: { profile: { fullName: 'asc' } },
    });

    return members.map((m) => {
      const latestLog = m.locationLogs[m.locationLogs.length - 1] ?? null;
      const att = m.attendances[0] ?? null;
      return {
        memberId: m.id,
        fullName: m.profile.fullName,
        mobile: m.profile.mobile,
        roleName: m.role.name,
        locationConsent: m.locationConsent,
        attendanceStatus: att?.status ?? 'ABSENT',
        onDuty: Boolean(att?.checkInAt && !att?.checkOutAt),
        latestLocation: latestLog
          ? {
              latitude: Number(latestLog.latitude),
              longitude: Number(latestLog.longitude),
              accuracy: latestLog.accuracy,
              recordedAt: latestLog.recordedAt,
            }
          : null,
        routePoints: m.locationLogs.map((l) => ({
          latitude: Number(l.latitude),
          longitude: Number(l.longitude),
          recordedAt: l.recordedAt,
        })),
        visitsToday: m.dealerVisits.map((v) => ({
          id: v.id,
          dealerShop: v.dealer.shopName,
          checkInAt: v.checkInAt,
          checkOutAt: v.checkOutAt,
          status: v.status,
        })),
        ordersBookedToday: m.bookedOrders.length,
        ordersAmountToday: m.bookedOrders.reduce((s, o) => s + Number(o.totalAmount), 0),
        collectionsToday: m.collectedPayments.reduce((s, p) => s + Number(p.amount), 0),
      };
    });
  }

  async getMemberRouteTrail(businessId: string, memberId: string, dateStr?: string) {
    const targetDate = dateStr ? new Date(`${dateStr}T00:00:00.000Z`) : new Date();
    const ist = new Date(targetDate.getTime() + 330 * 60 * 1000);
    const dayStart = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60 * 1000,
    );
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000 - 1);
    const attDateOnly = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
    );

    const [attendance, pings] = await Promise.all([
      this.prisma.staffAttendance.findFirst({
        where: { businessId, memberId, attendanceDate: attDateOnly },
        include: {
          member: {
            include: {
              profile: { select: { fullName: true, mobile: true } },
              role: { select: { name: true } },
            },
          },
          photos: { orderBy: { capturedAt: 'asc' } },
        },
      }),
      this.prisma.staffLocationLog.findMany({
        where: { businessId, memberId, recordedAt: { gte: dayStart, lte: dayEnd } },
        orderBy: { recordedAt: 'asc' },
      }),
    ]);

    return {
      date: attDateOnly.toISOString().slice(0, 10),
      attendance: attendance
        ? {
            ...attendance,
            checkInLat: attendance.checkInLat ? Number(attendance.checkInLat) : null,
            checkInLng: attendance.checkInLng ? Number(attendance.checkInLng) : null,
            checkOutLat: attendance.checkOutLat ? Number(attendance.checkOutLat) : null,
            checkOutLng: attendance.checkOutLng ? Number(attendance.checkOutLng) : null,
          }
        : null,
      pings: pings.map((p) => ({
        id: p.id,
        latitude: Number(p.latitude),
        longitude: Number(p.longitude),
        accuracy: p.accuracy,
        recordedAt: p.recordedAt,
      })),
    };
  }
}
