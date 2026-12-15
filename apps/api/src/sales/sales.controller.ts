import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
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
  isTaxInclusive: z.boolean().optional(),
  billDiscountAmount: z.number().min(0).optional(),
  invoiceDate: z.string().optional(),
  dueDate: z.string().optional(),
  currencyCode: z.string().min(3).max(6).optional(),
  exchangeRate: z.number().positive().max(100000).optional(),
  couponCode: z.string().max(40).optional(),
  redeemLoyaltyPoints: z.number().int().min(0).optional(),
  isReverseCharge: z.boolean().optional(),
  costCentreId: z.string().uuid().optional(),
  overrideCreditLimit: z.boolean().optional(),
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
        useAlternateUnit: z.boolean().optional(),
      }),
    )
    .min(1),
});

const createCouponSchema = z.object({
  code: z.string().min(2).max(40),
  discountType: z.enum(['PERCENT', 'FLAT']),
  discountValue: z.number().positive(),
  minBillAmount: z.number().min(0).optional(),
  maxDiscountAmount: z.number().positive().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
});

const validateCouponSchema = z.object({
  code: z.string().min(1).max(40),
  billSubtotal: z.number().nonnegative(),
});

const createRecurringSchema = z.object({
  dealerId: z.string().uuid(),
  godownId: z.string().uuid().optional(),
  title: z.string().min(2).max(120),
  frequency: z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']),
  nextRunDate: z.string().min(8),
  isGstInvoice: z.boolean().optional(),
  currencyCode: z.string().min(3).max(6).optional(),
  exchangeRate: z.number().positive().optional(),
  autoRemind: z.boolean().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
        unitPrice: z.number().nonnegative().optional(),
        discountPercent: z.number().min(0).max(100).optional(),
      }),
    )
    .min(1),
});

const einvoiceSchema = z.object({
  irn: z.string().max(120).optional(),
  ackNumber: z.string().max(60).optional(),
});

const ewayBillSchema = z.object({
  ewayBillNumber: z.string().min(4).max(60),
  ewayBillDate: z.string().optional(),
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

  @Get('coupons')
  @RequirePermissions(PERMISSIONS.SALES_VIEW)
  listCoupons(@CurrentUser() user: AuthenticatedUser) {
    return this.salesService.listCoupons(user.businessId);
  }

  @Post('coupons')
  @RequirePermissions(PERMISSIONS.DISCOUNT_APPROVE)
  createCoupon(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCouponSchema)) body: z.infer<typeof createCouponSchema>,
  ) {
    return this.salesService.createCoupon(user.businessId, body);
  }

  @Post('coupons/validate')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  validateCoupon(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(validateCouponSchema)) body: z.infer<typeof validateCouponSchema>,
  ) {
    return this.salesService.validateCoupon(user.businessId, body.code, body.billSubtotal);
  }

  @Patch('coupons/:id')
  @RequirePermissions(PERMISSIONS.DISCOUNT_APPROVE)
  toggleCoupon(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { isActive: boolean },
  ) {
    return this.salesService.toggleCoupon(user.businessId, id, Boolean(body?.isActive));
  }

  @Get('recurring')
  @RequirePermissions(PERMISSIONS.SALES_VIEW)
  listRecurring(@CurrentUser() user: AuthenticatedUser) {
    return this.salesService.listRecurringInvoices(user.businessId);
  }

  @Post('recurring')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  createRecurring(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createRecurringSchema)) body: z.infer<typeof createRecurringSchema>,
  ) {
    return this.salesService.createRecurringInvoice(user, body);
  }

  @Patch('recurring/:id')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  toggleRecurring(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { isActive: boolean },
  ) {
    return this.salesService.toggleRecurringInvoice(user.businessId, id, Boolean(body?.isActive));
  }

  @Post('recurring/:id/run')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  runRecurringNow(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.salesService.runRecurringInvoiceNow(user, id);
  }

  @Post('invoices/:id/einvoice')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  generateEinvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(einvoiceSchema)) body: z.infer<typeof einvoiceSchema>,
  ) {
    return this.salesService.generateEinvoice(user, id, body);
  }

  @Post('invoices/:id/eway-bill')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  updateEwayBill(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ewayBillSchema)) body: z.infer<typeof ewayBillSchema>,
  ) {
    return this.salesService.updateEwayBill(user, id, body);
  }
}
