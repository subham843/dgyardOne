import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { DELIVERY_MODES, DELIVERY_STATUSES, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequireModule } from '../common/decorators/require-module.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { DeliveriesService } from './deliveries.service';

const updateDeliverySchema = z.object({
  deliveryMode: z.enum(DELIVERY_MODES).optional(),
  assignedStaffId: z.string().uuid().nullable().optional(),
  status: z.enum(DELIVERY_STATUSES).optional(),
  transportName: z.string().max(120).nullable().optional(),
  trackingNumber: z.string().max(100).nullable().optional(),
  receiverName: z.string().max(120).nullable().optional(),
  remarks: z.string().max(300).nullable().optional(),
});

@Controller('deliveries')
@RequireModule('delivery')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DeliveriesController {
  constructor(private readonly deliveriesService: DeliveriesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.DELIVERY_VIEW)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: (typeof DELIVERY_STATUSES)[number],
  ) {
    return this.deliveriesService.listDeliveries(user.businessId, status);
  }

  @Patch('by-invoice/:invoiceId')
  updateByInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('invoiceId') invoiceId: string,
    @Body(new ZodValidationPipe(updateDeliverySchema))
    body: z.infer<typeof updateDeliverySchema>,
  ) {
    return this.deliveriesService.updateByInvoice(user, invoiceId, body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.DELIVERY_MANAGE)
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateDeliverySchema))
    body: z.infer<typeof updateDeliverySchema>,
  ) {
    return this.deliveriesService.updateDelivery(user, id, body);
  }
}
