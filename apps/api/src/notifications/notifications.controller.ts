import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { hasAnyPermission, PERMISSIONS, USER_ROLES } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { MailerService } from '../platform/mailer.service';
import { NotificationsService } from './notifications.service';

const pushTokenSchema = z.object({
  token: z.string().min(8).max(400),
  platform: z.string().max(40).optional(),
  deviceName: z.string().max(120).optional(),
});

const removePushTokenSchema = z
  .object({
    token: z.string().min(8).max(400).optional(),
    allForMember: z.boolean().optional(),
  })
  .refine((value) => Boolean(value.token || value.allForMember), {
    message: 'Either token or allForMember must be provided',
  });

const sendCustomNotificationSchema = z.object({
  audience: z.enum(['ALL', 'ROLES', 'MEMBERS']),
  roleCodes: z.array(z.enum(USER_ROLES)).optional(),
  memberIds: z.array(z.string().uuid()).optional(),
  title: z.string().min(2).max(120),
  body: z.string().min(2).max(500),
  imageUrl: z
    .string()
    .trim()
    .url('Enter a valid https:// or http:// image link')
    .max(1500)
    .refine((val) => /^https?:\/\//i.test(val), {
      message: 'Image URL must start with https:// or http://',
    })
    .nullable()
    .optional()
    .or(z.literal('')),
  targetScreen: z
    .enum([
      'home',
      'orders',
      'deliveries',
      'sales',
      'collections',
      'purchases',
      'inventory',
      'attendance',
      'staff',
      'notifications',
      'settings',
    ])
    .nullable()
    .optional(),
});

const uploadNotificationImageSchema = z.object({
  dataUrl: z.string().min(30).max(2_000_000),
});

const emailDocumentPdfSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(2).max(200),
  textBody: z.string().min(2).max(4000),
  filename: z.string().min(3).max(120),
  pdfBase64: z.string().min(20).max(8_000_000),
  replyToEmail: z.string().email().nullable().optional(),
  fromName: z.string().max(120).nullable().optional(),
});

function resolvePublicOrigin(req: Request): string {
  const configured =
    process.env.PUBLIC_API_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:4000')
    .split(',')[0]
    .trim();
  return `${forwardedProto}://${host}`;
}

@Controller('notifications/media')
export class NotificationMediaController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get(':id')
  async serveMedia(@Param('id') id: string, @Res() res: Response) {
    const media = await this.notificationsService.getPublicNotificationMedia(id);
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Content-Length', String(media.dataBytes.length));
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(media.dataBytes);
  }
}

@Controller('notifications')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly mailerService: MailerService,
  ) {}

  @Post('email-pdf')
  emailDocumentPdf(
    @Body(new ZodValidationPipe(emailDocumentPdfSchema))
    body: z.infer<typeof emailDocumentPdfSchema>,
  ) {
    return this.mailerService.sendDocumentPdfEmail({
      toEmail: body.to,
      subject: body.subject,
      textBody: body.textBody,
      filename: body.filename,
      pdfBase64: body.pdfBase64,
      replyToEmail: body.replyToEmail,
      fromName: body.fromName,
    });
  }

  @Get()
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_VIEW)
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.listForUser(user.businessId, user.memberId);
  }

  @Post('upload-image')
  async uploadImage(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(uploadNotificationImageSchema))
    body: z.infer<typeof uploadNotificationImageSchema>,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.SETTINGS_MANAGE,
        PERMISSIONS.STAFF_MANAGE,
        PERMISSIONS.ORDERS_APPROVE,
      ])
    ) {
      throw new ForbiddenException('Only Owner or Managers can upload notification images');
    }

    const saved = await this.notificationsService.saveNotificationMedia(
      user.businessId,
      body.dataUrl,
    );
    const origin = resolvePublicOrigin(req);
    return {
      id: saved.id,
      mimeType: saved.mimeType,
      sizeBytes: saved.sizeBytes,
      url: `${origin}/api/v1/notifications/media/${saved.id}`,
    };
  }

  @Post('send')
  sendCustom(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(sendCustomNotificationSchema))
    body: z.infer<typeof sendCustomNotificationSchema>,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.SETTINGS_MANAGE,
        PERMISSIONS.STAFF_MANAGE,
        PERMISSIONS.ORDERS_APPROVE,
      ])
    ) {
      throw new ForbiddenException('Only Owner or Managers can send custom notifications');
    }

    return this.notificationsService.sendCustomNotification({
      businessId: user.businessId,
      audience: body.audience,
      roleCodes: body.roleCodes,
      memberIds: body.memberIds,
      title: body.title,
      body: body.body,
      imageUrl: body.imageUrl ? body.imageUrl.trim() : null,
      targetScreen: body.targetScreen ?? null,
    });
  }

  @Post('push-token')
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_VIEW)
  registerPushToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(pushTokenSchema))
    body: z.infer<typeof pushTokenSchema>,
  ) {
    return this.notificationsService.registerPushToken({
      businessId: user.businessId,
      memberId: user.memberId,
      token: body.token,
      platform: body.platform,
      deviceName: body.deviceName,
    });
  }

  @Post('push-token/remove')
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_VIEW)
  unregisterPushToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(removePushTokenSchema))
    body: z.infer<typeof removePushTokenSchema>,
  ) {
    return this.notificationsService.unregisterPushToken(
      user.memberId,
      body.token,
      body.allForMember,
    );
  }

  @Patch(':id/read')
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_VIEW)
  markRead(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.notificationsService.markRead(user.businessId, user.memberId, id);
  }

  @Post('mark-all-read')
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_VIEW)
  markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.markAllRead(user.businessId, user.memberId);
  }
}
