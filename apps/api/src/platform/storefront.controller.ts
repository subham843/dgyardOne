import { Body, Controller, Get, Post } from '@nestjs/common';
import { LICENSE_PLAN_TIERS } from '@dgyard/shared';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PlatformService } from './platform.service';

const createOrderSchema = z.object({
  customerName: z.string().min(2).max(120),
  customerEmail: z.string().email(),
  customerMobile: z.string().min(8).max(20),
  companyName: z.string().min(2).max(150),
  planTier: z.enum(LICENSE_PLAN_TIERS),
  billingCycle: z.enum(['MONTHLY', 'YEARLY', 'PERPETUAL']),
  paymentMethod: z.enum(['RAZORPAY', 'MANUAL', 'WHATSAPP']),
});

const verifyPaymentSchema = z.object({
  razorpayOrderId: z.string().min(5).max(100),
  razorpayPaymentId: z.string().min(5).max(100),
  razorpaySignature: z.string().length(64),
});

@Controller('storefront')
export class StorefrontController {
  constructor(private readonly platformService: PlatformService) {}

  @Get()
  getPublicStorefront() {
    return this.platformService.getStorefront();
  }

  @Post('orders')
  createOrder(
    @Body(new ZodValidationPipe(createOrderSchema)) body: z.infer<typeof createOrderSchema>,
  ) {
    return this.platformService.createStorefrontOrder(body);
  }

  @Post('payments/verify')
  verifyPayment(
    @Body(new ZodValidationPipe(verifyPaymentSchema)) body: z.infer<typeof verifyPaymentSchema>,
  ) {
    return this.platformService.verifyStorefrontPayment(body);
  }
}
