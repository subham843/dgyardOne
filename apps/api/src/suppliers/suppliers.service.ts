import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { executeBulkDelete } from '../common/utils/bulk-delete';
import { buildSupplierLedger } from './suppliers.ledger';

@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listSuppliers(businessId: string, search?: string) {
    const q = search?.trim();
    const suppliers = await this.prisma.supplier.findMany({
      where: {
        businessId,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { mobile: { contains: q, mode: 'insensitive' } },
                { gstin: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        purchaseBills: { select: { totalAmount: true } },
        purchaseReturns: { select: { totalAmount: true } },
        supplierPayments: { select: { amount: true } },
      },
      orderBy: { name: 'asc' },
    });

    return suppliers.map((s) => {
      const totalBilled = s.purchaseBills.reduce((a, b) => a + Number(b.totalAmount), 0);
      const totalReturned = s.purchaseReturns.reduce((a, r) => a + Number(r.totalAmount), 0);
      const totalPaid = s.supplierPayments.reduce((a, p) => a + Number(p.amount), 0);
      const openingBalance = Number(s.openingBalance);
      const outstanding = Number(
        (openingBalance + totalBilled - totalReturned - totalPaid).toFixed(2),
      );

      return {
        id: s.id,
        name: s.name,
        contactPerson: s.contactPerson,
        mobile: s.mobile,
        email: s.email,
        gstin: s.gstin,
        address: s.address,
        city: s.city,
        state: s.state,
        pinCode: s.pinCode,
        openingBalance,
        isActive: s.isActive,
        totalBilled,
        totalReturned,
        totalPaid,
        outstanding,
      };
    });
  }

  async createSupplier(
    businessId: string,
    memberId: string,
    input: {
      name: string;
      contactPerson?: string;
      mobile: string;
      email?: string;
      gstin?: string;
      address?: string;
      city?: string;
      state?: string;
      pinCode?: string;
      openingBalance?: number;
    },
  ) {
    const cleanName = input.name.trim();
    const cleanGstin = input.gstin?.trim().toUpperCase() || null;

    const existing = await this.prisma.supplier.findFirst({
      where: {
        businessId,
        OR: [
          { name: { equals: cleanName, mode: 'insensitive' } },
          ...(cleanGstin ? [{ gstin: { equals: cleanGstin, mode: 'insensitive' as const } }] : []),
        ],
      },
      select: { id: true, name: true },
    });
    if (existing) {
      throw new ConflictException(`Supplier "${existing.name}" already exists`);
    }

    const supplier = await this.prisma.supplier.create({
      data: {
        businessId,
        name: cleanName,
        contactPerson: input.contactPerson?.trim() || null,
        mobile: input.mobile.trim(),
        email: input.email?.trim().toLowerCase() || null,
        gstin: cleanGstin,
        address: input.address?.trim() || null,
        city: input.city?.trim() || null,
        state: input.state?.trim() || null,
        pinCode: input.pinCode?.trim() || null,
        openingBalance: input.openingBalance ?? 0,
      },
    });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'SUPPLIER_CREATED',
      entityType: 'Supplier',
      entityId: supplier.id,
      newValues: { name: supplier.name, mobile: supplier.mobile },
    });

    return supplier;
  }

  async updateSupplier(
    businessId: string,
    memberId: string,
    id: string,
    input: {
      name?: string;
      contactPerson?: string | null;
      mobile?: string;
      email?: string | null;
      gstin?: string | null;
      address?: string | null;
      city?: string | null;
      state?: string | null;
      pinCode?: string | null;
      isActive?: boolean;
    },
  ) {
    const existing = await this.prisma.supplier.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Supplier not found');

    const cleanName = input.name?.trim();
    const cleanGstin =
      input.gstin === undefined ? undefined : input.gstin?.trim().toUpperCase() || null;

    if (
      (cleanName && cleanName.toLowerCase() !== existing.name.toLowerCase()) ||
      (cleanGstin && cleanGstin !== (existing.gstin?.toUpperCase() ?? null))
    ) {
      const dup = await this.prisma.supplier.findFirst({
        where: {
          businessId,
          id: { not: id },
          OR: [
            ...(cleanName ? [{ name: { equals: cleanName, mode: 'insensitive' as const } }] : []),
            ...(cleanGstin
              ? [{ gstin: { equals: cleanGstin, mode: 'insensitive' as const } }]
              : []),
          ],
        },
        select: { id: true, name: true },
      });
      if (dup) throw new ConflictException(`Supplier "${dup.name}" already exists`);
    }

    const updated = await this.prisma.supplier.update({
      where: { id },
      data: {
        ...input,
        name: cleanName,
        gstin: cleanGstin,
        email: input.email === undefined ? undefined : input.email?.trim().toLowerCase() || null,
      },
    });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'SUPPLIER_UPDATED',
      entityType: 'Supplier',
      entityId: id,
      newValues: input,
    });

    return updated;
  }

  async deleteSupplier(businessId: string, memberId: string, id: string) {
    const existing = await this.prisma.supplier.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Supplier not found');

    const [poCnt, grnCnt, billCnt, retCnt, payCnt] = await Promise.all([
      this.prisma.purchaseOrder.count({ where: { supplierId: id } }),
      this.prisma.goodsReceipt.count({ where: { supplierId: id } }),
      this.prisma.purchaseBill.count({ where: { supplierId: id } }),
      this.prisma.purchaseReturn.count({ where: { supplierId: id } }),
      this.prisma.supplierPayment.count({ where: { supplierId: id } }),
    ]);

    if (poCnt + grnCnt + billCnt + retCnt + payCnt > 0) {
      throw new ConflictException(
        `Cannot delete "${existing.name}": used in purchase orders, GRNs, bills, returns, or payments. Mark it Inactive instead.`,
      );
    }

    await this.prisma.supplier.delete({ where: { id } });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'SUPPLIER_DELETED',
      entityType: 'Supplier',
      entityId: id,
      oldValues: { name: existing.name, mobile: existing.mobile },
    });

    return { deleted: true };
  }

  bulkDeleteSuppliers(businessId: string, memberId: string, ids: string[]) {
    return executeBulkDelete(ids, (id) => this.deleteSupplier(businessId, memberId, id));
  }

  async getSupplierLedger(businessId: string, supplierId: string) {
    const supplier = await this.prisma.supplier.findFirst({
      where: { id: supplierId, businessId },
      include: {
        purchaseBills: true,
        purchaseReturns: true,
        supplierPayments: true,
      },
    });
    if (!supplier) throw new NotFoundException('Supplier not found');

    const items = [
      ...supplier.purchaseBills.map((b) => ({
        id: b.id,
        date: b.purchaseDate,
        docType: 'PURCHASE_BILL' as const,
        docNumber: b.billNumber,
        reference: b.supplierInvoiceNumber,
        amount: Number(b.totalAmount),
      })),
      ...supplier.purchaseReturns.map((r) => ({
        id: r.id,
        date: r.returnDate,
        docType: 'PURCHASE_RETURN' as const,
        docNumber: r.returnNumber,
        reference: r.reason,
        amount: Number(r.totalAmount),
      })),
      ...supplier.supplierPayments.map((p) => ({
        id: p.id,
        date: p.paymentDate,
        docType: 'SUPPLIER_PAYMENT' as const,
        docNumber: p.paymentNumber,
        reference: `${p.paymentMode}${p.referenceNo ? ` (${p.referenceNo})` : ''}`,
        amount: Number(p.amount),
      })),
    ];

    const ledger = buildSupplierLedger(Number(supplier.openingBalance), items);
    return {
      supplier: {
        id: supplier.id,
        name: supplier.name,
        mobile: supplier.mobile,
        email: supplier.email,
        gstin: supplier.gstin,
      },
      ...ledger,
    };
  }

  async bulkImportSuppliers(
    businessId: string,
    memberId: string,
    items: Array<{
      name: string;
      contactPerson?: string;
      mobile: string;
      email?: string;
      gstin?: string;
      address?: string;
      city?: string;
      state?: string;
      pinCode?: string;
      openingBalance?: number;
    }>,
  ) {
    let createdCount = 0;
    let skippedCount = 0;
    const errors: Array<{ row: number; name: string; reason: string }> = [];

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      try {
        await this.createSupplier(businessId, memberId, item);
        createdCount += 1;
      } catch (err) {
        skippedCount += 1;
        errors.push({
          row: i + 1,
          name: item.name,
          reason: err instanceof Error ? err.message : 'Unable to create supplier',
        });
      }
    }

    return { createdCount, skippedCount, errors };
  }
}
