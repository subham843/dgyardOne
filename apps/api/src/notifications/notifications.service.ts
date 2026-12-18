import crypto from 'node:crypto';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { PermissionCode, UserRoleCode } from '@dgyard/shared';
import { PrismaService } from '../prisma/prisma.service';

interface FirebaseServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export interface NotificationPayload {
  businessId: string;
  memberId?: string | null;
  eventType: string;
  title: string;
  body: string;
  imageUrl?: string | null;
  targetScreen?: string | null;
}

export const OWNER_ONLY_NOTIFICATION_EVENTS = [
  'STAFF_LOGIN',
  'STAFF_CHECK_IN',
  'STAFF_CHECK_OUT',
  'LOCATION_SHARING_STOPPED',
  'DEALER_VISIT_STARTED',
  'DEALER_VISIT_COMPLETED',
  'SUBSCRIPTION_EXPIRY_ALERT',
];

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private fcmTokenCache: { accessToken: string; expiresAtMs: number; projectId: string } | null =
    null;

  constructor(private readonly prisma: PrismaService) {}

  async createNotification(params: NotificationPayload) {
    return this.prisma.notification.create({
      data: {
        businessId: params.businessId,
        memberId: params.memberId ?? null,
        eventType: params.eventType,
        title: params.title,
        body: params.body,
        imageUrl: params.imageUrl ?? null,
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
            imageUrl: params.imageUrl ?? null,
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
    imageUrl?: string | null;
    targetScreen?: string | null;
    excludeMemberId?: string | null;
    excludeMemberIds?: Array<string | null | undefined>;
    requiredAnyPermissions?: PermissionCode[];
  }) {
    try {
      const excludedIds = Array.from(
        new Set(
          [params.excludeMemberId, ...(params.excludeMemberIds ?? [])].filter(
            (id): id is string => Boolean(id && id.trim()),
          ),
        ),
      );
      const requiredPerms = params.requiredAnyPermissions ?? [];

      const recipients = (await this.prisma.businessMember.findMany({
        where: {
          businessId: params.businessId,
          isActive: true,
          profile: { isActive: true },
          role: { code: { in: params.roleCodes } },
          ...(excludedIds.length === 1
            ? { id: { not: excludedIds[0] } }
            : excludedIds.length > 1
              ? { id: { notIn: excludedIds } }
              : {}),
        },
        select:
          requiredPerms.length > 0
            ? {
                id: true,
                role: {
                  select: {
                    code: true,
                    rolePermissions: {
                      select: { permission: { select: { code: true } } },
                    },
                  },
                },
              }
            : { id: true },
      })) as Array<{
        id: string;
        role?: {
          code?: string;
          rolePermissions?: Array<{ permission: { code: string } }>;
        };
      }>;

      const permittedRecipients =
        requiredPerms.length > 0
          ? recipients.filter((r) => {
              if (!r.role || r.role.code === 'OWNER') return true;
              const permSet = new Set(
                r.role.rolePermissions?.map((rp) => rp.permission.code) ?? [],
              );
              return requiredPerms.some((p) => permSet.has(p));
            })
          : recipients;

      const memberIds = Array.from(new Set(permittedRecipients.map((r) => r.id)));
      if (memberIds.length === 0) return { count: 0 };

      const notificationRows = memberIds.map((memberId) => ({
        id: crypto.randomUUID(),
        businessId: params.businessId,
        memberId,
        eventType: params.eventType,
        title: params.title,
        body: params.body,
        imageUrl: params.imageUrl ?? null,
        targetScreen: params.targetScreen ?? null,
      }));
      const notificationIdByMember = Object.fromEntries(
        notificationRows.map((row) => [row.memberId, row.id]),
      );

      await this.prisma.notification.createMany({
        data: notificationRows,
      });

      void this.pushToMembers(params.businessId, memberIds, {
        notificationIdByMember,
        title: params.title,
        body: params.body,
        imageUrl: params.imageUrl ?? null,
        eventType: params.eventType,
        targetScreen: params.targetScreen ?? null,
      });

      return { count: memberIds.length };
    } catch (err) {
      console.warn('Non-blocking role notification failed:', err);
      return { count: 0 };
    }
  }

  async saveNotificationMedia(businessId: string, dataUrl: string) {
    const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
      dataUrl.trim(),
    );
    if (!match) {
      throw new BadRequestException(
        'Upload a valid JPG, PNG, or WebP image file (base64 data URI).',
      );
    }

    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 1024 * 1024) {
      throw new BadRequestException(
        'Notification image must be under 1 MB (recommended 1024x512 JPG/PNG).',
      );
    }

    return this.prisma.notificationMedia.create({
      data: {
        businessId,
        mimeType,
        dataBytes: buffer,
        sizeBytes: buffer.length,
      },
      select: {
        id: true,
        mimeType: true,
        sizeBytes: true,
      },
    });
  }

  async getPublicNotificationMedia(id: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new NotFoundException('Notification media not found');
    }
    const row = await this.prisma.notificationMedia.findUnique({
      where: { id },
      select: { mimeType: true, dataBytes: true },
    });
    if (!row) {
      throw new NotFoundException('Notification media not found');
    }
    return {
      mimeType: row.mimeType,
      dataBytes: Buffer.from(row.dataBytes),
    };
  }

  async sendCustomNotification(params: {
    businessId: string;
    audience: 'ALL' | 'ROLES' | 'MEMBERS';
    roleCodes?: UserRoleCode[];
    memberIds?: string[];
    title: string;
    body: string;
    imageUrl?: string | null;
    targetScreen?: string | null;
  }) {
    let recipientIds: string[] = [];

    if (params.audience === 'ALL') {
      const members = await this.prisma.businessMember.findMany({
        where: { businessId: params.businessId, isActive: true, profile: { isActive: true } },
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
          profile: { isActive: true },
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
          profile: { isActive: true },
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
    const cleanImageUrl = params.imageUrl?.trim() || null;
    const cleanTarget = params.targetScreen || null;

    const notificationRows = uniqueIds.map((memberId) => ({
      id: crypto.randomUUID(),
      businessId: params.businessId,
      memberId,
      eventType: 'CUSTOM_ANNOUNCEMENT',
      title: cleanTitle,
      body: cleanBody,
      imageUrl: cleanImageUrl,
      targetScreen: cleanTarget,
    }));
    const notificationIdByMember = Object.fromEntries(
      notificationRows.map((row) => [row.memberId, row.id]),
    );

    await this.prisma.notification.createMany({
      data: notificationRows,
    });

    void this.pushToMembers(params.businessId, uniqueIds, {
      notificationIdByMember,
      title: cleanTitle,
      body: cleanBody,
      imageUrl: cleanImageUrl,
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

    // If a phone changed logged-in accounts without explicit Sign Out, avoid notifying the old account here.
    await this.prisma.devicePushToken.updateMany({
      where: {
        token: cleanToken,
        memberId: { not: params.memberId },
        isActive: true,
      },
      data: { isActive: false },
    });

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

  async unregisterPushToken(memberId: string, token?: string, allForMember?: boolean) {
    const cleanToken = token?.trim();
    if (allForMember || !cleanToken) {
      await this.prisma.devicePushToken.updateMany({
        where: { memberId, isActive: true },
        data: { isActive: false },
      });
      return { success: true };
    }
    await this.prisma.devicePushToken.updateMany({
      where: { memberId, token: cleanToken },
      data: { isActive: false },
    });
    return { success: true };
  }

  private getFirebaseServiceAccount(): FirebaseServiceAccount | null {
    const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
    const b64Json = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64?.trim();
    const candidate = rawJson || (b64Json ? Buffer.from(b64Json, 'base64').toString('utf8') : '');
    if (candidate) {
      try {
        const parsed = JSON.parse(candidate) as Partial<FirebaseServiceAccount>;
        if (parsed.project_id && parsed.client_email && parsed.private_key) {
          return {
            project_id: parsed.project_id,
            client_email: parsed.client_email,
            private_key: parsed.private_key.replace(/\\n/g, '\n'),
          };
        }
      } catch (err) {
        this.logger.warn(`Invalid FIREBASE_SERVICE_ACCOUNT JSON: ${String(err)}`);
      }
    }

    const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
    if (projectId && clientEmail && privateKey) {
      return {
        project_id: projectId,
        client_email: clientEmail,
        private_key: privateKey.replace(/\\n/g, '\n'),
      };
    }

    return null;
  }

  private async getFcmAccessToken(
    sa: FirebaseServiceAccount,
  ): Promise<{ accessToken: string; projectId: string } | null> {
    const nowMs = Date.now();
    if (
      this.fcmTokenCache &&
      this.fcmTokenCache.projectId === sa.project_id &&
      nowMs < this.fcmTokenCache.expiresAtMs - 60_000
    ) {
      return {
        accessToken: this.fcmTokenCache.accessToken,
        projectId: this.fcmTokenCache.projectId,
      };
    }

    const nowSec = Math.floor(nowMs / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      }),
    ).toString('base64url');

    const unsigned = `${header}.${payload}`;
    const signature = crypto
      .createSign('RSA-SHA256')
      .update(unsigned)
      .sign(sa.private_key, 'base64url');
    const assertion = `${unsigned}.${signature}`;

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    if (!res.ok) {
      this.logger.warn(`FCM OAuth token request failed with status ${res.status}`);
      return null;
    }

    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;

    this.fcmTokenCache = {
      accessToken: data.access_token,
      expiresAtMs: nowMs + (data.expires_in ?? 3500) * 1000,
      projectId: sa.project_id,
    };
    return { accessToken: data.access_token, projectId: sa.project_id };
  }

  private async sendExpoPushBatch(
    targets: Array<{ token: string; notificationId?: string }>,
    payload: {
      title: string;
      body: string;
      imageUrl?: string | null;
      eventType: string;
      targetScreen: string | null;
    },
  ) {
    for (let i = 0; i < targets.length; i += 100) {
      const batch = targets.slice(i, i + 100);
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          batch.map((target) => ({
            to: target.token,
            sound: 'default',
            priority: 'high',
            channelId: 'dgyard_alerts',
            title: payload.title,
            body: payload.body,
            ...(payload.imageUrl ? { richContent: { image: payload.imageUrl } } : {}),
            data: {
              notificationId: target.notificationId ?? null,
              imageUrl: payload.imageUrl ?? null,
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
            batch[idx]?.token
          ) {
            invalidTokens.push(batch[idx].token);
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
  }

  private async sendFcmDirectBatch(
    targets: Array<{ token: string; notificationId?: string }>,
    payload: {
      title: string;
      body: string;
      imageUrl?: string | null;
      eventType: string;
      targetScreen: string | null;
    },
  ) {
    const sa = this.getFirebaseServiceAccount();
    if (!sa || targets.length === 0) return;

    const auth = await this.getFcmAccessToken(sa);
    if (!auth) return;

    const invalidTokens: string[] = [];
    await Promise.all(
      targets.map(async (target) => {
        try {
          const res = await fetch(
            `https://fcm.googleapis.com/v1/projects/${auth.projectId}/messages:send`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${auth.accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                message: {
                  token: target.token,
                  notification: {
                    title: payload.title,
                    body: payload.body,
                    ...(payload.imageUrl ? { image: payload.imageUrl } : {}),
                  },
                  data: {
                    notificationId: target.notificationId ?? '',
                    imageUrl: payload.imageUrl ?? '',
                    eventType: payload.eventType,
                    targetScreen: payload.targetScreen ?? 'notifications',
                  },
                  android: {
                    priority: 'HIGH',
                    notification: {
                      channel_id: 'dgyard_alerts',
                      icon: 'notification_icon',
                      color: '#4F46E5',
                      sound: 'default',
                      ...(payload.imageUrl ? { image: payload.imageUrl } : {}),
                      ...(target.notificationId ? { tag: target.notificationId } : {}),
                    },
                  },
                },
              }),
            },
          );
          if (!res.ok) {
            const errBody = await res.text().catch(() => '');
            if (errBody.includes('UNREGISTERED') || errBody.includes('INVALID_ARGUMENT')) {
              invalidTokens.push(target.token);
            } else {
              this.logger.warn(`FCM direct push failed (${res.status}): ${errBody.slice(0, 200)}`);
            }
          }
        } catch (err) {
          this.logger.warn(`FCM push network error: ${String(err)}`);
        }
      }),
    );

    if (invalidTokens.length > 0) {
      await this.prisma.devicePushToken.updateMany({
        where: { token: { in: invalidTokens } },
        data: { isActive: false },
      });
    }
  }

  private async pushToMembers(
    businessId: string,
    memberIds: string[] | null,
    payload: {
      notificationId?: string;
      notificationIdByMember?: Record<string, string>;
      title: string;
      body: string;
      imageUrl?: string | null;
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
          member: {
            isActive: true,
            businessId,
            profile: { isActive: true },
          },
        },
        select: { token: true, memberId: true },
        orderBy: { updatedAt: 'desc' },
      });

      const candidateTokens = Array.from(
        new Set(rows.map((r) => r.token.trim()).filter((t) => Boolean(t))),
      );
      if (candidateTokens.length === 0) return;

      // Cross-company guard: if the same physical device token was registered more recently
      // under a different company/member, never send notifications from the previous company.
      const latestOwners = (await this.prisma.devicePushToken.findMany({
        where: { token: { in: candidateTokens }, isActive: true },
        select: { token: true, businessId: true, memberId: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
      })) as Array<{
        token: string;
        businessId?: string;
        memberId?: string;
      }>;

      const latestOwnerByToken = new Map<string, { businessId?: string; memberId?: string }>();
      for (const owner of latestOwners) {
        const clean = owner.token.trim();
        if (!clean || latestOwnerByToken.has(clean)) continue;
        latestOwnerByToken.set(clean, {
          businessId: owner.businessId,
          memberId: owner.memberId,
        });
      }

      const staleCrossTenantTokens: string[] = [];
      const byToken = new Map<string, string | undefined>();
      for (const r of rows) {
        const clean = r.token.trim();
        if (!clean || byToken.has(clean)) continue;
        const latestOwner = latestOwnerByToken.get(clean);
        if (latestOwner?.businessId && latestOwner.businessId !== businessId) {
          staleCrossTenantTokens.push(clean);
          continue;
        }
        if (latestOwner?.memberId && memberIds && !memberIds.includes(latestOwner.memberId)) {
          continue;
        }
        const notifId =
          (r.memberId ? payload.notificationIdByMember?.[r.memberId] : undefined) ??
          payload.notificationId;
        byToken.set(clean, notifId);
      }

      if (staleCrossTenantTokens.length > 0) {
        void this.prisma.devicePushToken
          .updateMany({
            where: {
              businessId,
              token: { in: staleCrossTenantTokens },
              isActive: true,
            },
            data: { isActive: false },
          })
          .catch(() => {});
      }

      if (byToken.size === 0) return;

      const allTargets = Array.from(byToken.entries()).map(([token, notificationId]) => ({
        token,
        notificationId,
      }));
      const expoTargets = allTargets.filter(
        (t) => t.token.startsWith('ExponentPushToken[') || t.token.startsWith('ExpoPushToken['),
      );
      const fcmTargets = allTargets.filter(
        (t) =>
          !t.token.startsWith('ExponentPushToken[') && !t.token.startsWith('ExpoPushToken['),
      );

      await Promise.all([
        expoTargets.length > 0 ? this.sendExpoPushBatch(expoTargets, payload) : Promise.resolve(),
        fcmTargets.length > 0 ? this.sendFcmDirectBatch(fcmTargets, payload) : Promise.resolve(),
      ]);
    } catch (err) {
      this.logger.warn(`Push delivery skipped due to error: ${String(err)}`);
    }
  }

  listForUser(businessId: string, memberId: string, roleCode?: string) {
    const restrictOwnerOnly = Boolean(roleCode && roleCode !== 'OWNER');
    return this.prisma.notification.findMany({
      where: {
        businessId,
        OR: [{ memberId: null }, { memberId }],
        ...(restrictOwnerOnly ? { eventType: { notIn: OWNER_ONLY_NOTIFICATION_EVENTS } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async markRead(businessId: string, memberId: string, id: string, roleCode?: string) {
    const restrictOwnerOnly = Boolean(roleCode && roleCode !== 'OWNER');
    const existing = await this.prisma.notification.findFirst({
      where: {
        id,
        businessId,
        OR: [{ memberId: null }, { memberId }],
        ...(restrictOwnerOnly ? { eventType: { notIn: OWNER_ONLY_NOTIFICATION_EVENTS } } : {}),
      },
    });
    if (!existing) throw new NotFoundException('Notification not found');
    return this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(businessId: string, memberId: string, roleCode?: string) {
    const restrictOwnerOnly = Boolean(roleCode && roleCode !== 'OWNER');
    await this.prisma.notification.updateMany({
      where: {
        businessId,
        readAt: null,
        OR: [{ memberId: null }, { memberId }],
        ...(restrictOwnerOnly ? { eventType: { notIn: OWNER_ONLY_NOTIFICATION_EVENTS } } : {}),
      },
      data: { readAt: new Date() },
    });
    return { success: true };
  }
}
