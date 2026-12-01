import * as SQLite from 'expo-sqlite';
import type {
  CachedDealer,
  CachedProduct,
  SyncActionType,
  SyncQueueRow,
  SyncSettings,
} from './types';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getOfflineDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('dgyard_erp_mobile.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS cached_dealers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          shop_name TEXT NOT NULL,
          mobile TEXT NOT NULL,
          gstin TEXT,
          category TEXT,
          credit_limit REAL NOT NULL DEFAULT 0,
          outstanding REAL NOT NULL DEFAULT 0,
          city TEXT
        );
        CREATE TABLE IF NOT EXISTS cached_products (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          sku TEXT NOT NULL,
          barcode TEXT,
          dealer_price REAL NOT NULL DEFAULT 0,
          selling_price REAL NOT NULL DEFAULT 0,
          tax_percent REAL NOT NULL DEFAULT 0,
          current_stock INTEGER NOT NULL DEFAULT 0,
          brand_name TEXT
        );
        CREATE TABLE IF NOT EXISTS sync_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          client_request_id TEXT NOT NULL UNIQUE,
          action_type TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          error_message TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sync_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function replaceCachedDealers(dealers: CachedDealer[]): Promise<void> {
  const db = await getOfflineDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM cached_dealers');
    for (const d of dealers) {
      await db.runAsync(
        `INSERT INTO cached_dealers (id, name, shop_name, mobile, gstin, category, credit_limit, outstanding, city)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          d.id,
          d.name,
          d.shopName,
          d.mobile,
          d.gstin,
          d.category,
          d.creditLimit,
          d.outstanding,
          d.city,
        ],
      );
    }
  });
}

export async function getCachedDealers(search = ''): Promise<CachedDealer[]> {
  const db = await getOfflineDb();
  const q = `%${search.trim()}%`;
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    shop_name: string;
    mobile: string;
    gstin: string | null;
    category: string | null;
    credit_limit: number;
    outstanding: number;
    city: string | null;
  }>(
    `SELECT * FROM cached_dealers
     WHERE shop_name LIKE ? OR name LIKE ? OR mobile LIKE ?
     ORDER BY shop_name ASC`,
    [q, q, q],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    shopName: r.shop_name,
    mobile: r.mobile,
    gstin: r.gstin,
    category: r.category,
    creditLimit: r.credit_limit,
    outstanding: r.outstanding,
    city: r.city,
  }));
}

export async function replaceCachedProducts(products: CachedProduct[]): Promise<void> {
  const db = await getOfflineDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM cached_products');
    for (const p of products) {
      await db.runAsync(
        `INSERT INTO cached_products (id, name, sku, barcode, dealer_price, selling_price, tax_percent, current_stock, brand_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          p.id,
          p.name,
          p.sku,
          p.barcode,
          p.dealerPrice,
          p.sellingPrice,
          p.taxPercent,
          p.currentStock,
          p.brandName,
        ],
      );
    }
  });
}

export async function getCachedProducts(search = ''): Promise<CachedProduct[]> {
  const db = await getOfflineDb();
  const q = `%${search.trim()}%`;
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    dealer_price: number;
    selling_price: number;
    tax_percent: number;
    current_stock: number;
    brand_name: string | null;
  }>(
    `SELECT * FROM cached_products
     WHERE name LIKE ? OR sku LIKE ? OR IFNULL(barcode, '') LIKE ?
     ORDER BY name ASC`,
    [q, q, q],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    sku: r.sku,
    barcode: r.barcode,
    dealerPrice: r.dealer_price,
    sellingPrice: r.selling_price,
    taxPercent: r.tax_percent,
    currentStock: r.current_stock,
    brandName: r.brand_name,
  }));
}

export function generateClientRequestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function enqueueOfflineAction(
  actionType: SyncActionType,
  payload: Record<string, unknown>,
  clientRequestId = generateClientRequestId(actionType.toLowerCase()),
): Promise<string> {
  const db = await getOfflineDb();
  await db.runAsync(
    `INSERT OR IGNORE INTO sync_queue (client_request_id, action_type, payload_json, status, created_at)
     VALUES (?, ?, ?, 'PENDING', ?)`,
    [clientRequestId, actionType, JSON.stringify(payload), new Date().toISOString()],
  );
  return clientRequestId;
}

export async function listSyncQueue(): Promise<SyncQueueRow[]> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<{
    id: number;
    client_request_id: string;
    action_type: SyncActionType;
    payload_json: string;
    status: 'PENDING' | 'FAILED' | 'SYNCED';
    error_message: string | null;
    created_at: string;
  }>(`SELECT * FROM sync_queue WHERE status != 'SYNCED' ORDER BY id ASC`);
  return rows.map((r) => ({
    id: r.id,
    clientRequestId: r.client_request_id,
    actionType: r.action_type,
    payloadJson: r.payload_json,
    status: r.status,
    errorMessage: r.error_message,
    createdAt: r.created_at,
  }));
}

export async function getPendingQueueCount(): Promise<number> {
  const db = await getOfflineDb();
  const row = await db.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) as cnt FROM sync_queue WHERE status IN ('PENDING', 'FAILED')`,
  );
  return row?.cnt ?? 0;
}

export async function markQueueItemStatus(
  id: number,
  status: 'PENDING' | 'FAILED' | 'SYNCED',
  errorMessage: string | null = null,
): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(
    `UPDATE sync_queue SET status = ?, error_message = ? WHERE id = ?`,
    [status, errorMessage, id],
  );
}

export async function deleteQueueItem(id: number): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(`DELETE FROM sync_queue WHERE id = ?`, [id]);
}

export async function resetFailedQueueItems(): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(
    `UPDATE sync_queue SET status = 'PENDING', error_message = NULL WHERE status = 'FAILED'`,
  );
}

export async function getSyncSettings(): Promise<SyncSettings> {
  const db = await getOfflineDb();
  const [autoRow, lastRow] = await Promise.all([
    db.getFirstAsync<{ value: string }>(`SELECT value FROM sync_meta WHERE key = 'autoSync'`),
    db.getFirstAsync<{ value: string }>(`SELECT value FROM sync_meta WHERE key = 'lastSyncAt'`),
  ]);
  return {
    autoSync: autoRow ? autoRow.value === 'true' : true,
    lastSyncAt: lastRow ? lastRow.value : null,
  };
}

export async function setAutoSyncSetting(enabled: boolean): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('autoSync', ?)`,
    [enabled ? 'true' : 'false'],
  );
}

export async function setLastSyncTimestamp(iso: string): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('lastSyncAt', ?)`,
    [iso],
  );
}
