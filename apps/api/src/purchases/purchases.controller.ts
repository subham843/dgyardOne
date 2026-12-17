import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { hasAnyPermission, PAYMENT_MODES, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PurchasesService } from './purchases.service';

const createPoSchema = z.object({
  supplierId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  orderDate: z.string().min(8),
  remarks: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
        rate: z.number().nonnegative(),
        taxPercent: z.number().min(0).max(100).optional(),
      }),
    )
    .min(1),
});

const createGrnSchema = z.object({
  supplierId: z.string().uuid(),
  godownId: z.string().uuid().optional(),
  purchaseOrderId: z.string().uuid().optional(),
  receivedDate: z.string().min(8),
  remarks: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        batchNumber: z.string().max(60).optional(),
        manufacturingDate: z.string().optional(),
        expiryDate: z.string().optional(),
        receivedQty: z.number().int().positive(),
        unitCost: z.number().nonnegative(),
      }),
    )
    .min(1),
});

const createBillSchema = z.object({
  supplierId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  godownId: z.string().uuid().optional(),
  goodsReceiptId: z.string().uuid().optional(),
  receiveStockNow: z.boolean().optional(),
  supplierInvoiceNumber: z.string().min(1).max(80),
  purchaseDate: z.string().min(8),
  dueDate: z.string().optional(),
  isReverseCharge: z.boolean().optional(),
  isTaxInclusive: z.boolean().optional(),
  billDiscountAmount: z.number().min(0).optional(),
  costCentreId: z.string().uuid().optional(),
  currencyCode: z.string().min(3).max(6).optional(),
  exchangeRate: z.number().positive().max(100000).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        batchNumber: z.string().max(60).optional(),
        manufacturingDate: z.string().optional(),
        expiryDate: z.string().optional(),
        quantity: z.number().int().positive(),
        purchaseRate: z.number().nonnegative(),
        discountPercent: z.number().min(0).max(100).optional(),
        taxPercent: z.number().min(0).max(100).optional(),
        serialNumbers: z.string().max(1500).optional(),
        variantLabel: z.string().max(120).optional(),
        useAlternateUnit: z.boolean().optional(),
      }),
    )
    .min(1),
});

const updateBillSchema = createBillSchema.partial().extend({
  supplierId: z.string().uuid(),
  supplierInvoiceNumber: z.string().min(1).max(80),
  purchaseDate: z.string().min(8),
  items: createBillSchema.shape.items,
});

const purchaseReturnItemSchema = z.object({
  productId: z.string().uuid(),
  godownId: z.string().uuid().optional(),
  batchNumber: z.string().max(60).optional(),
  quantity: z.number().int().positive(),
  deductStock: z.boolean().optional(),
});

const createReturnSchema = z
  .object({
    supplierId: z.string().uuid(),
    purchaseBillId: z.string().uuid().optional(),
    godownId: z.string().uuid().optional(),
    returnDate: z.string().min(8),
    totalAmount: z.number().positive().optional(),
    reason: z.string().max(300).optional(),
    items: z.array(purchaseReturnItemSchema).min(1).optional(),
  })
  .refine((data) => (data.items && data.items.length > 0) || (data.totalAmount ?? 0) > 0, {
    message: 'Provide at least one returned item or a positive return amount',
  });

const createPaymentSchema = z.object({
  supplierId: z.string().uuid(),
  purchaseBillId: z.string().uuid().optional(),
  paymentDate: z.string().min(8),
  paymentMode: z.enum(PAYMENT_MODES),
  amount: z.number().positive(),
  referenceNo: z.string().max(100).optional(),
  remarks: z.string().max(300).optional(),
});

const scanBillSchema = z
  .object({
    rawText: z.string().max(300000).optional(),
    imageBase64: z.string().optional(),
    mimeType: z.string().max(60).optional(),
  })
  .refine((d) => Boolean(d.rawText?.trim()), {
    message: 'On-device OCR/PDF text is required (no external AI API used).',
  });

