import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SuppliersService } from './suppliers.service';

const createSupplierSchema = z.object({
  name: z.string().min(2).max(160),
  contactPerson: z.string().max(120).optional(),
  mobile: z.string().regex(/^[0-9]{10,15}$/, 'Valid 10-15 digit mobile required'),
  email: z.string().email().optional(),
  gstin: z.string().max(20).optional(),
  address: z.string().max(300).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  pinCode: z.string().max(12).optional(),
  openingBalance: z.number().min(0).optional(),
});

const updateSupplierSchema = createSupplierSchema
  .omit({ openingBalance: true })
  .partial()
  .extend({
    contactPerson: z.string().max(120).nullable().optional(),
    email: z.string().email().nullable().optional(),
    gstin: z.string().max(20).nullable().optional(),
    address: z.string().max(300).nullable().optional(),
    city: z.string().max(100).nullable().optional(),
    state: z.string().max(100).nullable().optional(),
    pinCode: z.string().max(12).nullable().optional(),
    isActive: z.boolean().optional(),
  });

const bulkDeleteSuppliersSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200),
});

const bulkImportSuppliersSchema = z.object({
  items: z.array(createSupplierSchema).min(1).max(500),
});

@Controller('suppliers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SuppliersController {
  constructor(private readonly suppliersService: SuppliersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SUPPLIERS_VIEW)
  listSuppliers(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
  ) {
    return this.suppliersService.listSuppliers(user.businessId, search);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SUPPLIERS_MANAGE)
  createSupplier(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSupplierSchema))
    body: z.infer<typeof createSupplierSchema>,
  ) {
    return this.suppliersService.createSupplier(user.businessId, user.memberId, body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.SUPPLIERS_MANAGE)
  updateSupplier(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateSupplierSchema))
    body: z.infer<typeof updateSupplierSchema>,
  ) {
    return this.suppliersService.updateSupplier(user.businessId, user.memberId, id, body);
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.SUPPLIERS_MANAGE)
  deleteSupplier(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.suppliersService.deleteSupplier(user.businessId, user.memberId, id);
  }

  @Post('bulk-delete')
  @RequirePermissions(PERMISSIONS.SUPPLIERS_MANAGE)
  bulkDeleteSuppliers(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkDeleteSuppliersSchema))
    body: z.infer<typeof bulkDeleteSuppliersSchema>,
  ) {
    return this.suppliersService.bulkDeleteSuppliers(user.businessId, user.memberId, body.ids);
  }

  @Post('bulk-import')
  @RequirePermissions(PERMISSIONS.SUPPLIERS_MANAGE)
  bulkImportSuppliers(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkImportSuppliersSchema))
    body: z.infer<typeof bulkImportSuppliersSchema>,
  ) {
    return this.suppliersService.bulkImportSuppliers(user.businessId, user.memberId, body.items);
  }

  @Get(':id/ledger')
  @RequirePermissions(PERMISSIONS.SUPPLIERS_VIEW)
  getLedger(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.suppliersService.getSupplierLedger(user.businessId, id);
  }
}
