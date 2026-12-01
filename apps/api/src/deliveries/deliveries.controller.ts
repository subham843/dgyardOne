import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { DELIVERY_STATUSES, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { DeliveriesService } from './deliveries.service';

const updateDeliverySchema = z.object({
  assignedStaffId: z.string().uuid().nullable().optional(),
  status: z.enum(DELIVERY_STATUSES).optional(),
  remarks: z.string().max(300).optional(),
});

@Controller('deliveries')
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
