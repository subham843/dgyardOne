import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequireModule } from '../common/decorators/require-module.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { DeliveryChallansService } from './delivery-challans.service';

const createChallanSchema = z.object({
  dealerId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  godownId: z.string().uuid().optional(),
  challanDate: z.string().optional(),
  challanType: z.enum(['DISPATCH', 'JOB_WORK', 'APPROVAL_SAMPLE', 'RETURNABLE']).optional(),
  transporterName: z.string().max(120).optional(),
  vehicleNumber: z.string().max(40).optional(),
  lrNumber: z.string().max(60).optional(),
  ewayBillNumber: z.string().max(60).optional(),
  remarks: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
        unitPrice: z.number().nonnegative().optional(),
        batchNumber: z.string().max(60).optional(),
        serialNumbers: z.string().max(1500).optional(),
        variantLabel: z.string().max(120).optional(),
      }),
    )
    .min(1),
});

const statusSchema = z.object({
  status: z.enum(['OPEN', 'DISPATCHED', 'DELIVERED', 'RETURNED', 'CANCELLED']),
});

@Controller('delivery-challans')
@RequireModule('delivery-challans')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DeliveryChallansController {
  constructor(private readonly challansService: DeliveryChallansService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SALES_VIEW)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('dealerId') dealerId?: string,
    @Query('status') status?: string,
  ) {
    return this.challansService.listChallans(user.businessId, { dealerId, status });
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createChallanSchema))
    body: z.infer<typeof createChallanSchema>,
  ) {
    return this.challansService.createChallan(user, body);
  }

  @Patch(':id/status')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(statusSchema)) body: z.infer<typeof statusSchema>,
  ) {
    return this.challansService.updateStatus(user.businessId, id, body.status);
  }

  @Post(':id/convert-to-invoice')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  convertToInvoice(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.challansService.convertToInvoice(user, id);
  }
}
