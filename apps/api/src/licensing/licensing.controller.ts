import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { AllowExpiredSubscription } from '../common/decorators/allow-expired-subscription.decorator';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { LicensingService } from './licensing.service';

const activateLicenseSchema = z.object({
  licenseKey: z.string().min(8).max(4000),
  machineFingerprint: z.string().max(120).optional().nullable(),
  deviceName: z.string().max(120).optional().nullable(),
  platform: z.string().max(40).optional().nullable(),
});

const heartbeatSchema = z.object({
  machineFingerprint: z.string().max(120).optional().nullable(),
  deviceName: z.string().max(120).optional().nullable(),
  platform: z.string().max(40).optional().nullable(),
});

const customerActivationSchema = z.object({
  licenseKey: z.string().min(8).max(4000),
  email: z.string().email(),
  fullName: z.string().min(2).max(120),
  mobile: z.string().min(8).max(20),
  password: z.string().min(6).max(80),
  companyName: z.string().min(2).max(150),
  machineFingerprint: z.string().max(120).optional().nullable(),
  deviceName: z.string().max(120).optional().nullable(),
  platform: z.string().max(40).optional().nullable(),
});

@Controller('licensing')
@AllowExpiredSubscription()
export class LicensingController {
  constructor(private readonly licensingService: LicensingService) {}

  @Post('activate-customer')
  activateCustomer(
    @Body(new ZodValidationPipe(customerActivationSchema))
    body: z.infer<typeof customerActivationSchema>,
  ) {
    return this.licensingService.activateForCustomer(body);
  }

  @Get('public-key')
  async getPublicKey() {
    const publicKeyPem = await this.licensingService.getPublicKeyPem();
    return { publicKeyPem };
  }

  @Get('status')
  @UseGuards(JwtAuthGuard)
  getStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.licensingService.getBusinessLicenseStatus(user.businessId);
  }

  @Post('activate')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  activate(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(activateLicenseSchema))
    body: z.infer<typeof activateLicenseSchema>,
  ) {
    return this.licensingService.activateLicense({
      businessId: user.businessId,
      memberId: user.memberId,
      licenseInput: body.licenseKey,
      machineFingerprint: body.machineFingerprint,
      deviceName: body.deviceName,
      platform: body.platform,
    });
  }

  @Post('heartbeat')
  @UseGuards(JwtAuthGuard)
  heartbeat(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(heartbeatSchema))
    body: z.infer<typeof heartbeatSchema>,
  ) {
    return this.licensingService.heartbeat({
      businessId: user.businessId,
      machineFingerprint: body.machineFingerprint,
      deviceName: body.deviceName,
      platform: body.platform,
    });
  }

  @Post('devices/:id/deactivate')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  deactivateDevice(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.licensingService.deactivateDevice(user.businessId, id);
  }

  @Get('orders')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  listCustomerOrders(@CurrentUser() user: AuthenticatedUser) {
    return this.licensingService.listCustomerOrders(user.businessId);
  }
}
