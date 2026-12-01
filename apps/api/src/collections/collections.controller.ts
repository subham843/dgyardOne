import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { CHEQUE_STATUSES, hasAnyPermission, PAYMENT_MODES, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CollectionsService } from './collections.service';

const createCollectionSchema = z.object({
  dealerId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  amount: z.number().positive(),
  paymentMode: z.enum(PAYMENT_MODES),
  paymentDate: z.string().optional(),
  utrOrTxnId: z.string().max(100).optional(),
  chequeNumber: z.string().max(40).optional(),
  bankName: z.string().max(120).optional(),
  chequeDate: z.string().optional(),
  remarks: z.string().max(300).optional(),
  clientRequestId: z.string().max(100).optional(),
  allocations: z
    .array(
      z.object({
        salesInvoiceId: z.string().uuid(),
        allocatedAmount: z.number().positive(),
      }),
    )
    .optional(),
});

const chequeStatusSchema = z.object({
  chequeStatus: z.enum(['DEPOSITED', 'CLEARED', 'BOUNCED']),
  bounceReason: z.string().max(300).optional(),
});

const reverseSchema = z.object({
  reason: z.string().min(3).max(300),
});

@Controller('collections')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CollectionsController {
  constructor(private readonly collectionsService: CollectionsService) {}

  @Get()
  listCollections(
    @CurrentUser() user: AuthenticatedUser,
    @Query('dealerId') dealerId?: string,
    @Query('paymentMode') paymentMode?: (typeof PAYMENT_MODES)[number],
    @Query('chequeStatus') chequeStatus?: (typeof CHEQUE_STATUSES)[number],
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.COLLECTIONS_VIEW,
        PERMISSIONS.COLLECTIONS_CREATE,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view collections');
    }
    return this.collectionsService.listCollections(user, {
      dealerId,
      paymentMode,
      chequeStatus,
    });
  }

  @Post()
  @RequirePermissions(PERMISSIONS.COLLECTIONS_CREATE)
  createCollection(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCollectionSchema))
    body: z.infer<typeof createCollectionSchema>,
  ) {
    return this.collectionsService.createCollection(user, body);
  }

  @Patch(':id/cheque-status')
  @RequirePermissions(PERMISSIONS.CHEQUE_CLEARANCE)
  updateChequeStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(chequeStatusSchema))
    body: z.infer<typeof chequeStatusSchema>,
  ) {
    return this.collectionsService.updateChequeStatus(
      user,
      id,
      body.chequeStatus,
      body.bounceReason,
    );
  }

  @Post(':id/reverse')
  @RequirePermissions(PERMISSIONS.COLLECTIONS_REVERSE)
  reversePayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(reverseSchema)) body: z.infer<typeof reverseSchema>,
  ) {
    return this.collectionsService.reversePayment(user, id, body.reason);
  }
}
