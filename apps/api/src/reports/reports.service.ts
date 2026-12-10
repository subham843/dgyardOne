import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private dateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
    if (!from && !to) return undefined;
    return {
      gte: from ? new Date(`${from}T00:00:00.000`) : undefined,
      lte: to ? new Date(`${to}T23:59:59.999`) : undefined,
    };
  }

  async getSalesReport(businessId: string, from?: string, to?: string) {
    const range = this.dateRange(from, to);
    const [invoices, returns] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: { businessId, status: { not: 'CANCELLED' }, invoiceDate: range },
        include: {
          dealer: { select: { id: true, shopName: true, mobile: true } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
        orderBy: { invoiceDate: 'desc' },
      }),
      this.prisma.salesReturn.findMany({
        where: { businessId, returnDate: range },
        include: { dealer: { select: { shopName: true } } },
        orderBy: { returnDate: 'desc' },
      }),
    ]);

    const dealerMap = new Map<string, { shopName: string; invoices: number; total: number }>();
    const productMap = new Map<string, { name: string; sku: string; qty: number; amount: number }>();

    let grossSales = 0;
    let totalTax = 0;

    for (const inv of invoices) {
      const invTotal = Number(inv.totalAmount);
      grossSales += invTotal;
      totalTax += Number(inv.taxAmount);

      const dEntry = dealerMap.get(inv.dealerId) ?? {
        shopName: inv.dealer.shopName,
        invoices: 0,
        total: 0,
      };
      dEntry.invoices += 1;
      dEntry.total = Number((dEntry.total + invTotal).toFixed(2));
      dealerMap.set(inv.dealerId, dEntry);

      for (const it of inv.items) {
        const pEntry = productMap.get(it.productId) ?? {
          name: it.product.name,
          sku: it.product.sku,
          qty: 0,
          amount: 0,
        };
        pEntry.qty += it.quantity + it.freeQuantity;
        pEntry.amount = Number((pEntry.amount + Number(it.totalAmount)).toFixed(2));
        productMap.set(it.productId, pEntry);
      }
    }

    const totalReturns = Number(
      returns.reduce((s, r) => s + Number(r.totalAmount), 0).toFixed(2),
    );

    return {
      summary: {
        invoiceCount: invoices.length,
        grossSales: Number(grossSales.toFixed(2)),
        totalTax: Number(totalTax.toFixed(2)),
        totalReturns,
        netSales: Number((grossSales - totalReturns).toFixed(2)),
      },
      byDealer: Array.from(dealerMap.values()).sort((a, b) => b.total - a.total),
      byProduct: Array.from(productMap.values()).sort((a, b) => b.amount - a.amount),
      invoices: invoices.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        invoiceDate: i.invoiceDate,
        dealerShop: i.dealer.shopName,
        isGstInvoice: i.isGstInvoice,
        subtotal: Number(i.subtotal),
        taxAmount: Number(i.taxAmount),
        totalAmount: Number(i.totalAmount),
        paidAmount: Number(i.paidAmount),
        status: i.status,
      })),
    };
  }

  async getOrdersReport(businessId: string, from?: string, to?: string) {
    const range = this.dateRange(from, to);
    const orders = await this.prisma.salesOrder.findMany({
      where: { businessId, orderDate: range },
      include: {
        dealer: { select: { shopName: true } },
        bookedBy: { include: { profile: { select: { fullName: true } } } },
        items: true,
      },
      orderBy: { orderDate: 'desc' },
    });

    const bySource: Record<string, { count: number; amount: number }> = {};
    const byStatus: Record<string, { count: number; amount: number }> = {};
    const byStaff = new Map<string, { staffName: string; count: number; amount: number }>();

    for (const o of orders) {
      const amt = Number(o.totalAmount);
      bySource[o.orderSource] = {
        count: (bySource[o.orderSource]?.count ?? 0) + 1,
        amount: Number(((bySource[o.orderSource]?.amount ?? 0) + amt).toFixed(2)),
      };
      byStatus[o.status] = {
        count: (byStatus[o.status]?.count ?? 0) + 1,
        amount: Number(((byStatus[o.status]?.amount ?? 0) + amt).toFixed(2)),
      };
      const st = byStaff.get(o.bookedById) ?? {
        staffName: o.bookedBy.profile.fullName,
        count: 0,
        amount: 0,
      };
      st.count += 1;
      st.amount = Number((st.amount + amt).toFixed(2));
      byStaff.set(o.bookedById, st);
    }

    return {
      totalOrders: orders.length,
      totalAmount: Number(orders.reduce((s, o) => s + Number(o.totalAmount), 0).toFixed(2)),
      bySource,
      byStatus,
      byStaff: Array.from(byStaff.values()).sort((a, b) => b.amount - a.amount),
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        orderDate: o.orderDate,
        orderSource: o.orderSource,
        status: o.status,
        dealerShop: o.dealer.shopName,
        bookedBy: o.bookedBy.profile.fullName,
        totalQty: o.items.reduce((s, i) => s + i.quantity + i.freeQuantity, 0),
        totalAmount: Number(o.totalAmount),
      })),
    };
  }

  async getInventoryReport(businessId: string) {
    const now = new Date();
    const nearCutoff = new Date();
    nearCutoff.setDate(nearCutoff.getDate() + 60);

    const [products, balances, lossMovements] = await Promise.all([
      this.prisma.product.findMany({
        where: { businessId, isActive: true },
        include: { brand: { select: { name: true } } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.inventoryBalance.findMany({
        where: { businessId, quantity: { gt: 0 } },
        include: {
          batch: true,
          godown: { select: { name: true, code: true } },
          product: { select: { name: true, sku: true } },
        },
      }),
      this.prisma.stockMovement.groupBy({
        by: ['productId', 'movementType'],
        where: {
          businessId,
          movementType: { in: ['DAMAGED_OUT', 'EXPIRED_OUT'] },
        },
        _sum: { quantityDelta: true },
      }),
    ]);

    const stockQtyByProduct = new Map<string, number>();
    const expiryAlerts: Array<{
      productName: string;
      sku: string;
      godown: string;
      batchNumber: string;
      expiryDate: string;
      quantity: number;
      status: 'EXPIRED' | 'NEAR_EXPIRY';
    }> = [];

    for (const b of balances) {
      stockQtyByProduct.set(
        b.productId,
        (stockQtyByProduct.get(b.productId) ?? 0) + b.quantity,
      );
      if (b.batch.expiryDate && b.batch.expiryDate <= nearCutoff) {
        expiryAlerts.push({
          productName: b.product.name,
          sku: b.product.sku,
          godown: b.godown.name,
          batchNumber: b.batch.batchNumber,
          expiryDate: b.batch.expiryDate.toISOString(),
          quantity: b.quantity,
          status: b.batch.expiryDate <= now ? 'EXPIRED' : 'NEAR_EXPIRY',
        });
      }
    }

    const lossMap = new Map<string, { damaged: number; expired: number }>();
    for (const m of lossMovements) {
      const entry = lossMap.get(m.productId) ?? { damaged: 0, expired: 0 };
      const qty = Math.abs(Number(m._sum.quantityDelta ?? 0));
      if (m.movementType === 'DAMAGED_OUT') entry.damaged += qty;
      else entry.expired += qty;
      lossMap.set(m.productId, entry);
    }

    let totalPurchaseValue = 0;
    let totalSellingValue = 0;
    const rows = products.map((p) => {
      const qty = stockQtyByProduct.get(p.id) ?? 0;
      const pVal = Number((qty * Number(p.purchasePrice)).toFixed(2));
      const unitSell =
        Number(p.dealerPrice) > 0 ? Number(p.dealerPrice) : Number(p.sellingPrice);
      const sVal = Number((qty * unitSell).toFixed(2));
      totalPurchaseValue += pVal;
      totalSellingValue += sVal;
      const loss = lossMap.get(p.id) ?? { damaged: 0, expired: 0 };
      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        brand: p.brand?.name ?? '—',
        currentStock: qty,
        minStockLevel: p.minStockLevel,
        isLowStock: qty <= p.minStockLevel,
        purchaseValue: pVal,
        sellingValue: sVal,
        damagedQty: loss.damaged,
        expiredQty: loss.expired,
      };
    });

    return {
      summary: {
        skuCount: rows.length,
        totalUnits: rows.reduce((s, r) => s + r.currentStock, 0),
        totalPurchaseValue: Number(totalPurchaseValue.toFixed(2)),
        totalSellingValue: Number(totalSellingValue.toFixed(2)),
        lowStockCount: rows.filter((r) => r.isLowStock).length,
        expiryAlertsCount: expiryAlerts.length,
      },
      products: rows,
      expiryAlerts: expiryAlerts.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)),
    };
  }

  async getCollectionsReport(businessId: string, from?: string, to?: string) {
    const range = this.dateRange(from, to);
    const [payments, dealers] = await Promise.all([
      this.prisma.payment.findMany({
        where: { businessId, status: 'POSTED', paymentDate: range },
        include: {
          dealer: { select: { shopName: true } },
          collectedBy: { include: { profile: { select: { fullName: true } } } },
          instrument: true,
        },
        orderBy: { paymentDate: 'desc' },
      }),
      this.prisma.dealer.findMany({
        where: { businessId, isActive: true },
        include: {
          salesInvoices: { where: { status: { not: 'CANCELLED' } }, select: { totalAmount: true } },
          payments: {
            where: { status: 'POSTED' },
            select: {
              amount: true,
              paymentMode: true,
              instrument: { select: { chequeStatus: true } },
            },
          },
          creditNotes: { select: { amount: true } },
        },
      }),
    ]);

    const byMode: Record<string, { count: number; amount: number }> = {};
    const chequeCounts: Record<string, number> = {
      PENDING: 0,
      DEPOSITED: 0,
      CLEARED: 0,
      BOUNCED: 0,
    };

    for (const p of payments) {
      const amt = Number(p.amount);
      byMode[p.paymentMode] = {
        count: (byMode[p.paymentMode]?.count ?? 0) + 1,
        amount: Number(((byMode[p.paymentMode]?.amount ?? 0) + amt).toFixed(2)),
      };
      if (p.instrument?.chequeStatus) {
        chequeCounts[p.instrument.chequeStatus] =
          (chequeCounts[p.instrument.chequeStatus] ?? 0) + 1;
      }
    }

    const dealerDues = dealers
      .map((d) => {
        const invoiced = d.salesInvoices.reduce((s, i) => s + Number(i.totalAmount), 0);
        const paid = d.payments
          .filter((p) => p.paymentMode !== 'CHEQUE' || p.instrument?.chequeStatus === 'CLEARED')
          .reduce((s, p) => s + Number(p.amount), 0);
        const credits = d.creditNotes.reduce((s, c) => s + Number(c.amount), 0);
        const outstanding = Number(
          Math.max(0, Number(d.openingBalance) + invoiced - paid - credits).toFixed(2),
        );
        return {
          dealerId: d.id,
          shopName: d.shopName,
          mobile: d.mobile,
          creditLimit: Number(d.creditLimit),
          outstanding,
        };
      })
      .filter((d) => d.outstanding > 0)
      .sort((a, b) => b.outstanding - a.outstanding);

    return {
      totalCollected: Number(payments.reduce((s, p) => s + Number(p.amount), 0).toFixed(2)),
      totalOutstanding: Number(dealerDues.reduce((s, d) => s + d.outstanding, 0).toFixed(2)),
      byMode,
      chequeCounts,
      dealerDues,
      payments: payments.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        paymentDate: p.paymentDate,
        paymentMode: p.paymentMode,
        dealerShop: p.dealer.shopName,
        collectedBy: p.collectedBy.profile.fullName,
        chequeStatus: p.instrument?.chequeStatus ?? null,
        amount: Number(p.amount),
      })),
    };
  }

  async getStaffReport(businessId: string, from?: string, to?: string) {
    const range = this.dateRange(from, to);
    const [members, attendance, visits, orders, payments] = await Promise.all([
      this.prisma.businessMember.findMany({
        where: { businessId, isActive: true },
        include: {
          profile: { select: { fullName: true, mobile: true } },
          role: { select: { code: true, name: true } },
        },
        orderBy: { profile: { fullName: 'asc' } },
      }),
      this.prisma.staffAttendance.findMany({
        where: { businessId, attendanceDate: range },
      }),
      this.prisma.dealerVisit.findMany({
        where: { businessId, checkInAt: range },
      }),
      this.prisma.salesOrder.findMany({
        where: { businessId, status: { notIn: ['CANCELLED', 'REJECTED'] }, orderDate: range },
      }),
      this.prisma.payment.findMany({
        where: { businessId, status: 'POSTED', paymentDate: range },
      }),
    ]);

    return members.map((m) => {
      const mAtt = attendance.filter((a) => a.memberId === m.id);
      const mVisits = visits.filter((v) => v.memberId === m.id);
      const mOrders = orders.filter((o) => o.bookedById === m.id);
      const mPay = payments.filter((p) => p.collectedById === m.id);
      return {
        memberId: m.id,
        fullName: m.profile.fullName,
        mobile: m.profile.mobile,
        role: m.role.name,
        presentDays: mAtt.filter((a) => ['PRESENT', 'LATE', 'HALF_DAY'].includes(a.status)).length,
        lateDays: mAtt.filter((a) => a.status === 'LATE').length,
        visitsCount: mVisits.length,
        ordersCount: mOrders.length,
        orderValue: Number(mOrders.reduce((s, o) => s + Number(o.totalAmount), 0).toFixed(2)),
        collectionsCount: mPay.length,
        collectedAmount: Number(mPay.reduce((s, p) => s + Number(p.amount), 0).toFixed(2)),
      };
    });
  }

  async getGstReport(businessId: string, from?: string, to?: string) {
    const range = this.dateRange(from, to);
    const [salesInvoices, salesReturns, purchaseBills, purchaseReturns] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: { businessId, isGstInvoice: true, status: { not: 'CANCELLED' }, invoiceDate: range },
        include: { dealer: { select: { shopName: true, gstin: true } } },
        orderBy: { invoiceDate: 'desc' },
      }),
      this.prisma.salesReturn.aggregate({
        where: { businessId, returnDate: range },
        _sum: { subtotal: true, taxAmount: true, totalAmount: true },
      }),
      this.prisma.purchaseBill.findMany({
        where: { businessId, purchaseDate: range },
        include: { supplier: { select: { name: true, gstin: true } } },
        orderBy: { purchaseDate: 'desc' },
      }),
      this.prisma.purchaseReturn.aggregate({
        where: { businessId, returnDate: range },
        _sum: { subtotal: true, taxAmount: true, totalAmount: true },
      }),
    ]);

    const outputTaxable = Number(
      salesInvoices.reduce((s, i) => s + Number(i.subtotal) - Number(i.discountAmount), 0).toFixed(2),
    );
    const outputGst = Number(
      (
        salesInvoices.reduce((s, i) => s + Number(i.taxAmount), 0) -
        Number(salesReturns._sum.taxAmount ?? 0)
      ).toFixed(2),
    );

    const inputTaxable = Number(
      purchaseBills.reduce((s, b) => s + Number(b.subtotal) - Number(b.discountAmount), 0).toFixed(2),
    );
    const inputGst = Number(
      (
        purchaseBills.reduce((s, b) => s + Number(b.taxAmount), 0) -
        Number(purchaseReturns._sum.taxAmount ?? 0)
      ).toFixed(2),
    );

    return {
      summary: {
        outputTaxable,
        outputGst,
        salesReturnGstReduced: Number(salesReturns._sum.taxAmount ?? 0),
        inputTaxable,
        inputGst,
        purchaseReturnGstReduced: Number(purchaseReturns._sum.taxAmount ?? 0),
        netGstPayable: Number((outputGst - inputGst).toFixed(2)),
      },
      salesInvoices: salesInvoices.map((i) => ({
        invoiceNumber: i.invoiceNumber,
        invoiceDate: i.invoiceDate,
        party: i.dealer.shopName,
        gstin: i.dealer.gstin ?? 'Unregistered',
        taxable: Number((Number(i.subtotal) - Number(i.discountAmount)).toFixed(2)),
        gstAmount: Number(i.taxAmount),
        totalAmount: Number(i.totalAmount),
      })),
      purchaseBills: purchaseBills.map((b) => ({
        billNumber: b.billNumber,
        supplierInvoiceNumber: b.supplierInvoiceNumber,
        purchaseDate: b.purchaseDate,
        party: b.supplier.name,
        gstin: b.supplier.gstin ?? 'Unregistered',
        taxable: Number((Number(b.subtotal) - Number(b.discountAmount)).toFixed(2)),
        gstAmount: Number(b.taxAmount),
        totalAmount: Number(b.totalAmount),
      })),
    };
  }

  async getGstr1Export(businessId: string, from?: string, to?: string) {
    const [business, invoices] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { gstin: true, legalName: true, name: true, state: true },
      }),
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          isGstInvoice: true,
          invoiceDate:
            from || to
              ? {
                  gte: from ? new Date(`${from}T00:00:00.000`) : undefined,
                  lte: to ? new Date(`${to}T23:59:59.999`) : undefined,
                }
              : undefined,
        },
        include: {
          dealer: { select: { shopName: true, gstin: true, addresses: { where: { isPrimary: true }, take: 1 } } },
          items: { include: { product: { select: { hsnCode: true, name: true, taxPercent: true } } } },
        },
        orderBy: { invoiceDate: 'asc' },
      }),
    ]);

    const b2bMap = new Map<string, { ctin: string; partyName: string; inv: unknown[] }>();
    const b2csMap = new Map<number, { rt: number; txval: number; camt: number; samt: number }>();
    const hsnMap = new Map<
      string,
      { hsn_sc: string; desc: string; qty: number; val: number; txval: number; tax: number; rt: number }
    >();

    for (const inv of invoices) {
      const taxable = Number((Number(inv.subtotal) - Number(inv.discountAmount)).toFixed(2));
      const gst = Number(inv.taxAmount);
      const val = Number(inv.totalAmount);
      const gstin = inv.dealer.gstin?.trim().toUpperCase() || '';

      for (const it of inv.items) {
        const hsn = it.product.hsnCode?.trim() || '9999';
        const rt = Number(it.product.taxPercent);
        const lineTaxable = Number((Number(it.totalAmount) - Number(it.taxAmount)).toFixed(2));
        const prevHsn = hsnMap.get(`${hsn}:${rt}`) ?? {
          hsn_sc: hsn,
          desc: it.product.name,
          qty: 0,
          val: 0,
          txval: 0,
          tax: 0,
          rt,
        };
        prevHsn.qty += it.quantity;
        prevHsn.val = Number((prevHsn.val + Number(it.totalAmount)).toFixed(2));
        prevHsn.txval = Number((prevHsn.txval + lineTaxable).toFixed(2));
        prevHsn.tax = Number((prevHsn.tax + Number(it.taxAmount)).toFixed(2));
        hsnMap.set(`${hsn}:${rt}`, prevHsn);
      }

      if (gstin.length === 15) {
        const bucket = b2bMap.get(gstin) ?? {
          ctin: gstin,
          partyName: inv.dealer.shopName,
          inv: [],
        };
        bucket.inv.push({
          inum: inv.invoiceNumber,
          idt: new Date(inv.invoiceDate).toISOString().slice(0, 10),
          val,
          txval: taxable,
          gst,
          pos: gstin.slice(0, 2),
        });
        b2bMap.set(gstin, bucket);
      } else {
        const dominantRt = inv.items[0] ? Number(inv.items[0].product.taxPercent) : 18;
        const prev = b2csMap.get(dominantRt) ?? { rt: dominantRt, txval: 0, camt: 0, samt: 0 };
        prev.txval = Number((prev.txval + taxable).toFixed(2));
        prev.camt = Number((prev.camt + gst / 2).toFixed(2));
        prev.samt = Number((prev.samt + gst / 2).toFixed(2));
        b2csMap.set(dominantRt, prev);
      }
    }

    const ewayEligible = invoices
      .filter((inv) => Number(inv.totalAmount) >= 50000)
      .map((inv) => ({
        docNo: inv.invoiceNumber,
        docDate: new Date(inv.invoiceDate).toLocaleDateString('en-GB'),
        fromGstin: business?.gstin || '',
        fromTrdName: business?.legalName || business?.name || '',
        toGstin: inv.dealer.gstin || 'URP',
        toTrdName: inv.dealer.shopName,
        toPlace: inv.dealer.addresses?.[0]?.city || '',
        totalValue: Number((Number(inv.subtotal) - Number(inv.discountAmount)).toFixed(2)),
        cgstValue: Number((Number(inv.taxAmount) / 2).toFixed(2)),
        sgstValue: Number((Number(inv.taxAmount) / 2).toFixed(2)),
        totInvValue: Number(inv.totalAmount),
        itemList: inv.items.map((it) => ({
          productName: it.product.name,
          hsnCode: Number(it.product.hsnCode || 9999),
          quantity: it.quantity,
          taxableAmount: Number((Number(it.totalAmount) - Number(it.taxAmount)).toFixed(2)),
          cgstRate: Number((Number(it.product.taxPercent) / 2).toFixed(2)),
          sgstRate: Number((Number(it.product.taxPercent) / 2).toFixed(2)),
        })),
      }));

    return {
      gstin: business?.gstin || '',
      legalName: business?.legalName || business?.name || '',
      fp: new Date().toISOString().slice(0, 7),
      b2b: Array.from(b2bMap.values()),
      b2cs: Array.from(b2csMap.values()),
      hsn: { data: Array.from(hsnMap.values()) },
      ewayEligible,
    };
  }
}
