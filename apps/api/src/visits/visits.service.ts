import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class VisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async startVisit(
    user: AuthenticatedUser,
    input: { dealerId: string; latitude?: number; longitude?: number; note?: string },
  ) {
    const dealer = await this.prisma.dealer.findFirst({
      where: { id: input.dealerId, businessId: user.businessId },
    });
    if (!dealer) throw new NotFoundException('Dealer not found');

    const visit = await this.prisma.dealerVisit.create({
      data: {
        businessId: user.businessId,
        dealerId: dealer.id,
        memberId: user.memberId,
        checkInAt: new Date(),
        checkInLat: input.latitude ?? null,
        checkInLng: input.longitude ?? null,
        status: 'IN_PROGRESS',
        notes: input.note ? { create: { note: input.note.trim() } } : undefined,
      },
      include: {
        dealer: { select: { id: true, shopName: true, mobile: true } },
        notes: true,
      },
    });

    await this.notifications.createNotification({
      businessId: user.businessId,
      eventType: 'DEALER_VISIT_STARTED',
      title: 'Dealer Visit Started',
      body: `${user.fullName} checked in at ${dealer.shopName}.`,
    });

    return visit;
  }

  async endVisit(
    user: AuthenticatedUser,
    visitId: string,
    input: { note?: string; nextFollowUpAt?: string },
  ) {
    const visit = await this.prisma.dealerVisit.findFirst({
      where: { id: visitId, businessId: user.businessId },
    });
    if (!visit) throw new NotFoundException('Dealer visit not found');
    if (
      visit.memberId !== user.memberId &&
      !user.permissions.includes(PERMISSIONS.VISITS_VIEW_ALL)
    ) {
      throw new ForbiddenException('Cannot end another user visit');
    }

    return this.prisma.dealerVisit.update({
      where: { id: visitId },
      data: {
        checkOutAt: new Date(),
        nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : undefined,
        status: 'COMPLETED',
        notes: input.note ? { create: { note: input.note.trim() } } : undefined,
      },
      include: {
        dealer: { select: { id: true, shopName: true } },
        notes: true,
      },
    });
  }

  async listVisits(
    user: AuthenticatedUser,
    filters?: { date?: string; memberId?: string; dealerId?: string },
  ) {
    const canViewAll = hasAnyPermission(user.permissions, [PERMISSIONS.VISITS_VIEW_ALL]);
    const dateFilter = filters?.date
      ? {
          gte: new Date(`${filters.date}T00:00:00.000`),
          lte: new Date(`${filters.date}T23:59:59.999`),
        }
      : undefined;

    const rows = await this.prisma.dealerVisit.findMany({
      where: {
        businessId: user.businessId,
        memberId: canViewAll ? filters?.memberId || undefined : user.memberId,
        dealerId: filters?.dealerId || undefined,
        checkInAt: dateFilter,
      },
      include: {
        dealer: { select: { id: true, shopName: true, name: true, mobile: true } },
        member: { include: { profile: { select: { fullName: true } } } },
        notes: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { checkInAt: 'desc' },
      take: 200,
    });

    return rows.map((v) => ({
      ...v,
      checkInLat: v.checkInLat ? Number(v.checkInLat) : null,
      checkInLng: v.checkInLng ? Number(v.checkInLng) : null,
      salespersonName: v.member.profile.fullName,
    }));
  }
}
