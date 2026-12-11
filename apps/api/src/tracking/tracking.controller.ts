import { Body, Controller, Get, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequireModule } from '../common/decorators/require-module.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TrackingService } from './tracking.service';

const consentSchema = z.object({
  locationConsent: z.boolean(),
});

const pingsSchema = z.object({
  pings: z
    .array(
      z.object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracy: z.number().nonnegative().optional(),
        recordedAt: z.string(),
      }),
    )
    .min(1)
    .max(200),
});

@Controller('tracking')
@RequireModule('live-tracking')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class TrackingController {
  constructor(private readonly trackingService: TrackingService) {}

  @Patch('consent')
  @RequirePermissions(PERMISSIONS.LOCATION_SHARE_SELF)
  updateConsent(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(consentSchema)) body: z.infer<typeof consentSchema>,
  ) {
    return this.trackingService.updateConsent(user, body.locationConsent);
  }

  @Post('pings')
  @RequirePermissions(PERMISSIONS.LOCATION_SHARE_SELF)
  ingestPings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(pingsSchema)) body: z.infer<typeof pingsSchema>,
  ) {
    return this.trackingService.ingestLocationPings(user, body.pings);
  }

  @Get('team')
  @RequirePermissions(PERMISSIONS.LOCATION_VIEW_TEAM)
  getTeamLocations(
    @CurrentUser() user: AuthenticatedUser,
    @Query('date') date?: string,
  ) {
    return this.trackingService.getTeamLiveLocations(user.businessId, date);
  }

  @Get('member-trail')
  @RequirePermissions(PERMISSIONS.LOCATION_VIEW_TEAM)
  getMemberTrail(
    @CurrentUser() user: AuthenticatedUser,
    @Query('memberId') memberId: string,
    @Query('date') date?: string,
  ) {
    return this.trackingService.getMemberRouteTrail(user.businessId, memberId, date);
  }
}
