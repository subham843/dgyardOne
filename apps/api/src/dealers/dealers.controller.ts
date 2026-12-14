import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { DealersService } from './dealers.service';

const createDealerSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  shopName: z.string().min(2).max(160),
  mobile: z.string().regex(/^[0-9]{10,15}$/, 'Valid 10-15 digit mobile required').optional(),
  alternateMobile: z.string().max(15).optional(),
  gstin: z.string().max(20).optional(),
  category: z.string().max(60).optional(),
  creditLimit: z.number().min(0).optional(),
  openingBalance: z.number().min(0).optional(),
  assignedSalespersonId: z.string().uuid().optional(),
  address: z.string().max(300).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  pinCode: z.string().max(12).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  isLocationLocked: z.boolean().optional(),
});

const updateDealerSchema = createDealerSchema
  .omit({ openingBalance: true })
  .partial()
  .extend({
    alternateMobile: z.string().max(15).nullable().optional(),
    gstin: z.string().max(20).nullable().optional(),
    category: z.string().max(60).nullable().optional(),
    assignedSalespersonId: z.string().uuid().nullable().optional(),
    address: z.string().max(300).nullable().optional(),
    city: z.string().max(100).nullable().optional(),
    state: z.string().max(100).nullable().optional(),
    pinCode: z.string().max(12).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    isLocationLocked: z.boolean().optional(),
    isActive: z.boolean().optional(),
  });

const lockLocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  force: z.boolean().optional(),
});

const bulkDeleteDealersSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200),
});

const bulkImportDealersSchema = z.object({
  items: z.array(createDealerSchema).min(1).max(500),
});

@Controller('dealers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DealersController {
  constructor(private readonly dealersService: DealersService) {}

  @Get('salespeople')
  @RequirePermissions(PERMISSIONS.DEALERS_MANAGE)
  listSalespeople(@CurrentUser() user: AuthenticatedUser) {
    return this.dealersService.listSalespeople(user.businessId);
  }

  @Get()
  listDealers(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.DEALERS_VIEW,
        PERMISSIONS.DEALERS_VIEW_ASSIGNED,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view dealers');
    }
    return this.dealersService.listDealers(user, search);
  }

  @Get(':id/profile')
  getProfile(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.DEALERS_VIEW,
        PERMISSIONS.DEALERS_VIEW_ASSIGNED,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view dealer profile');
    }
    return this.dealersService.getDealerProfile(user, id);
  }

  @Get(':id/ledger')
  getLedger(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.DEALERS_VIEW,
        PERMISSIONS.DEALERS_VIEW_ASSIGNED,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view dealer ledger');
    }
    return this.dealersService.getDealerLedger(user, id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.DEALERS_MANAGE)
  createDealer(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createDealerSchema))
    body: z.infer<typeof createDealerSchema>,
  ) {
    return this.dealersService.createDealer(user, body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.DEALERS_MANAGE)
  updateDealer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateDealerSchema))
    body: z.infer<typeof updateDealerSchema>,
  ) {
    return this.dealersService.updateDealer(user, id, body);
  }

  @Post(':id/lock-location')
  lockDealerLocation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(lockLocationSchema))
    body: z.infer<typeof lockLocationSchema>,
  ) {
    return this.dealersService.lockDealerLocation(user, id, body);
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.DEALERS_MANAGE)
  deleteDealer(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.dealersService.deleteDealer(user, id);
  }

  @Post('bulk-delete')
  @RequirePermissions(PERMISSIONS.DEALERS_MANAGE)
  bulkDeleteDealers(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkDeleteDealersSchema))
    body: z.infer<typeof bulkDeleteDealersSchema>,
  ) {
    return this.dealersService.bulkDeleteDealers(user, body.ids);
  }

  @Post('bulk-import')
  @RequirePermissions(PERMISSIONS.DEALERS_MANAGE)
  bulkImportDealers(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkImportDealersSchema))
    body: z.infer<typeof bulkImportDealersSchema>,
  ) {
    return this.dealersService.bulkImportDealers(user, body.items);
  }
}
