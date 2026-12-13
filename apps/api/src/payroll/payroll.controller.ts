import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequireModule } from '../common/decorators/require-module.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PayrollService } from './payroll.service';

const generateSchema = z.object({
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2020).max(2100),
  notes: z.string().max(300).optional(),
});

const updatePayslipSchema = z.object({
  payableDays: z.number().min(0).max(31).optional(),
  earnedBaseSalary: z.number().min(0).optional(),
  presentDays: z.number().min(0).max(31).optional(),
  lateDays: z.number().int().min(0).max(31).optional(),
  halfDays: z.number().int().min(0).max(31).optional(),
  absentDays: z.number().int().min(0).max(31).optional(),
  bonusAmount: z.number().min(0).optional(),
  overtimePay: z.number().min(0).optional(),
  deductionAmount: z.number().min(0).optional(),
  remarks: z.string().max(300).optional(),
  resetManualAdjustment: z.boolean().optional(),
});

const payPayslipSchema = z.object({
  paymentMode: z.enum(['CASH', 'UPI', 'NEFT_RTGS', 'CHEQUE']),
  paymentRef: z.string().max(120).optional(),
});

@Controller('payroll')
@RequireModule('payroll')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PayrollController {
  constructor(private readonly payrollService: PayrollService) {}

  @Get()
  getRun(
    @CurrentUser() user: AuthenticatedUser,
    @Query('year') yearStr?: string,
    @Query('month') monthStr?: string,
  ) {
    const now = new Date();
    const year = yearStr ? Number(yearStr) : now.getUTCFullYear();
    const month = monthStr ? Number(monthStr) : now.getUTCMonth() + 1;
    return this.payrollService.getPayrollRun(user, year, month);
  }

  @Get('my')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_SELF)
  getMyPayslips(@CurrentUser() user: AuthenticatedUser) {
    return this.payrollService.getMyPayslips(user);
  }

  @Post('generate')
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  generate(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(generateSchema)) body: z.infer<typeof generateSchema>,
  ) {
    return this.payrollService.generatePayroll(user, body);
  }

  @Patch('payslips/:id')
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  updatePayslip(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updatePayslipSchema)) body: z.infer<typeof updatePayslipSchema>,
  ) {
    return this.payrollService.updatePayslip(user, id, body);
  }

  @Post('payslips/:id/pay')
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  payPayslip(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(payPayslipSchema)) body: z.infer<typeof payPayslipSchema>,
  ) {
    return this.payrollService.payPayslip(user, id, body);
  }
}
