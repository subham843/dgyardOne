import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequireModule } from '../common/decorators/require-module.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ManufacturingService } from './manufacturing.service';

const createBomSchema = z.object({
  finishedProductId: z.string().uuid(),
  name: z.string().min(2).max(120),
  yieldQuantity: z.number().int().positive().optional(),
  notes: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        rawProductId: z.string().uuid(),
        quantityReq: z.number().positive(),
      }),
    )
    .min(1),
});

const produceSchema = z.object({
  bomId: z.string().uuid(),
  godownId: z.string().uuid().optional(),
  batchCount: z.number().int().positive().max(10000),
  batchNumber: z.string().max(60).optional(),
  productionDate: z.string().optional(),
  remarks: z.string().max(300).optional(),
});

@Controller('manufacturing')
@RequireModule('manufacturing')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ManufacturingController {
  constructor(private readonly manufacturingService: ManufacturingService) {}

  @Get('boms')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  listBoms(@CurrentUser() user: AuthenticatedUser) {
    return this.manufacturingService.listBoms(user.businessId);
  }

  @Post('boms')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  createBom(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createBomSchema)) body: z.infer<typeof createBomSchema>,
  ) {
    return this.manufacturingService.createBom(user.businessId, body);
  }

  @Get('productions')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  listProductions(@CurrentUser() user: AuthenticatedUser) {
    return this.manufacturingService.listProductionOrders(user.businessId);
  }

  @Post('productions')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  executeProduction(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(produceSchema)) body: z.infer<typeof produceSchema>,
  ) {
    return this.manufacturingService.executeProduction(user.businessId, body);
  }
}
