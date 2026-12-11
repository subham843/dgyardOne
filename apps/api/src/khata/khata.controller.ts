import { Body, Controller, ForbiddenException, Get, Param, Post, UseGuards } from '@nestjs/common';
import { PaymentMode } from '@prisma/client';
import { z } from 'zod';
import { hasAnyPermission, PAYMENT_MODES, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { KhataService } from './khata.service';

const createKhataSchema = z.object({
  partyType: z.enum(['DEALER', 'SUPPLIER']).default('DEALER'),
  dealerId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  entryType: z.enum(['GAVE', 'GOT']),
  amount: z.number().positive(),
  entryDate: z.string().optional(),
  paymentMode: z.enum(PAYMENT_MODES).optional(),
  note: z.string().max(300).optional(),
});

const sendReminderSchema = z.object({
  dealerId: z.string().uuid(),
  channel: z.enum(['WHATSAPP', 'PUSH', 'SMS']).optional(),
  customMessage: z.string().max(1000).optional(),
  portalOrigin: z.string().max(300).optional(),
});

@Controller('khata')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class KhataController {
  constructor(private readonly khataService: KhataService) {}

  @Get('summary')
  summary(@CurrentUser() user: AuthenticatedUser) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.COLLECTIONS_VIEW,
        PERMISSIONS.DEALERS_VIEW,
        PERMISSIONS.ACCOUNTING_VIEW,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions for Khata summary');
    }
    return this.khataService.listSummary(user.businessId);
  }

  @Post('entries')
  createEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createKhataSchema)) body: z.infer<typeof createKhataSchema>,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.COLLECTIONS_CREATE,
        PERMISSIONS.ACCOUNTING_MANAGE,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to post Khata entry');
    }
    return this.khataService.createEntry(user, {
      ...body,
      paymentMode: body.paymentMode as PaymentMode | undefined,
    });
  }

  @Post('portal-link/:dealerId')
  async ensurePortalLink(
    @CurrentUser() user: AuthenticatedUser,
    @Param('dealerId') dealerId: string,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.DEALERS_VIEW,
        PERMISSIONS.COLLECTIONS_VIEW,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions for portal link');
    }
    const token = await this.khataService.ensurePortalToken(user.businessId, dealerId);
    return { token, path: `/statement?token=${token}` };
  }

  @Post('reminders/send')
  sendReminder(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(sendReminderSchema)) body: z.infer<typeof sendReminderSchema>,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.COLLECTIONS_VIEW,
        PERMISSIONS.DEALERS_VIEW,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to send reminder');
    }
    return this.khataService.sendOverdueReminder(user, body);
  }
}

@Controller('public')
export class PublicStatementController {
  constructor(private readonly khataService: KhataService) {}

  @Get('statement/:token')
  getPublicStatement(@Param('token') token: string) {
    return this.khataService.getPublicStatementByToken(token);
  }
}
