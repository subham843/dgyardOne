import { ForbiddenException, Injectable } from '@nestjs/common';
import { OrderSource, PaymentMode } from '@prisma/client';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { AttendanceService } from '../attendance/attendance.service';
import { CollectionsService } from '../collections/collections.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { DealersService } from '../dealers/dealers.service';
import { MastersService } from '../masters/masters.service';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasesService } from '../purchases/purchases.service';
import { SalesService } from '../sales/sales.service';
import { SuppliersService } from '../suppliers/suppliers.service';
import { VisitsService } from '../visits/visits.service';
import {
  normalizeSyncErrorMessage,
  parseSinceTimestamp,
  remapLocalIdsInPayload,
} from './sync-helpers';

export type SyncPushEventType =
  | 'CREATE_DEALER'
  | 'CREATE_SUPPLIER'
  | 'CREATE_PRODUCT'
  | 'CREATE_ORDER'
  | 'CREATE_SALES_INVOICE'
  | 'CREATE_PURCHASE_BILL'
  | 'CREATE_PAYMENT'
  | 'START_VISIT'
  | 'CHECK_IN'
  | 'CHECK_OUT';

export interface SyncPushEventInput {
  clientRequestId: string;
  eventType: SyncPushEventType;
  payload: Record<string, unknown>;
}

export interface SyncPushEventResult {
  clientRequestId: string;
  eventType: SyncPushEventType;
  status: 'APPLIED' | 'DUPLICATE_SKIPPED' | 'FAILED';
  entityId: string | null;
  documentNumber?: string | null;
  error?: string;
}

