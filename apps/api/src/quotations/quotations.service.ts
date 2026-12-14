import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { calculateLineTotals } from '@dgyard/shared';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { SequenceService } from '../common/services/sequence.service';
import { DeliveryChallansService } from '../delivery-challans/delivery-challans.service';
import { PrismaService } from '../prisma/prisma.service';
import { SalesService } from '../sales/sales.service';

@Injectable()
export class QuotationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequenceService: SequenceService,
    private readonly salesService: SalesService,
    private readonly deliveryChallansService: DeliveryChallansService,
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

  async listQuotations(businessId: string, filters?: { dealerId?: string; status?: string }) {
    const rows = await this.prisma.quotation.findMany({
      where: {
        businessId,
        dealerId: filters?.dealerId || undefined,
        status: filters?.status || undefined,
      },
      include: {
        dealer: { select: { id: true, name: true, shopName: true, mobile: true, gstin: true } },
        branch: { select: { id: true, name: true, code: true } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true, hsnCode: true, taxPercent: true } },
          },
        },
      },
      orderBy: [{ quotationDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });

    return rows.map((q) => ({
      ...q,
      subtotal: Number(q.subtotal),
      discountAmount: Number(q.discountAmount),
      taxAmount: Number(q.taxAmount),
      totalAmount: Number(q.totalAmount),
      exchangeRate: Number(q.exchangeRate),
      items: q.items.map((it) => ({
        ...it,
        unitPrice: Number(it.unitPrice),
        discountPercent: Number(it.discountPercent),
        taxPercent: Number(it.taxPercent),
        totalAmount: Number(it.totalAmount),
        product: { ...it.product, taxPercent: Number(it.product.taxPercent) },
      })),
    }));
  }

  async createQuotation(
    user: AuthenticatedUser,
    input: {
      dealerId: string;
      branchId?: string;
      quotationDate?: string;
      validUntil?: string;
      contactName?: string;
      contactMobile?: string;
      termsAndNotes?: string;
      currencyCode?: string;
      exchangeRate?: number;
      items: Array<{
        productId: string;
        quantity: number;
        unitPrice?: number;
        discountPercent?: number;
        variantLabel?: string;
      }>;
    },
  ) {
    const dealer = await this.prisma.dealer.findFirst({
      where: { id: input.dealerId, businessId: user.businessId, isActive: true },
    });
    if (!dealer) throw new NotFoundException('Active customer/dealer not found');

    const branchId = await this.resolveBranchId(user.businessId, input.branchId ?? user.branchId);
    const productIds = [...new Set(input.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, businessId: user.businessId, isActive: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    let subtotal = 0;
    let discountAmount = 0;
    let taxAmount = 0;
    let totalAmount = 0;

    const lineRows = input.items.map((it) => {
      const prod = productMap.get(it.productId);
      if (!prod) throw new NotFoundException(`Product ${it.productId} not found`);
      const unitPrice =
        typeof it.unitPrice === 'number' && Number.isFinite(it.unitPrice)
          ? Number(it.unitPrice.toFixed(2))
          : Number(prod.dealerPrice) > 0
            ? Number(prod.dealerPrice)
            : Number(prod.sellingPrice);
      const discPct = it.discountPercent ?? 0;
      const taxPct = Number(prod.taxPercent);
      const calc = calculateLineTotals({
        quantity: it.quantity,
        unitPrice,
        discountPercent: discPct,
        taxPercent: taxPct,
        isGstApplicable: true,
      });
      subtotal += calc.grossAmount;
      discountAmount += calc.discountAmount;
      taxAmount += calc.taxAmount;
      totalAmount += calc.netAmount;

      return {
        productId: prod.id,
        quantity: it.quantity,
        unitPrice,
        discountPercent: discPct,
        taxPercent: taxPct,
        totalAmount: calc.netAmount,
        variantLabel: it.variantLabel?.trim() || null,
      };
    });

    const currencyCode = (input.currencyCode || 'INR').trim().toUpperCase();
    const exchangeRate =
      input.exchangeRate && Number.isFinite(input.exchangeRate) && input.exchangeRate > 0
        ? Number(input.exchangeRate.toFixed(4))
        : 1;

    const created = await this.prisma.$transaction(async (tx) => {
      const quotationNumber = await this.sequenceService.nextNumber(
        tx,
        user.businessId,
        'QUOTATION',
        'QT-',
      );
      return tx.quotation.create({
        data: {
          businessId: user.businessId,
          branchId,
          dealerId: dealer.id,
          quotationNumber,
          quotationDate: input.quotationDate ? new Date(input.quotationDate) : new Date(),
          validUntil: input.validUntil ? new Date(input.validUntil) : null,
          contactName: input.contactName?.trim() || null,
          contactMobile: input.contactMobile?.trim() || null,
          status: 'SENT',
          subtotal: Number(subtotal.toFixed(2)),
          discountAmount: Number(discountAmount.toFixed(2)),
          taxAmount: Number(taxAmount.toFixed(2)),
          totalAmount: Number(totalAmount.toFixed(2)),
          currencyCode,
          exchangeRate,
          termsAndNotes: input.termsAndNotes?.trim() || null,
          items: { create: lineRows },
        },
        include: {
          dealer: { select: { id: true, name: true, shopName: true, mobile: true } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      });
    });

    return {
      ...created,
      subtotal: Number(created.subtotal),
      discountAmount: Number(created.discountAmount),
      taxAmount: Number(created.taxAmount),
      totalAmount: Number(created.totalAmount),
      exchangeRate: Number(created.exchangeRate),
    };
  }

  async updateStatus(businessId: string, id: string, status: string) {
    const existing = await this.prisma.quotation.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Quotation not found');
    return this.prisma.quotation.update({ where: { id }, data: { status } });
  }

  async convertToInvoice(user: AuthenticatedUser, id: string) {
    const q = await this.prisma.quotation.findFirst({
      where: { id, businessId: user.businessId },
      include: { items: true },
    });
    if (!q) throw new NotFoundException('Quotation not found');
    if (q.convertedInvId) {
      throw new BadRequestException('Quotation is already converted to an invoice');
    }

    const invoice = await this.salesService.createInvoice(user, {
      dealerId: q.dealerId,
      branchId: q.branchId,
      isGstInvoice: true,
      currencyCode: q.currencyCode || 'INR',
      exchangeRate: Number(q.exchangeRate) || 1,
      items: q.items.map((it) => ({
        productId: it.productId,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice),
        discountPercent: Number(it.discountPercent),
        variantLabel: it.variantLabel ?? undefined,
      })),
    });

    await this.prisma.quotation.update({
      where: { id: q.id },
      data: { status: 'CONVERTED', convertedInvId: invoice.id },
    });

    return { quotationId: q.id, invoice };
  }

  async convertToChallan(user: AuthenticatedUser, id: string) {
    const q = await this.prisma.quotation.findFirst({
      where: { id, businessId: user.businessId },
      include: { items: true },
    });
    if (!q) throw new NotFoundException('Quotation not found');
    if (q.status === 'REJECTED') {
      throw new BadRequestException('Rejected quotation cannot be converted to a delivery challan');
    }

    const challan = await this.deliveryChallansService.createChallan(user, {
      dealerId: q.dealerId,
      branchId: q.branchId,
      challanType: 'DISPATCH',
      remarks: `From Quotation ${q.quotationNumber}`,
      items: q.items.map((it) => ({
        productId: it.productId,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice),
        variantLabel: it.variantLabel ?? undefined,
      })),
    });

    await this.prisma.quotation.update({
      where: { id: q.id },
      data: { status: q.convertedInvId ? 'CONVERTED' : 'CHALLAN_ISSUED' },
    });

    return { quotationId: q.id, challan };
  }
}
