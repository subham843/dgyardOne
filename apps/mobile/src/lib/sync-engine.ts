import NetInfo from '@react-native-community/netinfo';
import { mobileApiFetch } from './api';
import {
  listSyncQueue,
  markQueueItemStatus,
  replaceCachedDealers,
  replaceCachedProducts,
  resetFailedQueueItems,
  setLastSyncTimestamp,
} from './offline-db';
import type { CachedDealer, CachedProduct, SyncQueueRow } from './types';

export interface SyncRunResult {
  pushed: number;
  failed: number;
  dealersCached: number;
  productsCached: number;
  online: boolean;
}

export async function isDeviceOnline(): Promise<boolean> {
  const state = await NetInfo.fetch();
  return Boolean(state.isConnected && state.isInternetReachable !== false);
}

export async function pullMastersToCache(): Promise<{
  dealersCached: number;
  productsCached: number;
}> {
  const [dealersRaw, productsRaw] = await Promise.all([
    mobileApiFetch<
      Array<{
        id: string;
        name: string;
        shopName: string;
        mobile: string;
        gstin: string | null;
        category: string | null;
        creditLimit: number;
        outstanding: number;
        primaryAddress: { city: string | null } | null;
      }>
    >('/dealers'),
    mobileApiFetch<
      Array<{
        id: string;
        name: string;
        sku: string;
        barcode: string | null;
        dealerPrice: number;
        sellingPrice: number;
        taxPercent: number;
        currentStock: number;
        brand: { name: string } | null;
      }>
    >('/masters/products?activeOnly=true'),
  ]);

  const dealers: CachedDealer[] = dealersRaw.map((d) => ({
    id: d.id,
    name: d.name,
    shopName: d.shopName,
    mobile: d.mobile,
    gstin: d.gstin,
    category: d.category,
    creditLimit: Number(d.creditLimit),
    outstanding: Number(d.outstanding),
    city: d.primaryAddress?.city ?? null,
  }));

  const products: CachedProduct[] = productsRaw.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    barcode: p.barcode,
    dealerPrice: Number(p.dealerPrice),
    sellingPrice: Number(p.sellingPrice),
    taxPercent: Number(p.taxPercent),
    currentStock: Number(p.currentStock),
    brandName: p.brand?.name ?? null,
  }));

  await Promise.all([replaceCachedDealers(dealers), replaceCachedProducts(products)]);
  return { dealersCached: dealers.length, productsCached: products.length };
}

async function dispatchQueueRow(row: SyncQueueRow): Promise<void> {
  const payload = JSON.parse(row.payloadJson) as Record<string, unknown>;
  switch (row.actionType) {
    case 'CREATE_ORDER':
      await mobileApiFetch('/orders', {
        method: 'POST',
        body: JSON.stringify({ ...payload, clientRequestId: row.clientRequestId }),
      });
      break;
    case 'CREATE_COLLECTION':
      await mobileApiFetch('/collections', {
        method: 'POST',
        body: JSON.stringify({ ...payload, clientRequestId: row.clientRequestId }),
      });
      break;
    case 'START_VISIT':
      await mobileApiFetch('/visits/start', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      break;
    case 'END_VISIT': {
      const visitId = String(payload.visitId || '');
      const { visitId: _discard, ...rest } = payload;
      await mobileApiFetch(`/visits/${visitId}/end`, {
        method: 'POST',
        body: JSON.stringify(rest),
      });
      break;
    }
    case 'LOCATION_PINGS':
      await mobileApiFetch('/tracking/pings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      break;
    case 'ATTENDANCE_CHECK_IN':
      await mobileApiFetch('/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      break;
    case 'ATTENDANCE_CHECK_OUT':
      await mobileApiFetch('/attendance/check-out', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      break;
  }
}

export async function runFullSync(retryFailed = false): Promise<SyncRunResult> {
  const online = await isDeviceOnline();
  if (!online) {
    return { pushed: 0, failed: 0, dealersCached: 0, productsCached: 0, online: false };
  }

  if (retryFailed) {
    await resetFailedQueueItems();
  }

  const queue = await listSyncQueue();
  let pushed = 0;
  let failed = 0;

  for (const row of queue) {
    if (row.status !== 'PENDING') continue;
    try {
      await dispatchQueueRow(row);
      await markQueueItemStatus(row.id, 'SYNCED', null);
      pushed += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sync failed';
      await markQueueItemStatus(row.id, 'FAILED', message);
      failed += 1;
    }
  }

  let dealersCached = 0;
  let productsCached = 0;
  try {
    const pulled = await pullMastersToCache();
    dealersCached = pulled.dealersCached;
    productsCached = pulled.productsCached;
    await setLastSyncTimestamp(new Date().toISOString());
  } catch {
    // Master pull skipped if user lacks permission or temporary API error
  }

  return { pushed, failed, dealersCached, productsCached, online: true };
}
