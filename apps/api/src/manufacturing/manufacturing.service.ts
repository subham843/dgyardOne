import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { allocateFefoBatches } from '../inventory/fefo-allocator';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ManufacturingService {
  constructor(private readonly prisma: PrismaService) {}

  async listBoms(businessId: string) {
    const rows = await this.prisma.bomRecipe.findMany({
      where: { businessId, isActive: true },
      include: {
        finishedProduct: { select: { id: true, name: true, sku: true } },
        items: {
          include: { rawProduct: { select: { id: true, name: true, sku: true, purchasePrice: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      ...r,
      items: r.items.map((it) => ({
        ...it,
        quantityReq: Number(it.quantityReq),
        rawProduct: {
          ...it.rawProduct,
          purchasePrice: Number(it.rawProduct.purchasePrice),
        },
      })),
    }));
  }

  async createBom(
    businessId: string,
    input: {
      finishedProductId: string;
      name: string;
      yieldQuantity?: number;
      notes?: string;
      items: Array<{ rawProductId: string; quantityReq: number }>;
    },
  ) {
    const finished = await this.prisma.product.findFirst({
      where: { id: input.finishedProductId, businessId, isActive: true },
    });
    if (!finished) throw new NotFoundException('Finished product not found');

    return this.prisma.bomRecipe.create({
      data: {
        businessId,
        finishedProductId: finished.id,
        name: input.name.trim(),
        yieldQuantity: input.yieldQuantity ?? 1,
        notes: input.notes?.trim() || null,
        items: {
          create: input.items.map((it) => ({
            rawProductId: it.rawProductId,
            quantityReq: it.quantityReq,
          })),
        },
      },
      include: {
        finishedProduct: { select: { id: true, name: true, sku: true } },
        items: { include: { rawProduct: { select: { id: true, name: true, sku: true } } } },
      },
    });
  }

  async listProductionOrders(businessId: string) {
    return this.prisma.productionOrder.findMany({
      where: { businessId },
      include: {
        godown: { select: { id: true, name: true, code: true } },
        bom: { include: { finishedProduct: { select: { id: true, name: true, sku: true } } } },
      },
      orderBy: [{ productionDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
  }

  async executeProduction(
    businessId: string,
    input: {
      bomId: string;
      godownId?: string;
      batchCount: number;
      batchNumber?: string;
      productionDate?: string;
      remarks?: string;
    },
  ) {
    const [business, bom] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId } }),
      this.prisma.bomRecipe.findFirst({
        where: { id: input.bomId, businessId, isActive: true },
        include: { finishedProduct: true, items: true },
      }),
    ]);
    if (!business) throw new NotFoundException('Business not found');
    if (!bom) throw new NotFoundException('BOM recipe not found');

    let godownId = input.godownId;
    if (!godownId) {
      const def = await this.prisma.godown.findFirst({ where: { businessId, isDefault: true } });
      if (!def) throw new BadRequestException('No default godown configured');
      godownId = def.id;
    }

    const producedQty = Math.max(1, bom.yieldQuantity * input.batchCount);
    const targetBatchNum =
      input.batchNumber?.trim() || `MFG-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}`;

    return this.prisma.$transaction(async (tx) => {
      // 1. Deduct each raw material from godown stock via FEFO
      for (const ing of bom.items) {
        const needed = Math.ceil(Number(ing.quantityReq) * input.batchCount);
        const balances = await tx.inventoryBalance.findMany({
          where: { businessId, godownId, productId: ing.rawProductId },
          include: { batch: true },
        });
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
            needed,
            business.allowNegativeStock,
          );
        } catch (err) {
          throw new BadRequestException(
            err instanceof Error ? err.message : 'Insufficient raw material stock for production',
          );
        }

        for (const alloc of allocations) {
          await tx.inventoryBalance.update({
            where: {
              godownId_productId_batchId: {
                godownId,
                productId: ing.rawProductId,
                batchId: alloc.batchId,
              },
            },
            data: { quantity: { decrement: alloc.quantity } },
          });
          await tx.stockMovement.create({
            data: {
              businessId,
              godownId,
              productId: ing.rawProductId,
              batchId: alloc.batchId,
              movementType: 'ADJUSTMENT_OUT',
              quantityDelta: -alloc.quantity,
              referenceType: 'PRODUCTION_CONSUME',
              remarks: `BOM ${bom.name} (${input.batchCount} batch)`,
            },
          });
        }
      }

      // 2. Add finished product batch & increment balance
      const batch = await tx.productBatch.upsert({
        where: {
          businessId_productId_batchNumber: {
            businessId,
            productId: bom.finishedProductId,
            batchNumber: targetBatchNum,
          },
        },
        update: {},
        create: {
          businessId,
          productId: bom.finishedProductId,
          batchNumber: targetBatchNum,
          manufacturingDate: input.productionDate ? new Date(input.productionDate) : new Date(),
          purchaseCost: Number(bom.finishedProduct.purchasePrice),
        },
      });

      await tx.inventoryBalance.upsert({
        where: {
          godownId_productId_batchId: {
            godownId,
            productId: bom.finishedProductId,
            batchId: batch.id,
          },
        },
        update: { quantity: { increment: producedQty } },
        create: {
          businessId,
          godownId,
          productId: bom.finishedProductId,
          batchId: batch.id,
          quantity: producedQty,
        },
      });

      await tx.stockMovement.create({
        data: {
          businessId,
          godownId,
          productId: bom.finishedProductId,
          batchId: batch.id,
          movementType: 'ADJUSTMENT_IN',
          quantityDelta: producedQty,
          referenceType: 'PRODUCTION_OUTPUT',
          remarks: `BOM ${bom.name} (${producedQty} units)`,
        },
      });

      return tx.productionOrder.create({
        data: {
          businessId,
          godownId,
          bomId: bom.id,
          batchCount: input.batchCount,
          producedQty,
          batchNumber: targetBatchNum,
          productionDate: input.productionDate ? new Date(input.productionDate) : new Date(),
          remarks: input.remarks?.trim() || null,
        },
      });
    });
  }
}
