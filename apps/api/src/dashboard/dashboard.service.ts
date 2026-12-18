import { Injectable } from '@nestjs/common';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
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
    permissions?: string[],
  ) {
    const canViewTeamAttendance =
      !permissions || permissions.includes(PERMISSIONS.ATTENDANCE_VIEW_ALL);
    const canViewVisits =
      !permissions ||
      hasAnyPermission(permissions, [PERMISSIONS.VISITS_VIEW_ALL, PERMISSIONS.VISITS_SELF]);
    const { from, to } = resolveDashboardDateRange(preset, customFrom, customTo);
    const todayRange = resolveDashboardDateRange('today');
    const nearExpiryCutoff = new Date();
    nearExpiryCutoff.setDate(nearExpiryCutoff.getDate() + 60);

    const trendStart = new Date(todayRange.from);
    trendStart.setDate(trendStart.getDate() - 6);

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
      recentInvoices,
      recentPayments,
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
        where: { businessId, isActive: true, role: { code: { not: 'OWNER' } } },
      }),
      this.prisma.staffAttendance.findMany({
        where: {
          businessId,
          attendanceDate: { gte: todayRange.from, lte: todayRange.to },
          member: { role: { code: { not: 'OWNER' } } },
        },
        select: { status: true },
      }),
      this.prisma.staffAttendance.count({
        where: {
          businessId,
          attendanceDate: { gte: todayRange.from, lte: todayRange.to },
          checkInAt: { not: null },
          checkOutAt: null,
          member: { role: { code: { not: 'OWNER' } } },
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
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          status: { not: 'CANCELLED' },
          invoiceDate: { gte: trendStart, lte: todayRange.to },
        },
        select: { invoiceDate: true, totalAmount: true },
      }),
      this.prisma.payment.findMany({
        where: {
          businessId,
          status: 'POSTED',
          paymentDate: { gte: trendStart, lte: todayRange.to },
        },
        select: { paymentDate: true, amount: true },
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

    const toIstKey = (d: Date) =>
      new Date(d.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const trendMap = new Map<string, { label: string; sales: number; collections: number }>();
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(todayRange.from);
      dt.setDate(dt.getDate() - i);
      const key = toIstKey(dt);
      const label = new Intl.DateTimeFormat('en-IN', {
        weekday: 'short',
        timeZone: 'Asia/Kolkata',
      }).format(dt);
      trendMap.set(key, { label, sales: 0, collections: 0 });
    }
    for (const inv of recentInvoices) {
      const bucket = trendMap.get(toIstKey(inv.invoiceDate));
      if (bucket) bucket.sales += Number(inv.totalAmount);
    }
    for (const pay of recentPayments) {
      const bucket = trendMap.get(toIstKey(pay.paymentDate));
      if (bucket) bucket.collections += Number(pay.amount);
    }
    const trend = Array.from(trendMap.entries()).map(([date, val]) => ({
      date,
      label: val.label,
      sales: Number(val.sales.toFixed(2)),
      collections: Number(val.collections.toFixed(2)),
    }));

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
        todayStaffAttendance: canViewTeamAttendance ? presentTodayCount : 0,
        totalActiveStaff: canViewTeamAttendance ? totalStaffCount : 0,
        staffCurrentlyOnDuty: canViewTeamAttendance ? onDutyCount : 0,
        dealerVisitsCount: canViewVisits ? todayVisitsCount : 0,
        pendingOrdersCount,
        pendingDeliveriesCount,
      },
      trend,
    };
  }
}
