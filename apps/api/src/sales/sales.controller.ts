import { Body, Controller, ForbiddenException, Get, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SalesService } from './sales.service';

const createInvoiceSchema = z.object({
  dealerId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  godownId: z.string().uuid().optional(),
  salesOrderId: z.string().uuid().optional(),
  isPartialDispatch: z.boolean().optional(),
  isGstInvoice: z.boolean().optional(),
  invoiceDate: z.string().optional(),
  tdsAmount: z.number().min(0).optional(),
  tcsAmount: z.number().min(0).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
        freeQuantity: z.number().int().min(0).optional(),
        unitPrice: z.number().nonnegative().optional(),
        discountPercent: z.number().min(0).max(100).optional(),
        serialNumbers: z.string().max(1500).optional(),
        variantLabel: z.string().max(120).optional(),
      }),
    )
    .min(1),
});

const returnItemSchema = z.object({
  productId: z.string().uuid(),
  godownId: z.string().uuid().optional(),
  batchNumber: z.string().max(60).optional(),
  quantity: z.number().int().positive(),
  freeQuantity: z.number().int().min(0).optional(),
  restock: z.boolean().optional(),
});

const createReturnSchema = z
  .object({
    dealerId: z.string().uuid(),
    salesInvoiceId: z.string().uuid().optional(),
    godownId: z.string().uuid().optional(),
    returnDate: z.string().min(8),
    totalAmount: z.number().positive().optional(),
    reason: z.string().max(300).optional(),
    items: z.array(returnItemSchema).min(1).optional(),
    restockItem: z
      .object({
        godownId: z.string().uuid(),
        productId: z.string().uuid(),
        batchNumber: z.string().min(1).max(60),
        quantity: z.number().int().positive(),
      })
      .optional(),
  })
  .refine((data) => (data.items && data.items.length > 0) || (data.totalAmount ?? 0) > 0, {
    message: 'Provide at least one returned item or a positive credit amount',
  });

@Controller('sales')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get('last-rates')
  getLastDealerRates(
    @CurrentUser() user: AuthenticatedUser,
    @Query('dealerId') dealerId?: string,
    @Query('productId') productId?: string,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.SALES_VIEW,
        PERMISSIONS.SALES_CREATE,
        PERMISSIONS.ORDERS_BOOK,
        PERMISSIONS.ORDERS_VIEW_ALL,
        PERMISSIONS.ORDERS_VIEW_OWN,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view customer rates');
    }
    return this.salesService.getDealerLastSaleRates(user.businessId, dealerId, productId);
  }

  @Get('invoices')
  @RequirePermissions(PERMISSIONS.SALES_VIEW)
  listInvoices(
    @CurrentUser() user: AuthenticatedUser,
    @Query('dealerId') dealerId?: string,
    @Query('status') status?: string,
  ) {
    return this.salesService.listInvoices(user.businessId, { dealerId, status });
  }

  @Post('invoices')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  createInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createInvoiceSchema))
    body: z.infer<typeof createInvoiceSchema>,
  ) {
    return this.salesService.createInvoice(user, body);
  }

  @Get('returns')
  @RequirePermissions(PERMISSIONS.SALES_VIEW)
  listReturns(@CurrentUser() user: AuthenticatedUser) {
    return this.salesService.listSalesReturns(user.businessId);
  }

  @Post('returns')
  @RequirePermissions(PERMISSIONS.SALES_RETURN)
  createReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createReturnSchema))
    body: z.infer<typeof createReturnSchema>,
  ) {
    return this.salesService.createSalesReturn(user, body);
  }
}
