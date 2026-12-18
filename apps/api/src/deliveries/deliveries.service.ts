import { ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DeliveryStatus } from '@prisma/client';
import { hasAnyPermission, PERMISSIONS, type DeliveryMode } from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { SequenceService } from '../common/services/sequence.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

export interface UpdateDeliveryInput {
  deliveryMode?: DeliveryMode;
  assignedStaffId?: string | null;
  status?: DeliveryStatus;
  transportName?: string | null;
  trackingNumber?: string | null;
  receiverName?: string | null;
  remarks?: string | null;
}

@Injectable()
export class DeliveriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequenceService: SequenceService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private mapDeliveryStatusToChallanStatus(status: DeliveryStatus): string {
    if (status === 'DELIVERED' || status === 'PARTIALLY_DELIVERED') return 'DELIVERED';
    if (status === 'FAILED') return 'CANCELLED';
    if (status === 'PENDING_DELIVERY') return 'OPEN';
    return 'DISPATCHED';
  }

  private async syncChallanFromInvoiceDelivery(
    user: AuthenticatedUser,
    salesInvoiceId: string,
    invoiceNumber: string,
    opts: {
      deliveryMode: string;
      status: DeliveryStatus;
      staffName?: string | null;
      transportName?: string | null;
      trackingNumber?: string | null;
      receiverName?: string | null;
      remarks?: string | null;
    },
  ) {
    const challanStatus = this.mapDeliveryStatusToChallanStatus(opts.status);
    const transporterName =
      opts.deliveryMode === 'TRANSPORT'
        ? opts.transportName?.trim() || 'Transport'
        : opts.deliveryMode === 'SELF_PICKUP'
          ? opts.receiverName?.trim()
            ? `Self Pickup (${opts.receiverName.trim()})`
            : 'Self Pickup'
          : opts.staffName?.trim()
            ? `Staff: ${opts.staffName.trim()}`
            : 'Staff Delivery';
    const lrNumber = opts.deliveryMode === 'TRANSPORT' ? opts.trackingNumber?.trim() || null : null;
    const remarks = [
      `Auto-created from ${invoiceNumber}`,
      opts.remarks?.trim() || null,
    ]
      .filter(Boolean)
      .join(' • ');

    const existing = await this.prisma.deliveryChallan.findFirst({
      where: { businessId: user.businessId, convertedInvoiceId: salesInvoiceId },
      select: { id: true, challanNumber: true },
    });

    if (existing) {
      const updated = await this.prisma.deliveryChallan.update({
        where: { id: existing.id },
        data: {
          transporterName,
          lrNumber,
          status: challanStatus,
          remarks,
        },
        select: { id: true, challanNumber: true, status: true },
      });
      return { ...updated, created: false };
    }

    const invoice = await this.prisma.salesInvoice.findFirst({
      where: { id: salesInvoiceId, businessId: user.businessId },
      include: { items: true },
    });
    if (!invoice || invoice.items.length === 0) return null;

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
          branchId: invoice.branchId,
          godownId: invoice.godownId,
          dealerId: invoice.dealerId,
          challanNumber,
          challanDate: invoice.invoiceDate,
          challanType: 'DISPATCH',
          transporterName,
          lrNumber,
          status: challanStatus,
          totalValue: Number(invoice.totalAmount),
          remarks,
          convertedInvoiceId: invoice.id,
          items: {
            create: invoice.items.map((it) => ({
              productId: it.productId,
              quantity: Math.max(1, it.quantity + it.freeQuantity),
              unitPrice: Number(it.unitPrice),
              totalAmount: Number(it.totalAmount),
              serialNumbers: it.serialNumbers,
              variantLabel: it.variantLabel,
            })),
          },
        },
        select: { id: true, challanNumber: true, status: true },
      });
    });

    return { ...created, created: true };
  }

  async listDeliveries(businessId: string, status?: DeliveryStatus) {
    const rows = await this.prisma.delivery.findMany({
      where: {
        businessId,
        status: status || undefined,
      },
      include: {
        salesInvoice: {
          include: {
            dealer: {
              select: {
                id: true,
                shopName: true,
                name: true,
                mobile: true,
                addresses: { where: { isPrimary: true }, take: 1 },
              },
            },
          },
        },
        assignedStaff: {
          include: { profile: { select: { fullName: true, mobile: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    return rows.map((d) => ({
      ...d,
      invoiceId: d.salesInvoiceId,
      deliveryMode: (d.deliveryMode || 'STAFF_DELIVERY') as DeliveryMode,
      invoiceNumber: d.salesInvoice.invoiceNumber,
      invoiceAmount: Number(d.salesInvoice.totalAmount),
      dealer: d.salesInvoice.dealer,
      assignedStaffName: d.assignedStaff?.profile.fullName ?? null,
    }));
  }

  async updateByInvoice(
    user: AuthenticatedUser,
    salesInvoiceId: string,
    input: UpdateDeliveryInput,
  ) {
    if (!hasAnyPermission(user.permissions, [PERMISSIONS.DELIVERY_MANAGE, PERMISSIONS.SALES_CREATE])) {
      throw new ForbiddenException('Missing permission to manage invoice delivery');
    }

    const invoice = await this.prisma.salesInvoice.findFirst({
      where: { id: salesInvoiceId, businessId: user.businessId },
      select: { id: true, invoiceNumber: true },
    });
    if (!invoice) throw new NotFoundException('Sales invoice not found');

    let delivery = await this.prisma.delivery.findFirst({
      where: { salesInvoiceId, businessId: user.businessId },
    });
    if (!delivery) {
      delivery = await this.prisma.delivery.create({
        data: {
          businessId: user.businessId,
          salesInvoiceId,
          status: 'PENDING_DELIVERY',
          deliveryMode: input.deliveryMode ?? 'STAFF_DELIVERY',
        },
      });
    }

    return this.updateDelivery(user, delivery.id, input);
  }

  async updateDelivery(
    user: AuthenticatedUser,
    deliveryId: string,
    input: UpdateDeliveryInput,
  ) {
    const existing = await this.prisma.delivery.findFirst({
      where: { id: deliveryId, businessId: user.businessId },
      include: {
        salesInvoice: {
          select: {
            invoiceNumber: true,
            dealer: { select: { shopName: true } },
          },
        },
      },
    });
    if (!existing) throw new NotFoundException('Delivery record not found');

    const nextMode = input.deliveryMode ?? existing.deliveryMode ?? 'STAFF_DELIVERY';
    let nextAssignedStaffId =
      input.assignedStaffId === undefined ? existing.assignedStaffId : input.assignedStaffId;
    if (nextMode !== 'STAFF_DELIVERY' && input.assignedStaffId === undefined) {
      nextAssignedStaffId = null;
    }

    const resolvedStatus: DeliveryStatus | undefined =
      input.status ??
      (nextMode === 'STAFF_DELIVERY' && nextAssignedStaffId && existing.status === 'PENDING_DELIVERY'
        ? 'ASSIGNED'
        : nextMode === 'TRANSPORT' && existing.status === 'PENDING_DELIVERY'
          ? 'DISPATCHED'
          : undefined);

    const effectiveStatus = resolvedStatus ?? existing.status;
    const now = new Date();
    const updated = await this.prisma.delivery.update({
      where: { id: deliveryId },
      data: {
        deliveryMode: nextMode,
        assignedStaffId:
          input.assignedStaffId === undefined && nextMode === existing.deliveryMode
            ? undefined
            : nextAssignedStaffId,
        status: resolvedStatus,
        transportName:
          input.transportName === undefined ? undefined : input.transportName?.trim() || null,
        trackingNumber:
          input.trackingNumber === undefined ? undefined : input.trackingNumber?.trim() || null,
        receiverName:
          input.receiverName === undefined ? undefined : input.receiverName?.trim() || null,
        dispatchedAt: ['DISPATCHED', 'OUT_FOR_DELIVERY'].includes(effectiveStatus)
          ? existing.dispatchedAt ?? now
          : undefined,
        deliveredAt: ['DELIVERED', 'PARTIALLY_DELIVERED'].includes(effectiveStatus)
          ? existing.deliveredAt ?? now
          : undefined,
        remarks: input.remarks === undefined ? undefined : input.remarks?.trim() || null,
      },
      include: {
        assignedStaff: {
          include: { profile: { select: { fullName: true } } },
        },
      },
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'DELIVERY_UPDATED',
      entityType: 'Delivery',
      entityId: deliveryId,
      oldValues: {
        status: existing.status,
        deliveryMode: existing.deliveryMode,
        assignedStaffId: existing.assignedStaffId,
      },
      newValues: { ...input },
    });

    const deliveryChallan = await this.syncChallanFromInvoiceDelivery(
      user,
      existing.salesInvoiceId,
      existing.salesInvoice.invoiceNumber,
      {
        deliveryMode: nextMode,
        status: effectiveStatus,
        staffName: updated.assignedStaff?.profile.fullName ?? null,
        transportName: updated.transportName,
        trackingNumber: updated.trackingNumber,
        receiverName: updated.receiverName,
        remarks: updated.remarks,
      },
    );

    const modeSummary =
      nextMode === 'SELF_PICKUP'
        ? `Self Pickup${updated.receiverName ? ` (${updated.receiverName})` : ''}`
        : nextMode === 'TRANSPORT'
          ? `Transport${updated.transportName ? ` (${updated.transportName})` : ''}${updated.trackingNumber ? ` • LR ${updated.trackingNumber}` : ''}`
          : `Staff Delivery${updated.assignedStaff?.profile.fullName ? ` (${updated.assignedStaff.profile.fullName})` : ''}`;

    void this.notificationsService?.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER', 'STORE_MANAGER', 'SALES_MANAGER'],
      excludeMemberIds: [user.memberId, nextAssignedStaffId],
      requiredAnyPermissions: [PERMISSIONS.DELIVERY_VIEW, PERMISSIONS.DELIVERY_MANAGE],
      eventType: 'DELIVERY_UPDATED',
      title: `Delivery Update • ${existing.salesInvoice.invoiceNumber}`,
      body: `${existing.salesInvoice.dealer.shopName}: ${modeSummary} — Status: ${effectiveStatus.replaceAll('_', ' ')}.`,
      targetScreen: 'deliveries',
    });

    if (nextAssignedStaffId && nextAssignedStaffId !== user.memberId) {
      void this.notificationsService?.notifySafe({
        businessId: user.businessId,
        memberId: nextAssignedStaffId,
        eventType: 'DELIVERY_ASSIGNED',
        title: `New Delivery Assigned • ${existing.salesInvoice.invoiceNumber}`,
        body: `Deliver order for ${existing.salesInvoice.dealer.shopName}. Status: ${effectiveStatus.replaceAll('_', ' ')}.`,
        targetScreen: 'deliveries',
      });
    }

    return {
      ...updated,
      invoiceId: updated.salesInvoiceId,
      assignedStaffName: updated.assignedStaff?.profile.fullName ?? null,
      deliveryChallan,
    };
  }
}
