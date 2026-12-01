import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { NotificationsService } from './notifications.service';

const pushTokenSchema = z.object({
  token: z.string().min(8).max(400),
  platform: z.string().max(40).optional(),
  deviceName: z.string().max(120).optional(),
});

const removePushTokenSchema = z.object({
  token: z.string().min(8).max(400),
});

@Controller('notifications')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_VIEW)
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.listForUser(user.businessId, user.memberId);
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
    return this.notificationsService.unregisterPushToken(user.memberId, body.token);
  }

  @Patch(':id/read')
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_VIEW)
  markRead(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.notificationsService.markRead(user.businessId, id);
  }

  @Post('mark-all-read')
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_VIEW)
  markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.markAllRead(user.businessId, user.memberId);
  }
}
