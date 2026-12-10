import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  LICENSE_BILLING_CYCLES,
  LICENSE_PLAN_TIERS,
  SUBSCRIPTION_STATUSES,
} from '@dgyard/shared';
import { AllowExpiredSubscription } from '../common/decorators/allow-expired-subscription.decorator';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PlatformService } from './platform.service';

const createTenantSchema = z.object({
  businessName: z.string().min(2).max(150),
  legalName: z.string().max(150).optional(),
  gstin: z.string().max(20).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  ownerName: z.string().min(2).max(120),
  ownerMobile: z.string().min(8).max(20),
  ownerEmail: z.string().email().optional().or(z.literal('')),
  ownerPassword: z.string().min(6).max(80),
  planTier: z.enum(LICENSE_PLAN_TIERS),
  billingCycle: z.enum(LICENSE_BILLING_CYCLES),
  durationDays: z.number().int().min(1).max(36500).optional(),
  subscriptionStatus: z.enum(SUBSCRIPTION_STATUSES).optional(),
  maxUsers: z.number().int().min(1).max(1000).optional(),
  maxDevices: z.number().int().min(1).max(500).optional(),
  boundFingerprint: z.string().max(120).optional(),
});

const updateSubscriptionSchema = z.object({
  planTier: z.enum(LICENSE_PLAN_TIERS).optional(),
  billingCycle: z.enum(LICENSE_BILLING_CYCLES).optional(),
  durationDays: z.number().int().min(1).max(36500).optional(),
  subscriptionStatus: z.enum(SUBSCRIPTION_STATUSES).optional(),
  extendFromNow: z.boolean().optional(),
  maxUsers: z.number().int().min(1).max(1000).optional(),
  maxDevices: z.number().int().min(1).max(500).optional(),
});

const issueLicenseSchema = z.object({
  businessId: z.string().uuid(),
  planTier: z.enum(LICENSE_PLAN_TIERS),
  billingCycle: z.enum(LICENSE_BILLING_CYCLES),
  durationDays: z.number().int().min(1).max(36500).optional(),
  maxUsers: z.number().int().min(1).max(1000).optional(),
  maxDevices: z.number().int().min(1).max(500).optional(),
  boundFingerprint: z.string().max(120).optional(),
  notes: z.string().max(300).optional(),
});

const issueCustomerLicenseSchema = z.object({
  customerEmail: z.string().email(),
  planTier: z.enum(LICENSE_PLAN_TIERS),
  billingCycle: z.enum(LICENSE_BILLING_CYCLES),
  durationDays: z.number().int().min(1).max(36500).optional(),
  maxUsers: z.number().int().min(1).max(1000).optional(),
  maxDevices: z.number().int().min(1).max(500).optional(),
  boundFingerprint: z.string().max(120).optional(),
  notes: z.string().max(300).optional(),
});

const storefrontSchema = z.object({
  plans: z.array(
    z.object({
      planTier: z.enum(LICENSE_PLAN_TIERS),
      title: z.string().min(2).max(80),
      description: z.string().max(400),
      monthlyPrice: z.number().int().min(0).max(10000000),
      yearlyPrice: z.number().int().min(0).max(10000000),
      perpetualPrice: z.number().int().min(0).max(10000000),
      monthlyOfferPrice: z.number().int().min(0).max(10000000).nullable().optional(),
      yearlyOfferPrice: z.number().int().min(0).max(10000000).nullable().optional(),
      perpetualOfferPrice: z.number().int().min(0).max(10000000).nullable().optional(),
      offerLabel: z.string().max(100).nullable().optional(),
      features: z.array(z.string().min(1).max(100)).max(12),
      maxUsers: z.number().int().min(1).max(1000),
      maxDevices: z.number().int().min(1).max(500),
      isActive: z.boolean(),
    }),
  ).length(3),
  config: z.object({
    supportPhone: z.string().min(8).max(20),
    supportEmail: z.string().email(),
    whatsappPhone: z.string().min(8).max(20),
    upiId: z.string().max(100).nullable().optional(),
    manualPaymentInstructions: z.string().max(2000).nullable().optional(),
  }),
});

@Controller('platform')
@AllowExpiredSubscription()
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class PlatformController {
  constructor(private readonly platformService: PlatformService) {}

  @Get('summary')
  getSummary() {
    return this.platformService.getSummary();
  }

  @Get('storefront')
  getStorefrontSettings() {
    return this.platformService.getStorefront();
  }

  @Patch('storefront')
  updateStorefrontSettings(
    @Body(new ZodValidationPipe(storefrontSchema)) body: z.infer<typeof storefrontSchema>,
  ) {
    return this.platformService.updateStorefront(body);
  }

  @Get('storefront/orders')
  listStorefrontOrders() {
    return this.platformService.listStorefrontOrders();
  }

  @Patch('storefront/orders/:id/approve')
  approveManualStorefrontOrder(@Param('id') id: string) {
    return this.platformService.approveManualStorefrontOrder(id);
  }

  @Get('businesses')
  listBusinesses(@Query('search') search?: string) {
    return this.platformService.listBusinesses(search);
  }

  @Post('businesses')
  createBusiness(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createTenantSchema)) body: z.infer<typeof createTenantSchema>,
  ) {
    return this.platformService.createTenantBusiness(body, user.profileId);
  }

  @Patch('businesses/:id/subscription')
  updateSubscription(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateSubscriptionSchema))
    body: z.infer<typeof updateSubscriptionSchema>,
  ) {
    return this.platformService.updateBusinessSubscription(id, body);
  }

  @Get('licenses')
  listLicenses(@Query('businessId') businessId?: string) {
    return this.platformService.listLicenses(businessId);
  }

  @Post('licenses/customer')
  issueCustomerLicense(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(issueCustomerLicenseSchema))
    body: z.infer<typeof issueCustomerLicenseSchema>,
  ) {
    return this.platformService.issueLicenseForCustomer(body, user.profileId);
  }

  @Post('licenses')
  issueLicense(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(issueLicenseSchema)) body: z.infer<typeof issueLicenseSchema>,
  ) {
    return this.platformService.issueLicenseForBusiness(body, user.profileId);
  }

  @Patch('licenses/:id/revoke')
  revokeLicense(@Param('id') id: string) {
    return this.platformService.revokeLicense(id);
  }
}
