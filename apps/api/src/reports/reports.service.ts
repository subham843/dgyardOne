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
        where: {
          businessId,
          isActive: true,
          role: { code: { not: 'OWNER' } },
        },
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

  async getGstr3bSummary(businessId: string, from?: string, to?: string) {
    const range = this.dateRange(from, to);
    const [business, salesInvoices, salesReturns, purchaseBills, purchaseReturns, expenses] =
      await Promise.all([
        this.prisma.business.findUnique({
          where: { id: businessId },
          select: { gstin: true, name: true, legalName: true, gstScheme: true, compositionRatePercent: true },
        }),
        this.prisma.salesInvoice.findMany({
          where: { businessId, status: { not: 'CANCELLED' }, invoiceDate: range },
          select: {
            isGstInvoice: true,
            isReverseCharge: true,
            rcmTaxAmount: true,
            subtotal: true,
            discountAmount: true,
            taxAmount: true,
            totalAmount: true,
          },
        }),
        this.prisma.salesReturn.aggregate({
          where: { businessId, returnDate: range },
          _sum: { subtotal: true, taxAmount: true },
        }),
        this.prisma.purchaseBill.findMany({
          where: { businessId, status: { not: 'CANCELLED' }, purchaseDate: range },
          select: {
            subtotal: true,
            discountAmount: true,
            taxAmount: true,
            isReverseCharge: true,
            rcmTaxAmount: true,
          },
        }),
        this.prisma.purchaseReturn.aggregate({
          where: { businessId, returnDate: range },
          _sum: { subtotal: true, taxAmount: true },
        }),
        this.prisma.expense.findMany({
          where: { businessId, expenseDate: range },
          select: { amount: true, taxAmount: true },
        }),
      ]);

    let outwardTaxable = 0;
    let outwardGst = 0;
    let exemptOrNil = 0;
    let outwardRcmTax = 0;

    for (const inv of salesInvoices) {
      const taxable = Math.max(0, Number(inv.subtotal) - Number(inv.discountAmount));
      if (inv.isGstInvoice) {
        outwardTaxable += taxable;
        outwardGst += Number(inv.taxAmount);
      } else {
        exemptOrNil += taxable;
      }
      if (inv.isReverseCharge) {
        outwardRcmTax += Number(inv.rcmTaxAmount);
      }
    }

    const salesRetTaxable = Number(salesReturns._sum.subtotal ?? 0);
    const salesRetGst = Number(salesReturns._sum.taxAmount ?? 0);
    outwardTaxable = Math.max(0, outwardTaxable - salesRetTaxable);
    outwardGst = Math.max(0, outwardGst - salesRetGst);

    const purchaseItcRaw = purchaseBills.reduce((s, b) => s + Number(b.taxAmount), 0);
    const purchaseRcmTax = purchaseBills
      .filter((b) => b.isReverseCharge)
      .reduce((s, b) => s + Number(b.rcmTaxAmount), 0);
    const expenseItc = expenses.reduce((s, e) => s + Number(e.taxAmount), 0);
    const purchaseRetTax = Number(purchaseReturns._sum.taxAmount ?? 0);
    const netItcAvailable = Math.max(0, purchaseItcRaw + expenseItc - purchaseRetTax);

    const rcmTotalLiability = Number((outwardRcmTax + purchaseRcmTax).toFixed(2));
    const netPayableRegular = Math.max(0, outwardGst - netItcAvailable) + rcmTotalLiability;
    const itcCreditCarryForward = Math.max(0, netItcAvailable - outwardGst);

    const compositionTurnover = outwardTaxable + exemptOrNil;
    const compRate = Number(business?.compositionRatePercent ?? 1);
    const compositionTaxPayable = Number(((compositionTurnover * compRate) / 100).toFixed(2));

    return {
      gstin: business?.gstin || '',
      legalName: business?.legalName || business?.name || '',
      gstScheme: business?.gstScheme || 'REGULAR',
      compositionRatePercent: compRate,
      table3_1: {
        outwardTaxableSupplies: Number(outwardTaxable.toFixed(2)),
        outwardTaxTotal: Number(outwardGst.toFixed(2)),
        outwardCgst: Number((outwardGst / 2).toFixed(2)),
        outwardSgst: Number((outwardGst / 2).toFixed(2)),
        exemptZeroRatedSupplies: Number(exemptOrNil.toFixed(2)),
        inwardRcmLiability: rcmTotalLiability,
      },
      table4_itc: {
        purchaseInputTax: Number(purchaseItcRaw.toFixed(2)),
        expenseInputTax: Number(expenseItc.toFixed(2)),
        itcReversedReturns: Number(purchaseRetTax.toFixed(2)),
        netEligibleItc: Number(netItcAvailable.toFixed(2)),
        itcCgst: Number((netItcAvailable / 2).toFixed(2)),
        itcSgst: Number((netItcAvailable / 2).toFixed(2)),
      },
      taxPayable: {
        netCashGstPayable: Number(netPayableRegular.toFixed(2)),
        itcCarryForward: Number(itcCreditCarryForward.toFixed(2)),
        compositionTurnover: Number(compositionTurnover.toFixed(2)),
        compositionTaxPayable,
      },
    };
  }

  async reconcileGstr2b(
    businessId: string,
    input: {
      from?: string;
      to?: string;
      rows: Array<{
        gstin: string;
        invoiceNumber: string;
        invoiceDate?: string;
        taxableAmount: number;
        taxAmount: number;
        totalAmount?: number;
      }>;
    },
  ) {
    const range = this.dateRange(input.from, input.to);
    const books = await this.prisma.purchaseBill.findMany({
      where: { businessId, status: { not: 'CANCELLED' }, purchaseDate: range },
      include: { supplier: { select: { name: true, gstin: true } } },
    });

    const normalizeInv = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const normalizeGstin = (s?: string | null) => (s || '').trim().toUpperCase();

    const matchedBookIds = new Set<string>();
    const results: Array<{
      status: 'MATCHED' | 'MISMATCH' | 'MISSING_IN_BOOKS' | 'MISSING_IN_2B';
      gstin: string;
      supplierName: string;
      invoiceNumber: string;
      portalTaxable: number;
      portalTax: number;
      bookTaxable: number;
      bookTax: number;
      diffTax: number;
    }> = [];

    for (const row of input.rows) {
      const pGstin = normalizeGstin(row.gstin);
      const pInv = normalizeInv(row.invoiceNumber);
      const book = books.find(
        (b) =>
          !matchedBookIds.has(b.id) &&
          normalizeInv(b.supplierInvoiceNumber) === pInv &&
          (!b.supplier.gstin || normalizeGstin(b.supplier.gstin) === pGstin),
      );
      if (!book) {
        results.push({
          status: 'MISSING_IN_BOOKS',
          gstin: pGstin,
          supplierName: 'Unknown (In GSTR-2B Only)',
          invoiceNumber: row.invoiceNumber,
          portalTaxable: Number(row.taxableAmount.toFixed(2)),
          portalTax: Number(row.taxAmount.toFixed(2)),
          bookTaxable: 0,
          bookTax: 0,
          diffTax: Number(row.taxAmount.toFixed(2)),
        });
        continue;
      }

      matchedBookIds.add(book.id);
      const bookTaxable = Number((Number(book.subtotal) - Number(book.discountAmount)).toFixed(2));
      const bookTax = Number(book.taxAmount);
      const diffTax = Number(Math.abs(row.taxAmount - bookTax).toFixed(2));
      const diffTaxable = Math.abs(row.taxableAmount - bookTaxable);
      results.push({
        status: diffTax <= 1 && diffTaxable <= 2 ? 'MATCHED' : 'MISMATCH',
        gstin: pGstin || normalizeGstin(book.supplier.gstin),
        supplierName: book.supplier.name,
        invoiceNumber: row.invoiceNumber,
        portalTaxable: Number(row.taxableAmount.toFixed(2)),
        portalTax: Number(row.taxAmount.toFixed(2)),
        bookTaxable,
        bookTax,
        diffTax: Number((row.taxAmount - bookTax).toFixed(2)),
      });
    }

    for (const b of books) {
      if (matchedBookIds.has(b.id)) continue;
      const bookTaxable = Number((Number(b.subtotal) - Number(b.discountAmount)).toFixed(2));
      const bookTax = Number(b.taxAmount);
      results.push({
        status: 'MISSING_IN_2B',
        gstin: normalizeGstin(b.supplier.gstin) || 'URP',
        supplierName: b.supplier.name,
        invoiceNumber: b.supplierInvoiceNumber,
        portalTaxable: 0,
        portalTax: 0,
        bookTaxable,
        bookTax,
        diffTax: Number((-bookTax).toFixed(2)),
      });
    }

    return {
      summary: {
        matched: results.filter((r) => r.status === 'MATCHED').length,
        mismatched: results.filter((r) => r.status === 'MISMATCH').length,
        missingInBooks: results.filter((r) => r.status === 'MISSING_IN_BOOKS').length,
        missingIn2B: results.filter((r) => r.status === 'MISSING_IN_2B').length,
      },
      rows: results,
    };
  }

  async getProfitMarginAndValuation(businessId: string, from?: string, to?: string) {
    const range = this.dateRange(from, to);
    const [invoices, products, balances] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: { businessId, status: { not: 'CANCELLED' }, invoiceDate: range },
        include: {
          dealer: { select: { id: true, shopName: true, name: true } },
          items: { include: { product: { select: { id: true, name: true, sku: true, purchasePrice: true } } } },
        },
      }),
      this.prisma.product.findMany({
        where: { businessId, isActive: true },
        select: { id: true, name: true, sku: true, purchasePrice: true, sellingPrice: true },
      }),
      this.prisma.inventoryBalance.findMany({
        where: { businessId, quantity: { gt: 0 } },
        include: { batch: { select: { purchaseCost: true } }, product: { select: { purchasePrice: true, sellingPrice: true } } },
      }),
    ]);

    const itemMap = new Map<
      string,
      { productId: string; name: string; sku: string; qtySold: number; revenue: number; cost: number }
    >();
    const partyMap = new Map<
      string,
      { dealerId: string; shopName: string; invoices: number; revenue: number; cost: number }
    >();

    for (const inv of invoices) {
      let invRev = 0;
      let invCost = 0;
      for (const it of inv.items) {
        const netLine = Math.max(0, Number(it.totalAmount) - Number(it.taxAmount));
        const estUnitCost = Number(it.product.purchasePrice);
        const lineCost = Number((estUnitCost * (it.quantity + it.freeQuantity)).toFixed(2));
        invRev += netLine;
        invCost += lineCost;

        const prev = itemMap.get(it.productId) ?? {
          productId: it.productId,
          name: it.product.name,
          sku: it.product.sku,
          qtySold: 0,
          revenue: 0,
          cost: 0,
        };
        prev.qtySold += it.quantity + it.freeQuantity;
        prev.revenue = Number((prev.revenue + netLine).toFixed(2));
        prev.cost = Number((prev.cost + lineCost).toFixed(2));
        itemMap.set(it.productId, prev);
      }

      const prevP = partyMap.get(inv.dealerId) ?? {
        dealerId: inv.dealerId,
        shopName: inv.dealer.shopName || inv.dealer.name,
        invoices: 0,
        revenue: 0,
        cost: 0,
      };
      prevP.invoices += 1;
      prevP.revenue = Number((prevP.revenue + invRev).toFixed(2));
      prevP.cost = Number((prevP.cost + invCost).toFixed(2));
      partyMap.set(inv.dealerId, prevP);
    }

    const stockQtyMap = new Map<string, { qty: number; fifoValue: number }>();
    for (const b of balances) {
      const unitCost =
        Number(b.batch.purchaseCost) > 0
          ? Number(b.batch.purchaseCost)
          : Number(b.product.purchasePrice);
      const prev = stockQtyMap.get(b.productId) ?? { qty: 0, fifoValue: 0 };
      prev.qty += b.quantity;
      prev.fifoValue = Number((prev.fifoValue + b.quantity * unitCost).toFixed(2));
      stockQtyMap.set(b.productId, prev);
    }

    const stockValuation = products
      .map((p) => {
        const stk = stockQtyMap.get(p.id) ?? { qty: 0, fifoValue: 0 };
        const retailVal = Number((stk.qty * Number(p.sellingPrice)).toFixed(2));
        return {
          productId: p.id,
          name: p.name,
          sku: p.sku,
          currentStock: stk.qty,
          costValuation: stk.fifoValue,
          retailValuation: retailVal,
        };
      })
      .filter((s) => s.currentStock > 0)
      .sort((a, b) => b.costValuation - a.costValuation);

    const itemMargins = Array.from(itemMap.values())
      .map((x) => {
        const profit = Number((x.revenue - x.cost).toFixed(2));
        const marginPct = x.revenue > 0 ? Number(((profit / x.revenue) * 100).toFixed(1)) : 0;
        return { ...x, profit, marginPct };
      })
      .sort((a, b) => b.profit - a.profit);

    const partyMargins = Array.from(partyMap.values())
      .map((x) => {
        const profit = Number((x.revenue - x.cost).toFixed(2));
        const marginPct = x.revenue > 0 ? Number(((profit / x.revenue) * 100).toFixed(1)) : 0;
        return { ...x, profit, marginPct };
      })
      .sort((a, b) => b.profit - a.profit);

    const totalRevenue = itemMargins.reduce((s, r) => s + r.revenue, 0);
    const totalCost = itemMargins.reduce((s, r) => s + r.cost, 0);
    const totalProfit = totalRevenue - totalCost;
    const totalStockValue = stockValuation.reduce((s, r) => s + r.costValuation, 0);

    return {
      summary: {
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalCost: Number(totalCost.toFixed(2)),
        totalGrossProfit: Number(totalProfit.toFixed(2)),
        overallMarginPct:
          totalRevenue > 0 ? Number(((totalProfit / totalRevenue) * 100).toFixed(1)) : 0,
        totalStockCostValue: Number(totalStockValue.toFixed(2)),
      },
      itemMargins,
      partyMargins,
      stockValuation,
    };
  }

  async getCaAuditPack(businessId: string, from?: string, to?: string) {
    const range = this.dateRange(from, to);
    const [gstSummary, gstr3b, margins, expenses, salesReg, purchaseReg, collections] =
      await Promise.all([
        this.getGstReport(businessId, from, to),
        this.getGstr3bSummary(businessId, from, to),
        this.getProfitMarginAndValuation(businessId, from, to),
        this.prisma.expense.findMany({
          where: { businessId, expenseDate: range },
          orderBy: { expenseDate: 'desc' },
        }),
        this.prisma.salesInvoice.findMany({
          where: { businessId, status: { not: 'CANCELLED' }, invoiceDate: range },
          include: { dealer: { select: { shopName: true, gstin: true } } },
          orderBy: { invoiceDate: 'asc' },
        }),
        this.prisma.purchaseBill.findMany({
          where: { businessId, status: { not: 'CANCELLED' }, purchaseDate: range },
          include: { supplier: { select: { name: true, gstin: true } } },
          orderBy: { purchaseDate: 'asc' },
        }),
        this.getCollectionsReport(businessId, from, to),
      ]);

    return {
      generatedAt: new Date().toISOString(),
      period: { from: from || 'All Time', to: to || 'Today' },
      gstr3b,
      gstSummary: gstSummary.summary,
      salesRegister: salesReg.map((i) => ({
        invoiceNumber: i.invoiceNumber,
        date: i.invoiceDate.toISOString().slice(0, 10),
        party: i.dealer.shopName,
        gstin: i.dealer.gstin || 'Unregistered',
        taxable: Number((Number(i.subtotal) - Number(i.discountAmount)).toFixed(2)),
        tax: Number(i.taxAmount),
        total: Number(i.totalAmount),
        paid: Number(i.paidAmount),
      })),
      purchaseRegister: purchaseReg.map((b) => ({
        billNumber: b.billNumber,
        supplierInvoice: b.supplierInvoiceNumber,
        date: b.purchaseDate.toISOString().slice(0, 10),
        supplier: b.supplier.name,
        gstin: b.supplier.gstin || 'Unregistered',
        taxable: Number((Number(b.subtotal) - Number(b.discountAmount)).toFixed(2)),
        tax: Number(b.taxAmount),
        total: Number(b.totalAmount),
        paid: Number(b.paidAmount),
      })),
      expenseRegister: expenses.map((e) => ({
        date: e.expenseDate.toISOString().slice(0, 10),
        category: e.category,
        vendor: e.vendorName || '-',
        billNumber: e.billNumber || '-',
        tax: Number(e.taxAmount),
        amount: Number(e.amount),
        mode: e.paymentMode,
      })),
      outstandingDealers: collections.dealerDues,
      stockValuation: margins.stockValuation,
    };
  }
}
