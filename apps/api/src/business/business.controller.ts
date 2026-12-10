import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { AllowExpiredSubscription } from '../common/decorators/allow-expired-subscription.decorator';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { BusinessService } from './business.service';

const updateBusinessSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  legalName: z.string().max(150).nullable().optional(),
  tagline: z.string().max(150).nullable().optional(),
  gstin: z.string().max(20).nullable().optional(),
  phone: z.string().max(20).nullable().optional(),
  email: z.string().email().or(z.literal('')).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  state: z.string().max(100).nullable().optional(),
  pinCode: z.string().max(12).nullable().optional(),
  logoDataUrl: z.string().max(750000).nullable().optional(),
  invoicePageSize: z.string().min(2).max(40).optional(),
  invoiceFooterNote: z.string().max(600).nullable().optional(),
  allowNegativeStock: z.boolean().optional(),
  workingHoursStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  workingHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  photoRetentionDays: z.number().int().min(7).max(365).optional(),
  enableBatchNumber: z.boolean().optional(),
  enableMfgDate: z.boolean().optional(),
  enableExpiryDate: z.boolean().optional(),
});

const createBranchSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(120),
  phone: z.string().max(20).optional(),
  address: z.string().max(300).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  pinCode: z.string().max(12).optional(),
});

const createGodownSchema = z.object({
  branchId: z.string().uuid(),
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(120),
  address: z.string().max(300).optional(),
});

const restoreBackupSchema = z.object({
  mode: z.enum(['PREVIEW', 'MERGE']),
  backup: z.record(z.string(), z.unknown()),
});

const appReleaseSchema = z.object({
  latestVersion: z.string().min(1).max(30),
  minVersion: z.string().max(30).nullable().optional(),
  apkUrl: z.string().url().or(z.literal('')).nullable().optional(),
  releaseNotes: z.string().max(500).nullable().optional(),
  forceUpdate: z.boolean().optional(),
  notifyAllUsers: z.boolean().optional(),
});

@Controller('business')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class BusinessController {
  constructor(private readonly businessService: BusinessService) {}

  @Get('preferences')
  getPreferences(@CurrentUser() user: AuthenticatedUser) {
    return this.businessService.getPreferences(user.businessId);
  }

  @Get('settings')
  @RequirePermissions(PERMISSIONS.SETTINGS_VIEW)
  getSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.businessService.getSettings(user.businessId);
  }

  @Patch('settings')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateBusinessSchema))
    body: z.infer<typeof updateBusinessSchema>,
  ) {
    return this.businessService.updateSettings(user.businessId, user.memberId, body);
  }

  @Post('branches')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  createBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createBranchSchema))
    body: z.infer<typeof createBranchSchema>,
  ) {
    return this.businessService.createBranch(user.businessId, user.memberId, body);
  }

  @Post('godowns')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  createGodown(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createGodownSchema))
    body: z.infer<typeof createGodownSchema>,
  ) {
    return this.businessService.createGodown(user.businessId, user.memberId, body);
  }

  @Get('backup')
  @AllowExpiredSubscription()
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  exportBackup(@CurrentUser() user: AuthenticatedUser) {
    return this.businessService.exportBackup(user.businessId, user.memberId);
  }

  @Get('app-release')
  getAppRelease(@CurrentUser() user: AuthenticatedUser) {
    return this.businessService.getAppRelease(user.businessId);
  }

  @Patch('app-release')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  updateAppRelease(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(appReleaseSchema))
    body: z.infer<typeof appReleaseSchema>,
  ) {
    return this.businessService.updateAppRelease(user.businessId, user.memberId, body);
  }

  @Post('restore')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  restoreBackup(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(restoreBackupSchema))
    body: z.infer<typeof restoreBackupSchema>,
  ) {
    return this.businessService.restoreBackup(user.businessId, user.memberId, body);
  }
}
