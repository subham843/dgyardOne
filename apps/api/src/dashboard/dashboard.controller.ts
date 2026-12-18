import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { DashboardService } from './dashboard.service';
import type { DashboardRangePreset } from './dashboard.date-range';

@Controller('dashboard')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  @RequirePermissions(PERMISSIONS.DASHBOARD_VIEW)
  getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('preset') preset: DashboardRangePreset = 'today',
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.dashboardService.getSummary(
      user.businessId,
      preset,
      from,
      to,
      user.permissions,
    );
  }
}