@Controller('purchases')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PurchasesController {
  constructor(private readonly purchasesService: PurchasesService) {}

  @Get('last-rates')
  getLastSupplierRates(
    @CurrentUser() user: AuthenticatedUser,
    @Query('supplierId') supplierId?: string,
    @Query('productId') productId?: string,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.PURCHASE_VIEW,
        PERMISSIONS.PURCHASE_MANAGE,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view purchase rates');
    }
    return this.purchasesService.getSupplierLastPurchaseRates(
      user.businessId,
      supplierId,
      productId,
    );
  }

  @Get('orders')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  listOrders(@CurrentUser() user: AuthenticatedUser) {
    return this.purchasesService.listPurchaseOrders(user.businessId);
  }

  @Post('orders')
  @RequirePermissions(PERMISSIONS.PURCHASE_MANAGE)
  createOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPoSchema)) body: z.infer<typeof createPoSchema>,
  ) {
    return this.purchasesService.createPurchaseOrder(
      user.businessId,
      user.memberId,
      user.branchId,
      body,
    );
  }

  @Get('grns')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  listGrns(@CurrentUser() user: AuthenticatedUser) {
    return this.purchasesService.listGoodsReceipts(user.businessId);
  }

  @Post('grns')
  @RequirePermissions(PERMISSIONS.PURCHASE_MANAGE)
  createGrn(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createGrnSchema)) body: z.infer<typeof createGrnSchema>,
  ) {
    return this.purchasesService.createGoodsReceipt(
      user.businessId,
      user.memberId,
      user.godownId,
      body,
    );
  }

  @Get('bills')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  listBills(@CurrentUser() user: AuthenticatedUser) {
    return this.purchasesService.listPurchaseBills(user.businessId);
  }

  @Post('bills')
  @RequirePermissions(PERMISSIONS.PURCHASE_MANAGE)
  createBill(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createBillSchema)) body: z.infer<typeof createBillSchema>,
  ) {
    return this.purchasesService.createPurchaseBill(
      user.businessId,
      user.memberId,
      user.branchId,
      user.godownId,
      body,
    );
  }

  @Patch('bills/:id')
  @RequirePermissions(PERMISSIONS.PURCHASE_MANAGE)
  updateBill(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateBillSchema)) body: z.infer<typeof updateBillSchema>,
  ) {
    return this.purchasesService.updatePurchaseBill(
      user.businessId,
      user.memberId,
      user.branchId,
      user.godownId,
      id,
      body,
    );
  }

  @Delete('bills/:id')
  @RequirePermissions(PERMISSIONS.PURCHASE_MANAGE)
  deleteBill(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.purchasesService.deletePurchaseBill(user.businessId, user.memberId, id);
  }

  @Get('returns')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  listReturns(@CurrentUser() user: AuthenticatedUser) {
    return this.purchasesService.listPurchaseReturns(user.businessId);
  }

  @Post('returns')
  @RequirePermissions(PERMISSIONS.PURCHASE_MANAGE)
  createReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createReturnSchema)) body: z.infer<typeof createReturnSchema>,
  ) {
    return this.purchasesService.createPurchaseReturn(
      user.businessId,
      user.memberId,
      user.godownId,
      body,
    );
  }

  @Get('payments')
  @RequirePermissions(PERMISSIONS.PURCHASE_VIEW)
  listPayments(@CurrentUser() user: AuthenticatedUser) {
    return this.purchasesService.listSupplierPayments(user.businessId);
  }

  @Post('payments')
  @RequirePermissions(PERMISSIONS.PURCHASE_MANAGE)
  createPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPaymentSchema)) body: z.infer<typeof createPaymentSchema>,
  ) {
    return this.purchasesService.createSupplierPayment(user.businessId, user.memberId, body);
  }

  @Post('scan-bill')
  @RequirePermissions(PERMISSIONS.PURCHASE_MANAGE)
  scanBill(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(scanBillSchema)) body: z.infer<typeof scanBillSchema>,
  ) {
    return this.purchasesService.scanPurchaseBill(user.businessId, body);
  }
}
