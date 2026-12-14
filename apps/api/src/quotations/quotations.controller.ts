import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequireModule } from '../common/decorators/require-module.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { QuotationsService } from './quotations.service';

const createQuotationSchema = z.object({
  dealerId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  quotationDate: z.string().optional(),
  validUntil: z.string().optional(),
  contactName: z.string().trim().max(150).optional(),
  contactMobile: z.string().regex(/^[0-9]{10,15}$/, 'Enter a valid 10-15 digit contact number').optional(),
  termsAndNotes: z.string().max(600).optional(),
  currencyCode: z.string().min(3).max(6).optional(),
  exchangeRate: z.coerce.number().positive().max(10000).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
        unitPrice: z.number().nonnegative().optional(),
        discountPercent: z.number().min(0).max(100).optional(),
        variantLabel: z.string().max(120).optional(),
      }),
    )
    .min(1),
});

const statusSchema = z.object({
  status: z.enum(['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED']),
});

@Controller('quotations')
@RequireModule('quotations')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class QuotationsController {
  constructor(private readonly quotationsService: QuotationsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SALES_VIEW)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('dealerId') dealerId?: string,
    @Query('status') status?: string,
  ) {
    return this.quotationsService.listQuotations(user.businessId, { dealerId, status });
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createQuotationSchema))
    body: z.infer<typeof createQuotationSchema>,
  ) {
    return this.quotationsService.createQuotation(user, body);
  }

  @Patch(':id/status')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(statusSchema)) body: z.infer<typeof statusSchema>,
  ) {
    return this.quotationsService.updateStatus(user.businessId, id, body.status);
  }

  @Post(':id/convert-to-invoice')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  convertToInvoice(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.quotationsService.convertToInvoice(user, id);
  }

  @Post(':id/convert-to-challan')
  @RequirePermissions(PERMISSIONS.SALES_CREATE)
  convertToChallan(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.quotationsService.convertToChallan(user, id);
  }
}
