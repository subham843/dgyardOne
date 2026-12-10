import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { LICENSE_PLAN_TIERS } from '@dgyard/shared';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PlatformService } from './platform.service';

const createOrderSchema = z.object({
  customerName: z.string().min(2).max(120),
  customerEmail: z.string().email(),
  customerMobile: z.string().min(8).max(20),
  companyName: z.string().min(2).max(150),
  customerGstin: z.string().max(20).optional(),
  planTier: z.enum(LICENSE_PLAN_TIERS),
  billingCycle: z.enum(['MONTHLY', 'YEARLY', 'PERPETUAL']),
  paymentMethod: z.enum(['RAZORPAY', 'MANUAL', 'WHATSAPP']),
  selectedModules: z.array(z.string().max(80)).max(40).optional(),
  couponCode: z.string().max(40).optional(),
  utrNumber: z.string().max(80).optional(),
});

const validateCouponSchema = z.object({
  code: z.string().min(2).max(40),
});

const submitUtrSchema = z.object({
  email: z.string().email(),
  utrNumber: z.string().min(4).max(80),
  paymentNotes: z.string().max(400).optional(),
});

const verifyPaymentSchema = z.object({
  razorpayOrderId: z.string().min(5).max(100),
  razorpayPaymentId: z.string().min(5).max(100),
  razorpaySignature: z.string().length(64),
});

const trialSchema = z.object({
  customerName: z.string().min(2).max(120),
  customerEmail: z.string().email(),
  customerMobile: z.string().min(8).max(20),
  companyName: z.string().min(2).max(150),
  password: z.string().min(6).max(80),
  planTier: z.enum(LICENSE_PLAN_TIERS).optional(),
});

@Controller('storefront')
export class StorefrontController {
  constructor(private readonly platformService: PlatformService) {}

  @Get()
  getPublicStorefront() {
    return this.platformService.getStorefront();
  }

  @Post('validate-coupon')
  validateCoupon(
    @Body(new ZodValidationPipe(validateCouponSchema)) body: z.infer<typeof validateCouponSchema>,
  ) {
    return this.platformService.validateCoupon(body.code);
  }

  @Post('orders')
  createOrder(
    @Body(new ZodValidationPipe(createOrderSchema)) body: z.infer<typeof createOrderSchema>,
  ) {
    return this.platformService.createStorefrontOrder(body);
  }

  @Post('orders/:reference/utr')
  submitOrderUtr(
    @Param('reference') reference: string,
    @Body(new ZodValidationPipe(submitUtrSchema)) body: z.infer<typeof submitUtrSchema>,
  ) {
    return this.platformService.submitManualUtr(reference, body);
  }

  @Get('orders/lookup')
  lookupOrder(@Query('reference') reference: string, @Query('email') email: string) {
    return this.platformService.lookupStorefrontOrder(reference, email);
  }

  @Post('payments/verify')
  verifyPayment(
    @Body(new ZodValidationPipe(verifyPaymentSchema)) body: z.infer<typeof verifyPaymentSchema>,
  ) {
    return this.platformService.verifyStorefrontPayment(body);
  }

  @Post('payments/webhook')
  razorpayWebhook(
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Body() body: unknown,
  ) {
    return this.platformService.handleRazorpayWebhook(signature, body);
  }

  @Post('trial')
  startTrial(@Body(new ZodValidationPipe(trialSchema)) body: z.infer<typeof trialSchema>) {
    return this.platformService.createTrialWorkspace(body);
  }
}
