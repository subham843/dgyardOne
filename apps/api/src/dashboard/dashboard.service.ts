import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  resolveDashboardDateRange,
  type DashboardRangePreset,
} from './dashboard.date-range';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(
    businessId: string,
    preset: DashboardRangePreset = 'today',
    customFrom?: string,
    customTo?: string,
  ) {
    const { from, to } = resolveDashboardDateRange(preset, customFrom, customTo);
    const todayRange = resolveDashboardDateRange('today');
    const nearExpiryCutoff = new Date();
    nearExpiryCutoff.setDate(nearExpiryCutoff.getDate() + 60);

    const [
      salesAgg,
      ordersCount,
      purchaseAgg,
      collectionAgg,
      dealerInvoicesAgg,
      dealerOpeningsAgg,
      dealerCreditsAgg,
      supplierBillsAgg,
      supplierOpeningsAgg,
      supplierReturnsAgg,
      pendingOrdersCount,
      pendingDeliveriesCount,
      todayVisitsCount,
      totalStaffCount,
      todayAttendance,
      onDutyCount,
      stockRows,
      nearExpiryBatchesCount,
    ] = await Promise.all([
      this.prisma.salesInvoice.aggregate({
        where: {
          businessId,
          status: { not: 'CANCELLED' },
          invoiceDate: { gte: from, lte: to },
        },
        _sum: { totalAmount: true },
      }),
      this.prisma.salesOrder.count({
        where: {
          businessId,
          status: { notIn: ['CANCELLED', 'REJECTED'] },
          orderDate: { gte: from, lte: to },
        },
      }),
      this.prisma.purchaseBill.aggregate({
        where: {
          businessId,
          purchaseDate: { gte: from, lte: to },
        },
        _sum: { totalAmount: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          businessId,
          status: 'POSTED',
          paymentDate: { gte: from, lte: to },
        },
        _sum: { amount: true },
      }),
      this.prisma.salesInvoice.aggregate({
        where: { businessId, status: { not: 'CANCELLED' } },
        _sum: { totalAmount: true, paidAmount: true },
      }),
      this.prisma.dealer.aggregate({
        where: { businessId, isActive: true },
        _sum: { openingBalance: true },
      }),
      this.prisma.creditNote.aggregate({
        where: { businessId },
        _sum: { amount: true },
      }),
      this.prisma.purchaseBill.aggregate({
        where: { businessId },
        _sum: { totalAmount: true, paidAmount: true },
      }),
      this.prisma.supplier.aggregate({
        where: { businessId, isActive: true },
        _sum: { openingBalance: true },
      }),
      this.prisma.purchaseReturn.aggregate({
        where: { businessId },
        _sum: { totalAmount: true },
      }),
      this.prisma.salesOrder.count({
        where: {
          businessId,
          status: { in: ['SUBMITTED', 'APPROVED', 'PARTIALLY_FULFILLED', 'ON_HOLD'] },
        },
      }),
      this.prisma.delivery.count({
        where: {
          businessId,
          status: { in: ['PENDING_DELIVERY', 'ASSIGNED', 'DISPATCHED', 'OUT_FOR_DELIVERY'] },
        },
      }),
      this.prisma.dealerVisit.count({
        where: {
          businessId,
          checkInAt: { gte: from, lte: to },
        },
      }),
      this.prisma.businessMember.count({
        where: { businessId, isActive: true },
      }),
      this.prisma.staffAttendance.findMany({
        where: {
          businessId,
          attendanceDate: { gte: todayRange.from, lte: todayRange.to },
        },
        select: { status: true },
      }),
      this.prisma.staffAttendance.count({
        where: {
          businessId,
          attendanceDate: { gte: todayRange.from, lte: todayRange.to },
          checkInAt: { not: null },
          checkOutAt: null,
        },
      }),
      this.prisma.inventoryBalance.findMany({
        where: { businessId, quantity: { gt: 0 } },
        select: {
          quantity: true,
          productId: true,
          product: { select: { purchasePrice: true, minStockLevel: true } },
        },
      }),
      this.prisma.productBatch.count({
        where: {
          businessId,
          expiryDate: { lte: nearExpiryCutoff },
          inventoryBalances: { some: { quantity: { gt: 0 } } },
        },
      }),
    ]);

    const totalSales = Number(salesAgg._sum.totalAmount ?? 0);
    const totalPurchase = Number(purchaseAgg._sum.totalAmount ?? 0);
    const totalCollection = Number(collectionAgg._sum.amount ?? 0);

    const dealerOutstanding =
      Number(dealerOpeningsAgg._sum.openingBalance ?? 0) +
      Number(dealerInvoicesAgg._sum.totalAmount ?? 0) -
      Number(dealerInvoicesAgg._sum.paidAmount ?? 0) -
      Number(dealerCreditsAgg._sum.amount ?? 0);

    const supplierOutstanding =
      Number(supplierOpeningsAgg._sum.openingBalance ?? 0) +
      Number(supplierBillsAgg._sum.totalAmount ?? 0) -
      Number(supplierBillsAgg._sum.paidAmount ?? 0) -
      Number(supplierReturnsAgg._sum.totalAmount ?? 0);

    let totalStockValue = 0;
    const stockByProduct = new Map<string, { qty: number; minLevel: number }>();
    for (const row of stockRows) {
      totalStockValue += row.quantity * Number(row.product.purchasePrice);
      const prev = stockByProduct.get(row.productId) ?? {
        qty: 0,
        minLevel: row.product.minStockLevel,
      };
      prev.qty += row.quantity;
      stockByProduct.set(row.productId, prev);
    }

    let lowStockProductsCount = 0;
    for (const entry of stockByProduct.values()) {
      if (entry.qty <= entry.minLevel) lowStockProductsCount += 1;
    }

    const presentTodayCount = todayAttendance.filter((a) =>
      ['PRESENT', 'LATE', 'HALF_DAY'].includes(a.status),
    ).length;

    return {
      range: { preset, from: from.toISOString(), to: to.toISOString() },
      kpis: {
        totalSales,
        totalOrders: ordersCount,
        totalPurchase,
        totalCollection,
        dealerOutstanding: Math.max(0, Number(dealerOutstanding.toFixed(2))),
        supplierOutstanding: Math.max(0, Number(supplierOutstanding.toFixed(2))),
        totalStockValue: Number(totalStockValue.toFixed(2)),
        lowStockProductsCount,
        nearExpiryProductsCount: nearExpiryBatchesCount,
        todayStaffAttendance: presentTodayCount,
        totalActiveStaff: totalStaffCount,
        staffCurrentlyOnDuty: onDutyCount,
        dealerVisitsCount: todayVisitsCount,
        pendingOrdersCount,
        pendingDeliveriesCount,
      },
    };
  }
}
