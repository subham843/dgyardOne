import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PaymentMode, type Prisma } from '@prisma/client';
import {
  PERMISSIONS,
  applyBillDiscount,
  buildSkuSuggestion,
  calculateLineTotals,
  isInterStateSupply,
  matchProductCandidate,
  matchSupplierCandidate,
  normalizeScannerDate,
  splitGstAmount,
} from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import { DocumentScannerService } from '../common/services/document-scanner.service';
import { SequenceService } from '../common/services/sequence.service';
import { allocateFefoBatches } from '../inventory/fefo-allocator';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequenceService: SequenceService,
    private readonly auditService: AuditService,
    private readonly scanner: DocumentScannerService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private async resolveBranchId(businessId: string, preferred?: string | null): Promise<string> {
    if (preferred) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: preferred, businessId },
      });
      if (branch) return branch.id;
    }
    const def = await this.prisma.branch.findFirst({
      where: { businessId, isDefault: true },
    });
    if (!def) throw new BadRequestException('No default branch configured');
    return def.id;
  }

  private async resolveGodownId(businessId: string, preferred?: string | null): Promise<string> {
    if (preferred) {
      const godown = await this.prisma.godown.findFirst({
        where: { id: preferred, businessId },
      });
      if (godown) return godown.id;
    }
    const def = await this.prisma.godown.findFirst({
      where: { businessId, isDefault: true },
    });
    if (!def) throw new BadRequestException('No default godown configured');
    return def.id;
  }

  private async postBalancedJournal(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      entryDate: Date;
      referenceType: string;
      referenceId: string;
      narration: string;
      debitAccountCode: string;
      creditAccountCode: string;
      amount: number;
    },
  ) {
    if (params.amount <= 0) return;
    const [debitAcc, creditAcc] = await Promise.all([
      tx.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: params.debitAccountCode } },
      }),
      tx.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: params.creditAccountCode } },
      }),
    ]);
    if (!debitAcc || !creditAcc) return;

    const entryNumber = await this.sequenceService.nextNumber(
      tx,
      params.businessId,
      'JOURNAL_ENTRY',
      'JV-',
    );
    await tx.journalEntry.create({
      data: {
        businessId: params.businessId,
        entryNumber,
        entryDate: params.entryDate,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        narration: params.narration,
        lines: {
          create: [
            { accountId: debitAcc.id, debit: params.amount, credit: 0 },
            { accountId: creditAcc.id, debit: 0, credit: params.amount },
          ],
        },
      },
    });
  }

  private async receiveStockIntoGodown(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      godownId: string;
      referenceType: string;
      referenceId: string;
      items: Array<{
        productId: string;
        batchNumber: string;
        manufacturingDate?: Date | null;
        expiryDate?: Date | null;
        quantity: number;
        unitCost: number;
      }>;
    },
  ) {
    for (const item of params.items) {
      const batch = await tx.productBatch.upsert({
        where: {
          businessId_productId_batchNumber: {
            businessId: params.businessId,
            productId: item.productId,
            batchNumber: item.batchNumber.trim(),
          },
        },
        update: {
          manufacturingDate: item.manufacturingDate ?? undefined,
          expiryDate: item.expiryDate ?? undefined,
          purchaseCost: item.unitCost,
        },
        create: {
          businessId: params.businessId,
          productId: item.productId,
          batchNumber: item.batchNumber.trim(),
          manufacturingDate: item.manufacturingDate ?? null,
          expiryDate: item.expiryDate ?? null,
          purchaseCost: item.unitCost,
        },
      });

      await tx.inventoryBalance.upsert({
        where: {
          godownId_productId_batchId: {
            godownId: params.godownId,
            productId: item.productId,
            batchId: batch.id,
          },
        },
        update: { quantity: { increment: item.quantity } },
        create: {
          businessId: params.businessId,
          godownId: params.godownId,
          productId: item.productId,
          batchId: batch.id,
          quantity: item.quantity,
        },
      });

      await tx.stockMovement.create({
        data: {
          businessId: params.businessId,
          godownId: params.godownId,
          productId: item.productId,
          batchId: batch.id,
          movementType: 'PURCHASE_IN',
          quantityDelta: item.quantity,
          referenceType: params.referenceType,
          referenceId: params.referenceId,
        },
      });
    }
  }

  // --------------------------------------------------------------------------
  // PURCHASE ORDERS
  // --------------------------------------------------------------------------
  async listPurchaseOrders(businessId: string) {
    const orders = await this.prisma.purchaseOrder.findMany({
      where: { businessId },
      include: {
        supplier: { select: { id: true, name: true, mobile: true } },
        branch: { select: { id: true, name: true, code: true } },
        items: {
          include: { product: { select: { id: true, name: true, sku: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return orders.map((o) => ({
      ...o,
      totalAmount: Number(o.totalAmount),
      items: o.items.map((it) => ({
        ...it,
        rate: Number(it.rate),
        taxPercent: Number(it.taxPercent),
        totalAmount: Number(it.totalAmount),
      })),
    }));
  }

  async createPurchaseOrder(
    businessId: string,
    memberId: string,
    defaultBranchId: string | null,
    input: {
      supplierId: string;
      branchId?: string;
      orderDate: string;
      remarks?: string;
      items: Array<{
        productId: string;
        quantity: number;
        rate: number;
        taxPercent?: number;
      }>;
    },
  ) {
    const supplier = await this.prisma.supplier.findFirst({
      where: { id: input.supplierId, businessId },
    });
    if (!supplier) throw new NotFoundException('Supplier not found');

    const branchId = await this.resolveBranchId(businessId, input.branchId ?? defaultBranchId);

    const computedItems = input.items.map((item) => {
      const calc = calculateLineTotals({
        quantity: item.quantity,
        unitPrice: item.rate,
        taxPercent: item.taxPercent ?? 0,
        isGstApplicable: true,
      });
      return {
        productId: item.productId,
        quantity: item.quantity,
        rate: item.rate,
        taxPercent: item.taxPercent ?? 0,
        totalAmount: calc.netAmount,
      };
    });

    const totalAmount = Number(
      computedItems.reduce((sum, it) => sum + it.totalAmount, 0).toFixed(2),
    );

    const po = await this.prisma.$transaction(async (tx) => {
      const poNumber = await this.sequenceService.nextNumber(
        tx,
        businessId,
        'PURCHASE_ORDER',
        'PO-',
      );
      return tx.purchaseOrder.create({
        data: {
          businessId,
          branchId,
          supplierId: supplier.id,
          poNumber,
          orderDate: new Date(input.orderDate),
          status: 'ISSUED',
          totalAmount,
          remarks: input.remarks?.trim() || null,
          items: { create: computedItems },
        },
        include: {
          supplier: { select: { id: true, name: true } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      });
    }, { timeout: 25000, maxWait: 10000 });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'PURCHASE_ORDER_CREATED',
      entityType: 'PurchaseOrder',
      entityId: po.id,
      newValues: { poNumber: po.poNumber, totalAmount },
    });

    return po;
  }

  // --------------------------------------------------------------------------
  // GOODS RECEIPTS (GRN -> STOCK UPDATE)
  // --------------------------------------------------------------------------
  async listGoodsReceipts(businessId: string) {
    const grns = await this.prisma.goodsReceipt.findMany({
      where: { businessId },
      include: {
        supplier: { select: { id: true, name: true } },
        godown: { select: { id: true, name: true, code: true } },
        purchaseOrder: { select: { id: true, poNumber: true } },
        items: { include: { product: { select: { id: true, name: true, sku: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return grns.map((g) => ({
      ...g,
      items: g.items.map((it) => ({ ...it, unitCost: Number(it.unitCost) })),
    }));
  }

  async createGoodsReceipt(
    businessId: string,
    memberId: string,
    defaultGodownId: string | null,
    input: {
      supplierId: string;
      godownId?: string;
      purchaseOrderId?: string;
      receivedDate: string;
      remarks?: string;
      items: Array<{
        productId: string;
        batchNumber?: string;
        manufacturingDate?: string;
        expiryDate?: string;
        receivedQty: number;
        unitCost: number;
      }>;
    },
  ) {
    const [business, supplier] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId } }),
      this.prisma.supplier.findFirst({ where: { id: input.supplierId, businessId } }),
    ]);
    if (!supplier) throw new NotFoundException('Supplier not found');
    const serviceProducts = await this.prisma.product.findMany({
      where: {
        businessId,
        id: { in: input.items.map((item) => item.productId) },
        isService: true,
      },
      select: { name: true },
    });
    if (serviceProducts.length > 0) {
      throw new BadRequestException(
        `Service items cannot be received into inventory: ${serviceProducts.map((p) => p.name).join(', ')}`,
      );
    }

    const normalizedItems = input.items.map((it) => ({
      ...it,
      resolvedBatch:
        business?.enableBatchNumber && it.batchNumber?.trim()
          ? it.batchNumber.trim()
          : 'DEFAULT',
      resolvedMfg:
        business?.enableMfgDate && it.manufacturingDate ? new Date(it.manufacturingDate) : null,
      resolvedExp:
        business?.enableExpiryDate && it.expiryDate ? new Date(it.expiryDate) : null,
    }));

    const godownId = await this.resolveGodownId(businessId, input.godownId ?? defaultGodownId);

    if (input.purchaseOrderId) {
      const po = await this.prisma.purchaseOrder.findFirst({
        where: { id: input.purchaseOrderId, businessId },
      });
      if (!po) throw new NotFoundException('Purchase Order not found');
    }

    const grn = await this.prisma.$transaction(async (tx) => {
      const grnNumber = await this.sequenceService.nextNumber(
        tx,
        businessId,
        'GOODS_RECEIPT',
        'GRN-',
      );

      const created = await tx.goodsReceipt.create({
        data: {
          businessId,
          godownId,
          supplierId: supplier.id,
          purchaseOrderId: input.purchaseOrderId ?? null,
          grnNumber,
          receivedDate: new Date(input.receivedDate),
          remarks: input.remarks?.trim() || null,
          items: {
            create: normalizedItems.map((it) => ({
              productId: it.productId,
              batchNumber: it.resolvedBatch,
              manufacturingDate: it.resolvedMfg,
              expiryDate: it.resolvedExp,
              receivedQty: it.receivedQty,
              unitCost: it.unitCost,
            })),
          },
        },
        include: {
          supplier: { select: { id: true, name: true } },
          godown: { select: { id: true, name: true } },
          items: true,
        },
      });

      await this.receiveStockIntoGodown(tx, {
        businessId,
        godownId,
        referenceType: 'GOODS_RECEIPT',
        referenceId: created.id,
        items: normalizedItems.map((it) => ({
          productId: it.productId,
          batchNumber: it.resolvedBatch,
          manufacturingDate: it.resolvedMfg,
          expiryDate: it.resolvedExp,
          quantity: it.receivedQty,
          unitCost: it.unitCost,
        })),
      });

      if (input.purchaseOrderId) {
        await tx.purchaseOrder.update({
          where: { id: input.purchaseOrderId },
          data: { status: 'RECEIVED' },
        });
      }

      return created;
    }, { timeout: 25000, maxWait: 10000 });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'GOODS_RECEIPT_CREATED',
      entityType: 'GoodsReceipt',
      entityId: grn.id,
      newValues: { grnNumber: grn.grnNumber, godownId },
    });

    return grn;
  }

  // --------------------------------------------------------------------------
  // PURCHASE BILLS
  // --------------------------------------------------------------------------
  async listPurchaseBills(businessId: string) {
    const bills = await this.prisma.purchaseBill.findMany({
      where: { businessId },
      include: {
        supplier: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        goodsReceipt: { select: { id: true, grnNumber: true, godownId: true, remarks: true } },
        items: { include: { product: { select: { id: true, name: true, sku: true, taxPercent: true } } } },
        purchaseReturns: {
          select: {
            id: true,
            returnNumber: true,
            totalAmount: true,
            items: { select: { productId: true, quantity: true } },
          },
        },
      },
      orderBy: { purchaseDate: 'desc' },
    });
    return bills.map((b) => {
      const returnedAmount = Number(
        b.purchaseReturns.reduce((sum, r) => sum + Number(r.totalAmount), 0).toFixed(2),
      );
      const returnedByProduct: Record<string, number> = {};
      for (const ret of b.purchaseReturns) {
        for (const rit of ret.items) {
          returnedByProduct[rit.productId] =
            (returnedByProduct[rit.productId] ?? 0) + rit.quantity;
        }
      }
      const totalAmount = Number(b.totalAmount);
      const paidAmount = Number(b.paidAmount);
      return {
        ...b,
        subtotal: Number(b.subtotal),
        discountAmount: Number(b.discountAmount),
        taxAmount: Number(b.taxAmount),
        cgstAmount: Number(b.cgstAmount),
        sgstAmount: Number(b.sgstAmount),
        igstAmount: Number(b.igstAmount),
        totalAmount,
        paidAmount,
        returnedAmount,
        returnedByProduct,
        balanceAmount: Number(Math.max(0, totalAmount - paidAmount - returnedAmount).toFixed(2)),
        items: b.items.map((it) => ({
          ...it,
          purchaseRate: Number(it.purchaseRate),
          discountAmount: Number(it.discountAmount),
          taxAmount: Number(it.taxAmount),
          totalAmount: Number(it.totalAmount),
        })),
      };
    });
  }

  private async preparePurchaseBillComputation(
    businessId: string,
    defaultGodownId: string | null,
    input: {
      supplierId: string;
      goodsReceiptId?: string;
      godownId?: string;
      receiveStockNow?: boolean;
      supplierInvoiceNumber: string;
      purchaseDate: string;
      dueDate?: string;
      isReverseCharge?: boolean;
      isTaxInclusive?: boolean;
      billDiscountAmount?: number;
      items: Array<{
        productId: string;
        batchNumber?: string;
        manufacturingDate?: string;
        expiryDate?: string;
        quantity: number;
        purchaseRate: number;
        discountPercent?: number;
        taxPercent?: number;
        serialNumbers?: string;
        variantLabel?: string;
        useAlternateUnit?: boolean;
      }>;
    },
  ) {
    const [business, supplier, products] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId } }),
      this.prisma.supplier.findFirst({ where: { id: input.supplierId, businessId } }),
      this.prisma.product.findMany({
        where: { id: { in: [...new Set(input.items.map((i) => i.productId))] }, businessId },
        select: {
          id: true,
          secondaryUnitName: true,
          unitConversionRate: true,
          isService: true,
        },
      }),
    ]);
    if (!supplier) throw new NotFoundException('Supplier not found');
    const prodConvMap = new Map(products.map((p) => [p.id, p]));

    let subtotal = 0;
    let discountAmount = 0;

    const normalizedItems = input.items.map((it) => {
      const resolvedBatch =
        business?.enableBatchNumber && it.batchNumber?.trim()
          ? it.batchNumber.trim()
          : 'DEFAULT';
      const resolvedMfg =
        business?.enableMfgDate && it.manufacturingDate ? new Date(it.manufacturingDate) : null;
      const resolvedExp =
        business?.enableExpiryDate && it.expiryDate ? new Date(it.expiryDate) : null;

      const convProd = prodConvMap.get(it.productId);
      const convFactor =
        it.useAlternateUnit && convProd?.secondaryUnitName && Number(convProd.unitConversionRate) > 1
          ? Math.max(1, Math.round(Number(convProd.unitConversionRate)))
          : 1;
      const baseQty = it.quantity * convFactor;

      const calc = calculateLineTotals({
        quantity: it.quantity,
        unitPrice: it.purchaseRate,
        discountPercent: it.discountPercent ?? 0,
        taxPercent: it.taxPercent ?? 0,
        isGstApplicable: !input.isReverseCharge,
        isTaxInclusive: input.isTaxInclusive,
      });
      subtotal += calc.grossAmount;
      discountAmount += calc.discountAmount;

      const baseUnitCost =
        convFactor > 1 ? Number((calc.grossAmount / baseQty).toFixed(2)) : it.purchaseRate;
      const uomNote =
        convFactor > 1 && convProd?.secondaryUnitName
          ? `${it.quantity} ${convProd.secondaryUnitName} (×${convFactor})`
          : null;
      const variantLabel = [it.variantLabel?.trim(), uomNote].filter(Boolean).join(' • ') || null;

      return {
        ...it,
        quantity: baseQty,
        purchaseRate: baseUnitCost,
        resolvedBatch,
        resolvedMfg,
        resolvedExp,
        isService: convProd?.isService ?? false,
        totals: calc,
        effectiveTaxPercent: input.isReverseCharge ? 0 : (it.taxPercent ?? 0),
        billItem: {
          productId: it.productId,
          batchNumber: resolvedBatch,
          expiryDate: resolvedExp,
          quantity: baseQty,
          purchaseRate: baseUnitCost,
          discountAmount: calc.discountAmount,
          taxAmount: calc.taxAmount,
          totalAmount: calc.netAmount,
          serialNumbers: it.serialNumbers?.trim() || null,
          variantLabel,
        },
      };
    });

    const billDiscountAmount = input.billDiscountAmount ?? 0;
    let discountedTotals;
    try {
      discountedTotals = applyBillDiscount(
        normalizedItems.map((item) => ({
          totals: item.totals,
          taxPercent: item.effectiveTaxPercent,
        })),
        billDiscountAmount,
        Boolean(input.isTaxInclusive),
      );
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid bill discount');
    }

    const billItems = normalizedItems.map((n, index) => ({
      ...n.billItem,
      discountAmount: discountedTotals[index].discountAmount,
      taxAmount: discountedTotals[index].taxAmount,
      totalAmount: discountedTotals[index].netAmount,
    }));
    const stockItems = normalizedItems
      .map((item, index) => ({
        ...item,
        inventoryCost: Number((discountedTotals[index].taxableAmount / item.quantity).toFixed(2)),
      }))
      .filter((item) => !item.isService);

    subtotal = Number(subtotal.toFixed(2));
    discountAmount = Number((discountAmount + billDiscountAmount).toFixed(2));
    const taxAmount = Number(
      discountedTotals.reduce((sum, line) => sum + line.taxAmount, 0).toFixed(2),
    );
    const totalAmount = Number(
      discountedTotals.reduce((sum, line) => sum + line.netAmount, 0).toFixed(2),
    );

    const shouldReceiveStock =
      !input.goodsReceiptId && input.receiveStockNow !== false && stockItems.length > 0;
    const godownId = shouldReceiveStock
      ? await this.resolveGodownId(businessId, input.godownId ?? defaultGodownId)
      : null;
    const interState = isInterStateSupply(
      business?.gstin,
      business?.state,
      supplier.gstin,
      supplier.state,
    );
    const gstSplit = splitGstAmount(taxAmount, interState);
    const purchaseDate = new Date(input.purchaseDate);
    const dueDate = input.dueDate
      ? new Date(input.dueDate)
      : new Date(purchaseDate.getTime() + (business?.defaultDueDays ?? 30) * 86400_000);
    const rcmTaxAmount = input.isReverseCharge
      ? Number((((subtotal - discountAmount) * 18) / 100).toFixed(2))
      : 0;

    return {
      business,
      supplier,
      subtotal,
      discountAmount,
      taxAmount,
      totalAmount,
      rcmTaxAmount,
      gstSplit,
      billItems,
      stockItems,
      shouldReceiveStock,
      godownId,
      purchaseDate,
      dueDate,
    };
  }

  private async reverseExclusiveAutoGrn(
    tx: Prisma.TransactionClient,
    businessId: string,
    bill: {
      id: string;
      goodsReceiptId: string | null;
      goodsReceipt: {
        id: string;
        godownId: string;
        purchaseOrderId: string | null;
        remarks: string | null;
        purchaseBills: Array<{ id: string }>;
      } | null;
    },
  ): Promise<Array<{ godownId: string; productId: string; batchId: string }>> {
    const touched: Array<{ godownId: string; productId: string; batchId: string }> = [];
    const grn = bill.goodsReceipt;
    if (
      !grn ||
      grn.purchaseBills.length > 1 ||
      grn.purchaseOrderId ||
      !(grn.remarks || '').startsWith('Auto GRN from')
    ) {
      return touched;
    }

    const movements = await tx.stockMovement.findMany({
      where: {
        businessId,
        referenceType: 'GOODS_RECEIPT',
        referenceId: grn.id,
      },
    });
    for (const mv of movements) {
      if (!mv.batchId || mv.quantityDelta === 0) continue;
      await tx.inventoryBalance.updateMany({
        where: {
          godownId: mv.godownId,
          productId: mv.productId,
          batchId: mv.batchId,
        },
        data: { quantity: { decrement: mv.quantityDelta } },
      });
      touched.push({
        godownId: mv.godownId,
        productId: mv.productId,
        batchId: mv.batchId,
      });
    }

    if (movements.length > 0) {
      await tx.stockMovement.deleteMany({
        where: { id: { in: movements.map((m) => m.id) } },
      });
    }

    await tx.purchaseBill.update({
      where: { id: bill.id },
      data: { goodsReceiptId: null },
    });
    await tx.goodsReceipt.delete({ where: { id: grn.id } });
    return touched;
  }

  private async verifyBalancesNonNegative(
    tx: Prisma.TransactionClient,
    touched: Array<{ godownId: string; productId: string; batchId: string }>,
    allowNegativeStock: boolean,
  ) {
    if (allowNegativeStock || touched.length === 0) return;
    const seen = new Set<string>();
    for (const key of touched) {
      const cacheKey = `${key.godownId}:${key.productId}:${key.batchId}`;
      if (seen.has(cacheKey)) continue;
      seen.add(cacheKey);
      const bal = await tx.inventoryBalance.findUnique({
        where: {
          godownId_productId_batchId: {
            godownId: key.godownId,
            productId: key.productId,
            batchId: key.batchId,
          },
        },
        select: { quantity: true },
      });
      if (bal && bal.quantity < 0) {
        throw new ConflictException(
          'Cannot edit or delete this purchase bill because some of its stock has already been sold or transferred.',
        );
      }
    }
  }

  async createPurchaseBill(
    businessId: string,
    memberId: string,
    defaultBranchId: string | null,
    defaultGodownId: string | null,
    input: {
      supplierId: string;
      branchId?: string;
      godownId?: string;
      goodsReceiptId?: string;
      receiveStockNow?: boolean;
      supplierInvoiceNumber: string;
      purchaseDate: string;
      dueDate?: string;
      isReverseCharge?: boolean;
      isTaxInclusive?: boolean;
      billDiscountAmount?: number;
      costCentreId?: string;
      currencyCode?: string;
      exchangeRate?: number;
      items: Array<{
        productId: string;
        batchNumber?: string;
        manufacturingDate?: string;
        expiryDate?: string;
        quantity: number;
        purchaseRate: number;
        discountPercent?: number;
        taxPercent?: number;
        serialNumbers?: string;
        variantLabel?: string;
        useAlternateUnit?: boolean;
      }>;
    },
  ) {
    if (input.goodsReceiptId) {
      const grn = await this.prisma.goodsReceipt.findFirst({
        where: { id: input.goodsReceiptId, businessId },
      });
      if (!grn) throw new NotFoundException('Goods Receipt not found');
    }

    const branchId = await this.resolveBranchId(businessId, input.branchId ?? defaultBranchId);
    const computed = await this.preparePurchaseBillComputation(businessId, defaultGodownId, input);
    const {
      business,
      supplier,
      subtotal,
      discountAmount,
      taxAmount,
      totalAmount,
      rcmTaxAmount,
      gstSplit,
      billItems,
      stockItems,
      shouldReceiveStock,
      godownId,
      purchaseDate,
      dueDate,
    } = computed;

    const bill = await this.prisma.$transaction(async (tx) => {
      let linkedGrnId = input.goodsReceiptId ?? null;

      if (shouldReceiveStock && godownId) {
        const grnNumber = await this.sequenceService.nextNumber(
          tx,
          businessId,
          'GOODS_RECEIPT',
          'GRN-',
        );
        const createdGrn = await tx.goodsReceipt.create({
          data: {
            businessId,
            godownId,
            supplierId: supplier.id,
            grnNumber,
            receivedDate: purchaseDate,
            remarks: `Auto GRN from Supplier Inv ${input.supplierInvoiceNumber}`,
            items: {
              create: stockItems.map((it) => ({
                productId: it.productId,
                batchNumber: it.resolvedBatch,
                manufacturingDate: it.resolvedMfg,
                expiryDate: it.resolvedExp,
                receivedQty: it.quantity,
                unitCost: it.inventoryCost,
              })),
            },
          },
        });
        linkedGrnId = createdGrn.id;

        await this.receiveStockIntoGodown(tx, {
          businessId,
          godownId,
          referenceType: 'GOODS_RECEIPT',
          referenceId: createdGrn.id,
          items: stockItems.map((it) => ({
            productId: it.productId,
            batchNumber: it.resolvedBatch,
            manufacturingDate: it.resolvedMfg,
            expiryDate: it.resolvedExp,
            quantity: it.quantity,
            unitCost: it.inventoryCost,
          })),
        });
      }

      const billNumber = await this.sequenceService.nextNumber(
        tx,
        businessId,
        'PURCHASE_BILL',
        'PB-',
      );

      const createdBill = await tx.purchaseBill.create({
        data: {
          businessId,
          branchId,
          supplierId: supplier.id,
          goodsReceiptId: linkedGrnId,
          costCentreId: input.costCentreId ?? null,
          billNumber,
          supplierInvoiceNumber: input.supplierInvoiceNumber.trim(),
          purchaseDate,
          dueDate,
          isReverseCharge: Boolean(input.isReverseCharge),
          isTaxInclusive: Boolean(input.isTaxInclusive),
          rcmTaxAmount,
          currencyCode: (input.currencyCode || business?.baseCurrency || 'INR').toUpperCase(),
          exchangeRate: input.exchangeRate && input.exchangeRate > 0 ? input.exchangeRate : 1,
          subtotal,
          discountAmount,
          taxAmount,
          cgstAmount: gstSplit.cgstAmount,
          sgstAmount: gstSplit.sgstAmount,
          igstAmount: gstSplit.igstAmount,
          totalAmount,
          items: { create: billItems },
        },
        include: {
          supplier: { select: { id: true, name: true } },
          items: true,
        },
      });

      await this.postBalancedJournal(tx, {
        businessId,
        entryDate: purchaseDate,
        referenceType: 'PURCHASE_BILL',
        referenceId: createdBill.id,
        narration: `Purchase Bill ${createdBill.billNumber} (${supplier.name})`,
        debitAccountCode: '1200',
        creditAccountCode: '2100',
        amount: totalAmount,
      });

      return createdBill;
    }, { timeout: 25000, maxWait: 10000 });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'PURCHASE_BILL_CREATED',
      entityType: 'PurchaseBill',
      entityId: bill.id,
      newValues: {
        billNumber: bill.billNumber,
        supplierInvoiceNumber: bill.supplierInvoiceNumber,
        totalAmount,
      },
    });

    void this.notificationsService?.notifyRoles({
      businessId,
      roleCodes: ['OWNER', 'ACCOUNTANT', 'STORE_MANAGER'],
      excludeMemberId: memberId,
      requiredAnyPermissions: [
        PERMISSIONS.PURCHASE_VIEW,
        PERMISSIONS.PURCHASE_MANAGE,
        PERMISSIONS.INVENTORY_RECEIVE,
      ],
      eventType: 'PURCHASE_BILL_CREATED',
      title: `Purchase Bill • ${bill.billNumber}`,
      body: `Supplier invoice ${bill.supplierInvoiceNumber || bill.billNumber} posted for ₹${Number(totalAmount).toFixed(2)}.`,
      targetScreen: 'purchases',
    });

    return bill;
  }

  async updatePurchaseBill(
    businessId: string,
    memberId: string,
    defaultBranchId: string | null,
    defaultGodownId: string | null,
    billId: string,
    input: {
      supplierId: string;
      branchId?: string;
      godownId?: string;
      goodsReceiptId?: string;
      receiveStockNow?: boolean;
      supplierInvoiceNumber: string;
      purchaseDate: string;
      dueDate?: string;
      isReverseCharge?: boolean;
      isTaxInclusive?: boolean;
      billDiscountAmount?: number;
      costCentreId?: string;
      currencyCode?: string;
      exchangeRate?: number;
      items: Array<{
        productId: string;
        batchNumber?: string;
        manufacturingDate?: string;
        expiryDate?: string;
        quantity: number;
        purchaseRate: number;
        discountPercent?: number;
        taxPercent?: number;
        serialNumbers?: string;
        variantLabel?: string;
        useAlternateUnit?: boolean;
      }>;
    },
  ) {
    const existing = await this.prisma.purchaseBill.findFirst({
      where: { id: billId, businessId },
      include: {
        purchaseReturns: { select: { id: true } },
        goodsReceipt: {
          include: {
            purchaseBills: { select: { id: true } },
          },
        },
      },
    });
    if (!existing) throw new NotFoundException('Purchase bill not found');
    if (existing.purchaseReturns.length > 0) {
      throw new ConflictException(
        'Cannot edit a purchase bill that already has Purchase Returns linked to it.',
      );
    }

    const branchId = await this.resolveBranchId(
      businessId,
      input.branchId ?? existing.branchId ?? defaultBranchId,
    );
    const computed = await this.preparePurchaseBillComputation(businessId, defaultGodownId, input);
    const paidAmount = Number(existing.paidAmount);
    if (computed.totalAmount < paidAmount) {
      throw new BadRequestException(
        `Updated bill total (₹${computed.totalAmount.toFixed(2)}) cannot be less than already paid amount (₹${paidAmount.toFixed(2)}).`,
      );
    }

    const {
      business,
      supplier,
      subtotal,
      discountAmount,
      taxAmount,
      totalAmount,
      rcmTaxAmount,
      gstSplit,
      billItems,
      stockItems,
      shouldReceiveStock,
      godownId,
      purchaseDate,
      dueDate,
    } = computed;

    const updated = await this.prisma.$transaction(async (tx) => {
      const touched = await this.reverseExclusiveAutoGrn(tx, businessId, existing);

      let nextGrnId: string | null = input.goodsReceiptId ?? null;
      if (!nextGrnId && existing.goodsReceiptId && !(existing.goodsReceipt?.remarks || '').startsWith('Auto GRN from')) {
        nextGrnId = existing.goodsReceiptId;
      }

      if (shouldReceiveStock && godownId && !nextGrnId) {
        const grnNumber = await this.sequenceService.nextNumber(
          tx,
          businessId,
          'GOODS_RECEIPT',
          'GRN-',
        );
        const createdGrn = await tx.goodsReceipt.create({
          data: {
            businessId,
            godownId,
            supplierId: supplier.id,
            grnNumber,
            receivedDate: purchaseDate,
            remarks: `Auto GRN from Supplier Inv ${input.supplierInvoiceNumber}`,
            items: {
              create: stockItems.map((it) => ({
                productId: it.productId,
                batchNumber: it.resolvedBatch,
                manufacturingDate: it.resolvedMfg,
                expiryDate: it.resolvedExp,
                receivedQty: it.quantity,
                unitCost: it.inventoryCost,
              })),
            },
          },
        });
        nextGrnId = createdGrn.id;

        await this.receiveStockIntoGodown(tx, {
          businessId,
          godownId,
          referenceType: 'GOODS_RECEIPT',
          referenceId: createdGrn.id,
          items: stockItems.map((it) => ({
            productId: it.productId,
            batchNumber: it.resolvedBatch,
            manufacturingDate: it.resolvedMfg,
            expiryDate: it.resolvedExp,
            quantity: it.quantity,
            unitCost: it.inventoryCost,
          })),
        });
      }

      await this.verifyBalancesNonNegative(
        tx,
        touched,
        Boolean(business?.allowNegativeStock),
      );

      await tx.purchaseBillItem.deleteMany({ where: { purchaseBillId: billId } });
      await tx.journalEntry.deleteMany({
        where: { businessId, referenceType: 'PURCHASE_BILL', referenceId: billId },
      });

      const nextStatus =
        paidAmount >= totalAmount ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'POSTED';

      const savedBill = await tx.purchaseBill.update({
        where: { id: billId },
        data: {
          branchId,
          supplierId: supplier.id,
          goodsReceiptId: nextGrnId,
          costCentreId: input.costCentreId ?? null,
          supplierInvoiceNumber: input.supplierInvoiceNumber.trim(),
          purchaseDate,
          dueDate,
          isReverseCharge: Boolean(input.isReverseCharge),
          isTaxInclusive: Boolean(input.isTaxInclusive),
          rcmTaxAmount,
          currencyCode: (input.currencyCode || business?.baseCurrency || 'INR').toUpperCase(),
          exchangeRate: input.exchangeRate && input.exchangeRate > 0 ? input.exchangeRate : 1,
          subtotal,
          discountAmount,
          taxAmount,
          cgstAmount: gstSplit.cgstAmount,
          sgstAmount: gstSplit.sgstAmount,
          igstAmount: gstSplit.igstAmount,
          totalAmount,
          status: nextStatus,
          items: { create: billItems },
        },
        include: {
          supplier: { select: { id: true, name: true } },
          items: true,
        },
      });

      await this.postBalancedJournal(tx, {
        businessId,
        entryDate: purchaseDate,
        referenceType: 'PURCHASE_BILL',
        referenceId: savedBill.id,
        narration: `Purchase Bill ${savedBill.billNumber} (${supplier.name})`,
        debitAccountCode: '1200',
        creditAccountCode: '2100',
        amount: totalAmount,
      });

      return savedBill;
    }, { timeout: 25000, maxWait: 10000 });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'PURCHASE_BILL_UPDATED',
      entityType: 'PurchaseBill',
      entityId: billId,
      oldValues: {
        supplierInvoiceNumber: existing.supplierInvoiceNumber,
        totalAmount: Number(existing.totalAmount),
      },
      newValues: {
        billNumber: updated.billNumber,
        supplierInvoiceNumber: updated.supplierInvoiceNumber,
        totalAmount,
      },
    });

    return updated;
  }

  async deletePurchaseBill(businessId: string, memberId: string, billId: string) {
    const existing = await this.prisma.purchaseBill.findFirst({
      where: { id: billId, businessId },
      include: {
        business: { select: { allowNegativeStock: true } },
        purchaseReturns: { select: { id: true } },
        goodsReceipt: {
          include: {
            purchaseBills: { select: { id: true } },
          },
        },
      },
    });
    if (!existing) throw new NotFoundException('Purchase bill not found');
    if (existing.purchaseReturns.length > 0) {
      throw new ConflictException(
        'Cannot delete this purchase bill because purchase returns exist against it.',
      );
    }
    if (Number(existing.paidAmount) > 0) {
      throw new ConflictException(
        `Cannot delete purchase bill ${existing.billNumber} with recorded supplier payments.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const touched = await this.reverseExclusiveAutoGrn(tx, businessId, existing);
      await this.verifyBalancesNonNegative(
        tx,
        touched,
        Boolean(existing.business?.allowNegativeStock),
      );
      await tx.journalEntry.deleteMany({
        where: { businessId, referenceType: 'PURCHASE_BILL', referenceId: billId },
      });
      await tx.purchaseBill.delete({ where: { id: billId } });
    }, { timeout: 25000, maxWait: 10000 });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'PURCHASE_BILL_DELETED',
      entityType: 'PurchaseBill',
      entityId: billId,
      oldValues: {
        billNumber: existing.billNumber,
        supplierInvoiceNumber: existing.supplierInvoiceNumber,
        totalAmount: Number(existing.totalAmount),
      },
    });

    return { deleted: true, billNumber: existing.billNumber };
  }

  // --------------------------------------------------------------------------
  // PURCHASE RETURNS
  // --------------------------------------------------------------------------
  async listPurchaseReturns(businessId: string) {
    const rows = await this.prisma.purchaseReturn.findMany({
      where: { businessId },
      include: {
        supplier: { select: { id: true, name: true } },
        purchaseBill: { select: { id: true, billNumber: true, supplierInvoiceNumber: true } },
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
      items: r.items.map((it) => ({
        ...it,
        purchaseRate: Number(it.purchaseRate),
        discountAmount: Number(it.discountAmount),
        taxAmount: Number(it.taxAmount),
        totalAmount: Number(it.totalAmount),
      })),
    }));
  }

  async createPurchaseReturn(
    businessId: string,
    memberId: string,
    defaultGodownId: string | null,
    input: {
      supplierId: string;
      purchaseBillId?: string;
      godownId?: string;
      returnDate: string;
      totalAmount?: number;
      reason?: string;
      items?: Array<{
        productId: string;
        godownId?: string;
        batchNumber?: string;
        quantity: number;
        deductStock?: boolean;
      }>;
    },
  ) {
    const [business, supplier] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId } }),
      this.prisma.supplier.findFirst({ where: { id: input.supplierId, businessId } }),
    ]);
    if (!business) throw new NotFoundException('Business not found');
    if (!supplier) throw new NotFoundException('Supplier not found');

    const bill = input.purchaseBillId
      ? await this.prisma.purchaseBill.findFirst({
          where: {
            id: input.purchaseBillId,
            businessId,
            supplierId: supplier.id,
          },
          include: {
            goodsReceipt: { select: { id: true, godownId: true } },
            items: { include: { product: { select: { id: true, name: true } } } },
            purchaseReturns: { include: { items: true } },
          },
        })
      : null;

    if (input.purchaseBillId && !bill) {
      throw new NotFoundException('Purchase bill not found for supplier');
    }

    const fallbackGodownId = await this.resolveGodownId(
      businessId,
      input.godownId ?? bill?.goodsReceipt?.godownId ?? defaultGodownId,
    );

    const preparedItems: Array<{
      productId: string;
      godownId: string;
      batchNumber: string | null;
      quantity: number;
      purchaseRate: number;
      discountAmount: number;
      taxAmount: number;
      totalAmount: number;
      deductStock: boolean;
    }> = [];

    let subtotal = 0;
    let taxAmount = 0;
    let totalAmount = input.totalAmount ?? 0;

    if (input.items && input.items.length > 0) {
      const alreadyReturned = new Map<string, number>();
      if (bill) {
        for (const ret of bill.purchaseReturns) {
          for (const rit of ret.items) {
            alreadyReturned.set(
              rit.productId,
              (alreadyReturned.get(rit.productId) ?? 0) + rit.quantity,
            );
          }
        }
      }

      const productIds = [...new Set(input.items.map((i) => i.productId))];
      const products = await this.prisma.product.findMany({
        where: { id: { in: productIds }, businessId },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      // Aggregate bill items by productId (covers repeated product lines safely)
      const billItemByProduct = new Map<
        string,
        {
          totalQty: number;
          discountAmount: number;
          taxAmount: number;
          totalAmount: number;
          rate: number;
          batchNumber: string | null;
          name: string;
        }
      >();
      if (bill) {
        for (const bit of bill.items) {
          const prev = billItemByProduct.get(bit.productId);
          if (!prev) {
            billItemByProduct.set(bit.productId, {
              totalQty: bit.quantity,
              discountAmount: Number(bit.discountAmount),
              taxAmount: Number(bit.taxAmount),
              totalAmount: Number(bit.totalAmount),
              rate: Number(bit.purchaseRate),
              batchNumber: bit.batchNumber,
              name: bit.product.name,
            });
          } else {
            prev.totalQty += bit.quantity;
            prev.discountAmount += Number(bit.discountAmount);
            prev.taxAmount += Number(bit.taxAmount);
            prev.totalAmount += Number(bit.totalAmount);
          }
        }
      }

      let itemsSubtotal = 0;
      let itemsTax = 0;
      let itemsTotal = 0;

      for (const item of input.items) {
        const prod = productMap.get(item.productId);
        if (!prod) throw new NotFoundException(`Product ${item.productId} not found`);

        let purchaseRate = 0;
        let lineDiscount = 0;
        let lineTax = 0;
        let lineTotal = 0;
        let resolvedBatch: string | null = item.batchNumber?.trim() || null;

        if (bill) {
          const bAgg = billItemByProduct.get(item.productId);
          if (!bAgg) {
            throw new BadRequestException(
              `Product ${prod.name} is not present on bill ${bill.billNumber}`,
            );
          }
          const prevRet = alreadyReturned.get(item.productId) ?? 0;
          const maxRem = Math.max(0, bAgg.totalQty - prevRet);
          if (item.quantity > maxRem) {
            throw new BadRequestException(
              `Return qty (${item.quantity}) exceeds remaining returnable qty (${maxRem}) for ${bAgg.name}`,
            );
          }
          alreadyReturned.set(item.productId, prevRet + item.quantity);

          const ratio = item.quantity / bAgg.totalQty;
          purchaseRate = bAgg.rate;
          lineDiscount = Number((bAgg.discountAmount * ratio).toFixed(2));
          lineTax = Number((bAgg.taxAmount * ratio).toFixed(2));
          lineTotal = Number((bAgg.totalAmount * ratio).toFixed(2));
          itemsSubtotal += Number((lineTotal - lineTax).toFixed(2));
          if (!resolvedBatch && bAgg.batchNumber) {
            resolvedBatch = bAgg.batchNumber;
          }
        } else {
          purchaseRate = Number(prod.purchasePrice);
          const calc = calculateLineTotals({
            quantity: item.quantity,
            unitPrice: purchaseRate,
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
          ? await this.resolveGodownId(businessId, item.godownId)
          : fallbackGodownId;

        preparedItems.push({
          productId: item.productId,
          godownId,
          batchNumber: resolvedBatch,
          quantity: item.quantity,
          purchaseRate,
          discountAmount: lineDiscount,
          taxAmount: lineTax,
          totalAmount: lineTotal,
          deductStock: item.deductStock !== false,
        });
      }

      subtotal = Number(itemsSubtotal.toFixed(2));
      taxAmount = Number(itemsTax.toFixed(2));
      totalAmount = Number((input.totalAmount ?? itemsTotal).toFixed(2));
    }

    if (totalAmount <= 0) {
      throw new BadRequestException('Purchase return amount must be greater than zero');
    }

    const ret = await this.prisma.$transaction(
      async (tx) => {
        const returnNumber = await this.sequenceService.nextNumber(
          tx,
          businessId,
          'PURCHASE_RETURN',
          'PR-',
        );
        const returnDate = new Date(input.returnDate);

        const created = await tx.purchaseReturn.create({
          data: {
            businessId,
            supplierId: supplier.id,
            purchaseBillId: bill?.id ?? null,
            returnNumber,
            returnDate,
            subtotal: subtotal > 0 ? subtotal : totalAmount,
            taxAmount,
            totalAmount,
            reason: input.reason?.trim() || null,
            ...(preparedItems.length > 0 ? { items: { create: preparedItems } } : {}),
          },
          include: {
            supplier: { select: { id: true, name: true } },
            purchaseBill: { select: { id: true, billNumber: true, supplierInvoiceNumber: true } },
            items: {
              include: {
                product: { select: { id: true, name: true, sku: true } },
                godown: { select: { id: true, name: true, code: true } },
              },
            },
          },
        });

        for (const pItem of preparedItems) {
          if (!pItem.deductStock) continue;
          const returnedProduct = await tx.product.findFirst({
            where: { id: pItem.productId, businessId },
            select: { isService: true },
          });
          if (returnedProduct?.isService) continue;

          const balances = await tx.inventoryBalance.findMany({
            where: {
              businessId,
              godownId: pItem.godownId,
              productId: pItem.productId,
            },
            include: { batch: true },
          });

          // If a specific batchNumber is requested and matches available balance, prefer deducting it first
          const exactBatch = pItem.batchNumber
            ? balances.find(
                (b) =>
                  b.batch.batchNumber.toLowerCase() === pItem.batchNumber!.toLowerCase(),
              )
            : undefined;

          let allocations;
          try {
            allocations =
              exactBatch && (exactBatch.quantity >= pItem.quantity || business.allowNegativeStock)
                ? [
                    {
                      batchId: exactBatch.batchId,
                      batchNumber: exactBatch.batch.batchNumber,
                      quantity: pItem.quantity,
                    },
                  ]
                : allocateFefoBatches(
                    balances.map((b) => ({
                      batchId: b.batchId,
                      batchNumber: b.batch.batchNumber,
                      availableQty: b.quantity,
                      expiryDate: b.batch.expiryDate,
                      createdAt: b.batch.createdAt,
                    })),
                    pItem.quantity,
                    business.allowNegativeStock,
                  );
          } catch (err) {
            throw new BadRequestException(
              err instanceof Error ? err.message : 'Insufficient stock to return this purchase item',
            );
          }

          for (const alloc of allocations) {
            await tx.inventoryBalance.update({
              where: {
                godownId_productId_batchId: {
                  godownId: pItem.godownId,
                  productId: pItem.productId,
                  batchId: alloc.batchId,
                },
              },
              data: { quantity: { decrement: alloc.quantity } },
            });

            await tx.stockMovement.create({
              data: {
                businessId,
                godownId: pItem.godownId,
                productId: pItem.productId,
                batchId: alloc.batchId,
                movementType: 'PURCHASE_RETURN_OUT',
                quantityDelta: -alloc.quantity,
                referenceType: 'PURCHASE_RETURN',
                referenceId: created.id,
                remarks: `Purchase Return ${returnNumber}${bill ? ` (Bill ${bill.billNumber})` : ''} [Batch ${alloc.batchNumber}]`,
              },
            });
          }
        }

        const [apAcc, invAcc, gstAcc] = await Promise.all([
          tx.chartOfAccount.findUnique({
            where: { businessId_code: { businessId, code: '2100' } },
          }),
          tx.chartOfAccount.findUnique({
            where: { businessId_code: { businessId, code: '1200' } },
          }),
          tx.chartOfAccount.findUnique({
            where: { businessId_code: { businessId, code: '2200' } },
          }),
        ]);

        if (apAcc && invAcc) {
          const entryNumber = await this.sequenceService.nextNumber(
            tx,
            businessId,
            'JOURNAL_ENTRY',
            'JV-',
          );
          const creditLines: Array<{ accountId: string; debit: number; credit: number }> =
            gstAcc && taxAmount > 0 && taxAmount < totalAmount
              ? [
                  {
                    accountId: invAcc.id,
                    debit: 0,
                    credit: Number((totalAmount - taxAmount).toFixed(2)),
                  },
                  { accountId: gstAcc.id, debit: 0, credit: taxAmount },
                ]
              : [{ accountId: invAcc.id, debit: 0, credit: totalAmount }];

          await tx.journalEntry.create({
            data: {
              businessId,
              entryNumber,
              entryDate: returnDate,
              referenceType: 'PURCHASE_RETURN',
              referenceId: created.id,
              narration: `Purchase Return ${created.returnNumber} (${supplier.name})`,
              lines: {
                create: [
                  { accountId: apAcc.id, debit: totalAmount, credit: 0 },
                  ...creditLines,
                ],
              },
            },
          });
        }

        return created;
      },
      { timeout: 25000, maxWait: 10000 },
    );

    await this.auditService.record({
      businessId,
      memberId,
      action: 'PURCHASE_RETURN_CREATED',
      entityType: 'PurchaseReturn',
      entityId: ret.id,
      newValues: {
        returnNumber: ret.returnNumber,
        purchaseBillId: bill?.id ?? null,
        totalAmount,
        itemCount: preparedItems.length,
      },
    });

    return ret;
  }

  // --------------------------------------------------------------------------
  // SUPPLIER PAYMENTS
  // --------------------------------------------------------------------------
  async listSupplierPayments(businessId: string) {
    const rows = await this.prisma.supplierPayment.findMany({
      where: { businessId },
      include: { supplier: { select: { id: true, name: true } } },
      orderBy: { paymentDate: 'desc' },
    });
    return rows.map((p) => ({ ...p, amount: Number(p.amount) }));
  }

  async createSupplierPayment(
    businessId: string,
    memberId: string,
    input: {
      supplierId: string;
      purchaseBillId?: string;
      paymentDate: string;
      paymentMode: PaymentMode;
      amount: number;
      referenceNo?: string;
      remarks?: string;
    },
  ) {
    const supplier = await this.prisma.supplier.findFirst({
      where: { id: input.supplierId, businessId },
    });
    if (!supplier) throw new NotFoundException('Supplier not found');

    const payment = await this.prisma.$transaction(async (tx) => {
      if (input.purchaseBillId) {
        const bill = await tx.purchaseBill.findFirst({
          where: { id: input.purchaseBillId, businessId, supplierId: supplier.id },
        });
        if (!bill) throw new NotFoundException('Purchase Bill not found for this supplier');
        const newPaid = Number(bill.paidAmount) + input.amount;
        if (newPaid > Number(bill.totalAmount) + 0.01) {
          throw new BadRequestException('Payment exceeds Purchase Bill balance');
        }
        await tx.purchaseBill.update({
          where: { id: bill.id },
          data: {
            paidAmount: newPaid,
            status: newPaid >= Number(bill.totalAmount) ? 'PAID' : 'PARTIALLY_PAID',
          },
        });
      }

      const paymentNumber = await this.sequenceService.nextNumber(
        tx,
        businessId,
        'SUPPLIER_PAYMENT',
        'SP-',
      );
      const paymentDate = new Date(input.paymentDate);

      const created = await tx.supplierPayment.create({
        data: {
          businessId,
          supplierId: supplier.id,
          paymentNumber,
          paymentDate,
          paymentMode: input.paymentMode,
          amount: input.amount,
          referenceNo: input.referenceNo?.trim() || null,
          remarks: input.remarks?.trim() || null,
        },
        include: { supplier: { select: { id: true, name: true } } },
      });

      await this.postBalancedJournal(tx, {
        businessId,
        entryDate: paymentDate,
        referenceType: 'SUPPLIER_PAYMENT',
        referenceId: created.id,
        narration: `Supplier Payment ${created.paymentNumber} (${supplier.name})`,
        debitAccountCode: '2100',
        creditAccountCode: input.paymentMode === 'CASH' ? '1001' : '1002',
        amount: input.amount,
      });

      return created;
    }, { timeout: 25000, maxWait: 10000 });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'SUPPLIER_PAYMENT_CREATED',
      entityType: 'SupplierPayment',
      entityId: payment.id,
      newValues: {
        paymentNumber: payment.paymentNumber,
        amount: input.amount,
        mode: input.paymentMode,
      },
    });

    return payment;
  }

  async scanPurchaseBill(
    businessId: string,
    input: { rawText?: string; imageBase64?: string; mimeType?: string },
  ) {
    const extracted = this.scanner.scanPurchaseBillText(input.rawText || '');
    const [suppliers, existingProducts] = await Promise.all([
      this.prisma.supplier.findMany({
        where: { businessId },
        select: { id: true, name: true, gstin: true, mobile: true },
      }),
      this.prisma.product.findMany({
        where: { businessId },
        select: { id: true, name: true, sku: true, barcode: true },
      }),
    ]);

    const matchedSupplier = matchSupplierCandidate(
      extracted.supplierName,
      extracted.supplierGstin,
      suppliers,
      extracted.supplierMobile,
    );

    let duplicateBillWarning: string | null = null;
    const invNo = extracted.supplierInvoiceNumber?.trim() || null;
    if (matchedSupplier && invNo) {
      const existingBill = await this.prisma.purchaseBill.findFirst({
        where: {
          businessId,
          supplierId: matchedSupplier.id,
          supplierInvoiceNumber: { equals: invNo, mode: 'insensitive' },
        },
        select: { billNumber: true },
      });
      if (existingBill) {
        duplicateBillWarning = `Invoice "${invNo}" for "${matchedSupplier.name}" already exists (${existingBill.billNumber}).`;
      }
    }

    const usedSkus = new Set(existingProducts.map((p) => p.sku.toUpperCase()));
    const resolvedItems = extracted.items.map((item) => {
      const cleanProductName = item.productName?.trim();
      const matchedProd = matchProductCandidate(cleanProductName, item.skuOrBarcode, existingProducts);
      let suggestedSku = '';
      if (!matchedProd && cleanProductName) {
        suggestedSku = buildSkuSuggestion(cleanProductName);
        if (usedSkus.has(suggestedSku)) {
          let counter = 101;
          while (usedSkus.has(`${suggestedSku}-${counter}`)) counter += 1;
          suggestedSku = `${suggestedSku}-${counter}`;
        }
        usedSkus.add(suggestedSku);
      }

      return {
        ...item,
        manufacturingDate: normalizeScannerDate(item.manufacturingDate),
        expiryDate: normalizeScannerDate(item.expiryDate),
        matchedProductId: matchedProd?.id ?? null,
        matchedProductName: matchedProd?.name ?? null,
        suggestedNewProduct: !matchedProd && Boolean(cleanProductName),
        suggestedSku,
      };
    });

    return {
      supplierName: extracted.supplierName,
      supplierGstin: extracted.supplierGstin,
      supplierMobile: extracted.supplierMobile ?? null,
      matchedSupplierId: matchedSupplier?.id ?? null,
      matchedSupplierName: matchedSupplier?.name ?? null,
      suggestedNewSupplier: !matchedSupplier && Boolean(extracted.supplierName?.trim()),
      supplierInvoiceNumber: invNo,
      purchaseDate: normalizeScannerDate(extracted.purchaseDate),
      duplicateBillWarning,
      items: resolvedItems,
    };
  }

  /**
   * Returns each product's last purchase rate for the selected Supplier
   * from their most recent non-cancelled Purchase Bill (with PO fallback).
   */
  async getSupplierLastPurchaseRates(
    businessId: string,
    supplierId?: string,
    productId?: string,
  ) {
    if (!supplierId) {
      return { supplierId: null, rates: {} };
    }

    const [billItems, poItems] = await Promise.all([
      this.prisma.purchaseBillItem.findMany({
        where: {
          ...(productId ? { productId } : {}),
          purchaseBill: {
            businessId,
            supplierId,
            status: { not: 'CANCELLED' },
          },
        },
        orderBy: [
          { purchaseBill: { purchaseDate: 'desc' } },
          { purchaseBill: { createdAt: 'desc' } },
        ],
        take: productId ? 1 : 400,
        select: {
          productId: true,
          purchaseRate: true,
          purchaseBill: {
            select: { billNumber: true, purchaseDate: true },
          },
        },
      }),
      this.prisma.purchaseOrderItem.findMany({
        where: {
          ...(productId ? { productId } : {}),
          purchaseOrder: {
            businessId,
            supplierId,
          },
        },
        orderBy: [
          { purchaseOrder: { orderDate: 'desc' } },
          { purchaseOrder: { createdAt: 'desc' } },
        ],
        take: productId ? 1 : 250,
        select: {
          productId: true,
          rate: true,
          purchaseOrder: {
            select: { poNumber: true, orderDate: true },
          },
        },
      }),
    ]);

    const rates: Record<
      string,
      {
        rate: number;
        docNumber: string;
        date: string;
        source: 'BILL' | 'PO';
      }
    > = {};

    for (const row of billItems) {
      if (rates[row.productId]) continue;
      rates[row.productId] = {
        rate: Number(row.purchaseRate),
        docNumber: row.purchaseBill.billNumber,
        date: row.purchaseBill.purchaseDate.toISOString(),
        source: 'BILL',
      };
    }

    for (const row of poItems) {
      if (rates[row.productId]) continue;
      rates[row.productId] = {
        rate: Number(row.rate),
        docNumber: row.purchaseOrder.poNumber,
        date: row.purchaseOrder.orderDate.toISOString(),
        source: 'PO',
      };
    }

    return { supplierId, rates };
  }
}
