import NetInfo from '@react-native-community/netinfo';
import { isMobileOfflineSession, mobileApiFetch } from './api';
import {
  getCachedDealers,
  getCachedProducts,
  getOfflineCacheStats,
  getSyncSettings,
  listSyncQueue,
  markQueueItemStatus,
  resetFailedQueueItems,
  saveCachedBusinessProfile,
  setLastSyncTimestamp,
  upsertCachedDealers,
  upsertCachedInvoices,
  upsertCachedOrders,
  upsertCachedProducts,
} from './offline-db';
import type {
  CachedDealer,
  CachedInvoice,
  CachedOrder,
  CachedProduct,
  MobileBusinessProfile,
  SyncActionType,
  SyncQueueRow,
} from './types';

export interface SyncRunResult {
  pushed: number;
  failed: number;
  dealersCached: number;
  productsCached: number;
  ordersCached?: number;
  invoicesCached?: number;
  online: boolean;
}

type BackendPushEventType =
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

const MOBILE_TO_BACKEND_EVENT: Partial<Record<SyncActionType, BackendPushEventType>> = {
  CREATE_DEALER: 'CREATE_DEALER',
  CREATE_SUPPLIER: 'CREATE_SUPPLIER',
  CREATE_PRODUCT: 'CREATE_PRODUCT',
  CREATE_ORDER: 'CREATE_ORDER',
  CREATE_SALES_INVOICE: 'CREATE_SALES_INVOICE',
  CREATE_PURCHASE_BILL: 'CREATE_PURCHASE_BILL',
  CREATE_COLLECTION: 'CREATE_PAYMENT',
  START_VISIT: 'START_VISIT',
  ATTENDANCE_CHECK_IN: 'CHECK_IN',
  ATTENDANCE_CHECK_OUT: 'CHECK_OUT',
};

interface SyncPullResponse {
  serverTime: string;
  isFullSync: boolean;
  business?: MobileBusinessProfile | null;
  brands?: Array<{ id: string; name: string }>;
  dealers?: Array<{
    id: string;
    name: string;
    shopName: string;
    mobile: string;
    gstin: string | null;
    category: string | null;
    creditLimit?: number;
    openingBalance?: number;
    primaryAddress?: {
      city?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      isLocationLocked?: boolean;
    } | null;
  }>;
  products?: Array<{
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    brandId?: string | null;
    dealerPrice?: number;
    sellingPrice?: number;
    taxPercent?: number;
    currentStock?: number;
  }>;
  salesOrders?: Array<{
    id: string;
    orderNumber: string;
    dealerId: string;
    status: string;
    totalAmount?: number;
    totalQuantity?: number;
    orderDate: string;
  }>;
  salesInvoices?: Array<{
    id: string;
    invoiceNumber: string;
    dealerId: string;
    paymentStatus: string;
    totalAmount?: number;
    paidAmount?: number;
    invoiceDate: string;
  }>;
}

interface SyncPushResponse {
  serverTime: string;
  appliedCount: number;
  duplicateCount: number;
  failedCount: number;
  idMap: Record<string, string>;
  results: Array<{
    clientRequestId: string;
    eventType: string;
    status: 'APPLIED' | 'DUPLICATE_SKIPPED' | 'FAILED';
    entityId: string | null;
    error?: string;
  }>;
}

export async function isDeviceOnline(): Promise<boolean> {
  const state = await NetInfo.fetch();
  return Boolean(state.isConnected && state.isInternetReachable !== false);
}

export async function pullMastersToCache(forceFull = false): Promise<{
  dealersCached: number;
  productsCached: number;
  ordersCached: number;
  invoicesCached: number;
}> {
  const [settings, existingDealers, existingProducts] = await Promise.all([
    getSyncSettings(),
    getCachedDealers(),
    getCachedProducts(),
  ]);

  const useDelta =
    !forceFull &&
    Boolean(settings.lastSyncAt) &&
    (existingDealers.length > 0 || existingProducts.length > 0);
  const qs = useDelta && settings.lastSyncAt ? `?since=${encodeURIComponent(settings.lastSyncAt)}` : '';

  const pull = await mobileApiFetch<SyncPullResponse>(`/sync/pull${qs}`);
  const replaceAll = pull.isFullSync || !useDelta;
  if (pull.business) {
    await saveCachedBusinessProfile(pull.business);
  }

  const brandMap = new Map<string, string>();
  for (const b of pull.brands || []) {
    brandMap.set(b.id, b.name);
  }

  const dealers: CachedDealer[] = (pull.dealers || []).map((d) => ({
    id: d.id,
    name: d.name,
    shopName: d.shopName,
    mobile: d.mobile,
    gstin: d.gstin ?? null,
    category: d.category ?? null,
    creditLimit: Number(d.creditLimit ?? 0),
    outstanding: Number(d.openingBalance ?? 0),
    city: d.primaryAddress?.city ?? null,
    latitude: d.primaryAddress?.latitude ?? null,
    longitude: d.primaryAddress?.longitude ?? null,
    isLocationLocked: Boolean(d.primaryAddress?.isLocationLocked),
  }));

  const products: CachedProduct[] = (pull.products || []).map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    barcode: p.barcode ?? null,
    dealerPrice: Number(p.dealerPrice ?? 0),
    sellingPrice: Number(p.sellingPrice ?? 0),
    taxPercent: Number(p.taxPercent ?? 0),
    currentStock: Number(p.currentStock ?? 0),
    brandName: p.brandId ? brandMap.get(p.brandId) ?? null : null,
  }));

  await upsertCachedDealers(dealers, replaceAll);
  await upsertCachedProducts(products, replaceAll);

  const allDealers = await getCachedDealers();
  const dealerNameMap = new Map(allDealers.map((d) => [d.id, d.shopName || d.name]));

  const orders: CachedOrder[] = (pull.salesOrders || []).map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    dealerId: o.dealerId,
    dealerName: dealerNameMap.get(o.dealerId) || 'Dealer',
    status: o.status,
    totalAmount: Number(o.totalAmount ?? 0),
    totalQuantity: Number(o.totalQuantity ?? 0),
    orderDate: o.orderDate,
  }));

  const invoices: CachedInvoice[] = (pull.salesInvoices || []).map((inv) => {
    const total = Number(inv.totalAmount ?? 0);
    const paid = Number(inv.paidAmount ?? 0);
    return {
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      dealerId: inv.dealerId,
      dealerName: dealerNameMap.get(inv.dealerId) || 'Dealer',
      paymentStatus: inv.paymentStatus,
      totalAmount: total,
      paidAmount: paid,
      balanceAmount: Math.max(0, total - paid),
      invoiceDate: inv.invoiceDate,
    };
  });

  await Promise.all([
    upsertCachedOrders(orders, replaceAll),
    upsertCachedInvoices(invoices, replaceAll),
  ]);

  await setLastSyncTimestamp(pull.serverTime || new Date().toISOString());
  const stats = await getOfflineCacheStats();
  return {
    dealersCached: stats.dealers,
    productsCached: stats.products,
    ordersCached: stats.orders,
    invoicesCached: stats.invoices,
  };
}

