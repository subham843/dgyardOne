import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS, USER_ROLES, WEEK_DAYS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { StaffService } from './staff.service';

const createStaffSchema = z.object({
  fullName: z.string().min(2).max(120),
  mobile: z.string().regex(/^[0-9]{10,15}$/, 'Valid 10-15 digit mobile required'),
  email: z.string().email().optional(),
  password: z.string().min(6).max(100),
  roleCode: z.enum(USER_ROLES),
  branchId: z.string().uuid().optional(),
  godownId: z.string().uuid().optional(),
  employeeCode: z.string().max(30).optional(),
  designation: z.string().max(80).optional(),
  shiftStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  shiftEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  weekOffDays: z.array(z.enum(WEEK_DAYS)).max(7).optional(),
  monthlySalary: z.number().min(0).optional(),
  overtimeHourlyRate: z.number().min(0).optional(),
  bankAccountNumber: z.string().max(40).optional(),
  bankIfsc: z.string().max(20).optional(),
  bankName: z.string().max(100).optional(),
  upiId: z.string().max(100).optional(),
  locationConsent: z.boolean().optional(),
});

const updateStaffSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  mobile: z.string().regex(/^[0-9]{10,15}$/, 'Valid 10-15 digit mobile required').optional(),
  email: z.string().email().nullable().optional(),
  roleCode: z.enum(USER_ROLES).optional(),
  branchId: z.string().uuid().nullable().optional(),
  godownId: z.string().uuid().nullable().optional(),
  designation: z.string().max(80).nullable().optional(),
  shiftStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  shiftEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  weekOffDays: z.array(z.enum(WEEK_DAYS)).max(7).optional(),
  monthlySalary: z.number().min(0).optional(),
  overtimeHourlyRate: z.number().min(0).optional(),
  bankAccountNumber: z.string().max(40).nullable().optional(),
  bankIfsc: z.string().max(20).nullable().optional(),
  bankName: z.string().max(100).nullable().optional(),
  upiId: z.string().max(100).nullable().optional(),
  locationConsent: z.boolean().optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(6).max(100).optional(),
});

const bulkDeleteStaffSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200),
});

const updateRolePermsSchema = z.object({
  permissions: z.array(z.string().min(3)),
});

@Controller('staff')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STAFF_VIEW)
  listStaff(@CurrentUser() user: AuthenticatedUser) {
    return this.staffService.listStaff(user.businessId);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  createStaff(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createStaffSchema))
    body: z.infer<typeof createStaffSchema>,
  ) {
    return this.staffService.createStaff(user.businessId, user.memberId, body);
  }

  @Patch(':memberId')
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  updateStaff(
    @CurrentUser() user: AuthenticatedUser,
    @Param('memberId') memberId: string,
    @Body(new ZodValidationPipe(updateStaffSchema))
    body: z.infer<typeof updateStaffSchema>,
  ) {
    return this.staffService.updateStaff(user.businessId, user.memberId, memberId, body);
  }

  @Delete(':memberId')
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  deleteStaff(
    @CurrentUser() user: AuthenticatedUser,
    @Param('memberId') memberId: string,
  ) {
    return this.staffService.deleteStaff(user.businessId, user.memberId, memberId);
  }

  @Post('bulk-delete')
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  bulkDeleteStaff(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkDeleteStaffSchema))
    body: z.infer<typeof bulkDeleteStaffSchema>,
  ) {
    return this.staffService.bulkDeleteStaff(user.businessId, user.memberId, body.ids);
  }

  @Get('roles')
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  listRoles(@CurrentUser() user: AuthenticatedUser) {
    return this.staffService.listRolesWithPermissions(user.businessId);
  }

  @Patch('roles/:roleId/permissions')
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  updateRolePermissions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('roleId') roleId: string,
    @Body(new ZodValidationPipe(updateRolePermsSchema))
    body: z.infer<typeof updateRolePermsSchema>,
  ) {
    return this.staffService.updateRolePermissions(
      user.businessId,
      user.memberId,
      roleId,
      body.permissions,
    );
  }
}