@Injectable()
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dealersService: DealersService,
    private readonly suppliersService: SuppliersService,
    private readonly mastersService: MastersService,
    private readonly ordersService: OrdersService,
    private readonly salesService: SalesService,
    private readonly purchasesService: PurchasesService,
    private readonly collectionsService: CollectionsService,
    private readonly visitsService: VisitsService,
    private readonly attendanceService: AttendanceService,
  ) {}

  private assertPermission(user: AuthenticatedUser, permission: string) {
    if (!user.permissions.includes(permission as never)) {
      throw new ForbiddenException(`Missing permission: ${permission}`);
    }
  }

  async pull(user: AuthenticatedUser, since?: string) {
    const serverTime = new Date().toISOString();
    const sinceDate = parseSinceTimestamp(since);
    const isFullSync = !sinceDate;
    const bid = user.businessId;

    const canProducts = hasAnyPermission(user.permissions, [
      PERMISSIONS.PRODUCTS_VIEW,
      PERMISSIONS.INVENTORY_VIEW,
      PERMISSIONS.SALES_CREATE,
      PERMISSIONS.ORDERS_BOOK,
    ]);
    const canAllDealers = user.permissions.includes(PERMISSIONS.DEALERS_VIEW);
    const canAssignedDealers = user.permissions.includes(PERMISSIONS.DEALERS_VIEW_ASSIGNED);
    const canDealers = canAllDealers || canAssignedDealers;
    const canSuppliers = user.permissions.includes(PERMISSIONS.SUPPLIERS_VIEW);
    const canSales = hasAnyPermission(user.permissions, [
      PERMISSIONS.SALES_VIEW,
      PERMISSIONS.SALES_CREATE,
    ]);
    const canAllOrders = user.permissions.includes(PERMISSIONS.ORDERS_VIEW_ALL);
    const canOwnOrders = hasAnyPermission(user.permissions, [
      PERMISSIONS.ORDERS_VIEW_OWN,
      PERMISSIONS.ORDERS_BOOK,
    ]);
    const canOrders = canAllOrders || canOwnOrders;
    const canPurchases = user.permissions.includes(PERMISSIONS.PURCHASE_VIEW);
    const canCollections = hasAnyPermission(user.permissions, [
      PERMISSIONS.COLLECTIONS_VIEW,
      PERMISSIONS.COLLECTIONS_CREATE,
    ]);

    const updatedFilter = sinceDate ? { updatedAt: { gte: sinceDate } } : {};
    const createdFilter = sinceDate ? { createdAt: { gte: sinceDate } } : {};

    const [
      business,
      branches,
      godowns,
      companies,
      brands,
      categories,
      units,
      products,
      inventoryBalances,
      dealers,
      suppliers,
      salesOrders,
      salesInvoices,
      purchaseBills,
      payments,
    ] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: bid },
        select: {
          id: true,
          name: true,
          tagline: true,
          gstin: true,
          phone: true,
          email: true,
          allowNegativeStock: true,
          enableBatchNumber: true,
          enableMfgDate: true,
          enableExpiryDate: true,
          updatedAt: true,
        },
      }),
      this.prisma.branch.findMany({
        where: { businessId: bid, isActive: true, ...updatedFilter },
        select: { id: true, code: true, name: true, isDefault: true, updatedAt: true },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.godown.findMany({
        where: { businessId: bid, isActive: true, ...updatedFilter },
        select: {
          id: true,
          branchId: true,
          code: true,
          name: true,
          isDefault: true,
          updatedAt: true,
        },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      }),
      canProducts
        ? this.prisma.company.findMany({
            where: { businessId: bid, ...updatedFilter },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      canProducts
        ? this.prisma.brand.findMany({
            where: { businessId: bid, ...updatedFilter },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      canProducts
        ? this.prisma.category.findMany({
            where: { businessId: bid, ...updatedFilter },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      canProducts
        ? this.prisma.unit.findMany({
            where: { businessId: bid, ...createdFilter },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      canProducts
        ? this.prisma.product.findMany({
            where: { businessId: bid, ...updatedFilter },
            include: {
              inventoryBalances: { select: { quantity: true, godownId: true } },
            },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      canProducts
        ? this.prisma.inventoryBalance.findMany({
            where: { businessId: bid, ...updatedFilter },
            include: {
              batch: {
                select: {
                  id: true,
                  batchNumber: true,
                  expiryDate: true,
                  purchaseCost: true,
                },
              },
            },
          })
        : Promise.resolve([]),
      canDealers
        ? this.prisma.dealer.findMany({
            where: {
              businessId: bid,
              ...(canAllDealers
                ? {}
                : {
                    OR: [
                      { assignedSalespersonId: user.memberId },
                      { assignments: { some: { memberId: user.memberId, isActive: true } } },
                    ],
                  }),
              ...updatedFilter,
            },
            include: {
              addresses: { where: { isPrimary: true }, take: 1 },
            },
            orderBy: { shopName: 'asc' },
          })
        : Promise.resolve([]),
      canSuppliers
        ? this.prisma.supplier.findMany({
            where: { businessId: bid, ...updatedFilter },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      canOrders
        ? this.prisma.salesOrder.findMany({
            where: {
              businessId: bid,
              ...(canAllOrders ? {} : { bookedById: user.memberId }),
              ...updatedFilter,
            },
            include: { items: true },
            orderBy: { orderDate: 'desc' },
            take: 250,
          })
        : Promise.resolve([]),
      canSales
        ? this.prisma.salesInvoice.findMany({
            where: { businessId: bid, ...updatedFilter },
            include: { items: true },
            orderBy: { invoiceDate: 'desc' },
            take: 250,
          })
        : Promise.resolve([]),
      canPurchases
        ? this.prisma.purchaseBill.findMany({
            where: { businessId: bid, ...createdFilter },
            include: { items: true },
            orderBy: { purchaseDate: 'desc' },
            take: 200,
          })
        : Promise.resolve([]),
      canCollections
        ? this.prisma.payment.findMany({
            where: { businessId: bid, ...updatedFilter },
            include: { allocations: true, instrument: true },
            orderBy: { paymentDate: 'desc' },
            take: 250,
          })
        : Promise.resolve([]),
    ]);

    return {
      serverTime,
      isFullSync,
      since: sinceDate?.toISOString() ?? null,
      user: {
        profileId: user.profileId,
        memberId: user.memberId,
        businessId: user.businessId,
        branchId: user.branchId,
        godownId: user.godownId,
        roleCode: user.roleCode,
        fullName: user.fullName,
        mobile: user.mobile,
        permissions: user.permissions,
      },
      business,
      branches,
      godowns,
      companies,
      brands,
      categories,
      units,
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        hsnCode: p.hsnCode,
        companyId: p.companyId,
        brandId: p.brandId,
        categoryId: p.categoryId,
        subcategoryId: p.subcategoryId,
        unitId: p.unitId,
        taxPercent: Number(p.taxPercent),
        purchasePrice: Number(p.purchasePrice),
        sellingPrice: Number(p.sellingPrice),
        dealerPrice: Number(p.dealerPrice),
        mrp: Number(p.mrp),
        minStockLevel: p.minStockLevel,
        trackBatches: p.trackBatches,
        isActive: p.isActive,
        currentStock: p.inventoryBalances.reduce((s, b) => s + b.quantity, 0),
        updatedAt: p.updatedAt,
      })),
      inventoryBalances: inventoryBalances.map((ib) => ({
        id: ib.id,
        productId: ib.productId,
        godownId: ib.godownId,
        batchId: ib.batchId,
        quantity: ib.quantity,
        batchNumber: ib.batch.batchNumber,
        expiryDate: ib.batch.expiryDate,
        purchaseCost: Number(ib.batch.purchaseCost),
        updatedAt: ib.updatedAt,
      })),
      dealers: dealers.map((d) => ({
        id: d.id,
        name: d.name,
        shopName: d.shopName,
        mobile: d.mobile,
        alternateMobile: d.alternateMobile,
        gstin: d.gstin,
        category: d.category,
        creditLimit: Number(d.creditLimit),
        openingBalance: Number(d.openingBalance),
        assignedSalespersonId: d.assignedSalespersonId,
        isActive: d.isActive,
        primaryAddress: d.addresses[0]
          ? {
              ...d.addresses[0],
              latitude:
                d.addresses[0].latitude != null ? Number(d.addresses[0].latitude) : null,
              longitude:
                d.addresses[0].longitude != null ? Number(d.addresses[0].longitude) : null,
            }
          : null,
        updatedAt: d.updatedAt,
      })),
      suppliers: suppliers.map((s) => ({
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
        openingBalance: Number(s.openingBalance),
        isActive: s.isActive,
        updatedAt: s.updatedAt,
      })),
      salesOrders: salesOrders.map((o) => ({
        ...o,
        subtotal: Number(o.subtotal),
        discountAmount: Number(o.discountAmount),
        taxAmount: Number(o.taxAmount),
        totalAmount: Number(o.totalAmount),
        items: o.items.map((it) => ({
          ...it,
          unitPrice: Number(it.unitPrice),
          discountPercent: Number(it.discountPercent),
          taxPercent: Number(it.taxPercent),
          totalAmount: Number(it.totalAmount),
        })),
      })),
      salesInvoices: salesInvoices.map((inv) => ({
        ...inv,
        subtotal: Number(inv.subtotal),
        discountAmount: Number(inv.discountAmount),
        taxAmount: Number(inv.taxAmount),
        totalAmount: Number(inv.totalAmount),
        paidAmount: Number(inv.paidAmount),
        items: inv.items.map((it) => ({
          ...it,
          unitPrice: Number(it.unitPrice),
          discountAmount: Number(it.discountAmount),
          taxAmount: Number(it.taxAmount),
          totalAmount: Number(it.totalAmount),
        })),
      })),
      purchaseBills: purchaseBills.map((pb) => ({
        ...pb,
        subtotal: Number(pb.subtotal),
        discountAmount: Number(pb.discountAmount),
        taxAmount: Number(pb.taxAmount),
        totalAmount: Number(pb.totalAmount),
        paidAmount: Number(pb.paidAmount),
        items: pb.items.map((it) => ({
          ...it,
          purchaseRate: Number(it.purchaseRate),
          discountAmount: Number(it.discountAmount),
          taxAmount: Number(it.taxAmount),
          totalAmount: Number(it.totalAmount),
        })),
      })),
      payments: payments.map((p) => ({
        ...p,
        amount: Number(p.amount),
        allocations: p.allocations.map((a) => ({
          ...a,
          allocatedAmount: Number(a.allocatedAmount),
        })),
      })),
    };
  }

  private async executeSingleEvent(
    user: AuthenticatedUser,
    eventType: SyncPushEventType,
    clientRequestId: string,
    payload: Record<string, unknown>,
  ): Promise<{ entityId: string; documentNumber?: string | null }> {
    switch (eventType) {
      case 'CREATE_DEALER': {
        this.assertPermission(user, PERMISSIONS.DEALERS_MANAGE);
        const created = await this.dealersService.createDealer(
          user,
          payload as Parameters<DealersService['createDealer']>[1],
        );
        return { entityId: created.id, documentNumber: created.shopName };
      }

      case 'CREATE_SUPPLIER': {
        this.assertPermission(user, PERMISSIONS.SUPPLIERS_MANAGE);
        const created = await this.suppliersService.createSupplier(
          user.businessId,
          user.memberId,
          payload as Parameters<SuppliersService['createSupplier']>[2],
        );
        return { entityId: created.id, documentNumber: created.name };
      }

      case 'CREATE_PRODUCT': {
        this.assertPermission(user, PERMISSIONS.PRODUCTS_MANAGE);
        const created = await this.mastersService.createProduct(
          user.businessId,
          user.memberId,
          payload as Parameters<MastersService['createProduct']>[2],
        );
        return { entityId: created.id, documentNumber: created.sku };
      }

      case 'CREATE_ORDER': {
        this.assertPermission(user, PERMISSIONS.ORDERS_BOOK);
        const rawSource = typeof payload.orderSource === 'string' ? payload.orderSource : '';
        const orderSource: OrderSource =
          rawSource === 'PHONE' || rawSource === 'COUNTER' || rawSource === 'MARKET_VISIT'
            ? rawSource
            : 'MARKET_VISIT';
        const created = await this.ordersService.createOrder(user, {
          ...(payload as Omit<Parameters<OrdersService['createOrder']>[1], 'orderSource'>),
          orderSource,
          clientRequestId,
        });
        return { entityId: created.id, documentNumber: created.orderNumber };
      }

      case 'CREATE_SALES_INVOICE': {
        this.assertPermission(user, PERMISSIONS.SALES_CREATE);
        const created = await this.salesService.createInvoice(
          user,
          payload as Parameters<SalesService['createInvoice']>[1],
        );
        return { entityId: created.id, documentNumber: created.invoiceNumber };
      }

      case 'CREATE_PURCHASE_BILL': {
        this.assertPermission(user, PERMISSIONS.PURCHASE_MANAGE);
        const created = await this.purchasesService.createPurchaseBill(
          user.businessId,
          user.memberId,
          user.branchId,
          user.godownId,
          payload as Parameters<PurchasesService['createPurchaseBill']>[4],
        );
        return { entityId: created.id, documentNumber: created.billNumber };
      }

      case 'CREATE_PAYMENT': {
        this.assertPermission(user, PERMISSIONS.COLLECTIONS_CREATE);
        const created = await this.collectionsService.createCollection(user, {
          ...(payload as Omit<Parameters<CollectionsService['createCollection']>[1], 'paymentMode'>),
          paymentMode: payload.paymentMode as PaymentMode,
          clientRequestId,
        });
        return { entityId: created.id, documentNumber: created.receiptNumber };
      }

      case 'START_VISIT': {
        this.assertPermission(user, PERMISSIONS.VISITS_SELF);
        const created = await this.visitsService.startVisit(
          user,
          payload as Parameters<VisitsService['startVisit']>[1],
        );
        return { entityId: created.id };
      }

      case 'CHECK_IN': {
        this.assertPermission(user, PERMISSIONS.ATTENDANCE_SELF);
        const res = await this.attendanceService.checkIn(
          user,
          payload as Parameters<AttendanceService['checkIn']>[1],
        );
        return { entityId: res.attendance.id };
      }

      case 'CHECK_OUT': {
        this.assertPermission(user, PERMISSIONS.ATTENDANCE_SELF);
        const res = await this.attendanceService.checkOut(
          user,
          payload as Parameters<AttendanceService['checkOut']>[1],
        );
        return { entityId: res.attendance.id };
      }
    }
  }

  async push(user: AuthenticatedUser, events: SyncPushEventInput[]) {
    const idMap: Record<string, string> = {};
    const results: SyncPushEventResult[] = [];
    let appliedCount = 0;
    let duplicateCount = 0;
    let failedCount = 0;

    for (const ev of events) {
      const existing = await this.prisma.syncEvent.findUnique({
        where: {
          businessId_clientRequestId: {
            businessId: user.businessId,
            clientRequestId: ev.clientRequestId,
          },
        },
      });

      if (existing && existing.status === 'APPLIED') {
        duplicateCount += 1;
        results.push({
          clientRequestId: ev.clientRequestId,
          eventType: ev.eventType,
          status: 'DUPLICATE_SKIPPED',
          entityId: null,
        });
        continue;
      }

      const resolvedPayload = remapLocalIdsInPayload(ev.payload, idMap);
      const localId =
        typeof resolvedPayload.localId === 'string'
          ? resolvedPayload.localId
          : typeof resolvedPayload.tempId === 'string'
            ? resolvedPayload.tempId
            : null;

      try {
        const execResult = await this.executeSingleEvent(
          user,
          ev.eventType,
          ev.clientRequestId,
          resolvedPayload,
        );

        if (localId && execResult.entityId) {
          idMap[localId] = execResult.entityId;
        }

        await this.prisma.syncEvent.upsert({
          where: {
            businessId_clientRequestId: {
              businessId: user.businessId,
              clientRequestId: ev.clientRequestId,
            },
          },
          create: {
            businessId: user.businessId,
            clientRequestId: ev.clientRequestId,
            eventType: ev.eventType,
            status: 'APPLIED',
            errorMessage: null,
          },
          update: {
            eventType: ev.eventType,
            status: 'APPLIED',
            errorMessage: null,
          },
        });

        appliedCount += 1;
        results.push({
          clientRequestId: ev.clientRequestId,
          eventType: ev.eventType,
          status: 'APPLIED',
          entityId: execResult.entityId,
          documentNumber: execResult.documentNumber ?? null,
        });
      } catch (err) {
        const message = normalizeSyncErrorMessage(err);
        await this.prisma.syncEvent.upsert({
          where: {
            businessId_clientRequestId: {
              businessId: user.businessId,
              clientRequestId: ev.clientRequestId,
            },
          },
          create: {
            businessId: user.businessId,
            clientRequestId: ev.clientRequestId,
            eventType: ev.eventType,
            status: 'FAILED',
            errorMessage: message.slice(0, 400),
          },
          update: {
            eventType: ev.eventType,
            status: 'FAILED',
            errorMessage: message.slice(0, 400),
          },
        });

        failedCount += 1;
        results.push({
          clientRequestId: ev.clientRequestId,
          eventType: ev.eventType,
          status: 'FAILED',
          entityId: null,
          error: message,
        });
      }
    }

    return {
      serverTime: new Date().toISOString(),
      appliedCount,
      duplicateCount,
      failedCount,
      idMap,
      results,
    };
  }

  async getStatus(user: AuthenticatedUser) {
    const bid = user.businessId;
    const [recentEvents, products, dealers, suppliers, salesInvoices, salesOrders, purchaseBills] =
      await Promise.all([
        this.prisma.syncEvent.findMany({
          where: { businessId: bid },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        this.prisma.product.count({ where: { businessId: bid } }),
        this.prisma.dealer.count({ where: { businessId: bid } }),
        this.prisma.supplier.count({ where: { businessId: bid } }),
        this.prisma.salesInvoice.count({ where: { businessId: bid } }),
        this.prisma.salesOrder.count({ where: { businessId: bid } }),
        this.prisma.purchaseBill.count({ where: { businessId: bid } }),
      ]);

    return {
      serverTime: new Date().toISOString(),
      counts: {
        products,
        dealers,
        suppliers,
        salesInvoices,
        salesOrders,
        purchaseBills,
      },
      recentEvents,
    };
  }
}
