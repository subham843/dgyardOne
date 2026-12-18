import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import { executeBulkDelete } from '../common/utils/bulk-delete';
import { buildDealerLedger } from '../collections/dealer-ledger';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DealersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private canViewAll(user: AuthenticatedUser): boolean {
    return hasAnyPermission(user.permissions, [PERMISSIONS.DEALERS_VIEW]);
  }

  async listSalespeople(businessId: string) {
    return this.prisma.businessMember.findMany({
      where: {
        businessId,
        isActive: true,
        role: { code: { in: ['SALES_REP', 'SALES_MANAGER', 'OWNER'] } },
      },
      include: {
        profile: { select: { fullName: true, mobile: true } },
        role: { select: { code: true, name: true } },
      },
      orderBy: { profile: { fullName: 'asc' } },
    });
  }

  async listDealers(user: AuthenticatedUser, search?: string) {
    const q = search?.trim();
    const viewAll = this.canViewAll(user);

    const dealers = await this.prisma.dealer.findMany({
      where: {
        businessId: user.businessId,
        ...(viewAll
          ? {}
          : {
              OR: [
                { assignedSalespersonId: user.memberId },
                { assignments: { some: { memberId: user.memberId, isActive: true } } },
              ],
            }),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { shopName: { contains: q, mode: 'insensitive' } },
                { mobile: { contains: q, mode: 'insensitive' } },
                { alternateMobile: { contains: q, mode: 'insensitive' } },
                { addresses: { some: { city: { contains: q, mode: 'insensitive' } } } },
              ],
            }
          : {}),
      },
      include: {
        addresses: { where: { isPrimary: true }, take: 1 },
        assignedSalesperson: {
          include: { profile: { select: { fullName: true, mobile: true } } },
        },
        salesInvoices: {
          where: { status: { not: 'CANCELLED' } },
          select: { totalAmount: true },
        },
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
      orderBy: { shopName: 'asc' },
    });

    return dealers.map((d) => {
      const invoiced = d.salesInvoices.reduce((s, i) => s + Number(i.totalAmount), 0);
      const paid = d.payments
        .filter((p) => p.paymentMode !== 'CHEQUE' || p.instrument?.chequeStatus === 'CLEARED')
        .reduce((s, p) => s + Number(p.amount), 0);
      const credits = d.creditNotes.reduce((s, c) => s + Number(c.amount), 0);
      const openingBalance = Number(d.openingBalance);
      const outstanding = Number(
        Math.max(0, openingBalance + invoiced - paid - credits).toFixed(2),
      );

      return {
        id: d.id,
        name: d.name,
        shopName: d.shopName,
        mobile: d.mobile,
        alternateMobile: d.alternateMobile,
        gstin: d.gstin,
        category: d.category,
        creditLimit: Number(d.creditLimit),
        openingBalance,
        outstanding,
        loyaltyPoints: d.loyaltyPoints,
        isActive: d.isActive,
        primaryAddress: d.addresses[0]
          ? {
              ...d.addresses[0],
              latitude:
                d.addresses[0].latitude !== null && d.addresses[0].latitude !== undefined
                  ? Number(d.addresses[0].latitude)
                  : null,
              longitude:
                d.addresses[0].longitude !== null && d.addresses[0].longitude !== undefined
                  ? Number(d.addresses[0].longitude)
                  : null,
            }
          : null,
        assignedSalesperson: d.assignedSalesperson
          ? {
              id: d.assignedSalesperson.id,
              fullName: d.assignedSalesperson.profile.fullName,
            }
          : null,
      };
    });
  }

  async getDealerProfile(user: AuthenticatedUser, dealerId: string) {
    const dealer = await this.prisma.dealer.findFirst({
      where: { id: dealerId, businessId: user.businessId },
      include: {
        addresses: true,
        assignedSalesperson: {
          include: { profile: { select: { fullName: true, mobile: true } } },
        },
        assignments: { where: { isActive: true } },
        salesOrders: {
          include: {
            bookedBy: { include: { profile: { select: { fullName: true } } } },
            items: { include: { product: { select: { id: true, name: true, sku: true } } } },
          },
          orderBy: { orderDate: 'desc' },
          take: 25,
        },
        salesInvoices: {
          where: { status: { not: 'CANCELLED' } },
          orderBy: { invoiceDate: 'desc' },
          take: 25,
        },
        payments: {
          where: { status: 'POSTED' },
          include: { instrument: { select: { chequeStatus: true } } },
          orderBy: { paymentDate: 'desc' },
          take: 25,
        },
        creditNotes: { orderBy: { noteDate: 'desc' }, take: 20 },
        visits: {
          include: {
            member: { include: { profile: { select: { fullName: true } } } },
            notes: true,
          },
          orderBy: { checkInAt: 'desc' },
          take: 20,
        },
      },
    });

    if (!dealer) throw new NotFoundException('Dealer not found');

    if (!this.canViewAll(user)) {
      const assigned =
        dealer.assignedSalespersonId === user.memberId ||
        dealer.assignments.some((a) => a.memberId === user.memberId);
      if (!assigned) {
        throw new ForbiddenException('Dealer is not assigned to you');
      }
    }

    const totalPurchases = dealer.salesInvoices.reduce(
      (s, i) => s + Number(i.totalAmount),
      0,
    );
    const totalPaid = dealer.payments
      .filter((p) => p.paymentMode !== 'CHEQUE' || p.instrument?.chequeStatus === 'CLEARED')
      .reduce((s, p) => s + Number(p.amount), 0);
    const totalCredits = dealer.creditNotes.reduce((s, c) => s + Number(c.amount), 0);
    const outstanding = Number(
      Math.max(0, Number(dealer.openingBalance) + totalPurchases - totalPaid - totalCredits).toFixed(
        2,
      ),
    );

    const pendingOrders = dealer.salesOrders.filter((o) =>
      ['DRAFT', 'SUBMITTED', 'APPROVED', 'PARTIALLY_FULFILLED', 'ON_HOLD'].includes(o.status),
    );

    const freqMap = new Map<
      string,
      { productId: string; name: string; sku: string; totalQty: number }
    >();
    for (const o of dealer.salesOrders) {
      if (o.status === 'CANCELLED' || o.status === 'REJECTED') continue;
      for (const it of o.items) {
        const prev = freqMap.get(it.productId) ?? {
          productId: it.productId,
          name: it.product.name,
          sku: it.product.sku,
          totalQty: 0,
        };
        prev.totalQty += it.quantity;
        freqMap.set(it.productId, prev);
      }
    }
    const frequentlyOrderedProducts = [...freqMap.values()]
      .sort((a, b) => b.totalQty - a.totalQty)
      .slice(0, 10);

    return {
      dealer: {
        id: dealer.id,
        name: dealer.name,
        shopName: dealer.shopName,
        mobile: dealer.mobile,
        alternateMobile: dealer.alternateMobile,
        gstin: dealer.gstin,
        category: dealer.category,
        creditLimit: Number(dealer.creditLimit),
        openingBalance: Number(dealer.openingBalance),
        isActive: dealer.isActive,
        addresses: dealer.addresses.map((addr) => ({
          ...addr,
          latitude:
            addr.latitude !== null && addr.latitude !== undefined
              ? Number(addr.latitude)
              : null,
          longitude:
            addr.longitude !== null && addr.longitude !== undefined
              ? Number(addr.longitude)
              : null,
        })),
        assignedSalesperson: dealer.assignedSalesperson
          ? {
              id: dealer.assignedSalesperson.id,
              fullName: dealer.assignedSalesperson.profile.fullName,
              mobile: dealer.assignedSalesperson.profile.mobile,
            }
          : null,
      },
      summary: {
        outstanding,
        totalPurchases: Number(totalPurchases.toFixed(2)),
        totalPaid: Number(totalPaid.toFixed(2)),
        pendingOrdersCount: pendingOrders.length,
        lastOrderDate: dealer.salesOrders[0]?.orderDate ?? null,
      },
      frequentlyOrderedProducts,
      orderHistory: dealer.salesOrders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        orderSource: o.orderSource,
        orderDate: o.orderDate,
        status: o.status,
        totalAmount: Number(o.totalAmount),
        bookedBy: o.bookedBy.profile.fullName,
      })),
      salesHistory: dealer.salesInvoices.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        invoiceDate: i.invoiceDate,
        totalAmount: Number(i.totalAmount),
        paidAmount: Number(i.paidAmount),
        status: i.status,
      })),
      paymentHistory: dealer.payments.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        paymentDate: p.paymentDate,
        paymentMode: p.paymentMode,
        amount: Number(p.amount),
      })),
      visitHistory: dealer.visits,
      creditNotes: dealer.creditNotes,
    };
  }

  async createDealer(
    user: AuthenticatedUser,
    input: {
      name?: string;
      shopName: string;
      mobile?: string;
      alternateMobile?: string;
      gstin?: string;
      category?: string;
      creditLimit?: number;
      openingBalance?: number;
      assignedSalespersonId?: string;
      address?: string;
      city?: string;
      state?: string;
      pinCode?: string;
      latitude?: number | null;
      longitude?: number | null;
      isLocationLocked?: boolean;
    },
  ) {
    if (
      input.creditLimit &&
      input.creditLimit > 0 &&
      !user.permissions.includes(PERMISSIONS.CREDIT_LIMIT_APPROVE)
    ) {
      throw new ForbiddenException('You do not have permission to set a credit limit');
    }

    const hasCoords = input.latitude != null && input.longitude != null;
    if (input.isLocationLocked && !hasCoords) {
      throw new BadRequestException('Latitude and longitude are required to lock dealer location');
    }

    const hasPrimaryAddressData = Boolean(
      input.address?.trim() ||
        input.city?.trim() ||
        input.state?.trim() ||
        input.pinCode?.trim() ||
        hasCoords,
    );

    const dealer = await this.prisma.$transaction(async (tx) => {
      const created = await tx.dealer.create({
        data: {
          businessId: user.businessId,
          name: input.name?.trim() || input.shopName.trim(),
          shopName: input.shopName.trim(),
          mobile: input.mobile?.trim() || '',
          alternateMobile: input.alternateMobile?.trim() || null,
          gstin: input.gstin?.trim().toUpperCase() || null,
          category: input.category?.trim() || null,
          creditLimit: input.creditLimit ?? 0,
          openingBalance: input.openingBalance ?? 0,
          assignedSalespersonId: input.assignedSalespersonId || null,
          addresses: hasPrimaryAddressData
            ? {
                create: {
                  address: input.address?.trim() || input.city?.trim() || 'Primary Location',
                  city: input.city?.trim() || null,
                  state: input.state?.trim() || null,
                  pinCode: input.pinCode?.trim() || null,
                  latitude: input.latitude ?? null,
                  longitude: input.longitude ?? null,
                  isLocationLocked: Boolean(input.isLocationLocked && hasCoords),
                  locationLockedAt: input.isLocationLocked && hasCoords ? new Date() : null,
                  locationLockedById:
                    input.isLocationLocked && hasCoords ? user.memberId : null,
                  isPrimary: true,
                },
              }
            : undefined,
        },
      });

      if (input.assignedSalespersonId) {
        await tx.dealerAssignment.create({
          data: {
            dealerId: created.id,
            memberId: input.assignedSalespersonId,
            isActive: true,
          },
        });
      }

      return created;
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'DEALER_CREATED',
      entityType: 'Dealer',
      entityId: dealer.id,
      newValues: { shopName: dealer.shopName, mobile: dealer.mobile },
    });

    void this.notificationsService?.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER', 'SALES_MANAGER'],
      excludeMemberIds: [user.memberId, input.assignedSalespersonId],
      requiredAnyPermissions: [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_MANAGE],
      eventType: 'DEALER_CREATED',
      title: `New Party Added • ${dealer.shopName}`,
      body: `${user.fullName || 'Staff'} added ${dealer.shopName}${dealer.mobile ? ` (${dealer.mobile})` : ''}.`,
      targetScreen: 'orders',
    });

    if (input.assignedSalespersonId && input.assignedSalespersonId !== user.memberId) {
      void this.notificationsService?.notifySafe({
        businessId: user.businessId,
        memberId: input.assignedSalespersonId,
        eventType: 'DEALER_ASSIGNED',
        title: `New Party Assigned • ${dealer.shopName}`,
        body: `${dealer.shopName} (${dealer.mobile}) has been assigned to you.`,
        targetScreen: 'orders',
      });
    }

    return dealer;
  }

  async updateDealer(
    user: AuthenticatedUser,
    dealerId: string,
    input: {
      name?: string;
      shopName?: string;
      mobile?: string;
      alternateMobile?: string | null;
      gstin?: string | null;
      category?: string | null;
      creditLimit?: number;
      assignedSalespersonId?: string | null;
      address?: string | null;
      city?: string | null;
      state?: string | null;
      pinCode?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      isLocationLocked?: boolean;
      isActive?: boolean;
    },
  ) {
    const existing = await this.prisma.dealer.findFirst({
      where: { id: dealerId, businessId: user.businessId },
    });
    if (!existing) throw new NotFoundException('Dealer not found');

    if (
      input.creditLimit !== undefined &&
      input.creditLimit !== Number(existing.creditLimit) &&
      !user.permissions.includes(PERMISSIONS.CREDIT_LIMIT_APPROVE)
    ) {
      throw new ForbiddenException('Only authorised users can approve credit limit changes');
    }

    const {
      address,
      city,
      state,
      pinCode,
      latitude,
      longitude,
      isLocationLocked,
      ...dealerFields
    } = input;
    const hasAddressUpdate =
      address !== undefined ||
      city !== undefined ||
      state !== undefined ||
      pinCode !== undefined ||
      latitude !== undefined ||
      longitude !== undefined ||
      isLocationLocked !== undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      const dealer = await tx.dealer.update({
        where: { id: dealerId },
        data: {
          ...dealerFields,
          name: dealerFields.name?.trim(),
          shopName: dealerFields.shopName?.trim(),
        },
      });

      if (hasAddressUpdate) {
        const primaryAddr = await tx.dealerAddress.findFirst({
          where: { dealerId, isPrimary: true },
        });
        if (primaryAddr) {
          const prevLat =
            primaryAddr.latitude !== null && primaryAddr.latitude !== undefined
              ? Number(primaryAddr.latitude)
              : null;
          const prevLng =
            primaryAddr.longitude !== null && primaryAddr.longitude !== undefined
              ? Number(primaryAddr.longitude)
              : null;
          const nextLat = latitude === undefined ? prevLat : latitude;
          const nextLng = longitude === undefined ? prevLng : longitude;
          const coordsChanged =
            (latitude !== undefined && latitude !== prevLat) ||
            (longitude !== undefined && longitude !== prevLng);

          if (primaryAddr.isLocationLocked && isLocationLocked !== false && coordsChanged) {
            throw new ConflictException(
              'Dealer GPS location is locked. Unlock location first to change coordinates.',
            );
          }
          if (isLocationLocked === true && (nextLat == null || nextLng == null)) {
            throw new BadRequestException(
              'Latitude and longitude are required to lock dealer location',
            );
          }

          const nextLocked =
            isLocationLocked !== undefined ? isLocationLocked : primaryAddr.isLocationLocked;

          await tx.dealerAddress.update({
            where: { id: primaryAddr.id },
            data: {
              address: address ?? primaryAddr.address,
              city: city === undefined ? primaryAddr.city : city,
              state: state === undefined ? primaryAddr.state : state,
              pinCode: pinCode === undefined ? primaryAddr.pinCode : pinCode,
              latitude: nextLat,
              longitude: nextLng,
              isLocationLocked: nextLocked,
              locationLockedAt:
                nextLocked && !primaryAddr.isLocationLocked
                  ? new Date()
                  : !nextLocked
                    ? null
                    : primaryAddr.locationLockedAt,
              locationLockedById:
                nextLocked && !primaryAddr.isLocationLocked
                  ? user.memberId
                  : !nextLocked
                    ? null
                    : primaryAddr.locationLockedById,
            },
          });
        } else if (
          address ||
          city ||
          state ||
          pinCode ||
          (latitude != null && longitude != null)
        ) {
          const lockNow = Boolean(isLocationLocked && latitude != null && longitude != null);
          if (isLocationLocked === true && !lockNow) {
            throw new BadRequestException(
              'Latitude and longitude are required to lock dealer location',
            );
          }
          await tx.dealerAddress.create({
            data: {
              dealerId,
              address: address || city || 'Primary Location',
              city: city || null,
              state: state || null,
              pinCode: pinCode || null,
              latitude: latitude ?? null,
              longitude: longitude ?? null,
              isLocationLocked: lockNow,
              locationLockedAt: lockNow ? new Date() : null,
              locationLockedById: lockNow ? user.memberId : null,
              isPrimary: true,
            },
          });
        }
      }

      return dealer;
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'DEALER_UPDATED',
      entityType: 'Dealer',
      entityId: dealerId,
      oldValues: { creditLimit: Number(existing.creditLimit), isActive: existing.isActive },
      newValues: input,
    });

    return updated;
  }

  async lockDealerLocation(
    user: AuthenticatedUser,
    dealerId: string,
    input: { latitude: number; longitude: number; force?: boolean },
  ) {
    const canAccess = hasAnyPermission(user.permissions, [
      PERMISSIONS.DEALERS_MANAGE,
      PERMISSIONS.DEALERS_VIEW,
      PERMISSIONS.DEALERS_VIEW_ASSIGNED,
      PERMISSIONS.VISITS_SELF,
    ]);
    if (!canAccess) {
      throw new ForbiddenException('Insufficient permissions to lock dealer location');
    }

    const dealer = await this.prisma.dealer.findFirst({
      where: { id: dealerId, businessId: user.businessId },
      include: {
        addresses: { where: { isPrimary: true }, take: 1 },
        assignments: { where: { isActive: true }, select: { memberId: true } },
      },
    });
    if (!dealer) throw new NotFoundException('Dealer not found');

    const canManage = user.permissions.includes(PERMISSIONS.DEALERS_MANAGE);
    if (!this.canViewAll(user) && !canManage) {
      const assigned =
        dealer.assignedSalespersonId === user.memberId ||
        dealer.assignments.some((a) => a.memberId === user.memberId);
      if (!assigned) {
        throw new ForbiddenException('Dealer is not assigned to you');
      }
    }

    const primaryAddr = dealer.addresses[0];
    if (primaryAddr?.isLocationLocked && (!canManage || !input.force)) {
      throw new ConflictException(
        'Dealer shop location is already locked. Only a manager can update a locked location.',
      );
    }

    const now = new Date();
    const saved = primaryAddr
      ? await this.prisma.dealerAddress.update({
          where: { id: primaryAddr.id },
          data: {
            latitude: input.latitude,
            longitude: input.longitude,
            isLocationLocked: true,
            locationLockedAt: now,
            locationLockedById: user.memberId,
          },
        })
      : await this.prisma.dealerAddress.create({
          data: {
            dealerId,
            address: 'GPS Verified Shop Location',
            latitude: input.latitude,
            longitude: input.longitude,
            isLocationLocked: true,
            locationLockedAt: now,
            locationLockedById: user.memberId,
            isPrimary: true,
          },
        });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'DEALER_LOCATION_LOCKED',
      entityType: 'DealerAddress',
      entityId: saved.id,
      newValues: {
        dealerId,
        shopName: dealer.shopName,
        latitude: input.latitude,
        longitude: input.longitude,
      },
    });

    return {
      dealerId,
      shopName: dealer.shopName,
      latitude: Number(saved.latitude),
      longitude: Number(saved.longitude),
      isLocationLocked: saved.isLocationLocked,
      locationLockedAt: saved.locationLockedAt,
    };
  }

  async deleteDealer(user: AuthenticatedUser, dealerId: string) {
    const existing = await this.prisma.dealer.findFirst({
      where: { id: dealerId, businessId: user.businessId },
    });
    if (!existing) throw new NotFoundException('Dealer not found');

    const [ordersCnt, invCnt, cnCnt, payCnt, visitCnt, delivCnt] = await Promise.all([
      this.prisma.salesOrder.count({ where: { dealerId } }),
      this.prisma.salesInvoice.count({ where: { dealerId } }),
      this.prisma.creditNote.count({ where: { dealerId } }),
      this.prisma.payment.count({ where: { dealerId } }),
      this.prisma.dealerVisit.count({ where: { dealerId } }),
      this.prisma.delivery.count({ where: { salesInvoice: { dealerId } } }),
    ]);

    if (ordersCnt + invCnt + cnCnt + payCnt + visitCnt + delivCnt > 0) {
      throw new ConflictException(
        `Cannot delete "${existing.shopName}": linked to orders, invoices, payments, deliveries, or visits. Mark it Inactive instead.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.dealerAssignment.deleteMany({ where: { dealerId } });
      await tx.dealerAddress.deleteMany({ where: { dealerId } });
      await tx.dealer.delete({ where: { id: dealerId } });
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'DEALER_DELETED',
      entityType: 'Dealer',
      entityId: dealerId,
      oldValues: { shopName: existing.shopName, mobile: existing.mobile },
    });

    return { deleted: true };
  }

  bulkDeleteDealers(user: AuthenticatedUser, ids: string[]) {
    return executeBulkDelete(ids, (id) => this.deleteDealer(user, id));
  }

  async getDealerLedger(user: AuthenticatedUser, dealerId: string) {
    const dealer = await this.prisma.dealer.findFirst({
      where: { id: dealerId, businessId: user.businessId },
      include: {
        assignments: { where: { isActive: true } },
        salesInvoices: { where: { status: { not: 'CANCELLED' } } },
        payments: {
          where: { status: 'POSTED' },
          include: { instrument: true },
        },
        creditNotes: true,
      },
    });
    if (!dealer) throw new NotFoundException('Dealer not found');

    if (!this.canViewAll(user)) {
      const assigned =
        dealer.assignedSalespersonId === user.memberId ||
        dealer.assignments.some((a) => a.memberId === user.memberId);
      if (!assigned) throw new ForbiddenException('Dealer is not assigned to you');
    }

    const settledPayments = dealer.payments.filter(
      (p) => p.paymentMode !== 'CHEQUE' || p.instrument?.chequeStatus === 'CLEARED',
    );

    const items = [
      ...dealer.salesInvoices.map((inv) => ({
        id: inv.id,
        date: inv.invoiceDate,
        docType: 'SALES_INVOICE' as const,
        docNumber: inv.invoiceNumber,
        reference: inv.isGstInvoice ? 'GST Invoice' : 'Non-GST Invoice',
        amount: Number(inv.totalAmount),
      })),
      ...settledPayments.map((p) => ({
        id: p.id,
        date: p.paymentDate,
        docType: 'PAYMENT' as const,
        docNumber: p.receiptNumber,
        reference: `${p.paymentMode}${p.instrument?.utrOrTxnId ? ` (${p.instrument.utrOrTxnId})` : ''}`,
        amount: Number(p.amount),
      })),
      ...dealer.creditNotes.map((cn) => ({
        id: cn.id,
        date: cn.noteDate,
        docType: 'CREDIT_NOTE' as const,
        docNumber: cn.noteNumber,
        reference: cn.remarks,
        amount: Number(cn.amount),
      })),
    ];

    const ledger = buildDealerLedger(Number(dealer.openingBalance), items);
    return {
      dealer: {
        id: dealer.id,
        name: dealer.name,
        shopName: dealer.shopName,
        mobile: dealer.mobile,
      },
      ...ledger,
    };
  }

  async bulkImportDealers(
    user: AuthenticatedUser,
    items: Array<{
      name?: string;
      shopName: string;
      mobile?: string;
      alternateMobile?: string;
      gstin?: string;
      category?: string;
      creditLimit?: number;
      openingBalance?: number;
      address?: string;
      city?: string;
      state?: string;
      pinCode?: string;
    }>,
  ) {
    let createdCount = 0;
    let skippedCount = 0;
    const errors: Array<{ row: number; mobile: string; reason: string }> = [];

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const mobile = item.mobile?.trim() || '';
      try {
        const dup = mobile
          ? await this.prisma.dealer.findFirst({
              where: { businessId: user.businessId, mobile },
              select: { id: true },
            })
          : null;
        if (dup) {
          skippedCount += 1;
          errors.push({ row: i + 1, mobile, reason: 'Dealer with this mobile already exists' });
          continue;
        }
        await this.createDealer(user, item);
        createdCount += 1;
      } catch (err) {
        skippedCount += 1;
        errors.push({
          row: i + 1,
          mobile,
          reason: err instanceof Error ? err.message : 'Unable to create customer/dealer',
        });
      }
    }

    return { createdCount, skippedCount, errors };
  }
}
