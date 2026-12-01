import { Injectable, NotFoundException } from '@nestjs/common';
import { DeliveryStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DeliveriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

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
      invoiceNumber: d.salesInvoice.invoiceNumber,
      invoiceAmount: Number(d.salesInvoice.totalAmount),
      dealer: d.salesInvoice.dealer,
      assignedStaffName: d.assignedStaff?.profile.fullName ?? null,
    }));
  }

  async updateDelivery(
    user: AuthenticatedUser,
    deliveryId: string,
    input: {
      assignedStaffId?: string | null;
      status?: DeliveryStatus;
      remarks?: string;
    },
  ) {
    const existing = await this.prisma.delivery.findFirst({
      where: { id: deliveryId, businessId: user.businessId },
    });
    if (!existing) throw new NotFoundException('Delivery record not found');

    const now = new Date();
    const updated = await this.prisma.delivery.update({
      where: { id: deliveryId },
      data: {
        assignedStaffId:
          input.assignedStaffId === undefined ? undefined : input.assignedStaffId,
        status: input.status,
        dispatchedAt:
          input.status && ['DISPATCHED', 'OUT_FOR_DELIVERY'].includes(input.status)
            ? existing.dispatchedAt ?? now
            : undefined,
        deliveredAt:
          input.status && ['DELIVERED', 'PARTIALLY_DELIVERED'].includes(input.status)
            ? now
            : undefined,
        remarks: input.remarks?.trim() || undefined,
      },
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'DELIVERY_UPDATED',
      entityType: 'Delivery',
      entityId: deliveryId,
      oldValues: { status: existing.status, assignedStaffId: existing.assignedStaffId },
      newValues: input,
    });

    return updated;
  }
}
