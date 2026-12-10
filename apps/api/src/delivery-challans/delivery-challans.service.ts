import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { SequenceService } from '../common/services/sequence.service';
import { PrismaService } from '../prisma/prisma.service';
import { SalesService } from '../sales/sales.service';

@Injectable()
export class DeliveryChallansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequenceService: SequenceService,
    private readonly salesService: SalesService,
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

  async listChallans(businessId: string, filters?: { dealerId?: string; status?: string }) {
    const rows = await this.prisma.deliveryChallan.findMany({
      where: {
        businessId,
        dealerId: filters?.dealerId || undefined,
        status: filters?.status || undefined,
      },
      include: {
        dealer: { select: { id: true, name: true, shopName: true, mobile: true, gstin: true } },
        branch: { select: { id: true, name: true, code: true } },
        godown: { select: { id: true, name: true, code: true } },
        items: { include: { product: { select: { id: true, name: true, sku: true, hsnCode: true } } } },
      },
      orderBy: [{ challanDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });

    return rows.map((dc) => ({
      ...dc,
      totalValue: Number(dc.totalValue),
      items: dc.items.map((it) => ({
        ...it,
        unitPrice: Number(it.unitPrice),
        totalAmount: Number(it.totalAmount),
      })),
    }));
  }

  async createChallan(
    user: AuthenticatedUser,
    input: {
      dealerId: string;
      branchId?: string;
      godownId?: string;
      challanDate?: string;
      challanType?: 'DISPATCH' | 'JOB_WORK' | 'APPROVAL_SAMPLE' | 'RETURNABLE';
      transporterName?: string;
      vehicleNumber?: string;
      lrNumber?: string;
      ewayBillNumber?: string;
      remarks?: string;
      items: Array<{
        productId: string;
        quantity: number;
        unitPrice?: number;
        batchNumber?: string;
        serialNumbers?: string;
        variantLabel?: string;
      }>;
    },
  ) {
    const dealer = await this.prisma.dealer.findFirst({
      where: { id: input.dealerId, businessId: user.businessId, isActive: true },
    });
    if (!dealer) throw new NotFoundException('Active customer/dealer not found');

    const [branchId, godownId] = await Promise.all([
      this.resolveBranchId(user.businessId, input.branchId ?? user.branchId),
      this.resolveGodownId(user.businessId, input.godownId ?? user.godownId),
    ]);

    const productIds = [...new Set(input.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, businessId: user.businessId, isActive: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    let totalValue = 0;
    const itemRows = input.items.map((it) => {
      const prod = productMap.get(it.productId);
      if (!prod) throw new NotFoundException(`Product ${it.productId} not found`);
      const unitPrice =
        typeof it.unitPrice === 'number' && Number.isFinite(it.unitPrice)
          ? Number(it.unitPrice.toFixed(2))
          : Number(prod.dealerPrice) > 0
            ? Number(prod.dealerPrice)
            : Number(prod.sellingPrice);
      const lineTotal = Number((unitPrice * it.quantity).toFixed(2));
      totalValue += lineTotal;
      return {
        productId: prod.id,
        quantity: it.quantity,
        unitPrice,
        totalAmount: lineTotal,
        batchNumber: it.batchNumber?.trim() || null,
        serialNumbers: it.serialNumbers?.trim() || null,
        variantLabel: it.variantLabel?.trim() || null,
      };
    });

    const created = await this.prisma.$transaction(async (tx) => {
      const challanNumber = await this.sequenceService.nextNumber(
        tx,
        user.businessId,
        'DELIVERY_CHALLAN',
        'DC-',
      );
      return tx.deliveryChallan.create({
        data: {
          businessId: user.businessId,
          branchId,
          godownId,
          dealerId: dealer.id,
          challanNumber,
          challanDate: input.challanDate ? new Date(input.challanDate) : new Date(),
          challanType: input.challanType || 'DISPATCH',
          transporterName: input.transporterName?.trim() || null,
          vehicleNumber: input.vehicleNumber?.trim().toUpperCase() || null,
          lrNumber: input.lrNumber?.trim() || null,
          ewayBillNumber: input.ewayBillNumber?.trim() || null,
          status: 'DISPATCHED',
          totalValue: Number(totalValue.toFixed(2)),
          remarks: input.remarks?.trim() || null,
          items: { create: itemRows },
        },
        include: {
          dealer: { select: { id: true, name: true, shopName: true, mobile: true } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      });
    });

    return { ...created, totalValue: Number(created.totalValue) };
  }

  async updateStatus(businessId: string, id: string, status: string) {
    const existing = await this.prisma.deliveryChallan.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Delivery challan not found');
    return this.prisma.deliveryChallan.update({ where: { id }, data: { status } });
  }

  async convertToInvoice(user: AuthenticatedUser, id: string) {
    const dc = await this.prisma.deliveryChallan.findFirst({
      where: { id, businessId: user.businessId },
      include: { items: true },
    });
    if (!dc) throw new NotFoundException('Delivery challan not found');
    if (dc.convertedInvoiceId) {
      throw new BadRequestException('Delivery challan is already converted to an invoice');
    }

    const invoice = await this.salesService.createInvoice(user, {
      dealerId: dc.dealerId,
      branchId: dc.branchId,
      godownId: dc.godownId,
      isGstInvoice: true,
      items: dc.items.map((it) => ({
        productId: it.productId,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice),
        serialNumbers: it.serialNumbers ?? undefined,
        variantLabel: it.variantLabel ?? undefined,
      })),
    });

    await this.prisma.deliveryChallan.update({
      where: { id: dc.id },
      data: { status: 'CONVERTED_TO_INVOICE', convertedInvoiceId: invoice.id },
    });

    return { challanId: dc.id, invoice };
  }
}
