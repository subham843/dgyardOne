import { Body, Controller, ForbiddenException, Get, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ReportsService } from './reports.service';

const gstr2bReconcileSchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  rows: z
    .array(
      z.object({
        gstin: z.string().min(5).max(20),
        invoiceNumber: z.string().min(1).max(80),
        invoiceDate: z.string().optional(),
        taxableAmount: z.number().nonnegative(),
        taxAmount: z.number().nonnegative(),
        totalAmount: z.number().nonnegative().optional(),
      }),
    )
    .min(1)
    .max(2000),
});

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

  @Get('gst/gstr3b')
  @RequirePermissions(PERMISSIONS.REPORTS_FINANCIAL)
  gstr3bSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getGstr3bSummary(user.businessId, from, to);
  }

  @Post('gst/gstr2b-reconcile')
  @RequirePermissions(PERMISSIONS.REPORTS_FINANCIAL)
  gstr2bReconcile(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(gstr2bReconcileSchema))
    body: z.infer<typeof gstr2bReconcileSchema>,
  ) {
    return this.reportsService.reconcileGstr2b(user.businessId, body);
  }

  @Get('profit-margins')
  @RequirePermissions(PERMISSIONS.REPORTS_FINANCIAL)
  profitMargins(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getProfitMarginAndValuation(user.businessId, from, to);
  }

  @Get('ca-audit-pack')
  @RequirePermissions(PERMISSIONS.REPORTS_FINANCIAL)
  caAuditPack(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getCaAuditPack(user.businessId, from, to);
  }
}
