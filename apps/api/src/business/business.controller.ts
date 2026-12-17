import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { INDUSTRY_PROFILES, PERMISSIONS } from '@dgyard/shared';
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
  industryType: z.enum(INDUSTRY_PROFILES).optional(),
  applyIndustryPreset: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
  workingHoursStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  workingHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  photoRetentionDays: z.number().int().min(7).max(365).optional(),
  enableBatchNumber: z.boolean().optional(),
  enableMfgDate: z.boolean().optional(),
  enableExpiryDate: z.boolean().optional(),
  enableVariantMatrix: z.boolean().optional(),
  enableSerialTracking: z.boolean().optional(),
  enableMultiUom: z.boolean().optional(),
  enableBomProduction: z.boolean().optional(),
  upiId: z.string().max(120).nullable().optional(),
  upiPayeeName: z.string().max(120).nullable().optional(),
  defaultTdsPercent: z.number().min(0).max(30).optional(),
  defaultTcsPercent: z.number().min(0).max(30).optional(),
  gstScheme: z.enum(['REGULAR', 'COMPOSITION', 'UNREGISTERED']).optional(),
  compositionRatePercent: z.number().min(0).max(20).optional(),
  creditLimitMode: z.enum(['WARN', 'BLOCK']).optional(),
  defaultDueDays: z.number().int().min(0).max(365).optional(),
  overdueInterestPercent: z.number().min(0).max(60).optional(),
  autoRemindEnabled: z.boolean().optional(),
  einvoiceEnabled: z.boolean().optional(),
  gstPortalGspProvider: z.string().max(100).nullable().optional(),
  gstPortalUsername: z.string().max(120).nullable().optional(),
  baseCurrency: z.string().min(3).max(6).optional(),
  loyaltyPointsPer100: z.number().int().min(0).max(100).optional(),
  loyaltyRedeemValue: z.number().min(0.1).max(100).optional(),
  signatureDataUrl: z.string().max(750000).nullable().optional(),
  stampDataUrl: z.string().max(750000).nullable().optional(),
  paymentQrDataUrl: z.string().max(750000).nullable().optional(),
  digitalSignatureEnabled: z.boolean().optional(),
  signatoryName: z.string().max(120).nullable().optional(),
  signatoryDesignation: z.string().max(120).nullable().optional(),
  defaultPrintFormat: z.enum(['CLASSIC', 'MODERN', 'COMPACT']).optional(),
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
  mode: z.enum(['PREVIEW', 'MERGE', 'FULL_RESTORE']),
  backup: z.record(z.string(), z.unknown()).optional(),
  encryptedText: z.string().optional(),
  password: z.string().max(120).optional(),
});

const createCloudBackupSchema = z.object({
  label: z.string().max(120).optional(),
  note: z.string().max(300).optional(),
});

const restoreCloudBackupSchema = z.object({
  mode: z.enum(['PREVIEW', 'MERGE', 'FULL_RESTORE']),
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
  @AllowExpiredSubscription()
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

  @Get('backup/encrypted')
  @AllowExpiredSubscription()
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  exportEncryptedBackup(
    @CurrentUser() user: AuthenticatedUser,
    @Query('password') password?: string,
  ) {
    return this.businessService.exportEncryptedBackup(user.businessId, user.memberId, password);
  }

  @Get('backup/cloud')
  @RequirePermissions(PERMISSIONS.SETTINGS_VIEW)
  listCloudBackups(@CurrentUser() user: AuthenticatedUser) {
    return this.businessService.listCloudBackups(user.businessId);
  }

  @Post('backup/cloud')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  createCloudBackup(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCloudBackupSchema))
    body: z.infer<typeof createCloudBackupSchema>,
  ) {
    return this.businessService.createCloudBackup(user.businessId, user.memberId, body);
  }

  @Get('backup/cloud/:id')
  @AllowExpiredSubscription()
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  downloadCloudBackup(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.businessService.getCloudBackupPayload(user.businessId, id);
  }

  @Post('backup/cloud/:id/restore')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  restoreCloudBackup(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(restoreCloudBackupSchema))
    body: z.infer<typeof restoreCloudBackupSchema>,
  ) {
    return this.businessService.restoreCloudBackup(
      user.businessId,
      user.memberId,
      id,
      body.mode,
    );
  }

  @Delete('backup/cloud/:id')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  deleteCloudBackup(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.businessService.deleteCloudBackup(user.businessId, id);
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
    if (!user.isPlatformAdmin) {
      throw new ForbiddenException('Only Platform Super Admin can publish global mobile app updates');
    }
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
