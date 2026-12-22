import crypto from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import {
  computeSaaSOrderTotals,
  computeSubscriptionHealth,
  resolveDurationDays,
  WEB_SIDEBAR_ITEMS,
  type LicenseBillingCycle,
  type LicensePlanTier,
  type SubscriptionStatus,
} from '@dgyard/shared';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { LicensingService } from '../licensing/licensing.service';
import { provisionWorkspaceInTransaction } from '../licensing/workspace-provisioner';
import { PrismaService } from '../prisma/prisma.service';
import { MailerService } from './mailer.service';

@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly licensingService: LicensingService,
    private readonly mailerService: MailerService,
    @Optional() private readonly authService?: AuthService,
  ) {}

  private buildInvoiceNumber(reference: string): string {
    const ym = new Date().toISOString().slice(0, 7).replace('-', '');
    return `DGY-SAAS-${ym}-${reference.replace(/^DGY-/, '')}`;
  }

  async getStorefront() {
    const [plans, moduleRates, config, mobileReleaseSetting] = await Promise.all([
      this.prisma.storefrontPlan.findMany({ orderBy: { planTier: 'asc' } }),
      this.prisma.storefrontModuleRate.findMany(),
      this.prisma.storefrontConfig.findUnique({ where: { id: 'main' } }),
      this.prisma.appSetting
        .findFirst({
          where: { key: 'MOBILE_APP_RELEASE' },
          orderBy: { updatedAt: 'desc' },
        })
        .catch(() => null),
    ]);
    const moduleRatesByKey = new Map(moduleRates.map((rate) => [rate.moduleKey, rate]));
    const releaseVal = (mobileReleaseSetting?.value ?? {}) as Record<string, unknown>;
    const releaseApkUrl =
      typeof releaseVal.apkUrl === 'string' && releaseVal.apkUrl.trim()
        ? releaseVal.apkUrl.trim()
        : null;

    const baseConfig = config ?? {
      id: 'main',
      supportPhone: '8298955009',
      supportEmail: 'info@dgyard.com',
      whatsappPhone: '8298955009',
      upiId: null,
      manualPaymentInstructions: null,
      vendorLegalName: 'D.G.Yard Solutions',
      vendorGstin: null,
      vendorAddress: null,
      gstPercent: 18,
      windowsDownloadUrl: null,
      androidDownloadUrl: null,
      playStoreUrl: null,
    };

    return {
      plans: plans.map((plan) => ({
        ...plan,
        monthlyPrice: plan.monthlyPrice,
        yearlyPrice: plan.yearlyPrice,
        perpetualPrice: plan.perpetualPrice,
      })),
      moduleRates: WEB_SIDEBAR_ITEMS.map((module) => {
        const rate = moduleRatesByKey.get(module.key);
        return {
          moduleKey: module.key,
          monthlyPrice: rate?.monthlyPrice ?? 0,
          yearlyPrice: rate?.yearlyPrice ?? 0,
          perpetualPrice: rate?.perpetualPrice ?? 0,
          isActive: rate?.isActive ?? true,
        };
      }),
      config: {
        ...baseConfig,
        androidDownloadUrl: baseConfig.androidDownloadUrl || releaseApkUrl,
      },
      razorpayEnabled: Boolean(
        process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET,
      ),
    };
  }

  async updateStorefront(input: {
    plans: Array<{
      planTier: LicensePlanTier;
      title: string;
      description: string;
      monthlyPrice: number;
      yearlyPrice: number;
      perpetualPrice: number;
      monthlyOfferPrice?: number | null;
      yearlyOfferPrice?: number | null;
      perpetualOfferPrice?: number | null;
      offerLabel?: string | null;
      features: string[];
      maxUsers: number;
      maxDevices: number;
      isActive: boolean;
    }>;
    moduleRates?: Array<{
      moduleKey: string;
      monthlyPrice: number;
      yearlyPrice: number;
      perpetualPrice: number;
      isActive: boolean;
    }>;
    config: {
      supportPhone: string;
      supportEmail: string;
      whatsappPhone: string;
      upiId?: string | null;
      manualPaymentInstructions?: string | null;
      vendorLegalName?: string | null;
      vendorGstin?: string | null;
      vendorAddress?: string | null;
      gstPercent?: number;
      windowsDownloadUrl?: string | null;
      androidDownloadUrl?: string | null;
      playStoreUrl?: string | null;
    };
  }) {
    const validModuleKeys = new Set(WEB_SIDEBAR_ITEMS.map((module) => module.key));
    const ratesToSave = (input.moduleRates ?? []).filter((r) => validModuleKeys.has(r.moduleKey));

    await this.prisma.$transaction(async (tx) => {
      for (const plan of input.plans) {
        const prices: Array<[number, number | null | undefined]> = [
          [plan.monthlyPrice, plan.monthlyOfferPrice],
          [plan.yearlyPrice, plan.yearlyOfferPrice],
          [plan.perpetualPrice, plan.perpetualOfferPrice],
        ];
        if (prices.some(([regular, offer]) => offer != null && offer > regular)) {
          throw new ConflictException('An offer price cannot be higher than its regular price');
        }
        await tx.storefrontPlan.upsert({
          where: { planTier: plan.planTier },
          create: plan,
          update: plan,
        });
      }

      for (const rate of ratesToSave) {
        await tx.storefrontModuleRate.upsert({
          where: { moduleKey: rate.moduleKey },
          create: rate,
          update: rate,
        });
      }

      await tx.storefrontConfig.upsert({
        where: { id: 'main' },
        create: { id: 'main', ...input.config },
        update: input.config,
      });
    });

    return this.getStorefront();
  }

  async validateCoupon(code: string) {
    const clean = code.trim().toUpperCase();
    const coupon = await this.prisma.storefrontCoupon.findUnique({ where: { code: clean } });
    if (!coupon || !coupon.isActive) {
      throw new NotFoundException('Coupon code is invalid or inactive');
    }
    if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
      throw new ConflictException('This coupon code has expired');
    }
    return {
      code: coupon.code,
      discountPercent: coupon.discountPercent,
      maxDiscountAmount: coupon.maxDiscountAmount,
    };
  }

  async listCoupons() {
    return this.prisma.storefrontCoupon.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async createCoupon(input: {
    code: string;
    discountPercent: number;
    maxDiscountAmount?: number | null;
    expiresAt?: string | null;
  }) {
    const clean = input.code.trim().toUpperCase();
    const existing = await this.prisma.storefrontCoupon.findUnique({ where: { code: clean } });
    if (existing) throw new ConflictException('Coupon code already exists');
    return this.prisma.storefrontCoupon.create({
      data: {
        code: clean,
        discountPercent: input.discountPercent,
        maxDiscountAmount: input.maxDiscountAmount ?? null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      },
    });
  }

  async toggleCoupon(id: string) {
    const coupon = await this.prisma.storefrontCoupon.findUnique({ where: { id } });
    if (!coupon) throw new NotFoundException('Coupon not found');
    return this.prisma.storefrontCoupon.update({
      where: { id },
      data: { isActive: !coupon.isActive },
    });
  }

  async createStorefrontOrder(input: {
    customerName: string;
    customerEmail: string;
    customerMobile: string;
    companyName: string;
    customerGstin?: string;
    planTier: LicensePlanTier;
    billingCycle: 'MONTHLY' | 'YEARLY' | 'PERPETUAL';
    paymentMethod: 'RAZORPAY' | 'MANUAL' | 'WHATSAPP';
    selectedModules?: string[];
    couponCode?: string;
    utrNumber?: string;
  }) {
    const email = input.customerEmail.trim().toLowerCase();
    const [plan, config, moduleRates] = await Promise.all([
      this.prisma.storefrontPlan.findUnique({ where: { planTier: input.planTier } }),
      this.prisma.storefrontConfig.findUnique({ where: { id: 'main' } }),
      this.prisma.storefrontModuleRate.findMany(),
    ]);
    if (!plan || !plan.isActive) throw new NotFoundException('This plan is not available');

    const cyclePrice = (row: {
      monthlyPrice: number;
      yearlyPrice: number;
      perpetualPrice: number;
    }) =>
      input.billingCycle === 'MONTHLY'
        ? row.monthlyPrice
        : input.billingCycle === 'YEARLY'
          ? row.yearlyPrice
          : row.perpetualPrice;

    const offerAmount =
      input.billingCycle === 'MONTHLY'
        ? plan.monthlyOfferPrice
        : input.billingCycle === 'YEARLY'
          ? plan.yearlyOfferPrice
          : plan.perpetualOfferPrice;
    const planBase = offerAmount ?? cyclePrice(plan);

    const rateByKey = new Map(moduleRates.map((r) => [r.moduleKey, r]));
    const cleanModules = [...new Set(input.selectedModules ?? [])].filter((k) =>
      WEB_SIDEBAR_ITEMS.some((m) => m.key === k),
    );
    const addonBase = cleanModules.reduce((sum, key) => {
      const rate = rateByKey.get(key);
      return rate && rate.isActive ? sum + cyclePrice(rate) : sum;
    }, 0);

    const rawBase = planBase + addonBase;
    let couponDiscountPct = 0;
    let couponMaxDisc: number | null = null;
    let appliedCouponCode: string | null = null;

    if (input.couponCode?.trim()) {
      const coupon = await this.validateCoupon(input.couponCode);
      couponDiscountPct = coupon.discountPercent;
      couponMaxDisc = coupon.maxDiscountAmount;
      appliedCouponCode = coupon.code;
    }

    const totals = computeSaaSOrderTotals({
      baseAmount: rawBase,
      discountPercent: couponDiscountPct,
      maxDiscountAmount: couponMaxDisc,
      gstPercent: config?.gstPercent ?? 18,
    });

    if (totals.totalAmount <= 0 && input.paymentMethod !== 'WHATSAPP') {
      throw new ConflictException('This plan is not priced yet. Please contact sales.');
    }

    const reference = `DGY-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    let razorpayOrderId: string | undefined;

    if (input.paymentMethod === 'RAZORPAY') {
      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      if (!keyId || !keySecret) {
        throw new ConflictException('Online card/UPI checkout is not configured. Choose another option.');
      }

      const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: totals.totalAmount * 100,
          currency: 'INR',
          receipt: reference,
          notes: { customerEmail: email, planTier: input.planTier },
        }),
      });
      if (!response.ok) {
        throw new ConflictException('Payment provider could not start checkout. Please try again.');
      }
      const razorpayOrder = (await response.json()) as { id: string };
      razorpayOrderId = razorpayOrder.id;
    }

    const hasUtr = Boolean(input.utrNumber?.trim());
    const order = await this.prisma.storefrontOrder.create({
      data: {
        reference,
        customerName: input.customerName.trim(),
        customerEmail: email,
        customerMobile: input.customerMobile.trim(),
        companyName: input.companyName.trim(),
        customerGstin: input.customerGstin?.trim().toUpperCase() || null,
        planTier: input.planTier,
        billingCycle: input.billingCycle,
        selectedModules: cleanModules,
        baseAmount: totals.baseAmount,
        discountAmount: totals.discountAmount,
        gstAmount: totals.gstAmount,
        couponCode: appliedCouponCode,
        amount: totals.totalAmount,
        paymentMethod: input.paymentMethod,
        status:
          input.paymentMethod === 'RAZORPAY'
            ? 'PAYMENT_PENDING'
            : hasUtr
              ? 'PAYMENT_SUBMITTED'
              : 'REQUESTED',
        utrNumber: input.utrNumber?.trim() || null,
        razorpayOrderId,
      },
    });

    const orderMessage = `Hello, I want to purchase D.G.Yard One ${plan.title} (${input.billingCycle}) — Total ₹${totals.totalAmount}. Reference: ${reference}. Company: ${input.companyName.trim()}, Email: ${email}, Mobile: ${input.customerMobile.trim()}.`;
    const whatsappNumber = (config?.whatsappPhone || '8298955009').replace(/\D/g, '');

    return {
      id: order.id,
      reference: order.reference,
      baseAmount: order.baseAmount,
      discountAmount: order.discountAmount,
      gstAmount: order.gstAmount,
      amount: order.amount,
      paymentMethod: order.paymentMethod,
      status: order.status,
      razorpayOrderId: order.razorpayOrderId,
      razorpayKeyId: process.env.RAZORPAY_KEY_ID ?? null,
      razorpayEnabled: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
      upiId: config?.upiId ?? null,
      manualPaymentInstructions: config?.manualPaymentInstructions ?? null,
      supportEmail: config?.supportEmail ?? 'info@dgyard.com',
      supportPhone: config?.supportPhone ?? '8298955009',
      whatsappUrl: `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(orderMessage)}`,
      planTitle: plan.title,
    };
  }

  async submitManualUtr(
    reference: string,
    input: { email: string; utrNumber: string; paymentNotes?: string },
  ) {
    const order = await this.prisma.storefrontOrder.findUnique({
      where: { reference: reference.trim().toUpperCase() },
    });
    if (!order || order.customerEmail !== input.email.trim().toLowerCase()) {
      throw new NotFoundException('Order not found for this email and reference');
    }
    if (order.status === 'PAID') {
      return { status: 'PAID', reference: order.reference };
    }
    const updated = await this.prisma.storefrontOrder.update({
      where: { id: order.id },
      data: {
        utrNumber: input.utrNumber.trim(),
        paymentNotes: input.paymentNotes?.trim() || null,
        status: 'PAYMENT_SUBMITTED',
      },
    });
    return {
      status: updated.status,
      reference: updated.reference,
      utrNumber: updated.utrNumber,
    };
  }

  async lookupStorefrontOrder(reference: string, email: string) {
    if (!reference?.trim() || !email?.trim()) {
      throw new BadRequestException('Order reference and email are required');
    }
    const order = await this.prisma.storefrontOrder.findUnique({
      where: { reference: reference.trim().toUpperCase() },
    });
    if (!order || order.customerEmail !== email.trim().toLowerCase()) {
      throw new NotFoundException('No matching order found for this reference & email');
    }

    const [config, license] = await Promise.all([
      this.prisma.storefrontConfig.findUnique({ where: { id: 'main' } }),
      order.licenseKeyId
        ? this.prisma.licenseKey.findUnique({ where: { id: order.licenseKeyId } })
        : Promise.resolve(null),
    ]);

    return {
      order: {
        reference: order.reference,
        invoiceNumber: order.invoiceNumber,
        status: order.status,
        customerName: order.customerName,
        customerEmail: order.customerEmail,
        customerMobile: order.customerMobile,
        companyName: order.companyName,
        customerGstin: order.customerGstin,
        planTier: order.planTier,
        billingCycle: order.billingCycle,
        selectedModules: order.selectedModules,
        baseAmount: order.baseAmount || order.amount,
        discountAmount: order.discountAmount,
        gstAmount: order.gstAmount,
        amount: order.amount,
        paymentMethod: order.paymentMethod,
        utrNumber: order.utrNumber,
        createdAt: order.createdAt,
      },
      vendor: {
        legalName: config?.vendorLegalName || 'D.G.Yard One',
        gstin: config?.vendorGstin || null,
        address: config?.vendorAddress || null,
        supportEmail: config?.supportEmail || 'info@dgyard.com',
        supportPhone: config?.supportPhone || '8298955009',
        gstPercent: config?.gstPercent ?? 18,
      },
      license:
        order.status === 'PAID' && license
          ? {
              licenseKey: license.licenseKey,
              signedToken: license.signedToken,
              expiresAt: license.expiresAt,
              activatedAt: license.activatedAt,
              status: license.status,
            }
          : null,
    };
  }

  private async fulfillPaidOrder(orderId: string, razorpayPaymentId?: string) {
    const order = await this.prisma.storefrontOrder.findUniqueOrThrow({ where: { id: orderId } });
    if (order.status === 'PAID' && order.licenseKeyId) {
      const existing = await this.prisma.licenseKey.findUnique({ where: { id: order.licenseKeyId } });
      return { order, license: existing };
    }

    const plan = await this.prisma.storefrontPlan.findUniqueOrThrow({
      where: { planTier: order.planTier },
    });
    const license = await this.issueLicenseForCustomer(
      {
        customerEmail: order.customerEmail,
        customerName: order.customerName,
        customerMobile: order.customerMobile,
        companyName: order.companyName,
        planTier: order.planTier,
        billingCycle: order.billingCycle,
        maxUsers: plan.maxUsers,
        maxDevices: plan.maxDevices,
        enabledModules: order.selectedModules,
        notes: `Storefront order ${order.reference}`,
      },
      null,
      true,
    );

    const invoiceNumber = order.invoiceNumber || this.buildInvoiceNumber(order.reference);
    const updatedOrder = await this.prisma.storefrontOrder.update({
      where: { id: order.id },
      data: {
        status: 'PAID',
        invoiceNumber,
        ...(razorpayPaymentId ? { razorpayPaymentId } : {}),
        licenseKeyId: license.id,
      },
    });

    if (order.couponCode) {
      await this.prisma.storefrontCoupon.updateMany({
        where: { code: order.couponCode },
        data: { usageCount: { increment: 1 } },
      });
    }

    void this.mailerService.sendLicenseEmail({
      toEmail: order.customerEmail,
      customerName: order.customerName,
      companyName: order.companyName,
      licenseKey: license.licenseKey,
      signedToken: license.signedToken,
      planTier: license.planTier,
      billingCycle: license.billingCycle,
      expiresAt: license.expiresAt ? license.expiresAt.toISOString() : null,
      invoiceNumber,
      totalAmountInr: order.amount,
    });

    return { order: updatedOrder, license };
  }

  async verifyStorefrontPayment(input: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) throw new ConflictException('Online payments are not configured');

    const order = await this.prisma.storefrontOrder.findUnique({
      where: { razorpayOrderId: input.razorpayOrderId },
    });
    if (!order) throw new NotFoundException('Payment order not found');

    const expected = crypto
      .createHmac('sha256', keySecret)
      .update(`${input.razorpayOrderId}|${input.razorpayPaymentId}`)
      .digest('hex');
    const actualBuffer = Buffer.from(input.razorpaySignature);
    const expectedBuffer = Buffer.from(expected);
    if (
      actualBuffer.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(actualBuffer, expectedBuffer)
    ) {
      throw new ConflictException('Payment signature verification failed');
    }

    const paymentResponse = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(input.razorpayPaymentId)}`,
      {
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
        },
      },
    );
    if (!paymentResponse.ok) throw new ConflictException('Could not verify payment with provider');
    const payment = (await paymentResponse.json()) as {
      order_id: string;
      status: string;
      amount: number;
      currency: string;
    };
    if (
      payment.order_id !== input.razorpayOrderId ||
      payment.status !== 'captured' ||
      payment.amount !== order.amount * 100 ||
      payment.currency !== 'INR'
    ) {
      throw new ConflictException('Payment is not captured or does not match the order');
    }

    const { order: paidOrder, license } = await this.fulfillPaidOrder(
      order.id,
      input.razorpayPaymentId,
    );
    return {
      success: true,
      reference: paidOrder.reference,
      invoiceNumber: paidOrder.invoiceNumber,
      licenseKey: license?.licenseKey,
    };
  }

  async handleRazorpayWebhook(signature: string | undefined, body: unknown) {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret || !signature) {
      throw new ConflictException('Webhook secret or signature missing');
    }
    const rawJson = JSON.stringify(body ?? {});
    const expected = crypto.createHmac('sha256', webhookSecret).update(rawJson).digest('hex');
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      throw new ConflictException('Invalid Razorpay webhook signature');
    }

    const payload = body as {
      event?: string;
      payload?: {
        payment?: { entity?: { id?: string; order_id?: string; status?: string } };
      };
    };
    const event = payload?.event;
    const entity = payload?.payload?.payment?.entity;
    if ((event === 'payment.captured' || event === 'order.paid') && entity?.order_id && entity?.id) {
      const order = await this.prisma.storefrontOrder.findUnique({
        where: { razorpayOrderId: entity.order_id },
      });
      if (order && order.status !== 'PAID') {
        await this.fulfillPaidOrder(order.id, entity.id);
      }
    }
    return { received: true };
  }

  async createTrialWorkspace(input: {
    customerName: string;
    customerEmail: string;
    customerMobile: string;
    companyName: string;
    password: string;
    planTier?: LicensePlanTier;
  }) {
    const email = input.customerEmail.trim().toLowerCase();
    const mobile = input.customerMobile.trim();

    const [existingMob, existingEmail] = await Promise.all([
      this.prisma.profile.findUnique({ where: { mobile } }),
      this.prisma.profile.findUnique({ where: { email } }),
    ]);
    if (existingMob) throw new ConflictException('Mobile number is already registered. Sign in directly.');
    if (existingEmail) throw new ConflictException('Email is already registered. Sign in directly.');

    const res = await this.createTenantBusiness(
      {
        businessName: input.companyName.trim(),
        ownerName: input.customerName.trim(),
        ownerMobile: mobile,
        ownerEmail: email,
        ownerPassword: input.password,
        planTier: input.planTier ?? 'CLOUD',
        billingCycle: 'WEEKLY',
        durationDays: 7,
        subscriptionStatus: 'TRIAL',
        maxUsers: 5,
        maxDevices: 2,
      },
      null,
    );

    void this.mailerService.sendLicenseEmail({
      toEmail: email,
      customerName: input.customerName.trim(),
      companyName: res.business.name,
      licenseKey: res.license.licenseKey,
      signedToken: res.license.signedToken,
      planTier: res.license.planTier,
      billingCycle: 'WEEKLY',
      expiresAt: res.license.expiresAt ? res.license.expiresAt.toISOString() : null,
    });

    return {
      trialStarted: true,
      businessName: res.business.name,
      email,
      mobile,
      licenseKey: res.license.licenseKey,
      signedToken: res.license.signedToken,
      expiresAt: res.license.expiresAt,
    };
  }

  async listStorefrontOrders() {
    return this.prisma.storefrontOrder.findMany({
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
  }

  async approveManualStorefrontOrder(orderId: string) {
    const order = await this.prisma.storefrontOrder.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Storefront order not found');
    if (order.paymentMethod === 'RAZORPAY') {
      throw new ConflictException('Razorpay payments must be verified by the payment callback');
    }
    const { order: paidOrder } = await this.fulfillPaidOrder(order.id);
    return paidOrder;
  }

  async getSummary() {
    const [businesses, totalLicenses, activeDevices, paidOrders, pendingOrdersCount] =
      await Promise.all([
        this.prisma.business.findMany({
          select: {
            id: true,
            planTier: true,
            billingCycle: true,
            subscriptionStatus: true,
            subscriptionExpiresAt: true,
          },
        }),
        this.prisma.licenseKey.count(),
        this.prisma.licenseDeviceActivation.count({ where: { isActive: true } }),
        this.prisma.storefrontOrder.aggregate({
          where: { status: 'PAID' },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.storefrontOrder.count({
          where: { status: { in: ['REQUESTED', 'PAYMENT_SUBMITTED'] } },
        }),
      ]);

    let activeCount = 0;
    let expiringSoonCount = 0;
    let blockedCount = 0;
    let cloudCount = 0;
    let offlineCount = 0;

    for (const b of businesses) {
      const health = computeSubscriptionHealth({
        planTier: b.planTier,
        billingCycle: b.billingCycle,
        status: b.subscriptionStatus,
        expiresAt: b.subscriptionExpiresAt,
      });
      if (health.isBlocked) blockedCount++;
      else activeCount++;
      if (health.isExpiringSoon) expiringSoonCount++;
      if (health.cloudAllowed) cloudCount++;
      else offlineCount++;
    }

    return {
      totalCompanies: businesses.length,
      activeCount,
      expiringSoonCount,
      blockedCount,
      cloudCount,
      offlineCount,
      totalLicenses,
      activeDevices,
      totalRevenueInr: paidOrders._sum.amount ?? 0,
      paidOrdersCount: paidOrders._count,
      pendingOrdersCount,
    };
  }

  async listBusinesses(search?: string) {
    const clean = search?.trim();
    const businesses = await this.prisma.business.findMany({
      where: clean
        ? {
            OR: [
              { name: { contains: clean, mode: 'insensitive' } },
              { gstin: { contains: clean, mode: 'insensitive' } },
              { phone: { contains: clean, mode: 'insensitive' } },
              { email: { contains: clean, mode: 'insensitive' } },
            ],
          }
        : undefined,
      include: {
        _count: {
          select: {
            members: true,
            salesInvoices: true,
            deviceActivations: { where: { isActive: true } },
          },
        },
        licenseKeys: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return businesses.map((b) => ({
      id: b.id,
      name: b.name,
      gstin: b.gstin,
      phone: b.phone,
      email: b.email,
      city: b.city,
      state: b.state,
      isActive: b.isActive,
      createdAt: b.createdAt,
      maxUsers: b.maxUsers,
      maxDevices: b.maxDevices,
      enabledModules: b.enabledModules,
      cloudBackupEnabled: b.cloudBackupEnabled,
      subscription: computeSubscriptionHealth({
        planTier: b.planTier,
        billingCycle: b.billingCycle,
        status: b.subscriptionStatus,
        expiresAt: b.subscriptionExpiresAt,
        enabledModules: b.enabledModules,
      }),
      counts: {
        members: b._count.members,
        invoices: b._count.salesInvoices,
        devices: b._count.deviceActivations,
      },
      latestLicense: b.licenseKeys[0]
        ? {
            id: b.licenseKeys[0].id,
            licenseKey: b.licenseKeys[0].licenseKey,
            signedToken: b.licenseKeys[0].signedToken,
            status: b.licenseKeys[0].status,
            planTier: b.licenseKeys[0].planTier,
            billingCycle: b.licenseKeys[0].billingCycle,
            expiresAt: b.licenseKeys[0].expiresAt,
          }
        : null,
    }));
  }

  async createTenantBusiness(
    input: {
      businessName: string;
      legalName?: string;
      gstin?: string;
      city?: string;
      state?: string;
      ownerName: string;
      ownerMobile: string;
      ownerEmail?: string;
      ownerPassword: string;
      planTier: LicensePlanTier;
      billingCycle: LicenseBillingCycle;
      durationDays?: number;
      subscriptionStatus?: SubscriptionStatus;
      maxUsers?: number;
      maxDevices?: number;
      enabledModules?: string[];
      boundFingerprint?: string;
    },
    createdByProfileId: string | null,
  ) {
    const cleanMobile = input.ownerMobile.trim();
    const cleanEmail = input.ownerEmail?.trim().toLowerCase() || null;

    const existingMobile = await this.prisma.profile.findUnique({ where: { mobile: cleanMobile } });
    if (existingMobile) {
      throw new ConflictException(
        'Owner mobile number already registered. Use another mobile number for the new company.',
      );
    }
    if (cleanEmail) {
      const existingEmail = await this.prisma.profile.findUnique({ where: { email: cleanEmail } });
      if (existingEmail) {
        throw new ConflictException('Owner email already registered.');
      }
    }

    const durationDays = resolveDurationDays(input.billingCycle, input.durationDays);
    const now = new Date();
    const expiresAt =
      input.billingCycle === 'PERPETUAL'
        ? null
        : new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);
    const maxUsers = input.maxUsers ?? (input.planTier === 'OFFLINE' ? 5 : 15);
    const maxDevices = input.maxDevices ?? (input.planTier === 'OFFLINE' ? 1 : 5);
    const passwordHash = await bcrypt.hash(input.ownerPassword, 12);

    const created = await this.prisma.$transaction((tx) =>
      provisionWorkspaceInTransaction(tx, {
        businessName: input.businessName,
        legalName: input.legalName,
        gstin: input.gstin,
        city: input.city,
        state: input.state,
        ownerName: input.ownerName,
        ownerMobile: cleanMobile,
        ownerEmail: cleanEmail,
        passwordHash,
        planTier: input.planTier,
        billingCycle: input.billingCycle,
        subscriptionStatus:
          input.subscriptionStatus ?? (input.billingCycle === 'WEEKLY' ? 'TRIAL' : 'ACTIVE'),
        subscriptionStartsAt: now,
        subscriptionExpiresAt: expiresAt,
        maxUsers,
        maxDevices,
        enabledModules: input.enabledModules ?? [],
      }),
    );

    const license = await this.licensingService.createSignedLicenseRecord({
      businessId: created.business.id,
      businessName: created.business.name,
      planTier: input.planTier,
      billingCycle: input.billingCycle,
      durationDays,
      maxUsers,
      maxDevices,
      enabledModules: input.enabledModules,
      boundFingerprint: input.boundFingerprint,
      notes: 'Initial onboarding license',
      createdByProfileId,
      autoActivate: true,
      boundEmail: cleanEmail,
      customerName: created.profile.fullName,
      customerMobile: created.profile.mobile,
      customerCompanyName: created.business.name,
    });

    return {
      business: created.business,
      owner: {
        fullName: created.profile.fullName,
        mobile: created.profile.mobile,
        email: created.profile.email,
      },
      license,
    };
  }

  async updateBusinessSubscription(
    businessId: string,
    input: {
      planTier?: LicensePlanTier;
      billingCycle?: LicenseBillingCycle;
      durationDays?: number;
      subscriptionStatus?: SubscriptionStatus;
      extendFromNow?: boolean;
      maxUsers?: number;
      maxDevices?: number;
      enabledModules?: string[];
    },
  ) {
    const existing = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!existing) throw new NotFoundException('Company not found');

    const nextPlanTier = input.planTier ?? existing.planTier;
    const nextBillingCycle = input.billingCycle ?? existing.billingCycle;
    let nextExpiresAt = existing.subscriptionExpiresAt;

    if (input.billingCycle === 'PERPETUAL') {
      nextExpiresAt = null;
    } else if (input.extendFromNow || input.durationDays || input.billingCycle) {
      const days = resolveDurationDays(nextBillingCycle, input.durationDays);
      const baseMs =
        !input.extendFromNow &&
        existing.subscriptionExpiresAt &&
        existing.subscriptionExpiresAt.getTime() > Date.now()
          ? existing.subscriptionExpiresAt.getTime()
          : Date.now();
      nextExpiresAt = new Date(baseMs + days * 24 * 60 * 60 * 1000);
    }

    const updated = await this.prisma.business.update({
      where: { id: businessId },
      data: {
        planTier: nextPlanTier,
        billingCycle: nextBillingCycle,
        subscriptionStatus: input.subscriptionStatus ?? existing.subscriptionStatus,
        subscriptionExpiresAt: nextExpiresAt,
        maxUsers: input.maxUsers ?? existing.maxUsers,
        maxDevices: input.maxDevices ?? existing.maxDevices,
        enabledModules: input.enabledModules ?? existing.enabledModules,
        cloudBackupEnabled: nextPlanTier !== 'OFFLINE',
      },
    });

    return {
      id: updated.id,
      name: updated.name,
      subscription: computeSubscriptionHealth({
        planTier: updated.planTier,
        billingCycle: updated.billingCycle,
        status: updated.subscriptionStatus,
        expiresAt: updated.subscriptionExpiresAt,
        enabledModules: updated.enabledModules,
      }),
    };
  }

  async listDevices(businessId?: string) {
    return this.prisma.licenseDeviceActivation.findMany({
      where: businessId ? { businessId } : undefined,
      include: {
        business: { select: { id: true, name: true } },
        licenseKey: { select: { id: true, licenseKey: true, planTier: true } },
      },
      orderBy: { lastVerifiedAt: 'desc' },
      take: 150,
    });
  }

  async deactivateDeviceByAdmin(deviceId: string) {
    const dev = await this.prisma.licenseDeviceActivation.findUnique({
      where: { id: deviceId },
      include: { licenseKey: true },
    });
    if (!dev) throw new NotFoundException('Device activation record not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.licenseDeviceActivation.update({
        where: { id: dev.id },
        data: { isActive: false },
      });
      if (dev.licenseKey.boundFingerprint === dev.machineFingerprint) {
        await tx.licenseKey.update({
          where: { id: dev.licenseKeyId },
          data: { boundFingerprint: null },
        });
      }
    });
    return { deactivated: true };
  }

  async listLicenses(businessId?: string) {
    return this.prisma.licenseKey.findMany({
      where: businessId ? { businessId } : undefined,
      include: {
        business: { select: { id: true, name: true } },
        _count: { select: { deviceActivations: { where: { isActive: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
  }

  async issueLicenseForBusiness(
    input: {
      businessId: string;
      planTier: LicensePlanTier;
      billingCycle: LicenseBillingCycle;
      durationDays?: number;
      maxUsers?: number;
      maxDevices?: number;
      enabledModules?: string[];
      boundFingerprint?: string;
      notes?: string;
    },
    createdByProfileId: string | null,
  ) {
    const business = await this.prisma.business.findUnique({ where: { id: input.businessId } });
    if (!business) throw new NotFoundException('Company not found');

    const record = await this.licensingService.createSignedLicenseRecord({
      businessId: business.id,
      businessName: business.name,
      planTier: input.planTier,
      billingCycle: input.billingCycle,
      durationDays: input.durationDays,
      maxUsers: input.maxUsers ?? business.maxUsers,
      maxDevices: input.maxDevices ?? business.maxDevices,
      enabledModules: input.enabledModules ?? business.enabledModules,
      boundFingerprint: input.boundFingerprint,
      notes: input.notes,
      createdByProfileId,
      autoActivate: false,
      boundEmail: business.email,
      customerCompanyName: business.name,
    });

    if (business.email) {
      void this.mailerService.sendLicenseEmail({
        toEmail: business.email,
        companyName: business.name,
        licenseKey: record.licenseKey,
        signedToken: record.signedToken,
        planTier: record.planTier,
        billingCycle: record.billingCycle,
        expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
      });
    }

    return record;
  }

  async issueLicenseForCustomer(
    input: {
      customerEmail: string;
      customerName?: string;
      customerMobile?: string;
      companyName?: string;
      planTier: LicensePlanTier;
      billingCycle: LicenseBillingCycle;
      durationDays?: number;
      maxUsers?: number;
      maxDevices?: number;
      enabledModules?: string[];
      boundFingerprint?: string;
      notes?: string;
    },
    createdByProfileId: string | null,
    skipAutoEmail = false,
  ) {
    const customerEmail = input.customerEmail.trim().toLowerCase();
    if (!customerEmail) throw new ConflictException('Customer email is required');

    const existingPending = await this.prisma.licenseKey.findFirst({
      where: { boundEmail: customerEmail, status: 'ISSUED', activatedAt: null },
    });
    if (existingPending) {
      throw new ConflictException(
        `An unclaimed license (${existingPending.licenseKey}) already exists for this email.`,
      );
    }

    const existingProfile = await this.prisma.profile.findUnique({ where: { email: customerEmail } });
    if (existingProfile) {
      const ownerMembership = await this.prisma.businessMember.findFirst({
        where: {
          profileId: existingProfile.id,
          isActive: true,
          role: { code: 'OWNER' },
          business: { isActive: true },
        },
        include: { business: true },
      });
      if (!ownerMembership) {
        throw new ConflictException(
          'This email is already registered without an active owner workspace. Contact support.',
        );
      }

      const rec = await this.licensingService.createSignedLicenseRecord({
        businessId: ownerMembership.business.id,
        businessName: ownerMembership.business.name,
        planTier: input.planTier,
        billingCycle: input.billingCycle,
        durationDays: input.durationDays,
        maxUsers: input.maxUsers ?? ownerMembership.business.maxUsers,
        maxDevices: input.maxDevices ?? ownerMembership.business.maxDevices,
        enabledModules: input.enabledModules ?? ownerMembership.business.enabledModules,
        boundFingerprint: input.boundFingerprint,
        notes: input.notes,
        createdByProfileId,
        autoActivate: false,
        boundEmail: customerEmail,
        customerName: input.customerName ?? existingProfile.fullName,
        customerMobile: input.customerMobile ?? existingProfile.mobile,
        customerCompanyName: ownerMembership.business.name,
      });

      if (!skipAutoEmail) {
        void this.mailerService.sendLicenseEmail({
          toEmail: customerEmail,
          customerName: input.customerName ?? existingProfile.fullName,
          companyName: ownerMembership.business.name,
          licenseKey: rec.licenseKey,
          signedToken: rec.signedToken,
          planTier: rec.planTier,
          billingCycle: rec.billingCycle,
          expiresAt: rec.expiresAt ? rec.expiresAt.toISOString() : null,
        });
      }
      return rec;
    }

    const cleanCompany = input.companyName?.trim() || `${customerEmail} Workspace`;
    const rec = await this.licensingService.createSignedLicenseRecord({
      businessId: null,
      businessName: cleanCompany,
      planTier: input.planTier,
      billingCycle: input.billingCycle,
      durationDays: input.durationDays,
      maxUsers: input.maxUsers ?? (input.planTier === 'OFFLINE' ? 5 : 15),
      maxDevices: input.maxDevices ?? (input.planTier === 'OFFLINE' ? 1 : 5),
      enabledModules: input.enabledModules ?? [],
      boundFingerprint: input.boundFingerprint,
      notes: input.notes ?? 'Customer self-registration license',
      createdByProfileId,
      autoActivate: false,
      boundEmail: customerEmail,
      customerName: input.customerName,
      customerMobile: input.customerMobile,
      customerCompanyName: input.companyName,
    });

    if (!skipAutoEmail) {
      void this.mailerService.sendLicenseEmail({
        toEmail: customerEmail,
        customerName: input.customerName,
        companyName: input.companyName,
        licenseKey: rec.licenseKey,
        signedToken: rec.signedToken,
        planTier: rec.planTier,
        billingCycle: rec.billingCycle,
        expiresAt: rec.expiresAt ? rec.expiresAt.toISOString() : null,
      });
    }

    return rec;
  }

  async resendLicenseEmail(licenseId: string) {
    const lic = await this.prisma.licenseKey.findUnique({
      where: { id: licenseId },
      include: { business: { select: { name: true, email: true } } },
    });
    if (!lic) throw new NotFoundException('License key not found');
    const targetEmail = lic.boundEmail || lic.business?.email;
    if (!targetEmail) {
      throw new BadRequestException('No email address bound to this license key');
    }

    const res = await this.mailerService.sendLicenseEmail({
      toEmail: targetEmail,
      customerName: lic.customerName,
      companyName: lic.business?.name || lic.customerCompanyName,
      licenseKey: lic.licenseKey,
      signedToken: lic.signedToken,
      planTier: lic.planTier,
      billingCycle: lic.billingCycle,
      expiresAt: lic.expiresAt ? lic.expiresAt.toISOString() : null,
    });
    return { email: targetEmail, ...res };
  }

  async revokeLicense(licenseId: string) {
    const license = await this.prisma.licenseKey.findUnique({ where: { id: licenseId } });
    if (!license) throw new NotFoundException('License key not found');

    await this.prisma.$transaction([
      this.prisma.licenseKey.update({
        where: { id: licenseId },
        data: { status: 'REVOKED' },
      }),
      this.prisma.licenseDeviceActivation.updateMany({
        where: { licenseKeyId: licenseId },
        data: { isActive: false },
      }),
    ]);

    return { success: true };
  }

  async listBusinessMembers(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true, name: true, city: true, state: true, gstin: true },
    });
    if (!business) throw new NotFoundException('Company not found');

    const members = await this.prisma.businessMember.findMany({
      where: { businessId },
      include: {
        profile: {
          select: {
            id: true,
            fullName: true,
            mobile: true,
            email: true,
            isActive: true,
            lastLoginAt: true,
          },
        },
        role: { select: { code: true, name: true } },
        branch: { select: { id: true, name: true, code: true } },
        godown: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ isActive: 'desc' }, { joinedAt: 'asc' }],
    });

    const sorted = [...members].sort((a, b) => {
      if (a.role.code === 'OWNER' && b.role.code !== 'OWNER') return -1;
      if (b.role.code === 'OWNER' && a.role.code !== 'OWNER') return 1;
      return a.profile.fullName.localeCompare(b.profile.fullName);
    });

    return {
      business,
      members: sorted.map((m) => ({
        memberId: m.id,
        profileId: m.profile.id,
        fullName: m.profile.fullName,
        mobile: m.profile.mobile,
        email: m.profile.email,
        roleCode: m.role.code,
        roleName: m.role.name,
        branchName: m.branch?.name ?? null,
        godownName: m.godown?.name ?? null,
        isActive: m.isActive && m.profile.isActive,
        lastLoginAt: m.profile.lastLoginAt,
      })),
    };
  }

  async impersonateMember(params: {
    businessId: string;
    memberId?: string;
    adminProfileId: string;
    adminMobile: string;
    deviceName?: string;
    platform?: string;
    ipAddress?: string;
  }) {
    if (!this.authService) {
      throw new BadRequestException('AuthService is unavailable for impersonation');
    }
    return this.authService.issueImpersonatedSession(params);
  }
}
