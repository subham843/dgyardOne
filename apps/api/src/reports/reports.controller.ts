import { Controller, ForbiddenException, Get, Query, UseGuards } from '@nestjs/common';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ReportsService } from './reports.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('sales')
  @RequirePermissions(PERMISSIONS.REPORTS_SALES)
  salesReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getSalesReport(user.businessId, from, to);
  }

  @Get('orders')
  @RequirePermissions(PERMISSIONS.REPORTS_SALES)
  ordersReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getOrdersReport(user.businessId, from, to);
  }

  @Get('inventory')
  @RequirePermissions(PERMISSIONS.REPORTS_INVENTORY)
  inventoryReport(@CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.getInventoryReport(user.businessId);
  }

  @Get('collections')
  collectionsReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.REPORTS_FINANCIAL,
        PERMISSIONS.REPORTS_SALES,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions for collections report');
    }
    return this.reportsService.getCollectionsReport(user.businessId, from, to);
  }

  @Get('staff')
  @RequirePermissions(PERMISSIONS.REPORTS_STAFF)
  staffReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getStaffReport(user.businessId, from, to);
  }

  @Get('gst')
  @RequirePermissions(PERMISSIONS.REPORTS_FINANCIAL)
  gstReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getGstReport(user.businessId, from, to);
  }

  @Get('gst/gstr1-export')
  @RequirePermissions(PERMISSIONS.REPORTS_FINANCIAL)
  gstr1Export(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getGstr1Export(user.businessId, from, to);
  }
}
