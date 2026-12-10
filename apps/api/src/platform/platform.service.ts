import {
  ALL_PERMISSIONS,
  computeSubscriptionHealth,
  DEFAULT_ROLE_PERMISSIONS,
  resolveDurationDays,
  ROLE_METADATA,
  USER_ROLES,
  type LicenseBillingCycle,
  type LicensePlanTier,
  type SubscriptionStatus,
} from '@dgyard/shared';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AccountType, UserRoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { LicensingService } from '../licensing/licensing.service';
import { PrismaService } from '../prisma/prisma.service';

const DEFAULT_SEQUENCES = [
  { docType: 'SALES_ORDER', prefix: 'ORD-' },
  { docType: 'SALES_INVOICE', prefix: 'INV-' },
  { docType: 'PAYMENT_RECEIPT', prefix: 'RCP-' },
  { docType: 'PURCHASE_ORDER', prefix: 'PO-' },
  { docType: 'GOODS_RECEIPT', prefix: 'GRN-' },
  { docType: 'PURCHASE_BILL', prefix: 'PB-' },
  { docType: 'PURCHASE_RETURN', prefix: 'PR-' },
  { docType: 'SUPPLIER_PAYMENT', prefix: 'SP-' },
  { docType: 'STOCK_ADJUSTMENT', prefix: 'ADJ-' },
  { docType: 'STOCK_TRANSFER', prefix: 'TRF-' },
  { docType: 'JOURNAL_ENTRY', prefix: 'JV-' },
];

const DEFAULT_UNITS = [
  { name: 'Pieces', shortCode: 'PCS' },
  { name: 'Box', shortCode: 'BOX' },
  { name: 'Dozen', shortCode: 'DOZ' },
  { name: 'Bottle', shortCode: 'BTL' },
  { name: 'Pack', shortCode: 'PKT' },
];

