import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { UserRoleCode } from '@dgyard/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface NotificationPayload {
  businessId: string;
  memberId?: string | null;
  eventType: string;
  title: string;
  body: string;
  targetScreen?: string | null;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async createNotification(params: NotificationPayload) {
    return this.prisma.notification.create({
      data: {
        businessId: params.businessId,
        memberId: params.memberId ?? null,
        eventType: params.eventType,
        title: params.title,
        body: params.body,
        targetScreen: params.targetScreen ?? null,
      },
    });
  }

  async notifySafe(params: NotificationPayload & { skipPush?: boolean }) {
    try {
      const created = await this.createNotification(params);
      if (!params.skipPush) {
        void this.pushToMembers(
          params.businessId,
          params.memberId ? [params.memberId] : null,
          {
            notificationId: created.id,
            title: params.title,
            body: params.body,
            eventType: params.eventType,
            targetScreen: params.targetScreen ?? null,
          },
        );
      }
      return created;
    } catch (err) {
      console.warn('Non-blocking notification creation failed:', err);
      return null;
    }
  }

  async notifyRoles(params: {
    businessId: string;
    roleCodes: UserRoleCode[];
    eventType: string;
    title: string;
    body: string;
    targetScreen?: string | null;
    excludeMemberId?: string | null;
  }) {
    try {
      const recipients = await this.prisma.businessMember.findMany({
        where: {
          businessId: params.businessId,
          isActive: true,
          role: { code: { in: params.roleCodes } },
          ...(params.excludeMemberId ? { id: { not: params.excludeMemberId } } : {}),
        },
        select: { id: true },
      });

      const memberIds = Array.from(new Set(recipients.map((r) => r.id)));
      if (memberIds.length === 0) return { count: 0 };

      await this.prisma.notification.createMany({
        data: memberIds.map((memberId) => ({
          businessId: params.businessId,
          memberId,
          eventType: params.eventType,
          title: params.title,
          body: params.body,
          targetScreen: params.targetScreen ?? null,
        })),
      });

      void this.pushToMembers(params.businessId, memberIds, {
        title: params.title,
        body: params.body,
        eventType: params.eventType,
        targetScreen: params.targetScreen ?? null,
      });

      return { count: memberIds.length };
    } catch (err) {
      console.warn('Non-blocking role notification failed:', err);
      return { count: 0 };
    }
  }

  async sendCustomNotification(params: {
    businessId: string;
    audience: 'ALL' | 'ROLES' | 'MEMBERS';
    roleCodes?: UserRoleCode[];
    memberIds?: string[];
    title: string;
    body: string;
    targetScreen?: string | null;
  }) {
    let recipientIds: string[] = [];

    if (params.audience === 'ALL') {
      const members = await this.prisma.businessMember.findMany({
        where: { businessId: params.businessId, isActive: true },
        select: { id: true },
      });
      recipientIds = members.map((m) => m.id);
    } else if (params.audience === 'ROLES') {
      if (!params.roleCodes || params.roleCodes.length === 0) {
        throw new BadRequestException('Select at least one role to notify');
      }
      const members = await this.prisma.businessMember.findMany({
        where: {
          businessId: params.businessId,
          isActive: true,
          role: { code: { in: params.roleCodes } },
        },
        select: { id: true },
      });
      recipientIds = members.map((m) => m.id);
    } else {
      if (!params.memberIds || params.memberIds.length === 0) {
        throw new BadRequestException('Select at least one staff member to notify');
      }
      const members = await this.prisma.businessMember.findMany({
        where: {
          businessId: params.businessId,
          isActive: true,
          id: { in: params.memberIds },
        },
        select: { id: true },
      });
      recipientIds = members.map((m) => m.id);
    }

    const uniqueIds = Array.from(new Set(recipientIds));
    if (uniqueIds.length === 0) {
      throw new BadRequestException('No matching active staff members found');
    }

    const cleanTitle = params.title.trim();
    const cleanBody = params.body.trim();
    const cleanTarget = params.targetScreen || null;

    await this.prisma.notification.createMany({
      data: uniqueIds.map((memberId) => ({
        businessId: params.businessId,
        memberId,
        eventType: 'CUSTOM_ANNOUNCEMENT',
        title: cleanTitle,
        body: cleanBody,
        targetScreen: cleanTarget,
      })),
    });

    void this.pushToMembers(params.businessId, uniqueIds, {
      title: cleanTitle,
      body: cleanBody,
      eventType: 'CUSTOM_ANNOUNCEMENT',
      targetScreen: cleanTarget,
    });

    return { sentCount: uniqueIds.length };
  }

  async registerPushToken(params: {
    businessId: string;
    memberId: string;
    token: string;
    platform?: string;
    deviceName?: string;
  }) {
    const cleanToken = params.token.trim();
    return this.prisma.devicePushToken.upsert({
      where: {
        memberId_token: {
          memberId: params.memberId,
          token: cleanToken,
        },
      },
      create: {
        businessId: params.businessId,
        memberId: params.memberId,
        token: cleanToken,
        platform: params.platform?.trim() || null,
        deviceName: params.deviceName?.trim() || null,
        isActive: true,
      },
      update: {
        businessId: params.businessId,
        platform: params.platform?.trim() || undefined,
        deviceName: params.deviceName?.trim() || undefined,
        isActive: true,
      },
    });
  }

  async unregisterPushToken(memberId: string, token: string) {
    await this.prisma.devicePushToken.updateMany({
      where: { memberId, token: token.trim() },
      data: { isActive: false },
    });
    return { success: true };
  }

  private async pushToMembers(
    businessId: string,
    memberIds: string[] | null,
    payload: {
      notificationId?: string;
      title: string;
      body: string;
      eventType: string;
      targetScreen: string | null;
    },
  ) {
    try {
      const rows = await this.prisma.devicePushToken.findMany({
        where: {
          businessId,
          isActive: true,
          ...(memberIds ? { memberId: { in: memberIds } } : {}),
        },
        select: { token: true },
      });

      const tokens = Array.from(
        new Set(
          rows
            .map((r) => r.token)
            .filter(
              (t) => t.startsWith('ExponentPushToken[') || t.startsWith('ExpoPushToken['),
            ),
        ),
      );
      if (tokens.length === 0) return;

      for (let i = 0; i < tokens.length; i += 100) {
        const batch = tokens.slice(i, i + 100);
        const res = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Accept-encoding': 'gzip, deflate',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(
            batch.map((to) => ({
              to,
              sound: 'default',
              priority: 'high',
              channelId: 'dgyard_alerts',
              title: payload.title,
              body: payload.body,
              data: {
                notificationId: payload.notificationId ?? null,
                eventType: payload.eventType,
                targetScreen: payload.targetScreen ?? 'notifications',
              },
            })),
          ),
        });

        if (!res.ok) continue;
        const json = (await res.json().catch(() => null)) as {
          data?: Array<{ status?: string; details?: { error?: string } }>;
        } | null;

        if (Array.isArray(json?.data)) {
          const invalidTokens: string[] = [];
          json.data.forEach((ticket, idx) => {
            if (
              ticket?.status === 'error' &&
              ticket.details?.error === 'DeviceNotRegistered' &&
              batch[idx]
            ) {
              invalidTokens.push(batch[idx]);
            }
          });
          if (invalidTokens.length > 0) {
            await this.prisma.devicePushToken.updateMany({
              where: { token: { in: invalidTokens } },
              data: { isActive: false },
            });
          }
        }
      }
    } catch (err) {
      console.warn('Expo push delivery skipped due to error:', err);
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