async function dispatchDirectQueueRow(row: SyncQueueRow): Promise<void> {
  const payload = JSON.parse(row.payloadJson) as Record<string, unknown>;

  switch (row.actionType) {
    case 'END_VISIT': {
      const visitId = payload.visitId as string;
      const body = { ...payload };
      delete body.visitId;
      await mobileApiFetch(`/visits/${visitId}/end`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      return;
    }
    case 'LOCATION_PINGS':
      await mobileApiFetch('/tracking/pings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return;
    default:
      throw new Error(`Unsupported direct sync action: ${row.actionType}`);
  }
}

export async function runFullSync(retryFailed = false): Promise<SyncRunResult> {
  const online = await isDeviceOnline();
  if (!online || (await isMobileOfflineSession())) {
    const stats = await getOfflineCacheStats();
    return {
      pushed: 0,
      failed: 0,
      dealersCached: stats.dealers,
      productsCached: stats.products,
      ordersCached: stats.orders,
      invoicesCached: stats.invoices,
      online: false,
    };
  }

  if (retryFailed) {
    await resetFailedQueueItems();
  }

  const queue = await listSyncQueue();
  const pendingRows = queue.filter((r) => r.status === 'PENDING');

  const batchRows: Array<{ row: SyncQueueRow; backendType: BackendPushEventType }> = [];
  const directRows: SyncQueueRow[] = [];

  for (const row of pendingRows) {
    const mapped = MOBILE_TO_BACKEND_EVENT[row.actionType];
    if (mapped) {
      batchRows.push({ row, backendType: mapped });
    } else {
      directRows.push(row);
    }
  }

  let pushed = 0;
  let failed = 0;

  if (batchRows.length > 0) {
    try {
      const pushRes = await mobileApiFetch<SyncPushResponse>('/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          events: batchRows.map(({ row, backendType }) => ({
            clientRequestId: row.clientRequestId,
            eventType: backendType,
            payload: JSON.parse(row.payloadJson) as Record<string, unknown>,
          })),
        }),
      });

      const resultByReqId = new Map(pushRes.results.map((r) => [r.clientRequestId, r]));
      for (const { row } of batchRows) {
        const res = resultByReqId.get(row.clientRequestId);
        if (res && (res.status === 'APPLIED' || res.status === 'DUPLICATE_SKIPPED')) {
          await markQueueItemStatus(row.id, 'SYNCED', null);
          pushed += 1;
        } else {
          await markQueueItemStatus(row.id, 'FAILED', res?.error || 'Batch push failed');
          failed += 1;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Batch sync failed';
      for (const { row } of batchRows) {
        await markQueueItemStatus(row.id, 'FAILED', msg);
        failed += 1;
      }
    }
  }

  for (const row of directRows) {
    try {
      await dispatchDirectQueueRow(row);
      await markQueueItemStatus(row.id, 'SYNCED', null);
      pushed += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync error';
      await markQueueItemStatus(row.id, 'FAILED', msg);
      failed += 1;
    }
  }

  let dealersCached = 0;
  let productsCached = 0;
  let ordersCached = 0;
  let invoicesCached = 0;
  try {
    const pulled = await pullMastersToCache(false);
    dealersCached = pulled.dealersCached;
    productsCached = pulled.productsCached;
    ordersCached = pulled.ordersCached;
    invoicesCached = pulled.invoicesCached;
  } catch {
    const stats = await getOfflineCacheStats();
    dealersCached = stats.dealers;
    productsCached = stats.products;
    ordersCached = stats.orders;
    invoicesCached = stats.invoices;
  }

  return {
    pushed,
    failed,
    dealersCached,
    productsCached,
    ordersCached,
    invoicesCached,
    online: true,
  };
}