const DEFAULT_COA: Array<{ code: string; name: string; type: AccountType }> = [
  { code: '1001', name: 'Cash in Hand', type: 'ASSET' },
  { code: '1002', name: 'Bank Account', type: 'ASSET' },
  { code: '1100', name: 'Accounts Receivable (Dealers)', type: 'ASSET' },
  { code: '1200', name: 'Inventory Asset', type: 'ASSET' },
  { code: '2100', name: 'Accounts Payable (Suppliers)', type: 'LIABILITY' },
  { code: '2200', name: 'GST Payable / Output Tax', type: 'LIABILITY' },
  { code: '3000', name: 'Owner Capital', type: 'EQUITY' },
  { code: '4000', name: 'Sales Revenue', type: 'INCOME' },
  { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE' },
  { code: '5100', name: 'Operating Expenses', type: 'EXPENSE' },
];

@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly licensingService: LicensingService,
  ) {}

  async getStorefront() {
    const [plans, config] = await Promise.all([
      this.prisma.storefrontPlan.findMany({ orderBy: { planTier: 'asc' } }),
      this.prisma.storefrontConfig.findUnique({ where: { id: 'main' } }),
    ]);

    return {
      plans: plans.map((plan) => ({
        ...plan,
        monthlyPrice: plan.monthlyPrice,
        yearlyPrice: plan.yearlyPrice,
        perpetualPrice: plan.perpetualPrice,
      })),
      config: config ?? {
        id: 'main',
        supportPhone: '8298955009',
        supportEmail: 'info@dgyard.com',
        whatsappPhone: '8298955009',
        upiId: null,
        manualPaymentInstructions: null,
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
    config: {
      supportPhone: string;
      supportEmail: string;
      whatsappPhone: string;
      upiId?: string | null;
      manualPaymentInstructions?: string | null;
    };
  }) {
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
      await tx.storefrontConfig.upsert({
        where: { id: 'main' },
        create: { id: 'main', ...input.config },
        update: input.config,
      });
    });

    return this.getStorefront();
  }

  async createStorefrontOrder(input: {
    customerName: string;
    customerEmail: string;
    customerMobile: string;
    companyName: string;
    planTier: LicensePlanTier;
    billingCycle: 'MONTHLY' | 'YEARLY' | 'PERPETUAL';
    paymentMethod: 'RAZORPAY' | 'MANUAL' | 'WHATSAPP';
  }) {
    const email = input.customerEmail.trim().toLowerCase();
    const [plan, config] = await Promise.all([
      this.prisma.storefrontPlan.findUnique({ where: { planTier: input.planTier } }),
      this.prisma.storefrontConfig.findUnique({ where: { id: 'main' } }),
    ]);
    if (!plan || !plan.isActive) throw new NotFoundException('This plan is not available');

    const baseAmount =
      input.billingCycle === 'MONTHLY'
        ? plan.monthlyPrice
        : input.billingCycle === 'YEARLY'
          ? plan.yearlyPrice
          : plan.perpetualPrice;
    const offerAmount =
      input.billingCycle === 'MONTHLY'
        ? plan.monthlyOfferPrice
        : input.billingCycle === 'YEARLY'
          ? plan.yearlyOfferPrice
          : plan.perpetualOfferPrice;
    const amount = offerAmount ?? baseAmount;
    if (amount <= 0 && input.paymentMethod !== 'WHATSAPP') {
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
          amount: amount * 100,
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

    const order = await this.prisma.storefrontOrder.create({
      data: {
        reference,
        customerName: input.customerName.trim(),
        customerEmail: email,
        customerMobile: input.customerMobile.trim(),
        companyName: input.companyName.trim(),
        planTier: input.planTier,
        billingCycle: input.billingCycle,
        amount,
        paymentMethod: input.paymentMethod,
        status: input.paymentMethod === 'RAZORPAY' ? 'PAYMENT_PENDING' : 'REQUESTED',
        razorpayOrderId,
      },
    });

    const orderMessage = `Hello, I want to purchase D.G.Yard One ${plan.title} (${input.billingCycle}). Reference: ${reference}. Name: ${input.customerName.trim()}, Company: ${input.companyName.trim()}, Email: ${email}, Mobile: ${input.customerMobile.trim()}.`;
    const whatsappNumber = (config?.whatsappPhone || '8298955009').replace(/\D/g, '');

    return {
      id: order.id,
      reference: order.reference,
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
    if (order.status === 'PAID' && order.licenseKeyId) {
      return { success: true, reference: order.reference, licenseIssued: true };
    }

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

    const plan = await this.prisma.storefrontPlan.findUniqueOrThrow({
      where: { planTier: order.planTier },
    });
    const license = await this.issueLicenseForCustomer(
      {
        customerEmail: order.customerEmail,
        planTier: order.planTier,
        billingCycle: order.billingCycle,
        maxUsers: plan.maxUsers,
        maxDevices: plan.maxDevices,
        notes: `Online purchase ${order.reference}`,
      },
      null,
    );
    await this.prisma.storefrontOrder.update({
      where: { id: order.id },
      data: {
        status: 'PAID',
        razorpayPaymentId: input.razorpayPaymentId,
        licenseKeyId: license.id,
      },
    });
    return { success: true, reference: order.reference, licenseKey: license.licenseKey };
  }

  async listStorefrontOrders() {
    return this.prisma.storefrontOrder.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async approveManualStorefrontOrder(orderId: string) {
    const order = await this.prisma.storefrontOrder.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Storefront order not found');
    if (order.paymentMethod === 'RAZORPAY') {
      throw new ConflictException('Razorpay payments must be verified by the payment callback');
    }
    if (order.status === 'PAID' && order.licenseKeyId) return order;
    const plan = await this.prisma.storefrontPlan.findUniqueOrThrow({
      where: { planTier: order.planTier },
    });
    const license = await this.issueLicenseForCustomer(
      {
        customerEmail: order.customerEmail,
        planTier: order.planTier,
        billingCycle: order.billingCycle,
        maxUsers: plan.maxUsers,
        maxDevices: plan.maxDevices,
        notes: `Manual purchase ${order.reference}`,
      },
      null,
    );
    return this.prisma.storefrontOrder.update({
      where: { id: order.id },
      data: { status: 'PAID', licenseKeyId: license.id },
    });
  }

  async getSummary() {
    const [businesses, totalLicenses, activeDevices] = await Promise.all([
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
            deviceActivations: true,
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
      cloudBackupEnabled: b.cloudBackupEnabled,
      subscription: computeSubscriptionHealth({
        planTier: b.planTier,
        billingCycle: b.billingCycle,
        status: b.subscriptionStatus,
        expiresAt: b.subscriptionExpiresAt,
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

    const created = await this.prisma.$transaction(async (tx) => {
      for (const code of ALL_PERMISSIONS) {
        const [moduleName] = code.split(':');
        await tx.permission.upsert({
          where: { code },
          update: { module: moduleName },
          create: { code, module: moduleName, description: code },
        });
      }
      const allDbPerms = await tx.permission.findMany();
      const permIdByCode = new Map(allDbPerms.map((p) => [p.code, p.id]));

      const business = await tx.business.create({
        data: {
          name: input.businessName.trim(),
          legalName: input.legalName?.trim() || input.businessName.trim(),
          tagline: 'CosmoTrack ERP Company Workspace',
          gstin: input.gstin?.trim().toUpperCase() || null,
          phone: cleanMobile,
          email: cleanEmail,
          city: input.city?.trim() || null,
          state: input.state?.trim() || null,
          planTier: input.planTier,
          billingCycle: input.billingCycle,
          subscriptionStatus:
            input.subscriptionStatus ?? (input.billingCycle === 'WEEKLY' ? 'TRIAL' : 'ACTIVE'),
          subscriptionStartsAt: now,
          subscriptionExpiresAt: expiresAt,
          maxUsers,
          maxDevices,
          cloudBackupEnabled: input.planTier !== 'OFFLINE',
          isActive: true,
        },
      });

      const branch = await tx.branch.create({
        data: {
          businessId: business.id,
          code: 'MAIN',
          name: 'Main Branch',
          isDefault: true,
        },
      });

      const godown = await tx.godown.create({
        data: {
          businessId: business.id,
          branchId: branch.id,
          code: 'GDN-01',
          name: 'Main Godown',
          isDefault: true,
        },
      });

      let ownerRoleId = '';
      for (const roleCode of USER_ROLES) {
        const meta = ROLE_METADATA[roleCode];
        const role = await tx.role.create({
          data: {
            businessId: business.id,
            code: roleCode as UserRoleCode,
            name: meta.label,
            description: meta.description,
            isSystem: true,
          },
        });
        if (roleCode === 'OWNER') ownerRoleId = role.id;

        const permIds = DEFAULT_ROLE_PERMISSIONS[roleCode]
          .map((code) => permIdByCode.get(code))
          .filter((id): id is string => Boolean(id));
        if (permIds.length > 0) {
          await tx.rolePermission.createMany({
            data: permIds.map((permissionId) => ({ roleId: role.id, permissionId })),
            skipDuplicates: true,
          });
        }
      }

      await tx.documentSequence.createMany({
        data: DEFAULT_SEQUENCES.map((seq) => ({
          businessId: business.id,
          docType: seq.docType,
          prefix: seq.prefix,
          lastNumber: 0,
        })),
      });

      await tx.unit.createMany({
        data: DEFAULT_UNITS.map((unit) => ({
          businessId: business.id,
          name: unit.name,
          shortCode: unit.shortCode,
        })),
      });

      await tx.chartOfAccount.createMany({
        data: DEFAULT_COA.map((acc) => ({
          businessId: business.id,
          code: acc.code,
          name: acc.name,
          type: acc.type,
          isSystem: true,
        })),
      });

      const profile = await tx.profile.create({
        data: {
          fullName: input.ownerName.trim(),
          mobile: cleanMobile,
          email: cleanEmail,
          passwordHash,
          isPlatformAdmin: false,
          isActive: true,
        },
      });

      await tx.businessMember.create({
        data: {
          businessId: business.id,
          profileId: profile.id,
          roleId: ownerRoleId,
          branchId: branch.id,
          godownId: godown.id,
          employeeCode: 'EMP-001',
          designation: 'Owner',
          isActive: true,
        },
      });

      return { business, profile };
    });

    const license = await this.licensingService.createSignedLicenseRecord({
      businessId: created.business.id,
      businessName: created.business.name,
      planTier: input.planTier,
      billingCycle: input.billingCycle,
      durationDays,
      maxUsers,
      maxDevices,
      boundFingerprint: input.boundFingerprint,
      notes: 'Initial onboarding license',
      createdByProfileId,
      autoActivate: true,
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
      }),
    };
  }

  async listLicenses(businessId?: string) {
    return this.prisma.licenseKey.findMany({
      where: businessId ? { businessId } : undefined,
      include: {
        business: { select: { id: true, name: true } },
        _count: { select: { deviceActivations: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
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
      boundFingerprint?: string;
      notes?: string;
    },
    createdByProfileId: string | null,
  ) {
    const business = await this.prisma.business.findUnique({ where: { id: input.businessId } });
    if (!business) throw new NotFoundException('Company not found');

    return this.licensingService.createSignedLicenseRecord({
      businessId: business.id,
      businessName: business.name,
      planTier: input.planTier,
      billingCycle: input.billingCycle,
      durationDays: input.durationDays,
      maxUsers: input.maxUsers ?? business.maxUsers,
      maxDevices: input.maxDevices ?? business.maxDevices,
      boundFingerprint: input.boundFingerprint,
      notes: input.notes,
      createdByProfileId,
      autoActivate: false,
    });
  }

  async issueLicenseForCustomer(
    input: {
      customerEmail: string;
      planTier: LicensePlanTier;
      billingCycle: LicenseBillingCycle;
      durationDays?: number;
      maxUsers?: number;
      maxDevices?: number;
      boundFingerprint?: string;
      notes?: string;
    },
    createdByProfileId: string | null,
  ) {
    const customerEmail = input.customerEmail.trim().toLowerCase();
    if (!customerEmail) throw new ConflictException('Customer email is required');

    const existingPending = await this.prisma.licenseKey.findFirst({
      where: { boundEmail: customerEmail, status: { in: ['ISSUED', 'ACTIVE'] } },
    });
    if (existingPending) {
      throw new ConflictException('An active or unclaimed license already exists for this email');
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
          'This email is already registered, but has no active owner workspace. Contact support.',
        );
      }

      return this.licensingService.createSignedLicenseRecord({
        businessId: ownerMembership.business.id,
        businessName: ownerMembership.business.name,
        planTier: input.planTier,
        billingCycle: input.billingCycle,
        durationDays: input.durationDays,
        maxUsers: input.maxUsers ?? ownerMembership.business.maxUsers,
        maxDevices: input.maxDevices ?? ownerMembership.business.maxDevices,
        boundFingerprint: input.boundFingerprint,
        notes: input.notes,
        createdByProfileId,
        autoActivate: false,
        boundEmail: customerEmail,
      });
    }

    const randomId = crypto.randomUUID();
    const placeholderMobile = `P${randomId.replace(/-/g, '').slice(0, 19)}`;
    const placeholderPassword = crypto.randomBytes(24).toString('hex');
    const durationDays = resolveDurationDays(input.billingCycle, input.durationDays);
    const maxUsers = input.maxUsers ?? 15;
    const maxDevices = input.maxDevices ?? 1;

    const pending = await this.createTenantBusiness(
      {
        businessName: `Pending Activation - ${customerEmail}`,
        ownerName: 'Pending Customer',
        ownerMobile: placeholderMobile,
        ownerEmail: customerEmail,
        ownerPassword: placeholderPassword,
        planTier: input.planTier,
        billingCycle: input.billingCycle,
        durationDays,
        maxUsers,
        maxDevices,
        boundFingerprint: input.boundFingerprint,
      },
      createdByProfileId,
    );

    const existingLicense = await this.prisma.licenseKey.findFirst({
      where: { businessId: pending.business.id },
      orderBy: { createdAt: 'desc' },
    });
    if (existingLicense) {
      await this.prisma.licenseKey.update({
        where: { id: existingLicense.id },
        data: {
          boundEmail: customerEmail,
          status: 'ISSUED',
          activatedAt: null,
          notes: input.notes ?? 'Customer self-registration license',
        },
      });
    }

    return this.prisma.licenseKey.findFirstOrThrow({
      where: { businessId: pending.business.id, boundEmail: customerEmail },
      orderBy: { createdAt: 'desc' },
    });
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
}
