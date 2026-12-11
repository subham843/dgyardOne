import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { PaymentMode } from '@prisma/client';
import { z } from 'zod';
import { PAYMENT_MODES, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequireModule } from '../common/decorators/require-module.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ExpensesService } from './expenses.service';

const createExpenseSchema = z.object({
  branchId: z.string().uuid().optional(),
  expenseDate: z.string().min(8),
  category: z.string().min(2).max(100),
  vendorName: z.string().max(120).optional(),
  billNumber: z.string().max(60).optional(),
  taxPercent: z.number().min(0).max(50).optional(),
  taxAmount: z.number().min(0).optional(),
  amount: z.number().positive(),
  paymentMode: z.enum(PAYMENT_MODES),
  remarks: z.string().max(300).optional(),
  receiptUrl: z.string().max(500).optional(),
  costCentreId: z.string().uuid().optional(),
});

const createStaffExpenseSchema = z.object({
  expenseDate: z.string().min(8),
  category: z.string().min(2).max(100),
  amount: z.number().positive(),
  description: z.string().max(300).optional(),
});

const staffExpenseStatusSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'PAID']),
});

@Controller('expenses')
@RequireModule('expenses')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.EXPENSES_VIEW)
  listExpenses(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('category') category?: string,
  ) {
    return this.expensesService.listExpenses(user.businessId, { from, to, category });
  }

  @Post()
  @RequirePermissions(PERMISSIONS.EXPENSES_MANAGE)
  createExpense(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createExpenseSchema))
    body: z.infer<typeof createExpenseSchema>,
  ) {
    return this.expensesService.createExpense(user, {
      ...body,
      paymentMode: body.paymentMode as PaymentMode,
    });
  }

  @Get('staff')
  listStaffExpenses(@CurrentUser() user: AuthenticatedUser) {
    return this.expensesService.listStaffExpenses(user);
  }

  @Post('staff')
  createStaffExpense(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createStaffExpenseSchema))
    body: z.infer<typeof createStaffExpenseSchema>,
  ) {
    return this.expensesService.createStaffExpense(user, body);
  }

  @Patch('staff/:id/status')
  @RequirePermissions(PERMISSIONS.EXPENSES_MANAGE)
  updateStaffStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(staffExpenseStatusSchema))
    body: z.infer<typeof staffExpenseStatusSchema>,
  ) {
    return this.expensesService.updateStaffExpenseStatus(user, id, body.status);
  }
}
