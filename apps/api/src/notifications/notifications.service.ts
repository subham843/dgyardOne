import { Global, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async createNotification(params: {
    businessId: string;
    memberId?: string | null;
    eventType: string;
    title: string;
    body: string;
  }) {
    return this.prisma.notification.create({
      data: {
        businessId: params.businessId,
        memberId: params.memberId ?? null,
        eventType: params.eventType,
        title: params.title,
        body: params.body,
      },
    });
  }

  async notifySafe(params: {
    businessId: string;
    memberId?: string | null;
    eventType: string;
    title: string;
    body: string;
  }) {
    try {
      return await this.createNotification(params);
    } catch (err) {
      console.warn('Non-blocking notification creation failed:', err);
      return null;
    }
  }

  listForUser(businessId: string, memberId: string) {
    return this.prisma.notification.findMany({
      where: {
        businessId,
        OR: [{ memberId: null }, { memberId }],
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async markRead(businessId: string, id: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id, businessId },
    });
    if (!existing) throw new NotFoundException('Notification not found');
    return this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(businessId: string, memberId: string) {
    await this.prisma.notification.updateMany({
      where: {
        businessId,
        readAt: null,
        OR: [{ memberId: null }, { memberId }],
      },
      data: { readAt: new Date() },
    });
    return { success: true };
  }
}
