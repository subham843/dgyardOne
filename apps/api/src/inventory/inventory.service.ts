import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StockMovementType } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { SequenceService } from '../common/services/sequence.service';
import { PrismaService } from '../prisma/prisma.service';
import { allocateFefoBatches, sortBatchesFefo } from './fefo-allocator';

export type AdjustmentMovementInputType =
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'DAMAGED_OUT'
  | 'EXPIRED_OUT';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequenceService: SequenceService,
    private readonly auditService: AuditService,
  ) {}

  listGodowns(businessId: string) {
    return this.prisma.godown.findMany({
      where: { businessId, isActive: true },
      include: { branch: { select: { id: true, name: true, code: true } } },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  async listBatchBalances(
    businessId: string,
    filters?: { godownId?: string; search?: string; nearExpiryDays?: number },
  ) {
    const q = filters?.search?.trim();
    const nearDays = filters?.nearExpiryDays ?? 60;
    const now = new Date();
    const nearCutoff = new Date(now);
    nearCutoff.setDate(nearCutoff.getDate() + nearDays);

    const rows = await this.prisma.inventoryBalance.findMany({
      where: {
        businessId,
        godownId: filters?.godownId || undefined,
        quantity: { not: 0 },
        product: { isService: false },
        ...(q
          ? {
              OR: [
                { product: { name: { contains: q, mode: 'insensitive' } } },
                { product: { sku: { contains: q, mode: 'insensitive' } } },
                { product: { barcode: { contains: q, mode: 'insensitive' } } },
                { batch: { batchNumber: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        godown: { select: { id: true, code: true, name: true } },
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            purchasePrice: true,
            sellingPrice: true,
            minStockLevel: true,
            unit: { select: { shortCode: true } },
            brand: { select: { name: true } },
          },
        },
        batch: true,
      },
    });

    const mapped = rows.map((r) => {
      const unitCost =
        Number(r.batch.purchaseCost) > 0
          ? Number(r.batch.purchaseCost)
          : Number(r.product.purchasePrice);
      const stockValue = Number((r.quantity * unitCost).toFixed(2));
      const exp = r.batch.expiryDate;
      let expiryStatus: 'EXPIRED' | 'NEAR_EXPIRY' | 'OK' | 'NO_EXPIRY' = 'NO_EXPIRY';
      let daysToExpiry: number | null = null;
      if (exp) {
        daysToExpiry = Math.ceil((exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        if (exp <= now) expiryStatus = 'EXPIRED';
        else if (exp <= nearCutoff) expiryStatus = 'NEAR_EXPIRY';
        else expiryStatus = 'OK';
      }

      return {
        id: r.id,
        godown: r.godown,
        productId: r.productId,
        productName: r.product.name,
        sku: r.product.sku,
        brandName: r.product.brand?.name ?? null,
        unitShortCode: r.product.unit?.shortCode ?? '',
        batchId: r.batchId,
        batchNumber: r.batch.batchNumber,
        manufacturingDate: r.batch.manufacturingDate,
        expiryDate: exp,
        createdAt: r.batch.createdAt,
        quantity: r.quantity,
        unitCost,
        stockValue,
        expiryStatus,
        daysToExpiry,
      };
    });

    // Return in FEFO order so Store Manager sees earliest expiring stock first
    const sortedKeys = sortBatchesFefo(
      mapped.map((m) => ({
        batchId: m.id,
        batchNumber: m.batchNumber,
        availableQty: m.quantity,
        expiryDate: m.expiryDate,
        createdAt: m.createdAt,
      })),
    ).map((x) => x.batchId);

    const byId = new Map(mapped.map((m) => [m.id, m]));
    return sortedKeys.map((id) => byId.get(id)!);
  }

  async getStockSummary(businessId: string, godownId?: string) {
    const [products, balances, movements] = await Promise.all([
      this.prisma.product.findMany({
        where: { businessId, isActive: true, isService: false },
        include: {
          brand: { select: { name: true } },
          unit: { select: { shortCode: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.inventoryBalance.findMany({
        where: {
          businessId,
          godownId: godownId || undefined,
          product: { isService: false },
        },
        include: { batch: { select: { purchaseCost: true } } },
      }),
      this.prisma.stockMovement.groupBy({
        by: ['productId', 'movementType'],
        where: {
          businessId,
          godownId: godownId || undefined,
          product: { isService: false },
        },
        _sum: { quantityDelta: true },
      }),
    ]);

    const balanceByProd = new Map<string, { qty: number; value: number }>();
    const prodPriceMap = new Map(products.map((p) => [p.id, Number(p.purchasePrice)]));

    for (const b of balances) {
      const prev = balanceByProd.get(b.productId) ?? { qty: 0, value: 0 };
      const cost =
        Number(b.batch.purchaseCost) > 0
          ? Number(b.batch.purchaseCost)
          : (prodPriceMap.get(b.productId) ?? 0);
      prev.qty += b.quantity;
      prev.value += b.quantity * cost;
      balanceByProd.set(b.productId, prev);
    }

    const movByProd = new Map<
      string,
      {
        received: number;
        sold: number;
        returned: number;
        damaged: number;
        expired: number;
      }
    >();
    for (const m of movements) {
      const entry = movByProd.get(m.productId) ?? {
        received: 0,
        sold: 0,
        returned: 0,
        damaged: 0,
        expired: 0,
      };
      const qty = Math.abs(m._sum.quantityDelta ?? 0);
      if (m.movementType === 'PURCHASE_IN') entry.received += qty;
      else if (m.movementType === 'SALE_OUT') entry.sold += qty;
      else if (
        m.movementType === 'SALES_RETURN_IN' ||
        m.movementType === 'PURCHASE_RETURN_OUT'
      ) {
        entry.returned += qty;
      } else if (m.movementType === 'DAMAGED_OUT') entry.damaged += qty;
      else if (m.movementType === 'EXPIRED_OUT') entry.expired += qty;
      movByProd.set(m.productId, entry);
    }

    let totalStockValue = 0;
    let totalUnits = 0;
    let lowStockCount = 0;

    const items = products.map((p) => {
      const bal = balanceByProd.get(p.id) ?? { qty: 0, value: 0 };
      const mov = movByProd.get(p.id) ?? {
        received: 0,
        sold: 0,
        returned: 0,
        damaged: 0,
        expired: 0,
      };
      const isLowStock = bal.qty <= p.minStockLevel;
      if (isLowStock) lowStockCount += 1;
      totalStockValue += bal.value;
      totalUnits += bal.qty;

      return {
        productId: p.id,
        name: p.name,
        sku: p.sku,
        brandName: p.brand?.name ?? null,
        unitShortCode: p.unit?.shortCode ?? '',
        currentStock: bal.qty,
        minStockLevel: p.minStockLevel,
        isLowStock,
        stockValue: Number(bal.value.toFixed(2)),
        receivedQty: mov.received,
        soldQty: mov.sold,
        returnedQty: mov.returned,
        damagedQty: mov.damaged,
        expiredQty: mov.expired,
      };
    });

    return {
      totals: {
        totalProducts: items.length,
        totalUnits,
        totalStockValue: Number(totalStockValue.toFixed(2)),
        lowStockCount,
      },
      items,
    };
  }

  async getAlerts(businessId: string, days = 60) {
    const [summary, batches] = await Promise.all([
      this.getStockSummary(businessId),
      this.listBatchBalances(businessId, { nearExpiryDays: days }),
    ]);

    const lowStockProducts = summary.items.filter((i) => i.isLowStock);
    const expiryAlerts = batches.filter(
      (b) => b.expiryStatus === 'EXPIRED' || b.expiryStatus === 'NEAR_EXPIRY',
    );

    return {
      lowStockProducts,
      expiryAlerts,
      nearExpiryDays: days,
    };
  }

  async getFefoPlan(businessId: string, godownId: string, productId: string, qty: number) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    const balances = await this.prisma.inventoryBalance.findMany({
      where: { businessId, godownId, productId, quantity: { gt: 0 } },
      include: { batch: true },
    });

    const candidates = balances.map((b) => ({
      batchId: b.batchId,
      batchNumber: b.batch.batchNumber,
      availableQty: b.quantity,
      expiryDate: b.batch.expiryDate,
      createdAt: b.batch.createdAt,
    }));

    try {
      return allocateFefoBatches(candidates, qty, business?.allowNegativeStock ?? false);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'FEFO allocation failed');
    }
  }

  async listMovements(
    businessId: string,
    filters?: { godownId?: string; productId?: string; limit?: number },
  ) {
    return this.prisma.stockMovement.findMany({
      where: {
        businessId,
        godownId: filters?.godownId || undefined,
        productId: filters?.productId || undefined,
        product: { isService: false },
      },
      include: {
        godown: { select: { name: true, code: true } },
        product: { select: { name: true, sku: true } },
        batch: { select: { batchNumber: true, expiryDate: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(filters?.limit ?? 100, 300),
    });
  }

  async createAdjustment(
    businessId: string,
    memberId: string,
    input: {
      godownId: string;
      productId: string;
      batchNumber?: string;
      movementType: AdjustmentMovementInputType;
      quantity: number;
      adjustmentDate: string;
      expiryDate?: string;
      unitCost?: number;
      reason: string;
    },
  ) {
    const [business, godown, product] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId } }),
      this.prisma.godown.findFirst({ where: { id: input.godownId, businessId } }),
      this.prisma.product.findFirst({ where: { id: input.productId, businessId } }),
    ]);

    if (!godown) throw new NotFoundException('Godown not found');
    if (!product) throw new NotFoundException('Product not found');
    if (product.isService) {
      throw new BadRequestException('Service items do not have inventory to adjust');
    }

    const isInbound = input.movementType === 'ADJUSTMENT_IN';
    const batchNumber =
      business?.enableBatchNumber && input.batchNumber?.trim()
        ? input.batchNumber.trim()
        : 'DEFAULT';

    const adjustment = await this.prisma.$transaction(async (tx) => {
      let batch = await tx.productBatch.findUnique({
        where: {
          businessId_productId_batchNumber: {
            businessId,
            productId: product.id,
            batchNumber,
          },
        },
      });

      if (!batch) {
        if (!isInbound) {
          throw new NotFoundException(`Batch "${batchNumber}" not found for ${product.name}`);
        }
        batch = await tx.productBatch.create({
          data: {
            businessId,
            productId: product.id,
            batchNumber,
            expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
            purchaseCost: input.unitCost ?? Number(product.purchasePrice),
          },
        });
      }

      const existingBal = await tx.inventoryBalance.findUnique({
        where: {
          godownId_productId_batchId: {
            godownId: godown.id,
            productId: product.id,
            batchId: batch.id,
          },
        },
      });

      const currentQty = existingBal?.quantity ?? 0;
      const delta = isInbound ? input.quantity : -input.quantity;
      const nextQty = currentQty + delta;

      if (nextQty < 0 && !business?.allowNegativeStock) {
        throw new BadRequestException(
          `Insufficient batch stock in ${godown.name} (available: ${currentQty}, requested deduction: ${input.quantity})`,
        );
      }

      const adjustmentNumber = await this.sequenceService.nextNumber(
        tx,
        businessId,
        'STOCK_ADJUSTMENT',
        'ADJ-',
      );

      const createdAdj = await tx.stockAdjustment.create({
        data: {
          businessId,
          godownId: godown.id,
          adjustmentNumber,
          adjustmentDate: new Date(input.adjustmentDate),
          reason: input.reason.trim(),
        },
      });

      await tx.inventoryBalance.upsert({
        where: {
          godownId_productId_batchId: {
            godownId: godown.id,
            productId: product.id,
            batchId: batch.id,
          },
        },
        update: { quantity: nextQty },
        create: {
          businessId,
          godownId: godown.id,
          productId: product.id,
          batchId: batch.id,
          quantity: nextQty,
        },
      });

      await tx.stockMovement.create({
        data: {
          businessId,
          godownId: godown.id,
          productId: product.id,
          batchId: batch.id,
          movementType: input.movementType as StockMovementType,
          quantityDelta: delta,
          referenceType: 'STOCK_ADJUSTMENT',
          referenceId: createdAdj.id,
          remarks: input.reason.trim(),
        },
      });

      return createdAdj;
    });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'STOCK_ADJUSTED',
      entityType: 'StockAdjustment',
      entityId: adjustment.id,
      newValues: {
        adjustmentNumber: adjustment.adjustmentNumber,
        movementType: input.movementType,
        productId: input.productId,
        batchNumber,
        quantity: input.quantity,
      },
    });

    return adjustment;
  }

  async createTransfer(
    businessId: string,
    memberId: string,
    input: {
      fromGodownId: string;
      toGodownId: string;
      productId: string;
      batchId: string;
      quantity: number;
      transferDate: string;
      remarks?: string;
    },
  ) {
    if (input.fromGodownId === input.toGodownId) {
      throw new BadRequestException('Source and destination godowns must be different');
    }

    const [business, fromGodown, toGodown, batch, product] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId } }),
      this.prisma.godown.findFirst({ where: { id: input.fromGodownId, businessId } }),
      this.prisma.godown.findFirst({ where: { id: input.toGodownId, businessId } }),
      this.prisma.productBatch.findFirst({
        where: { id: input.batchId, businessId, productId: input.productId },
      }),
      this.prisma.product.findFirst({
        where: { id: input.productId, businessId },
        select: { id: true, isService: true },
      }),
    ]);

    if (!fromGodown || !toGodown) throw new NotFoundException('Godown not found');
    if (!batch) throw new NotFoundException('Batch not found for product');
    if (product?.isService) {
      throw new BadRequestException('Service items cannot be transferred between godowns');
    }

    const transfer = await this.prisma.$transaction(async (tx) => {
      const sourceBal = await tx.inventoryBalance.findUnique({
        where: {
          godownId_productId_batchId: {
            godownId: fromGodown.id,
            productId: input.productId,
            batchId: batch.id,
          },
        },
      });

      const available = sourceBal?.quantity ?? 0;
      if (available < input.quantity && !business?.allowNegativeStock) {
        throw new BadRequestException(
          `Insufficient stock in ${fromGodown.name} (available: ${available})`,
        );
      }

      const transferNumber = await this.sequenceService.nextNumber(
        tx,
        businessId,
        'STOCK_TRANSFER',
        'TRF-',
      );

      const createdTransfer = await tx.stockTransfer.create({
        data: {
          businessId,
          fromGodownId: fromGodown.id,
          toGodownId: toGodown.id,
          transferNumber,
          transferDate: new Date(input.transferDate),
          remarks: input.remarks?.trim() || null,
        },
      });

      await tx.inventoryBalance.upsert({
        where: {
          godownId_productId_batchId: {
            godownId: fromGodown.id,
            productId: input.productId,
            batchId: batch.id,
          },
        },
        update: { quantity: available - input.quantity },
        create: {
          businessId,
          godownId: fromGodown.id,
          productId: input.productId,
          batchId: batch.id,
          quantity: available - input.quantity,
        },
      });

      await tx.inventoryBalance.upsert({
        where: {
          godownId_productId_batchId: {
            godownId: toGodown.id,
            productId: input.productId,
            batchId: batch.id,
          },
        },
        update: { quantity: { increment: input.quantity } },
        create: {
          businessId,
          godownId: toGodown.id,
          productId: input.productId,
          batchId: batch.id,
          quantity: input.quantity,
        },
      });

      await tx.stockMovement.createMany({
        data: [
          {
            businessId,
            godownId: fromGodown.id,
            productId: input.productId,
            batchId: batch.id,
            movementType: 'TRANSFER_OUT',
            quantityDelta: -input.quantity,
            referenceType: 'STOCK_TRANSFER',
            referenceId: createdTransfer.id,
            remarks: `Transfer to ${toGodown.name}`,
          },
          {
            businessId,
            godownId: toGodown.id,
            productId: input.productId,
            batchId: batch.id,
            movementType: 'TRANSFER_IN',
            quantityDelta: input.quantity,
            referenceType: 'STOCK_TRANSFER',
            referenceId: createdTransfer.id,
            remarks: `Transfer from ${fromGodown.name}`,
          },
        ],
      });

      return createdTransfer;
    });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'STOCK_TRANSFERRED',
      entityType: 'StockTransfer',
      entityId: transfer.id,
      newValues: {
        transferNumber: transfer.transferNumber,
        fromGodownId: fromGodown.id,
        toGodownId: toGodown.id,
        productId: input.productId,
        quantity: input.quantity,
      },
    });

    return transfer;
  }
}
