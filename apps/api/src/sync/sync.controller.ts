import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SyncService } from './sync.service';

const syncEventSchema = z.object({
  clientRequestId: z.string().min(4).max(120),
  eventType: z.enum([
    'CREATE_DEALER',
    'CREATE_SUPPLIER',
    'CREATE_PRODUCT',
    'CREATE_ORDER',
    'CREATE_SALES_INVOICE',
    'CREATE_PURCHASE_BILL',
    'CREATE_PAYMENT',
    'START_VISIT',
    'CHECK_IN',
    'CHECK_OUT',
  ]),
  payload: z.record(z.unknown()),
});

const pushSyncSchema = z.object({
  events: z.array(syncEventSchema).min(1).max(100),
});

@Controller('sync')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Get('pull')
  pull(@CurrentUser() user: AuthenticatedUser, @Query('since') since?: string) {
    return this.syncService.pull(user, since);
  }

  @Post('push')
  push(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(pushSyncSchema)) body: z.infer<typeof pushSyncSchema>,
  ) {
    return this.syncService.push(user, body.events);
  }

  @Get('status')
  status(@CurrentUser() user: AuthenticatedUser) {
    return this.syncService.getStatus(user);
  }
}
