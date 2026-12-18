import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { OrderStatus, type Prisma } from '@prisma/client';
import {
  applyBillDiscount,
  calculateLineTotals,
  isInterStateSupply,
  PERMISSIONS,
  splitGstAmount,
} from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { SequenceService } from '../common/services/sequence.service';
import { allocateFefoBatches } from '../inventory/fefo-allocator';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequenceService: SequenceService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private async resolveBranchId(businessId: string, preferred?: string | null): Promise<string> {
    if (preferred) {
      const b = await this.prisma.branch.findFirst({ where: { id: preferred, businessId } });
      if (b) return b.id;
    }
    const def = await this.prisma.branch.findFirst({ where: { businessId, isDefault: true } });
    if (!def) throw new BadRequestException('No default branch configured');
    return def.id;
  }

  private async resolveGodownId(businessId: string, preferred?: string | null): Promise<string> {
    if (preferred) {
      const g = await this.prisma.godown.findFirst({ where: { id: preferred, businessId } });
      if (g) return g.id;
    }
    const def = await this.prisma.godown.findFirst({ where: { businessId, isDefault: true } });
    if (!def) throw new BadRequestException('No default godown configured');
    return def.id;
  }

  async listInvoices(
    businessId: string,
    filters?: { dealerId?: string; status?: string },
  ) {
    const invoices = await this.prisma.salesInvoice.findMany({
      where: {
        businessId,
        dealerId: filters?.dealerId || undefined,
        status: filters?.status ? (filters.status as never) : undefined,
      },
      include: {
        dealer: {
          select: {
            id: true,
            name: true,
            shopName: true,
            mobile: true,
            gstin: true,
            addresses: { where: { isPrimary: true }, take: 1 },
          },
        },
        branch: { select: { id: true, name: true, code: true } },
        godown: { select: { id: true, name: true, code: true } },
        salesOrder: { select: { id: true, orderNumber: true } },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
                hsnCode: true,
                sacCode: true,
                isService: true,
              },
            },
          },
        },
        salesReturns: {
          select: {
            id: true,
            returnNumber: true,
            returnDate: true,
            totalAmount: true,
            items: {
              select: {
                productId: true,
                quantity: true,
                freeQuantity: true,
              },
            },
          },
        },
      },
      orderBy: { invoiceDate: 'desc' },
      take: 200,
    });

    return invoices.map((inv) => {
      const returnedAmount = Number(
        inv.salesReturns.reduce((sum, r) => sum + Number(r.totalAmount), 0).toFixed(2),
      );
      const returnedByProduct: Record<string, { quantity: number; freeQuantity: number }> = {};
      for (const ret of inv.salesReturns) {
        for (const rit of ret.items) {
          const prev = returnedByProduct[rit.productId] ?? { quantity: 0, freeQuantity: 0 };
          prev.quantity += rit.quantity;
          prev.freeQuantity += rit.freeQuantity;
          returnedByProduct[rit.productId] = prev;
        }
      }
      const totalAmount = Number(inv.totalAmount);
      const paidAmount = Number(inv.paidAmount);
      return {
        ...inv,
        subtotal: Number(inv.subtotal),
        discountAmount: Number(inv.discountAmount),
        taxAmount: Number(inv.taxAmount),
        cgstAmount: Number(inv.cgstAmount),
        sgstAmount: Number(inv.sgstAmount),
        igstAmount: Number(inv.igstAmount),
        totalAmount,
        paidAmount,
        returnedAmount,
        returnedByProduct,
        balanceAmount: Number(Math.max(0, totalAmount - paidAmount - returnedAmount).toFixed(2)),
        items: inv.items.map((it) => ({
          ...it,
          unitPrice: Number(it.unitPrice),
          discountAmount: Number(it.discountAmount),
          taxAmount: Number(it.taxAmount),
          totalAmount: Number(it.totalAmount),
        })),
      };
    });
  }

  async createInvoice(
    user: AuthenticatedUser,
    input: {
      dealerId: string;
      branchId?: string;
      godownId?: string;
      salesOrderId?: string;
      isPartialDispatch?: boolean;
      isGstInvoice?: boolean;
      isTaxInclusive?: boolean;
      billDiscountAmount?: number;
      invoiceDate?: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: number;
      couponCode?: string;
      redeemLoyaltyPoints?: number;
      isReverseCharge?: boolean;
      costCentreId?: string;
      overrideCreditLimit?: boolean;
      tdsAmount?: number;
      tcsAmount?: number;
      items: Array<{
        productId: string;
        quantity: number;
        freeQuantity?: number;
        unitPrice?: number;
        discountPercent?: number;
        serialNumbers?: string;
        variantLabel?: string;
        useAlternateUnit?: boolean;
      }>;
    },
  ) {
    const [business, dealer] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: user.businessId } }),
      this.prisma.dealer.findFirst({
        where: { id: input.dealerId, businessId: user.businessId, isActive: true },
        include: { addresses: { where: { isPrimary: true }, take: 1 } },
      }),
    ]);
    if (!business) throw new NotFoundException('Business not found');
    if (!dealer) throw new NotFoundException('Active dealer not found');

    if (input.salesOrderId) {
      const order = await this.prisma.salesOrder.findFirst({
        where: { id: input.salesOrderId, businessId: user.businessId, dealerId: dealer.id },
      });
      if (!order) throw new NotFoundException('Sales order not found for dealer');
      if (!['APPROVED', 'PARTIALLY_FULFILLED'].includes(order.status)) {
        throw new BadRequestException(
          `Order ${order.orderNumber} must be APPROVED before invoicing (current: ${order.status})`,
        );
      }
    }

    const branchId = await this.resolveBranchId(user.businessId, input.branchId ?? user.branchId);
    const godownId = await this.resolveGodownId(user.businessId, input.godownId ?? user.godownId);
    const isRegularGst = business.gstScheme === 'REGULAR' || !business.gstScheme;
    const isGst = isRegularGst && input.isGstInvoice !== false;

    const productIds = [...new Set(input.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, businessId: user.businessId, isActive: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    let subtotal = 0;
    let discountAmount = 0;
    let taxAmount = 0;
    let totalAmount = 0;
    let hasDiscount = false;

    const preparedItems = input.items.map((it) => {
      const prod = productMap.get(it.productId);
      if (!prod) throw new NotFoundException(`Active product ${it.productId} not found`);

      const defaultPrice =
        Number(prod.dealerPrice) > 0 ? Number(prod.dealerPrice) : Number(prod.sellingPrice);
      const enteredUnitPrice =
        typeof it.unitPrice === 'number' && Number.isFinite(it.unitPrice) && it.unitPrice >= 0
          ? Number(it.unitPrice.toFixed(2))
          : defaultPrice;
      const discPct = it.discountPercent ?? 0;
      if (discPct > 0) hasDiscount = true;

      const convFactor =
        it.useAlternateUnit && prod.secondaryUnitName && Number(prod.unitConversionRate) > 1
          ? Math.max(1, Math.round(Number(prod.unitConversionRate)))
          : 1;
      const baseQty = it.quantity * convFactor;

      const calc = calculateLineTotals({
        quantity: it.quantity,
        unitPrice: enteredUnitPrice,
        discountPercent: discPct,
        taxPercent: Number(prod.taxPercent),
        isGstApplicable: isGst && !input.isReverseCharge,
        isTaxInclusive: input.isTaxInclusive,
      });

      subtotal += calc.grossAmount;
      discountAmount += calc.discountAmount;
      taxAmount += calc.taxAmount;
      totalAmount += calc.netAmount;

      const storedUnitPrice =
        convFactor > 1 ? Number((calc.grossAmount / baseQty).toFixed(2)) : enteredUnitPrice;
      const uomNote =
        convFactor > 1 && prod.secondaryUnitName
          ? `${it.quantity} ${prod.secondaryUnitName} (×${convFactor})`
          : null;
      const variantLabel = [it.variantLabel?.trim(), uomNote].filter(Boolean).join(' • ') || null;

      return {
        item: {
          productId: prod.id,
          quantity: baseQty,
          freeQuantity: it.freeQuantity ?? 0,
          unitPrice: storedUnitPrice,
          discountAmount: calc.discountAmount,
          taxAmount: calc.taxAmount,
          totalAmount: calc.netAmount,
          serialNumbers: it.serialNumbers?.trim() || null,
          variantLabel,
        },
        totals: calc,
        taxPercent: isGst && !input.isReverseCharge ? Number(prod.taxPercent) : 0,
        isService: prod.isService,
        name: prod.name,
      };
    });

    const billDiscountAmount = input.billDiscountAmount ?? 0;
    if (billDiscountAmount > 0) hasDiscount = true;
    if (hasDiscount && !user.permissions.includes(PERMISSIONS.DISCOUNT_APPROVE)) {
      throw new ForbiddenException('Discounted billing requires discount approval permission');
    }

    let discountedTotals;
    try {
      discountedTotals = applyBillDiscount(
        preparedItems.map(({ totals, taxPercent }) => ({ totals, taxPercent })),
        billDiscountAmount,
        Boolean(input.isTaxInclusive),
      );
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid bill discount');
    }
    const invoiceItems = preparedItems.map(({ item }, index) => ({
      ...item,
      discountAmount: discountedTotals[index].discountAmount,
      taxAmount: discountedTotals[index].taxAmount,
      totalAmount: discountedTotals[index].netAmount,
    }));
    subtotal = Number(subtotal.toFixed(2));
    discountAmount = Number((discountAmount + billDiscountAmount).toFixed(2));
    taxAmount = Number(discountedTotals.reduce((sum, line) => sum + line.taxAmount, 0).toFixed(2));
    totalAmount = Number(discountedTotals.reduce((sum, line) => sum + line.netAmount, 0).toFixed(2));
    const interState = isInterStateSupply(
      business.gstin,
      business.state,
      dealer.gstin,
      dealer.addresses[0]?.state,
    );
    const gstSplit = splitGstAmount(taxAmount, interState);
    const tdsAmount = Number((input.tdsAmount ?? 0).toFixed(2));
    const tcsAmount = Number((input.tcsAmount ?? 0).toFixed(2));

    let couponDiscount = 0;
    let appliedCouponId: string | null = null;
    let appliedCouponCode: string | null = null;
    if (input.couponCode?.trim()) {
      const cleanCode = input.couponCode.trim().toUpperCase();
      const coupon = await this.prisma.couponCode.findUnique({
        where: { businessId_code: { businessId: user.businessId, code: cleanCode } },
      });
      if (!coupon || !coupon.isActive) {
        throw new BadRequestException(`Coupon code "${cleanCode}" is invalid or inactive`);
      }
      if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
        throw new BadRequestException(`Coupon code "${cleanCode}" has expired`);
      }
      if (subtotal < Number(coupon.minBillAmount)) {
        throw new BadRequestException(
          `Coupon "${cleanCode}" requires minimum bill of ₹${Number(coupon.minBillAmount).toFixed(2)}`,
        );
      }
      const rawDisc =
        coupon.discountType === 'FLAT'
          ? Number(coupon.discountValue)
          : Number(((subtotal * Number(coupon.discountValue)) / 100).toFixed(2));
      couponDiscount =
        coupon.maxDiscountAmount && Number(coupon.maxDiscountAmount) > 0
          ? Math.min(rawDisc, Number(coupon.maxDiscountAmount))
          : rawDisc;
      couponDiscount = Number(Math.min(couponDiscount, totalAmount).toFixed(2));
      appliedCouponId = coupon.id;
      appliedCouponCode = coupon.code;
    }

    const redeemPoints = Math.max(0, Math.round(input.redeemLoyaltyPoints ?? 0));
    let loyaltyDiscount = 0;
    if (redeemPoints > 0) {
      if (dealer.loyaltyPoints < redeemPoints) {
        throw new BadRequestException(
          `Insufficient loyalty points (Available: ${dealer.loyaltyPoints}, Requested: ${redeemPoints})`,
        );
      }
      const redeemVal = Number(business.loyaltyRedeemValue ?? 1);
      loyaltyDiscount = Number(Math.min(totalAmount - couponDiscount, redeemPoints * redeemVal).toFixed(2));
    }

    totalAmount = Number(
      Math.max(0, totalAmount + tcsAmount - tdsAmount - couponDiscount - loyaltyDiscount).toFixed(2),
    );
    const rcmTaxAmount = input.isReverseCharge
      ? Number((((subtotal - discountAmount) * 18) / 100).toFixed(2))
      : 0;

    // Strict Credit Limit Enforcement
    const creditLimit = Number(dealer.creditLimit ?? 0);
    if (creditLimit > 0) {
      const [invAgg, retAgg, payAgg, khataRows] = await Promise.all([
        this.prisma.salesInvoice.aggregate({
          where: { businessId: user.businessId, dealerId: dealer.id, status: { not: 'CANCELLED' } },
          _sum: { totalAmount: true },
        }),
        this.prisma.salesReturn.aggregate({
          where: { businessId: user.businessId, dealerId: dealer.id },
          _sum: { totalAmount: true },
        }),
        this.prisma.payment.aggregate({
          where: { businessId: user.businessId, dealerId: dealer.id },
          _sum: { amount: true },
        }),
        this.prisma.khataEntry.findMany({
          where: { businessId: user.businessId, dealerId: dealer.id },
          select: { entryType: true, amount: true },
        }),
      ]);
      const khataNet = khataRows.reduce(
        (s, k) => s + (k.entryType === 'GAVE' ? Number(k.amount) : -Number(k.amount)),
        0,
      );
      const currentDue =
        Number(dealer.openingBalance) +
        Number(invAgg._sum.totalAmount ?? 0) -
        Number(retAgg._sum.totalAmount ?? 0) -
        Number(payAgg._sum.amount ?? 0) +
        khataNet;
      const projectedDue = Number((currentDue + totalAmount).toFixed(2));
      if (projectedDue > creditLimit) {
        if (input.overrideCreditLimit) {
          if (!user.permissions.includes(PERMISSIONS.CREDIT_LIMIT_APPROVE)) {
            throw new ForbiddenException('Overriding party credit limit requires approval permission');
          }
        } else if (business.creditLimitMode === 'BLOCK') {
          throw new BadRequestException(
            `Credit limit exceeded for ${dealer.shopName}. Limit: ₹${creditLimit.toFixed(2)}, Current Due: ₹${currentDue.toFixed(2)}, Projected: ₹${projectedDue.toFixed(2)}.`,
          );
        }
      }
    }

    const currencyCode = (input.currencyCode || business.baseCurrency || 'INR').trim().toUpperCase();
    const exchangeRate =
      input.exchangeRate && Number.isFinite(input.exchangeRate) && input.exchangeRate > 0
        ? Number(input.exchangeRate.toFixed(4))
        : 1;
    const foreignTotalAmount =
      currencyCode !== 'INR' && exchangeRate > 0
        ? Number((totalAmount / exchangeRate).toFixed(2))
        : totalAmount;
    const loyaltyPointsEarned =
      business.loyaltyPointsPer100 > 0
        ? Math.floor((totalAmount / 100) * business.loyaltyPointsPer100)
        : 0;

    const negativeStockWarnings: string[] = [];
    const invoice = await this.prisma.$transaction(async (tx) => {
      const invoiceNumber = await this.sequenceService.nextNumber(
        tx,
        user.businessId,
        'SALES_INVOICE',
        'INV-',
      );
      const invoiceDate = input.invoiceDate ? new Date(input.invoiceDate) : new Date();
      const dueDate = input.dueDate
        ? new Date(input.dueDate)
        : new Date(invoiceDate.getTime() + (business.defaultDueDays ?? 30) * 86400_000);

      const createdInvoice = await tx.salesInvoice.create({
        data: {
          businessId: user.businessId,
          branchId,
          godownId,
          dealerId: dealer.id,
          salesOrderId: input.salesOrderId ?? null,
          costCentreId: input.costCentreId ?? null,
          invoiceNumber,
          invoiceDate,
          dueDate,
          isGstInvoice: isGst,
          isTaxInclusive: Boolean(input.isTaxInclusive),
          currencyCode,
          exchangeRate,
          foreignTotalAmount,
          couponCode: appliedCouponCode,
          couponDiscount,
          loyaltyPointsRedeemed: redeemPoints,
          loyaltyDiscount,
          loyaltyPointsEarned,
          isReverseCharge: Boolean(input.isReverseCharge),
          rcmTaxAmount,
          subtotal,
          discountAmount: Number((discountAmount + couponDiscount + loyaltyDiscount).toFixed(2)),
          taxAmount,
          cgstAmount: gstSplit.cgstAmount,
          sgstAmount: gstSplit.sgstAmount,
          igstAmount: gstSplit.igstAmount,
          tdsAmount,
          tcsAmount,
          totalAmount,
          items: { create: invoiceItems },
        },
        include: {
          dealer: { select: { id: true, name: true, shopName: true, mobile: true } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      });

      if (appliedCouponId) {
        await tx.couponCode.update({
          where: { id: appliedCouponId },
          data: { usageCount: { increment: 1 } },
        });
      }

      if (redeemPoints > 0 || loyaltyPointsEarned > 0) {
        const netPts = loyaltyPointsEarned - redeemPoints;
        await tx.dealer.update({
          where: { id: dealer.id },
          data: { loyaltyPoints: { increment: netPts } },
        });
        if (redeemPoints > 0) {
          await tx.loyaltyTransaction.create({
            data: {
              businessId: user.businessId,
              dealerId: dealer.id,
              salesInvoiceId: createdInvoice.id,
              pointsDelta: -redeemPoints,
              reason: `Redeemed on Invoice ${invoiceNumber}`,
            },
          });
        }
        if (loyaltyPointsEarned > 0) {
          await tx.loyaltyTransaction.create({
            data: {
              businessId: user.businessId,
              dealerId: dealer.id,
              salesInvoiceId: createdInvoice.id,
              pointsDelta: loyaltyPointsEarned,
              reason: `Earned on Invoice ${invoiceNumber}`,
            },
          });
        }
      }

      // Deduct stock via FEFO across batches in chosen godown
      for (const item of invoiceItems) {
        if (productMap.get(item.productId)?.isService) continue;
        const deductTotal = item.quantity + item.freeQuantity;
        let balances = await tx.inventoryBalance.findMany({
          where: {
            businessId: user.businessId,
            godownId,
            productId: item.productId,
          },
          include: { batch: true },
        });

        const availTotal = balances.reduce((s, b) => s + Math.max(0, b.quantity), 0);
        const prodName = productMap.get(item.productId)?.name || 'selected item';
        if (availTotal < deductTotal && !negativeStockWarnings.includes(prodName)) {
          negativeStockWarnings.push(prodName);
        }
        if (balances.length === 0) {
          const batch = await tx.productBatch.upsert({
            where: {
              businessId_productId_batchNumber: {
                businessId: user.businessId,
                productId: item.productId,
                batchNumber: 'NEGATIVE',
              },
            },
            update: {},
            create: {
              businessId: user.businessId,
              productId: item.productId,
              batchNumber: 'NEGATIVE',
            },
          });
          await tx.inventoryBalance.create({
            data: {
              businessId: user.businessId,
              godownId,
              productId: item.productId,
              batchId: batch.id,
              quantity: 0,
            },
          });
          balances = await tx.inventoryBalance.findMany({
            where: { businessId: user.businessId, godownId, productId: item.productId },
            include: { batch: true },
          });
        }
        let allocations;
        try {
          allocations = allocateFefoBatches(
            balances.map((b) => ({
              batchId: b.batchId,
              batchNumber: b.batch.batchNumber,
              availableQty: b.quantity,
              expiryDate: b.batch.expiryDate,
              createdAt: b.batch.createdAt,
            })),
            deductTotal,
            true,
          );
        } catch {
          throw new BadRequestException(
            `Unable to allocate stock for "${prodName}" (needed: ${deductTotal}, available: ${availTotal}).`,
          );
        }

        for (const alloc of allocations) {
          await tx.inventoryBalance.update({
            where: {
              godownId_productId_batchId: {
                godownId,
                productId: item.productId,
                batchId: alloc.batchId,
              },
            },
            data: { quantity: { decrement: alloc.quantity } },
          });

          await tx.stockMovement.create({
            data: {
              businessId: user.businessId,
              godownId,
              productId: item.productId,
              batchId: alloc.batchId,
              movementType: 'SALE_OUT',
              quantityDelta: -alloc.quantity,
              referenceType: 'SALES_INVOICE',
              referenceId: createdInvoice.id,
              remarks: `Invoice ${createdInvoice.invoiceNumber} (FEFO batch ${alloc.batchNumber})`,
            },
          });
        }
      }

      // Create Delivery tracking record
      await tx.delivery.create({
        data: {
          businessId: user.businessId,
          salesInvoiceId: createdInvoice.id,
          status: 'PENDING_DELIVERY',
        },
      });

      // Update Sales Order status if converted from order
      if (input.salesOrderId) {
        const nextOrderStatus: OrderStatus = input.isPartialDispatch
          ? 'PARTIALLY_FULFILLED'
          : 'DISPATCHED';
        await tx.salesOrder.update({
          where: { id: input.salesOrderId },
          data: { status: nextOrderStatus },
        });
      }

      // Post balanced accounting journal entry
      await this.postInvoiceJournal(tx, {
        businessId: user.businessId,
        invoiceId: createdInvoice.id,
        invoiceNumber: createdInvoice.invoiceNumber,
        invoiceDate,
        dealerShop: dealer.shopName,
        netSales: Number((totalAmount - taxAmount).toFixed(2)),
        taxAmount,
        totalAmount,
      });

      return createdInvoice;
    }, { timeout: 25000, maxWait: 10000 });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'SALES_INVOICE_CREATED',
      entityType: 'SalesInvoice',
      entityId: invoice.id,
      newValues: {
        invoiceNumber: invoice.invoiceNumber,
        dealerId: dealer.id,
        salesOrderId: input.salesOrderId ?? null,
        totalAmount,
      },
    });

    const linkedOrder = input.salesOrderId
      ? await this.prisma.salesOrder.findFirst({
          where: { id: input.salesOrderId, businessId: user.businessId },
          select: { bookedById: true, orderNumber: true },
        })
      : null;

    void this.notificationsService?.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER', 'ACCOUNTANT'],
      excludeMemberIds: [user.memberId, linkedOrder?.bookedById],
      requiredAnyPermissions: [
        PERMISSIONS.SALES_VIEW,
        PERMISSIONS.SALES_CREATE,
        PERMISSIONS.ACCOUNTING_VIEW,
      ],
      eventType: 'SALES_INVOICE_CREATED',
      title: `New Sales Bill • ${invoice.invoiceNumber}`,
      body: `${dealer.shopName} billed ₹${Number(totalAmount).toFixed(2)} by ${user.fullName || 'Staff'}.`,
      targetScreen: 'sales',
    });

    if (linkedOrder?.bookedById && linkedOrder.bookedById !== user.memberId) {
      void this.notificationsService?.notifySafe({
        businessId: user.businessId,
        memberId: linkedOrder.bookedById,
        eventType: 'ORDER_BILLED',
        title: `Order Billed • ${invoice.invoiceNumber}`,
        body: `Invoice ${invoice.invoiceNumber} generated for order ${linkedOrder.orderNumber} (${dealer.shopName}, ₹${Number(totalAmount).toFixed(2)}).`,
        targetScreen: 'sales',
      });
    }

    return negativeStockWarnings.length
      ? {
          ...invoice,
          stockWarning: `Negative stock recorded for: ${negativeStockWarnings.join(', ')}`,
        }
      : invoice;
  }

  private async postInvoiceJournal(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      invoiceId: string;
      invoiceNumber: string;
      invoiceDate: Date;
      dealerShop: string;
      netSales: number;
      taxAmount: number;
      totalAmount: number;
    },
  ) {
    if (params.totalAmount <= 0) return;
    const [arAcc, salesAcc, gstAcc] = await Promise.all([
      tx.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: '1100' } },
      }),
      tx.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: '4000' } },
      }),
      tx.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: '2200' } },
      }),
    ]);
    if (!arAcc || !salesAcc) return;

    const entryNumber = await this.sequenceService.nextNumber(
      tx,
      params.businessId,
      'JOURNAL_ENTRY',
      'JV-',
    );

    const lines: Array<{ accountId: string; debit: number; credit: number }> = [
      { accountId: arAcc.id, debit: params.totalAmount, credit: 0 },
      {
        accountId: salesAcc.id,
        debit: 0,
        credit: gstAcc ? params.netSales : params.totalAmount,
      },
    ];
    if (gstAcc && params.taxAmount > 0) {
      lines.push({ accountId: gstAcc.id, debit: 0, credit: params.taxAmount });
    }

    await tx.journalEntry.create({
      data: {
        businessId: params.businessId,
        entryNumber,
        entryDate: params.invoiceDate,
        referenceType: 'SALES_INVOICE',
        referenceId: params.invoiceId,
        narration: `Sales Invoice ${params.invoiceNumber} (${params.dealerShop})`,
        lines: { create: lines },
      },
    });
  }

  async listSalesReturns(businessId: string) {
    const rows = await this.prisma.salesReturn.findMany({
      where: { businessId },
      include: {
        dealer: { select: { id: true, name: true, shopName: true } },
        salesInvoice: { select: { id: true, invoiceNumber: true } },
        creditNotes: true,
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true } },
            godown: { select: { id: true, name: true, code: true } },
          },
        },
      },
      orderBy: { returnDate: 'desc' },
    });
    return rows.map((r) => ({
      ...r,
      subtotal: Number(r.subtotal),
      taxAmount: Number(r.taxAmount),
      totalAmount: Number(r.totalAmount),
      creditNotes: r.creditNotes.map((cn) => ({ ...cn, amount: Number(cn.amount) })),
      items: r.items.map((it) => ({
        ...it,
        unitPrice: Number(it.unitPrice),
        discountAmount: Number(it.discountAmount),
        taxAmount: Number(it.taxAmount),
        totalAmount: Number(it.totalAmount),
      })),
    }));
  }

  async createSalesReturn(
    user: AuthenticatedUser,
    input: {
      dealerId: string;
      salesInvoiceId?: string;
      godownId?: string;
      returnDate: string;
      totalAmount?: number;
      reason?: string;
      items?: Array<{
        productId: string;
        godownId?: string;
        batchNumber?: string;
        quantity: number;
        freeQuantity?: number;
        restock?: boolean;
      }>;
      restockItem?: {
        godownId: string;
        productId: string;
        batchNumber: string;
        quantity: number;
      };
    },
  ) {
    const dealer = await this.prisma.dealer.findFirst({
      where: { id: input.dealerId, businessId: user.businessId },
    });
    if (!dealer) throw new NotFoundException('Dealer not found');

    const invoice = input.salesInvoiceId
      ? await this.prisma.salesInvoice.findFirst({
          where: {
            id: input.salesInvoiceId,
            businessId: user.businessId,
            dealerId: dealer.id,
          },
          include: {
            items: { include: { product: { select: { id: true, name: true } } } },
            salesReturns: { include: { items: true } },
          },
        })
      : null;

    if (input.salesInvoiceId && !invoice) {
      throw new NotFoundException('Sales invoice not found for dealer');
    }
    if (invoice && invoice.status === 'CANCELLED') {
      throw new BadRequestException(
        `Cannot record goods return against cancelled invoice ${invoice.invoiceNumber}`,
      );
    }

    const defaultGodownId = await this.resolveGodownId(
      user.businessId,
      input.godownId ?? invoice?.godownId ?? user.godownId,
    );

    const preparedItems: Array<{
      productId: string;
      godownId: string;
      batchNumber: string;
      quantity: number;
      freeQuantity: number;
      unitPrice: number;
      discountAmount: number;
      taxAmount: number;
      totalAmount: number;
      restock: boolean;
    }> = [];

    let subtotal = 0;
    let taxAmount = 0;
    let totalAmount = input.totalAmount ?? 0;

    if (input.items && input.items.length > 0) {
      const alreadyReturned = new Map<string, { qty: number; free: number }>();
      const soldBatches = new Map<string, string>();

      if (invoice) {
        for (const ret of invoice.salesReturns) {
          for (const rit of ret.items) {
            const prev = alreadyReturned.get(rit.productId) ?? { qty: 0, free: 0 };
            prev.qty += rit.quantity;
            prev.free += rit.freeQuantity;
            alreadyReturned.set(rit.productId, prev);
          }
        }
        const saleOuts = await this.prisma.stockMovement.findMany({
          where: {
            businessId: user.businessId,
            referenceType: 'SALES_INVOICE',
            referenceId: invoice.id,
          },
          include: { batch: { select: { batchNumber: true } } },
        });
        for (const mv of saleOuts) {
          if (mv.batch?.batchNumber && !soldBatches.has(mv.productId)) {
            soldBatches.set(mv.productId, mv.batch.batchNumber);
          }
        }
      }

      const productIds = [...new Set(input.items.map((i) => i.productId))];
      const products = await this.prisma.product.findMany({
        where: { id: { in: productIds }, businessId: user.businessId },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));
      const invoiceItemMap = new Map((invoice?.items ?? []).map((it) => [it.productId, it]));

      let itemsSubtotal = 0;
      let itemsTax = 0;
      let itemsTotal = 0;

      for (const item of input.items) {
        const prod = productMap.get(item.productId);
        if (!prod) throw new NotFoundException(`Product ${item.productId} not found`);

        const freeQty = item.freeQuantity ?? 0;
        let unitPrice = 0;
        let lineDiscount = 0;
        let lineTax = 0;
        let lineTotal = 0;

        if (invoice) {
          const invItem = invoiceItemMap.get(item.productId);
          if (!invItem) {
            throw new BadRequestException(
              `Product ${prod.name} is not present on invoice ${invoice.invoiceNumber}`,
            );
          }
          const prevRet = alreadyReturned.get(item.productId) ?? { qty: 0, free: 0 };
          const maxReturnQty = Math.max(0, invItem.quantity - prevRet.qty);
          const maxReturnFree = Math.max(0, invItem.freeQuantity - prevRet.free);
          if (item.quantity > maxReturnQty) {
            throw new BadRequestException(
              `Return qty (${item.quantity}) exceeds remaining returnable qty (${maxReturnQty}) for ${prod.name}`,
            );
          }
          if (freeQty > maxReturnFree) {
            throw new BadRequestException(
              `Return free qty (${freeQty}) exceeds remaining returnable free qty (${maxReturnFree}) for ${prod.name}`,
            );
          }

          prevRet.qty += item.quantity;
          prevRet.free += freeQty;
          alreadyReturned.set(item.productId, prevRet);

          const ratio = item.quantity / invItem.quantity;
          unitPrice = Number(invItem.unitPrice);
          lineDiscount = Number((Number(invItem.discountAmount) * ratio).toFixed(2));
          lineTax = Number((Number(invItem.taxAmount) * ratio).toFixed(2));
          lineTotal = Number((Number(invItem.totalAmount) * ratio).toFixed(2));
          itemsSubtotal += Number((lineTotal - lineTax).toFixed(2));
        } else {
          unitPrice =
            Number(prod.dealerPrice) > 0 ? Number(prod.dealerPrice) : Number(prod.sellingPrice);
          const calc = calculateLineTotals({
            quantity: item.quantity,
            unitPrice,
            discountPercent: 0,
            taxPercent: Number(prod.taxPercent),
            isGstApplicable: true,
          });
          lineDiscount = calc.discountAmount;
          lineTax = calc.taxAmount;
          lineTotal = calc.netAmount;
          itemsSubtotal += calc.taxableAmount;
        }

        itemsTax += lineTax;
        itemsTotal += lineTotal;

        const godownId = item.godownId
          ? await this.resolveGodownId(user.businessId, item.godownId)
          : defaultGodownId;
        const batchNumber =
          item.batchNumber?.trim() || soldBatches.get(item.productId) || 'GENERAL';

        preparedItems.push({
          productId: item.productId,
          godownId,
          batchNumber,
          quantity: item.quantity,
          freeQuantity: freeQty,
          unitPrice,
          discountAmount: lineDiscount,
          taxAmount: lineTax,
          totalAmount: lineTotal,
          restock: item.restock !== false,
        });
      }

      subtotal = Number(itemsSubtotal.toFixed(2));
      taxAmount = Number(itemsTax.toFixed(2));
      totalAmount = Number((input.totalAmount ?? itemsTotal).toFixed(2));
    }

    if (totalAmount <= 0) {
      throw new BadRequestException('Return total amount must be greater than zero');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const returnNumber = await this.sequenceService.nextNumber(
        tx,
        user.businessId,
        'SALES_RETURN',
        'SR-',
      );
      const noteNumber = await this.sequenceService.nextNumber(
        tx,
        user.businessId,
        'CREDIT_NOTE',
        'CN-',
      );
      const returnDate = new Date(input.returnDate);

      const salesReturn = await tx.salesReturn.create({
        data: {
          businessId: user.businessId,
          dealerId: dealer.id,
          salesInvoiceId: invoice?.id ?? null,
          returnNumber,
          returnDate,
          subtotal: subtotal > 0 ? subtotal : totalAmount,
          taxAmount,
          totalAmount,
          reason: input.reason?.trim() || null,
          ...(preparedItems.length > 0 ? { items: { create: preparedItems } } : {}),
        },
        include: {
          items: {
            include: { product: { select: { id: true, name: true, sku: true } } },
          },
        },
      });

      const creditNote = await tx.creditNote.create({
        data: {
          businessId: user.businessId,
          dealerId: dealer.id,
          salesReturnId: salesReturn.id,
          noteNumber,
          noteDate: returnDate,
          amount: totalAmount,
          remarks:
            input.reason?.trim() ||
            `Credit Note for ${returnNumber}${invoice ? ` (Inv ${invoice.invoiceNumber})` : ''}`,
        },
      });

      const restockEntries =
        preparedItems.length > 0
          ? preparedItems
              .filter((p) => p.restock && p.quantity + p.freeQuantity > 0)
              .map((p) => ({
                godownId: p.godownId,
                productId: p.productId,
                batchNumber: p.batchNumber,
                quantity: p.quantity + p.freeQuantity,
              }))
          : input.restockItem
            ? [input.restockItem]
            : [];

      for (const rItem of restockEntries) {
        const restockProduct = await tx.product.findFirst({
          where: { id: rItem.productId, businessId: user.businessId },
          select: { isService: true },
        });
        if (restockProduct?.isService) continue;
        const batch = await tx.productBatch.upsert({
          where: {
            businessId_productId_batchNumber: {
              businessId: user.businessId,
              productId: rItem.productId,
              batchNumber: rItem.batchNumber.trim(),
            },
          },
          update: {},
          create: {
            businessId: user.businessId,
            productId: rItem.productId,
            batchNumber: rItem.batchNumber.trim(),
          },
        });

        await tx.inventoryBalance.upsert({
          where: {
            godownId_productId_batchId: {
              godownId: rItem.godownId,
              productId: rItem.productId,
              batchId: batch.id,
            },
          },
          update: { quantity: { increment: rItem.quantity } },
          create: {
            businessId: user.businessId,
            godownId: rItem.godownId,
            productId: rItem.productId,
            batchId: batch.id,
            quantity: rItem.quantity,
          },
        });

        await tx.stockMovement.create({
          data: {
            businessId: user.businessId,
            godownId: rItem.godownId,
            productId: rItem.productId,
            batchId: batch.id,
            movementType: 'SALES_RETURN_IN',
            quantityDelta: rItem.quantity,
            referenceType: 'SALES_RETURN',
            referenceId: salesReturn.id,
            remarks: `Goods Return ${returnNumber}${invoice ? ` (Inv ${invoice.invoiceNumber})` : ''}`,
          },
        });
      }

      const [salesAcc, arAcc, gstAcc] = await Promise.all([
        tx.chartOfAccount.findUnique({
          where: { businessId_code: { businessId: user.businessId, code: '4000' } },
        }),
        tx.chartOfAccount.findUnique({
          where: { businessId_code: { businessId: user.businessId, code: '1100' } },
        }),
        tx.chartOfAccount.findUnique({
          where: { businessId_code: { businessId: user.businessId, code: '2200' } },
        }),
      ]);
      if (salesAcc && arAcc) {
        const entryNumber = await this.sequenceService.nextNumber(
          tx,
          user.businessId,
          'JOURNAL_ENTRY',
          'JV-',
        );
        const debitLines: Array<{ accountId: string; debit: number; credit: number }> =
          gstAcc && taxAmount > 0 && taxAmount < totalAmount
            ? [
                {
                  accountId: salesAcc.id,
                  debit: Number((totalAmount - taxAmount).toFixed(2)),
                  credit: 0,
                },
                { accountId: gstAcc.id, debit: taxAmount, credit: 0 },
              ]
            : [{ accountId: salesAcc.id, debit: totalAmount, credit: 0 }];

        await tx.journalEntry.create({
          data: {
            businessId: user.businessId,
            entryNumber,
            entryDate: returnDate,
            referenceType: 'CREDIT_NOTE',
            referenceId: creditNote.id,
            narration: `Sales Return ${returnNumber} / ${noteNumber} (${dealer.shopName})`,
            lines: {
              create: [
                ...debitLines,
                { accountId: arAcc.id, debit: 0, credit: totalAmount },
              ],
            },
          },
        });
      }

      return { salesReturn, creditNote };
    }, { timeout: 25000, maxWait: 10000 });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'SALES_RETURN_CREATED',
      entityType: 'SalesReturn',
      entityId: result.salesReturn.id,
      newValues: {
        returnNumber: result.salesReturn.returnNumber,
        noteNumber: result.creditNote.noteNumber,
        salesInvoiceId: invoice?.id ?? null,
        amount: totalAmount,
        itemCount: preparedItems.length,
      },
    });

    return result;
  }

  /**
   * Returns each product's last billed sale rate for the selected Dealer / Customer
   * from their latest non-cancelled Sales Invoice.
   */
  async getDealerLastSaleRates(businessId: string, dealerId?: string, productId?: string) {
    if (!dealerId) {
      return { dealerId: null, rates: {} };
    }
    const items = await this.prisma.salesInvoiceItem.findMany({
      where: {
        ...(productId ? { productId } : {}),
        salesInvoice: {
          businessId,
          dealerId,
          status: { not: 'CANCELLED' },
        },
      },
      orderBy: [
        { salesInvoice: { invoiceDate: 'desc' } },
        { salesInvoice: { createdAt: 'desc' } },
      ],
      take: productId ? 1 : 400,
      select: {
        productId: true,
        unitPrice: true,
        discountAmount: true,
        quantity: true,
        salesInvoice: {
          select: {
            invoiceNumber: true,
            invoiceDate: true,
          },
        },
      },
    });

    const rates: Record<
      string,
      {
        unitPrice: number;
        discountPercent: number;
        invoiceNumber: string;
        invoiceDate: string;
      }
    > = {};

    for (const row of items) {
      if (rates[row.productId]) continue;
      const unitPrice = Number(row.unitPrice);
      const gross = unitPrice * Number(row.quantity || 1);
      const discPct =
        gross > 0 && Number(row.discountAmount) > 0
          ? Number(((Number(row.discountAmount) / gross) * 100).toFixed(2))
          : 0;
      rates[row.productId] = {
        unitPrice,
        discountPercent: discPct,
        invoiceNumber: row.salesInvoice.invoiceNumber,
        invoiceDate: row.salesInvoice.invoiceDate.toISOString(),
      };
    }

    return { dealerId, rates };
  }

  async listCoupons(businessId: string) {
    const rows = await this.prisma.couponCode.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((c) => ({
      ...c,
      discountValue: Number(c.discountValue),
      minBillAmount: Number(c.minBillAmount),
      maxDiscountAmount: c.maxDiscountAmount ? Number(c.maxDiscountAmount) : null,
    }));
  }

  async createCoupon(
    businessId: string,
    input: {
      code: string;
      discountType: 'PERCENT' | 'FLAT';
      discountValue: number;
      minBillAmount?: number;
      maxDiscountAmount?: number | null;
      expiresAt?: string | null;
    },
  ) {
    const code = input.code.trim().toUpperCase();
    const existing = await this.prisma.couponCode.findUnique({
      where: { businessId_code: { businessId, code } },
    });
    if (existing) throw new ConflictException(`Coupon "${code}" already exists`);
    const created = await this.prisma.couponCode.create({
      data: {
        businessId,
        code,
        discountType: input.discountType,
        discountValue: Number(input.discountValue.toFixed(2)),
        minBillAmount: Number((input.minBillAmount ?? 0).toFixed(2)),
        maxDiscountAmount:
          input.maxDiscountAmount && input.maxDiscountAmount > 0
            ? Number(input.maxDiscountAmount.toFixed(2))
            : null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      },
    });
    return { ...created, discountValue: Number(created.discountValue) };
  }

  async validateCoupon(businessId: string, code: string, billSubtotal: number) {
    const cleanCode = code.trim().toUpperCase();
    const coupon = await this.prisma.couponCode.findUnique({
      where: { businessId_code: { businessId, code: cleanCode } },
    });
    if (!coupon || !coupon.isActive) {
      throw new BadRequestException(`Coupon "${cleanCode}" is invalid or inactive`);
    }
    if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException(`Coupon "${cleanCode}" has expired`);
    }
    if (billSubtotal < Number(coupon.minBillAmount)) {
      throw new BadRequestException(
        `Minimum bill ₹${Number(coupon.minBillAmount).toFixed(2)} required for "${cleanCode}"`,
      );
    }
    const raw =
      coupon.discountType === 'FLAT'
        ? Number(coupon.discountValue)
        : Number(((billSubtotal * Number(coupon.discountValue)) / 100).toFixed(2));
    const discountAmount =
      coupon.maxDiscountAmount && Number(coupon.maxDiscountAmount) > 0
        ? Math.min(raw, Number(coupon.maxDiscountAmount))
        : raw;
    return {
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: Number(coupon.discountValue),
      discountAmount: Number(Math.min(discountAmount, billSubtotal).toFixed(2)),
    };
  }

  async toggleCoupon(businessId: string, id: string, isActive: boolean) {
    const existing = await this.prisma.couponCode.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Coupon not found');
    return this.prisma.couponCode.update({ where: { id }, data: { isActive } });
  }

  async listRecurringInvoices(businessId: string) {
    return this.prisma.recurringInvoice.findMany({
      where: { businessId },
      include: {
        dealer: { select: { id: true, shopName: true, name: true, mobile: true } },
        godown: { select: { id: true, name: true } },
      },
      orderBy: [{ isActive: 'desc' }, { nextRunDate: 'asc' }],
    });
  }

  async createRecurringInvoice(
    user: AuthenticatedUser,
    input: {
      dealerId: string;
      godownId?: string;
      title: string;
      frequency: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
      nextRunDate: string;
      isGstInvoice?: boolean;
      currencyCode?: string;
      exchangeRate?: number;
      autoRemind?: boolean;
      items: Array<{ productId: string; quantity: number; unitPrice?: number; discountPercent?: number }>;
    },
  ) {
    const [branchId, godownId, dealer] = await Promise.all([
      this.resolveBranchId(user.businessId, user.branchId),
      this.resolveGodownId(user.businessId, input.godownId ?? user.godownId),
      this.prisma.dealer.findFirst({ where: { id: input.dealerId, businessId: user.businessId } }),
    ]);
    if (!dealer) throw new NotFoundException('Dealer not found');

    return this.prisma.recurringInvoice.create({
      data: {
        businessId: user.businessId,
        branchId,
        godownId,
        dealerId: dealer.id,
        title: input.title.trim(),
        frequency: input.frequency,
        nextRunDate: new Date(input.nextRunDate),
        isGstInvoice: input.isGstInvoice !== false,
        currencyCode: (input.currencyCode || 'INR').toUpperCase(),
        exchangeRate: input.exchangeRate ?? 1,
        autoRemind: Boolean(input.autoRemind),
        itemsJson: input.items as unknown as Prisma.InputJsonValue,
      },
      include: {
        dealer: { select: { id: true, shopName: true, name: true } },
      },
    });
  }

  async toggleRecurringInvoice(businessId: string, id: string, isActive: boolean) {
    const existing = await this.prisma.recurringInvoice.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Recurring schedule not found');
    return this.prisma.recurringInvoice.update({ where: { id }, data: { isActive } });
  }

  private computeNextRunDate(current: Date, frequency: string): Date {
    const next = new Date(current.getTime());
    if (frequency === 'WEEKLY') next.setDate(next.getDate() + 7);
    else if (frequency === 'QUARTERLY') next.setMonth(next.getMonth() + 3);
    else if (frequency === 'YEARLY') next.setFullYear(next.getFullYear() + 1);
    else next.setMonth(next.getMonth() + 1);
    return next;
  }

  async runRecurringInvoiceNow(user: AuthenticatedUser, id: string) {
    const schedule = await this.prisma.recurringInvoice.findFirst({
      where: { id, businessId: user.businessId },
    });
    if (!schedule) throw new NotFoundException('Recurring invoice schedule not found');
    const items = Array.isArray(schedule.itemsJson)
      ? (schedule.itemsJson as Array<{ productId: string; quantity: number; unitPrice?: number; discountPercent?: number }>)
      : [];
    if (items.length === 0) throw new BadRequestException('Recurring schedule has no items');

    const invoice = await this.createInvoice(user, {
      dealerId: schedule.dealerId,
      branchId: schedule.branchId,
      godownId: schedule.godownId,
      isGstInvoice: schedule.isGstInvoice,
      currencyCode: schedule.currencyCode,
      exchangeRate: Number(schedule.exchangeRate),
      overrideCreditLimit: true,
      items,
    });

    const nextDate = this.computeNextRunDate(schedule.nextRunDate, schedule.frequency);
    await this.prisma.recurringInvoice.update({
      where: { id: schedule.id },
      data: {
        lastRunAt: new Date(),
        totalRuns: { increment: 1 },
        nextRunDate: nextDate,
      },
    });

    return { scheduleId: schedule.id, nextRunDate: nextDate.toISOString(), invoice };
  }

  @Cron('0 8 * * *')
  async processDueRecurringInvoices() {
    const now = new Date();
    const dueRows = await this.prisma.recurringInvoice.findMany({
      where: { isActive: true, nextRunDate: { lte: now } },
      take: 50,
    });
    for (const row of dueRows) {
      try {
        const owner = await this.prisma.businessMember.findFirst({
          where: { businessId: row.businessId, isActive: true },
          include: {
            profile: { select: { fullName: true } },
            role: { include: { rolePermissions: { include: { permission: true } } } },
          },
          orderBy: { createdAt: 'asc' },
        });
        if (!owner) continue;
        const syntheticUser: AuthenticatedUser = {
          memberId: owner.id,
          profileId: owner.profileId,
          businessId: row.businessId,
          branchId: row.branchId,
          godownId: row.godownId,
          roleCode: owner.role.code as AuthenticatedUser['roleCode'],
          permissions: owner.role.rolePermissions.map(
            (rp) => rp.permission.code,
          ) as AuthenticatedUser['permissions'],
          fullName: owner.profile.fullName,
          mobile: '',
          isPlatformAdmin: false,
        };
        await this.runRecurringInvoiceNow(syntheticUser, row.id);
      } catch {
        // Individual recurring failures do not halt other tenants
      }
    }
  }

  async generateEinvoice(
    user: AuthenticatedUser,
    invoiceId: string,
    input?: { irn?: string; ackNumber?: string },
  ) {
    const invoice = await this.prisma.salesInvoice.findFirst({
      where: { id: invoiceId, businessId: user.businessId },
      include: {
        business: true,
        dealer: { include: { addresses: { where: { isPrimary: true }, take: 1 } } },
        items: { include: { product: true } },
      },
    });
    if (!invoice) throw new NotFoundException('Sales invoice not found');
    const missingSac = invoice.items.find(
      (item) => item.product.isService && !item.product.sacCode?.trim(),
    );
    if (missingSac) {
      throw new BadRequestException(
        `Enter a SAC code for service "${missingSac.product.name}" before generating its e-invoice`,
      );
    }

    const sellerGstin = invoice.business.gstin?.trim().toUpperCase() || '';
    const buyerGstin = invoice.dealer.gstin?.trim().toUpperCase() || '';
    const isInterState = Number(invoice.igstAmount) > 0;
    const nicPayload = {
      Version: '1.1',
      TranDtls: { TaxSch: 'GST', SupTyp: buyerGstin ? 'B2B' : 'B2C', RegRev: invoice.isReverseCharge ? 'Y' : 'N' },
      DocDtls: {
        Typ: 'INV',
        No: invoice.invoiceNumber,
        Dt: new Date(invoice.invoiceDate).toLocaleDateString('en-GB'),
      },
      SellerDtls: {
        Gstin: sellerGstin || 'UNREGISTERED',
        LglNm: invoice.business.legalName || invoice.business.name,
        Addr1: invoice.business.address || 'Main Office',
        Loc: invoice.business.city || 'City',
        Pin: Number(invoice.business.pinCode || 110001),
        Stcd: sellerGstin.slice(0, 2) || '07',
      },
      BuyerDtls: {
        Gstin: buyerGstin || 'URP',
        LglNm: invoice.dealer.shopName || invoice.dealer.name,
        Pos: buyerGstin.slice(0, 2) || sellerGstin.slice(0, 2) || '07',
        Addr1: invoice.dealer.addresses?.[0]?.address || invoice.dealer.shopName,
        Loc: invoice.dealer.addresses?.[0]?.city || 'City',
        Pin: Number(invoice.dealer.addresses?.[0]?.pinCode || 110001),
        Stcd: buyerGstin.slice(0, 2) || '07',
      },
      ItemList: invoice.items.map((it, idx) => {
        const taxable = Number((Number(it.totalAmount) - Number(it.taxAmount)).toFixed(2));
        const gstRt = Number(it.product.taxPercent);
        const cgst = isInterState ? 0 : Number((Number(it.taxAmount) / 2).toFixed(2));
        const sgst = isInterState ? 0 : Number((Number(it.taxAmount) - cgst).toFixed(2));
        return {
          SlNo: String(idx + 1),
          PrdDesc: it.product.name,
          IsServc: it.product.isService ? 'Y' : 'N',
          HsnCd: it.product.isService
            ? it.product.sacCode
            : it.product.hsnCode || '3304',
          Qty: it.quantity,
          Unit: 'PCS',
          UnitPrice: Number(it.unitPrice),
          TotAmt: Number((Number(it.unitPrice) * it.quantity).toFixed(2)),
          Discount: Number(it.discountAmount),
          AssAmt: taxable,
          GstRt: gstRt,
          CgstAmt: cgst,
          SgstAmt: sgst,
          IgstAmt: isInterState ? Number(it.taxAmount) : 0,
          TotItemVal: Number(it.totalAmount),
        };
      }),
      ValDtls: {
        AssVal: Number(
          invoice.items
            .reduce((sum, item) => sum + Number(item.totalAmount) - Number(item.taxAmount), 0)
            .toFixed(2),
        ),
        CgstVal: Number(invoice.cgstAmount),
        SgstVal: Number(invoice.sgstAmount),
        IgstVal: Number(invoice.igstAmount),
        TotInvVal: Number(invoice.totalAmount),
      },
    };

    let cleanIrn = input?.irn?.trim() || null;
    let cleanAck = input?.ackNumber?.trim() || null;
    let signedQrFromGsp: string | null = null;
    let gspDispatched = false;
    let gspMessage: string | null = null;

    const gspApiUrl = process.env.GST_GSP_API_URL?.trim();
    const gspClientId = process.env.GST_GSP_CLIENT_ID?.trim();
    const gspClientSecret = process.env.GST_GSP_CLIENT_SECRET?.trim();
    if (!cleanIrn && gspApiUrl && gspClientId) {
      try {
        const gspRes = await fetch(gspApiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'client-id': gspClientId,
            ...(gspClientSecret ? { 'client-secret': gspClientSecret } : {}),
            ...(sellerGstin ? { gstin: sellerGstin } : {}),
          },
          body: JSON.stringify(nicPayload),
        });
        const rawText = await gspRes.text().catch(() => '');
        if (gspRes.ok && rawText) {
          const parsed = JSON.parse(rawText) as Record<string, unknown>;
          const dataObj = (parsed.data || parsed.Data || parsed) as Record<string, unknown>;
          const irnVal = dataObj.Irn ?? dataObj.irn;
          const ackVal = dataObj.AckNo ?? dataObj.ackNo ?? dataObj.AckNumber;
          const qrVal = dataObj.SignedQRCode ?? dataObj.signedQrCode;
          if (typeof irnVal === 'string' && irnVal.trim()) {
            cleanIrn = irnVal.trim();
            cleanAck = ackVal ? String(ackVal).trim() : null;
            signedQrFromGsp = typeof qrVal === 'string' && qrVal.trim() ? qrVal.trim() : null;
            gspDispatched = true;
          } else {
            gspMessage = 'GSP responded without an IRN; NIC JSON payload returned for manual review.';
          }
        } else {
          gspMessage = `GSP HTTP ${gspRes.status}: ${rawText.slice(0, 180) || 'No IRN returned'}`;
        }
      } catch (err) {
        gspMessage = `GSP connection failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    }

    let updatedInvoice = invoice;
    if (cleanIrn) {
      const qrData =
        signedQrFromGsp ||
        JSON.stringify({
          SellerGstin: sellerGstin,
          BuyerGstin: buyerGstin || 'URP',
          DocNo: invoice.invoiceNumber,
          DocDt: nicPayload.DocDtls.Dt,
          TotInvVal: nicPayload.ValDtls.TotInvVal,
          Irn: cleanIrn,
        });
      updatedInvoice = await this.prisma.salesInvoice.update({
        where: { id: invoice.id },
        data: {
          irn: cleanIrn,
          ackNumber: cleanAck,
          ackDate: new Date(),
          signedQrCode: qrData,
        },
        include: {
          business: true,
          dealer: { include: { addresses: { where: { isPrimary: true }, take: 1 } } },
          items: { include: { product: true } },
        },
      });
    }

    return {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      configuredGsp: invoice.business.gstPortalGspProvider || null,
      gspApiConfigured: Boolean(gspApiUrl && gspClientId),
      gspDispatched,
      gspMessage,
      irn: updatedInvoice.irn,
      ackNumber: updatedInvoice.ackNumber,
      signedQrCode: updatedInvoice.signedQrCode,
      nicPayload,
      readyForPortalUpload: Boolean(sellerGstin.length === 15),
    };
  }

  async updateEwayBill(
    user: AuthenticatedUser,
    invoiceId: string,
    input: { ewayBillNumber: string; ewayBillDate?: string },
  ) {
    const inv = await this.prisma.salesInvoice.findFirst({
      where: { id: invoiceId, businessId: user.businessId },
    });
    if (!inv) throw new NotFoundException('Sales invoice not found');
    return this.prisma.salesInvoice.update({
      where: { id: inv.id },
      data: {
        ewayBillNumber: input.ewayBillNumber.trim(),
        ewayBillDate: input.ewayBillDate ? new Date(input.ewayBillDate) : new Date(),
      },
      select: { id: true, invoiceNumber: true, ewayBillNumber: true, ewayBillDate: true },
    });
  }
}
