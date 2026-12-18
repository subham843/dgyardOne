import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { OrderSource, OrderStatus, type Prisma } from '@prisma/client';
import {
  calculateLineTotals,
  hasAnyPermission,
  PERMISSIONS,
  type OrderStatus as SharedOrderStatus,
} from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { SequenceService } from '../common/services/sequence.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { canTransitionOrderStatus } from './order-workflow';

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequenceService: SequenceService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private async resolveBranchId(businessId: string, preferred?: string | null): Promise<string> {
    if (preferred) {
      const b = await this.prisma.branch.findFirst({ where: { id: preferred, businessId } });
      if (b) return b.id;
    }
    const def = await this.prisma.branch.findFirst({
      where: { businessId, isDefault: true },
    });
    if (!def) throw new BadRequestException('No default branch configured');
    return def.id;
  }

  private async computeOrderLines(
    businessId: string,
    items: Array<{
      productId: string;
      quantity: number;
      freeQuantity?: number;
      unitPrice?: number;
      discountPercent?: number;
    }>,
  ) {
    const productIds = [...new Set(items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, businessId, isActive: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    let subtotal = 0;
    let discountAmount = 0;
    let taxAmount = 0;
    let totalAmount = 0;
    let hasDiscount = false;

    const orderItems = items.map((item) => {
      const prod = productMap.get(item.productId);
      if (!prod) throw new NotFoundException(`Active product ${item.productId} not found`);

      const defaultPrice =
        Number(prod.dealerPrice) > 0 ? Number(prod.dealerPrice) : Number(prod.sellingPrice);
      const unitPrice =
        typeof item.unitPrice === 'number' && Number.isFinite(item.unitPrice) && item.unitPrice >= 0
          ? Number(item.unitPrice.toFixed(2))
          : defaultPrice;
      const discountPct = item.discountPercent ?? 0;
      if (discountPct > 0) hasDiscount = true;
      const taxPct = Number(prod.taxPercent);

      const calc = calculateLineTotals({
        quantity: item.quantity,
        unitPrice,
        discountPercent: discountPct,
        taxPercent: taxPct,
        isGstApplicable: true,
      });

      subtotal += calc.grossAmount;
      discountAmount += calc.discountAmount;
      taxAmount += calc.taxAmount;
      totalAmount += calc.netAmount;

      return {
        productId: prod.id,
        quantity: item.quantity,
        freeQuantity: item.freeQuantity ?? 0,
        unitPrice,
        discountPercent: discountPct,
        taxPercent: taxPct,
        totalAmount: calc.netAmount,
      };
    });

    return {
      orderItems,
      subtotal: Number(subtotal.toFixed(2)),
      discountAmount: Number(discountAmount.toFixed(2)),
      taxAmount: Number(taxAmount.toFixed(2)),
      totalAmount: Number(totalAmount.toFixed(2)),
      hasDiscount,
    };
  }

  async createOrder(
    user: AuthenticatedUser,
    input: {
      dealerId: string;
      branchId?: string;
      orderSource: OrderSource;
      status?: 'DRAFT' | 'SUBMITTED' | 'APPROVED';
      orderDate?: string;
      remarks?: string;
      clientRequestId?: string;
      items: Array<{
        productId: string;
        quantity: number;
        freeQuantity?: number;
        discountPercent?: number;
      }>;
    },
  ) {
    // 1. Offline sync idempotency guard
    if (input.clientRequestId) {
      const existing = await this.prisma.salesOrder.findUnique({
        where: {
          businessId_clientRequestId: {
            businessId: user.businessId,
            clientRequestId: input.clientRequestId,
          },
        },
        include: {
          dealer: { select: { id: true, name: true, shopName: true } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      });
      if (existing) {
        return { ...existing, deduplicated: true };
      }
    }

    const dealer = await this.prisma.dealer.findFirst({
      where: { id: input.dealerId, businessId: user.businessId, isActive: true },
      include: { assignments: { where: { isActive: true } } },
    });
    if (!dealer) throw new NotFoundException('Active dealer not found');

    if (
      !hasAnyPermission(user.permissions, [PERMISSIONS.DEALERS_VIEW]) &&
      dealer.assignedSalespersonId !== user.memberId &&
      !dealer.assignments.some((a) => a.memberId === user.memberId)
    ) {
      throw new ForbiddenException('You can only book orders for assigned dealers');
    }

    const requestedStatus = input.status ?? 'SUBMITTED';
    if (
      requestedStatus === 'APPROVED' &&
      !user.permissions.includes(PERMISSIONS.ORDERS_APPROVE)
    ) {
      throw new ForbiddenException('You do not have permission to auto-approve orders');
    }

    const computed = await this.computeOrderLines(user.businessId, input.items);

    if (
      requestedStatus === 'APPROVED' &&
      computed.hasDiscount &&
      !user.permissions.includes(PERMISSIONS.DISCOUNT_APPROVE)
    ) {
      throw new ForbiddenException('Discounted orders require discount approval permission');
    }

    const branchId = await this.resolveBranchId(user.businessId, input.branchId ?? user.branchId);

    const normalizedSource: OrderSource =
      input.orderSource === 'PHONE' ||
      input.orderSource === 'COUNTER' ||
      input.orderSource === 'MARKET_VISIT'
        ? input.orderSource
        : 'MARKET_VISIT';

    const order = await this.prisma.$transaction(async (tx) => {
      const orderNumber = await this.sequenceService.nextNumber(
        tx,
        user.businessId,
        'SALES_ORDER',
        'ORD-',
      );

      return tx.salesOrder.create({
        data: {
          businessId: user.businessId,
          branchId,
          dealerId: dealer.id,
          bookedById: user.memberId,
          approvedById: requestedStatus === 'APPROVED' ? user.memberId : null,
          orderNumber,
          orderSource: normalizedSource,
          status: requestedStatus as OrderStatus,
          orderDate: input.orderDate ? new Date(input.orderDate) : new Date(),
          subtotal: computed.subtotal,
          discountAmount: computed.discountAmount,
          taxAmount: computed.taxAmount,
          totalAmount: computed.totalAmount,
          remarks: input.remarks?.trim() || null,
          clientRequestId: input.clientRequestId || null,
          items: { create: computed.orderItems },
        },
        include: {
          dealer: { select: { id: true, name: true, shopName: true, mobile: true } },
          bookedBy: { include: { profile: { select: { fullName: true } } } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      });
    }, { timeout: 20000, maxWait: 10000 });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'SALES_ORDER_CREATED',
      entityType: 'SalesOrder',
      entityId: order.id,
      newValues: {
        orderNumber: order.orderNumber,
        orderSource: order.orderSource,
        status: order.status,
        totalAmount: Number(order.totalAmount),
      },
    });

    const staffName = order.bookedBy?.profile?.fullName || user.fullName || 'Staff';
    void this.notificationsService?.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER', 'SALES_MANAGER'],
      excludeMemberId: user.memberId,
      requiredAnyPermissions: [PERMISSIONS.ORDERS_APPROVE],
      eventType: 'ORDER_BOOKED',
      title: `New Order • ${order.orderNumber}`,
      body: `${staffName} booked ${order.dealer.shopName} for ₹${Number(order.totalAmount).toFixed(2)} (${order.orderSource.replaceAll('_', ' ')}).`,
      targetScreen: 'orders',
    });

    return { ...order, deduplicated: false };
  }

  async listOrders(
    user: AuthenticatedUser,
    filters: {
      date?: string;
      from?: string;
      to?: string;
      dealerId?: string;
      bookedById?: string;
      orderSource?: OrderSource;
      status?: OrderStatus;
      productId?: string;
      minAmount?: number;
      maxAmount?: number;
    },
  ) {
    const canViewAll = hasAnyPermission(user.permissions, [PERMISSIONS.ORDERS_VIEW_ALL]);

    let dateFilter: Prisma.DateTimeFilter | undefined;
    if (filters.date) {
      const start = new Date(`${filters.date}T00:00:00.000`);
      const end = new Date(`${filters.date}T23:59:59.999`);
      dateFilter = { gte: start, lte: end };
    } else if (filters.from || filters.to) {
      dateFilter = {
        gte: filters.from ? new Date(`${filters.from}T00:00:00.000`) : undefined,
        lte: filters.to ? new Date(`${filters.to}T23:59:59.999`) : undefined,
      };
    }

    const totalFilter: Prisma.DecimalFilter | undefined =
      filters.minAmount !== undefined || filters.maxAmount !== undefined
        ? {
            gte: filters.minAmount,
            lte: filters.maxAmount,
          }
        : undefined;

    const orders = await this.prisma.salesOrder.findMany({
      where: {
        businessId: user.businessId,
        bookedById: canViewAll ? filters.bookedById || undefined : user.memberId,
        dealerId: filters.dealerId || undefined,
        orderSource: filters.orderSource || undefined,
        status: filters.status || undefined,
        orderDate: dateFilter,
        totalAmount: totalFilter,
        ...(filters.productId
          ? { items: { some: { productId: filters.productId } } }
          : {}),
      },
      include: {
        dealer: { select: { id: true, name: true, shopName: true, mobile: true } },
        bookedBy: { include: { profile: { select: { fullName: true } } } },
        approvedBy: { include: { profile: { select: { fullName: true } } } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true } },
          },
        },
        invoices: {
          where: { status: { not: 'CANCELLED' } },
          select: { id: true, invoiceNumber: true },
        },
      },
      orderBy: { orderDate: 'desc' },
      take: 200,
    });

    const rows = orders.map((o) => {
      const totalQuantity = o.items.reduce((sum, i) => sum + i.quantity + i.freeQuantity, 0);
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        orderSource: o.orderSource,
        status: o.status,
        orderDate: o.orderDate,
        dealerId: o.dealerId,
        branchId: o.branchId,
        dealer: o.dealer,
        bookedBy: o.bookedBy.profile.fullName,
        bookedById: o.bookedById,
        approvedBy: o.approvedBy?.profile.fullName ?? null,
        invoices: o.invoices,
        totalQuantity,
        subtotal: Number(o.subtotal),
        discountAmount: Number(o.discountAmount),
        taxAmount: Number(o.taxAmount),
        totalAmount: Number(o.totalAmount),
        remarks: o.remarks,
        items: o.items.map((it) => ({
          id: it.id,
          productId: it.productId,
          productName: it.product.name,
          sku: it.product.sku,
          quantity: it.quantity,
          freeQuantity: it.freeQuantity,
          unitPrice: Number(it.unitPrice),
          discountPercent: Number(it.discountPercent),
          taxPercent: Number(it.taxPercent),
          totalAmount: Number(it.totalAmount),
        })),
      };
    });

    return {
      summary: {
        count: rows.length,
        totalAmount: Number(rows.reduce((s, r) => s + r.totalAmount, 0).toFixed(2)),
        totalQuantity: rows.reduce((s, r) => s + r.totalQuantity, 0),
      },
      orders: rows,
    };
  }

  async getOrderById(user: AuthenticatedUser, id: string) {
    const canViewAll = hasAnyPermission(user.permissions, [PERMISSIONS.ORDERS_VIEW_ALL]);
    const order = await this.prisma.salesOrder.findFirst({
      where: {
        id,
        businessId: user.businessId,
        ...(canViewAll ? {} : { bookedById: user.memberId }),
      },
      include: {
        dealer: true,
        bookedBy: { include: { profile: { select: { fullName: true } } } },
        approvedBy: { include: { profile: { select: { fullName: true } } } },
        items: { include: { product: true } },
        invoices: {
          where: { status: { not: 'CANCELLED' } },
          select: { id: true, invoiceNumber: true, status: true },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async updateOrder(
    user: AuthenticatedUser,
    orderId: string,
    input: {
      dealerId?: string;
      branchId?: string;
      orderSource?: OrderSource;
      orderDate?: string;
      remarks?: string | null;
      items?: Array<{
        productId: string;
        quantity: number;
        freeQuantity?: number;
        discountPercent?: number;
      }>;
    },
  ) {
    const existing = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, businessId: user.businessId },
      include: {
        items: true,
        invoices: {
          where: { status: { not: 'CANCELLED' } },
          select: { id: true, invoiceNumber: true },
        },
      },
    });
    if (!existing) throw new NotFoundException('Order not found');

    const canViewAll = hasAnyPermission(user.permissions, [
      PERMISSIONS.ORDERS_VIEW_ALL,
      PERMISSIONS.ORDERS_APPROVE,
    ]);
    if (!canViewAll && existing.bookedById !== user.memberId) {
      throw new ForbiddenException('You can only edit your own orders');
    }

    if (['CANCELLED', 'REJECTED', 'COMPLETED'].includes(existing.status)) {
      throw new BadRequestException(
        `Cannot edit order ${existing.orderNumber} in ${existing.status} status`,
      );
    }

    const isInvoicedDispatched =
      existing.status === 'DISPATCHED' && existing.invoices.length > 0;
    const isStructuralEdit =
      Boolean(input.dealerId && input.dealerId !== existing.dealerId) ||
      Boolean(input.branchId && input.branchId !== existing.branchId) ||
      Boolean(input.orderSource && input.orderSource !== existing.orderSource) ||
      Boolean(input.orderDate) ||
      Boolean(input.items);

    if (isInvoicedDispatched && isStructuralEdit) {
      const invNums = existing.invoices.map((i) => i.invoiceNumber).join(', ');
      throw new BadRequestException(
        `Order ${existing.orderNumber} is already invoiced (${invNums}). Record a Goods Return / Credit Note on the invoice instead.`,
      );
    }

    let nextDealerId = existing.dealerId;
    if (input.dealerId && input.dealerId !== existing.dealerId) {
      const dealer = await this.prisma.dealer.findFirst({
        where: { id: input.dealerId, businessId: user.businessId, isActive: true },
        include: { assignments: { where: { isActive: true } } },
      });
      if (!dealer) throw new NotFoundException('Active dealer not found');
      if (
        !hasAnyPermission(user.permissions, [PERMISSIONS.DEALERS_VIEW]) &&
        dealer.assignedSalespersonId !== user.memberId &&
        !dealer.assignments.some((a) => a.memberId === user.memberId)
      ) {
        throw new ForbiddenException('You can only assign orders to your dealers');
      }
      nextDealerId = dealer.id;
    }

    const nextBranchId = input.branchId
      ? await this.resolveBranchId(user.businessId, input.branchId)
      : existing.branchId;

    const computed = input.items
      ? await this.computeOrderLines(user.businessId, input.items)
      : null;

    let nextStatus = existing.status;
    let nextApprovedById = existing.approvedById;
    if (existing.status === 'APPROVED' && isStructuralEdit) {
      const canApprove = user.permissions.includes(PERMISSIONS.ORDERS_APPROVE);
      const nextHasDiscount = computed
        ? computed.hasDiscount
        : Number(existing.discountAmount) > 0;

      if (!canApprove) {
        nextStatus = 'SUBMITTED';
        nextApprovedById = null;
      } else if (nextHasDiscount && !user.permissions.includes(PERMISSIONS.DISCOUNT_APPROVE)) {
        throw new ForbiddenException('Discounted orders require discount approval permission');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (computed) {
        await tx.salesOrderItem.deleteMany({ where: { salesOrderId: orderId } });
      }

      return tx.salesOrder.update({
        where: { id: orderId },
        data: {
          dealerId: nextDealerId,
          branchId: nextBranchId,
          orderSource: input.orderSource ?? existing.orderSource,
          orderDate: input.orderDate ? new Date(input.orderDate) : existing.orderDate,
          remarks:
            input.remarks !== undefined ? input.remarks?.trim() || null : existing.remarks,
          status: nextStatus,
          approvedById: nextApprovedById,
          ...(computed
            ? {
                subtotal: computed.subtotal,
                discountAmount: computed.discountAmount,
                taxAmount: computed.taxAmount,
                totalAmount: computed.totalAmount,
                items: { create: computed.orderItems },
              }
            : {}),
        },
        include: {
          dealer: { select: { id: true, name: true, shopName: true, mobile: true } },
          bookedBy: { include: { profile: { select: { fullName: true } } } },
          approvedBy: { include: { profile: { select: { fullName: true } } } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      });
    }, { timeout: 20000, maxWait: 10000 });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'SALES_ORDER_UPDATED',
      entityType: 'SalesOrder',
      entityId: orderId,
      oldValues: {
        dealerId: existing.dealerId,
        status: existing.status,
        totalAmount: Number(existing.totalAmount),
        itemCount: existing.items.length,
      },
      newValues: {
        dealerId: updated.dealerId,
        status: updated.status,
        totalAmount: Number(updated.totalAmount),
        itemCount: updated.items.length,
      },
    });

    return updated;
  }

  async updateOrderStatus(
    user: AuthenticatedUser,
    orderId: string,
    nextStatus: SharedOrderStatus,
    remarks?: string,
  ) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, businessId: user.businessId },
    });
    if (!order) throw new NotFoundException('Order not found');

    const currentStatus = order.status as SharedOrderStatus;
    if (!canTransitionOrderStatus(currentStatus, nextStatus)) {
      throw new BadRequestException(
        `Invalid order status transition from ${currentStatus} to ${nextStatus}`,
      );
    }

    if (['APPROVED', 'REJECTED', 'ON_HOLD'].includes(nextStatus)) {
      if (!user.permissions.includes(PERMISSIONS.ORDERS_APPROVE)) {
        throw new ForbiddenException('Missing permission to approve/reject/hold orders');
      }
      if (
        nextStatus === 'APPROVED' &&
        Number(order.discountAmount) > 0 &&
        !user.permissions.includes(PERMISSIONS.DISCOUNT_APPROVE)
      ) {
        throw new ForbiddenException('Missing permission to approve discounted order');
      }
    } else if (nextStatus === 'CANCELLED') {
      const canCancel =
        user.permissions.includes(PERMISSIONS.ORDERS_CANCEL) ||
        (currentStatus === 'DRAFT' && order.bookedById === user.memberId);
      if (!canCancel) {
        throw new ForbiddenException('Missing permission to cancel orders');
      }
    } else if (['PARTIALLY_FULFILLED', 'DISPATCHED', 'COMPLETED'].includes(nextStatus)) {
      if (!user.permissions.includes(PERMISSIONS.ORDERS_DISPATCH)) {
        throw new ForbiddenException('Missing permission to dispatch/complete orders');
      }
    }

    const updated = await this.prisma.salesOrder.update({
      where: { id: orderId },
      data: {
        status: nextStatus as OrderStatus,
        approvedById: nextStatus === 'APPROVED' ? user.memberId : undefined,
        remarks: remarks ? `${order.remarks ? `${order.remarks} | ` : ''}${remarks}` : undefined,
      },
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'ORDER_STATUS_UPDATED',
      entityType: 'SalesOrder',
      entityId: orderId,
      oldValues: { status: currentStatus },
      newValues: { status: nextStatus, remarks },
    });

    if (order.bookedById !== user.memberId) {
      void this.notificationsService?.notifySafe({
        businessId: user.businessId,
        memberId: order.bookedById,
        eventType: 'ORDER_STATUS_UPDATED',
        title: `Order ${nextStatus.replaceAll('_', ' ')} • ${order.orderNumber}`,
        body: `Order ${order.orderNumber} updated from ${currentStatus.replaceAll('_', ' ')} to ${nextStatus.replaceAll('_', ' ')} by ${user.fullName || 'Team'}.`,
        targetScreen: 'orders',
      });
    }

    if (nextStatus === 'APPROVED') {
      void this.notificationsService?.notifyRoles({
        businessId: user.businessId,
        roleCodes: ['OWNER', 'STORE_MANAGER'],
        excludeMemberIds: [user.memberId, order.bookedById],
        requiredAnyPermissions: [
          PERMISSIONS.ORDERS_DISPATCH,
          PERMISSIONS.INVENTORY_DISPATCH,
          PERMISSIONS.ORDERS_VIEW_ALL,
        ],
        eventType: 'ORDER_APPROVED',
        title: `Ready for Dispatch • ${order.orderNumber}`,
        body: `Order ${order.orderNumber} was approved by ${user.fullName || 'Manager'}.`,
        targetScreen: 'orders',
      });
    }

    return updated;
  }
}
