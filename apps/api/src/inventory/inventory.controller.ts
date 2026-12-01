import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { InventoryService } from './inventory.service';

const adjustmentSchema = z.object({
  godownId: z.string().uuid(),
  productId: z.string().uuid(),
  batchNumber: z.string().max(60).optional(),
  movementType: z.enum([
    'ADJUSTMENT_IN',
    'ADJUSTMENT_OUT',
    'DAMAGED_OUT',
    'EXPIRED_OUT',
  ]),
  quantity: z.number().int().positive(),
  adjustmentDate: z.string().min(8),
  expiryDate: z.string().optional(),
  unitCost: z.number().nonnegative().optional(),
  reason: z.string().min(2).max(300),
});

const transferSchema = z.object({
  fromGodownId: z.string().uuid(),
  toGodownId: z.string().uuid(),
  productId: z.string().uuid(),
  batchId: z.string().uuid(),
  quantity: z.number().int().positive(),
  transferDate: z.string().min(8),
  remarks: z.string().max(300).optional(),
});

@Controller('inventory')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('godowns')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  listGodowns(@CurrentUser() user: AuthenticatedUser) {
    return this.inventoryService.listGodowns(user.businessId);
  }

  @Get('balances')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  listBalances(
    @CurrentUser() user: AuthenticatedUser,
    @Query('godownId') godownId?: string,
    @Query('search') search?: string,
    @Query('nearExpiryDays') nearExpiryDays?: string,
  ) {
    return this.inventoryService.listBatchBalances(user.businessId, {
      godownId,
      search,
      nearExpiryDays: nearExpiryDays ? Number(nearExpiryDays) : 60,
    });
  }

  @Get('summary')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('godownId') godownId?: string,
  ) {
    return this.inventoryService.getStockSummary(user.businessId, godownId);
  }

  @Get('alerts')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  getAlerts(
    @CurrentUser() user: AuthenticatedUser,
    @Query('days') days?: string,
  ) {
    return this.inventoryService.getAlerts(user.businessId, days ? Number(days) : 60);
  }

  @Get('fefo-plan')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  getFefoPlan(
    @CurrentUser() user: AuthenticatedUser,
    @Query('godownId') godownId: string,
    @Query('productId') productId: string,
    @Query('qty') qty: string,
  ) {
    return this.inventoryService.getFefoPlan(
      user.businessId,
      godownId,
      productId,
      Number(qty) || 1,
    );
  }

  @Get('movements')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  listMovements(
    @CurrentUser() user: AuthenticatedUser,
    @Query('godownId') godownId?: string,
    @Query('productId') productId?: string,
  ) {
    return this.inventoryService.listMovements(user.businessId, { godownId, productId });
  }

  @Post('adjustments')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  createAdjustment(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(adjustmentSchema)) body: z.infer<typeof adjustmentSchema>,
  ) {
    return this.inventoryService.createAdjustment(user.businessId, user.memberId, body);
  }

  @Post('transfers')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  createTransfer(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(transferSchema)) body: z.infer<typeof transferSchema>,
  ) {
    return this.inventoryService.createTransfer(user.businessId, user.memberId, body);
  }
}
