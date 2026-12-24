import * as SQLite from 'expo-sqlite';
import type {
  CachedDealer,
  CachedInvoice,
  CachedOrder,
  CachedProduct,
  MobileBusinessProfile,
  MobileSessionUser,
  SyncActionType,
  SyncQueueRow,
  SyncSettings,
} from './types';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

function sha256HexSync(input: string): string {
  const utf8 = unescape(encodeURIComponent(input));
  const words: number[] = [];
  for (let i = 0; i < utf8.length; i++) {
    words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
  }
  const bitLen = utf8.length * 8;
  words[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
  words[((bitLen + 64) >> 9) * 16 + 15] = bitLen;

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const w = new Array<number>(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < words.length; i += 16) {
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      if (t < 16) {
        w[t] = words[i + t] | 0;
      } else {
        const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
        const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    H[0] = (H[0] + a) | 0;
    H[1] = (H[1] + b) | 0;
    H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0;
    H[5] = (H[5] + f) | 0;
    H[6] = (H[6] + g) | 0;
    H[7] = (H[7] + h) | 0;
  }

  return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

function hashOfflinePassword(password: string, salt: string): string {
  let acc = sha256HexSync(`${salt}:dgyard-one-mobile:${password}`);
  for (let round = 0; round < 3; round++) {
    acc = sha256HexSync(acc);
  }
  return acc;
}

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
          city TEXT,
          latitude REAL,
          longitude REAL,
          is_location_locked INTEGER NOT NULL DEFAULT 0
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
        CREATE TABLE IF NOT EXISTS cached_orders (
          id TEXT PRIMARY KEY,
          order_number TEXT NOT NULL,
          dealer_id TEXT NOT NULL,
          dealer_name TEXT NOT NULL,
          status TEXT NOT NULL,
          total_amount REAL NOT NULL DEFAULT 0,
          total_quantity INTEGER NOT NULL DEFAULT 0,
          order_date TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cached_invoices (
          id TEXT PRIMARY KEY,
          invoice_number TEXT NOT NULL,
          dealer_id TEXT NOT NULL,
          dealer_name TEXT NOT NULL,
          payment_status TEXT NOT NULL,
          total_amount REAL NOT NULL DEFAULT 0,
          paid_amount REAL NOT NULL DEFAULT 0,
          balance_amount REAL NOT NULL DEFAULT 0,
          invoice_date TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS offline_auth (
          identifier_key TEXT PRIMARY KEY,
          salt TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          user_json TEXT NOT NULL,
          saved_at TEXT NOT NULL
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
      const alterStmts = [
        'ALTER TABLE cached_dealers ADD COLUMN latitude REAL',
        'ALTER TABLE cached_dealers ADD COLUMN longitude REAL',
        'ALTER TABLE cached_dealers ADD COLUMN is_location_locked INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE sync_queue ADD COLUMN scope_key TEXT',
      ];
      for (const sql of alterStmts) {
        try {
          await db.execAsync(sql);
        } catch {
          // column already exists
        }
      }
      return db;
    })();
  }
  return dbPromise;
}

export async function saveOfflineAuthVerifier(
  identifier: string,
  password: string,
  user: MobileSessionUser,
): Promise<void> {
  const keys = new Set<string>();
  if (identifier.trim()) keys.add(identifier.trim().toLowerCase());
  if (user.mobile?.trim()) keys.add(user.mobile.trim().toLowerCase());
  if (user.email?.trim()) keys.add(user.email.trim().toLowerCase());
  if (keys.size === 0 || !password) return;

  const salt = `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
  const hash = hashOfflinePassword(password, salt);
  const userJson = JSON.stringify(user);
  const savedAt = new Date().toISOString();

  const db = await getOfflineDb();
  await db.withTransactionAsync(async () => {
    for (const k of keys) {
      await db.runAsync(
        `INSERT OR REPLACE INTO offline_auth (identifier_key, salt, password_hash, user_json, saved_at)
         VALUES (?, ?, ?, ?, ?)`,
        [k, salt, hash, userJson, savedAt],
      );
    }
  });
}

export async function verifyOfflineAuthVerifier(
  identifier: string,
  password: string,
): Promise<MobileSessionUser | null> {
  const key = identifier.trim().toLowerCase();
  if (!key || !password) return null;
  const db = await getOfflineDb();
  const row = await db.getFirstAsync<{
    salt: string;
    password_hash: string;
    user_json: string;
  }>(`SELECT salt, password_hash, user_json FROM offline_auth WHERE identifier_key = ?`, [key]);
  if (!row) return null;
  const candidate = hashOfflinePassword(password, row.salt);
  if (candidate !== row.password_hash) return null;
  try {
    return JSON.parse(row.user_json) as MobileSessionUser;
  } catch {
    return null;
  }
}

export async function upsertCachedDealers(
  dealers: CachedDealer[],
  replaceAll = true,
): Promise<void> {
  const db = await getOfflineDb();
  await db.withTransactionAsync(async () => {
    if (replaceAll) {
      await db.runAsync('DELETE FROM cached_dealers');
    }
    for (const d of dealers) {
      await db.runAsync(
        `INSERT OR REPLACE INTO cached_dealers (id, name, shop_name, mobile, gstin, category, credit_limit, outstanding, city, latitude, longitude, is_location_locked)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          d.latitude ?? null,
          d.longitude ?? null,
          d.isLocationLocked ? 1 : 0,
        ],
      );
    }
  });
}

export async function replaceCachedDealers(dealers: CachedDealer[]): Promise<void> {
  return upsertCachedDealers(dealers, true);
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
    latitude: number | null;
    longitude: number | null;
    is_location_locked: number | null;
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
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
    isLocationLocked: Boolean(r.is_location_locked),
  }));
}

export async function upsertCachedProducts(
  products: CachedProduct[],
  replaceAll = true,
): Promise<void> {
  const db = await getOfflineDb();
  await db.withTransactionAsync(async () => {
    if (replaceAll) {
      await db.runAsync('DELETE FROM cached_products');
    }
    for (const p of products) {
      await db.runAsync(
        `INSERT OR REPLACE INTO cached_products (id, name, sku, barcode, dealer_price, selling_price, tax_percent, current_stock, brand_name)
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

export async function replaceCachedProducts(products: CachedProduct[]): Promise<void> {
  return upsertCachedProducts(products, true);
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

export async function upsertCachedOrders(
  orders: CachedOrder[],
  replaceAll = true,
): Promise<void> {
  const db = await getOfflineDb();
  await db.withTransactionAsync(async () => {
    if (replaceAll) {
      await db.runAsync('DELETE FROM cached_orders');
    }
    for (const o of orders) {
      await db.runAsync(
        `INSERT OR REPLACE INTO cached_orders (id, order_number, dealer_id, dealer_name, status, total_amount, total_quantity, order_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          o.id,
          o.orderNumber,
          o.dealerId,
          o.dealerName,
          o.status,
          o.totalAmount,
          o.totalQuantity,
          o.orderDate,
        ],
      );
    }
  });
}

export async function getCachedOrders(): Promise<CachedOrder[]> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<{
    id: string;
    order_number: string;
    dealer_id: string;
    dealer_name: string;
    status: string;
    total_amount: number;
    total_quantity: number;
    order_date: string;
  }>(`SELECT * FROM cached_orders ORDER BY order_date DESC LIMIT 200`);
  return rows.map((r) => ({
    id: r.id,
    orderNumber: r.order_number,
    dealerId: r.dealer_id,
    dealerName: r.dealer_name,
    status: r.status,
    totalAmount: r.total_amount,
    totalQuantity: r.total_quantity,
    orderDate: r.order_date,
  }));
}

export async function upsertCachedInvoices(
  invoices: CachedInvoice[],
  replaceAll = true,
): Promise<void> {
  const db = await getOfflineDb();
  await db.withTransactionAsync(async () => {
    if (replaceAll) {
      await db.runAsync('DELETE FROM cached_invoices');
    }
    for (const inv of invoices) {
      await db.runAsync(
        `INSERT OR REPLACE INTO cached_invoices (id, invoice_number, dealer_id, dealer_name, payment_status, total_amount, paid_amount, balance_amount, invoice_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          inv.id,
          inv.invoiceNumber,
          inv.dealerId,
          inv.dealerName,
          inv.paymentStatus,
          inv.totalAmount,
          inv.paidAmount,
          inv.balanceAmount,
          inv.invoiceDate,
        ],
      );
    }
  });
}

export async function getCachedInvoices(): Promise<CachedInvoice[]> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<{
    id: string;
    invoice_number: string;
    dealer_id: string;
    dealer_name: string;
    payment_status: string;
    total_amount: number;
    paid_amount: number;
    balance_amount: number;
    invoice_date: string;
  }>(`SELECT * FROM cached_invoices ORDER BY invoice_date DESC LIMIT 200`);
  return rows.map((r) => ({
    id: r.id,
    invoiceNumber: r.invoice_number,
    dealerId: r.dealer_id,
    dealerName: r.dealer_name,
    paymentStatus: r.payment_status,
    totalAmount: r.total_amount,
    paidAmount: r.paid_amount,
    balanceAmount: r.balance_amount,
    invoiceDate: r.invoice_date,
  }));
}

export async function getOfflineCacheStats(): Promise<{
  dealers: number;
  products: number;
  orders: number;
  invoices: number;
}> {
  const db = await getOfflineDb();
  const [d, p, o, i] = await Promise.all([
    db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM cached_dealers`),
    db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM cached_products`),
    db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM cached_orders`),
    db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM cached_invoices`),
  ]);
  return {
    dealers: d?.cnt ?? 0,
    products: p?.cnt ?? 0,
    orders: o?.cnt ?? 0,
    invoices: i?.cnt ?? 0,
  };
}

export function generateClientRequestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function getActiveMobileTenantScope(): Promise<string | null> {
  const db = await getOfflineDb();
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM sync_meta WHERE key = 'activeSessionScope'`,
  );
  return row?.value || null;
}

export async function clearTenantOfflineData(): Promise<void> {
  const db = await getOfflineDb();
  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      DELETE FROM cached_dealers;
      DELETE FROM cached_products;
      DELETE FROM cached_orders;
      DELETE FROM cached_invoices;
      DELETE FROM sync_meta WHERE key IN ('businessProfile', 'lastSyncAt', 'activeSessionScope');
    `);
  });
}

export async function ensureMobileTenantScope(nextScope: string): Promise<void> {
  if (!nextScope) return;
  const db = await getOfflineDb();
  const prev = await getActiveMobileTenantScope();
  if (prev && prev !== nextScope) {
    await clearTenantOfflineData();
  }
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('activeSessionScope', ?)`,
    [nextScope],
  );
}

export async function enqueueOfflineAction(
  actionType: SyncActionType,
  payload: Record<string, unknown>,
  clientRequestId = generateClientRequestId(actionType.toLowerCase()),
): Promise<string> {
  const db = await getOfflineDb();
  const scopeKey = await getActiveMobileTenantScope();
  await db.runAsync(
    `INSERT OR IGNORE INTO sync_queue (client_request_id, action_type, payload_json, status, created_at, scope_key)
     VALUES (?, ?, ?, 'PENDING', ?, ?)`,
    [clientRequestId, actionType, JSON.stringify(payload), new Date().toISOString(), scopeKey],
  );
  return clientRequestId;
}

export async function listSyncQueue(): Promise<SyncQueueRow[]> {
  const db = await getOfflineDb();
  const scopeKey = await getActiveMobileTenantScope();
  const rows = scopeKey
    ? await db.getAllAsync<{
        id: number;
        client_request_id: string;
        action_type: SyncActionType;
        payload_json: string;
        status: 'PENDING' | 'FAILED' | 'SYNCED';
        error_message: string | null;
        created_at: string;
      }>(`SELECT * FROM sync_queue WHERE status != 'SYNCED' AND scope_key = ? ORDER BY id ASC`, [
        scopeKey,
      ])
    : [];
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
  const scopeKey = await getActiveMobileTenantScope();
  if (!scopeKey) return 0;
  const row = await db.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) as cnt FROM sync_queue WHERE status IN ('PENDING', 'FAILED') AND scope_key = ?`,
    [scopeKey],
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
  const scopeKey = await getActiveMobileTenantScope();
  if (!scopeKey) return;
  await db.runAsync(
    `UPDATE sync_queue SET status = 'PENDING', error_message = NULL WHERE status = 'FAILED' AND scope_key = ?`,
    [scopeKey],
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

export async function saveCachedBusinessProfile(profile: MobileBusinessProfile): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('businessProfile', ?)`,
    [JSON.stringify(profile)],
  );
}

export async function getCachedBusinessProfile(): Promise<MobileBusinessProfile | null> {
  const db = await getOfflineDb();
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM sync_meta WHERE key = 'businessProfile'`,
  );
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value) as MobileBusinessProfile;
  } catch {
    return null;
  }
}

export interface LocalAttendanceState {
  checkInDate: string | null;
  checkInAt: string | null;
  checkOutDate: string | null;
  checkOutAt: string | null;
}

export async function saveLocalAttendanceMark(
  memberId: string,
  type: 'CHECK_IN' | 'CHECK_OUT',
  dateStr: string,
  timestampIso = new Date().toISOString(),
): Promise<void> {
  if (!memberId) return;
  const db = await getOfflineDb();
  const current = await getLocalAttendanceMark(memberId);
  const next: LocalAttendanceState =
    type === 'CHECK_IN'
      ? {
          checkInDate: dateStr,
          checkInAt: timestampIso,
          checkOutDate: current.checkOutDate === dateStr ? current.checkOutDate : null,
          checkOutAt: current.checkOutDate === dateStr ? current.checkOutAt : null,
        }
      : {
          ...current,
          checkInDate: current.checkInDate ?? dateStr,
          checkOutDate: dateStr,
          checkOutAt: timestampIso,
        };
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)`,
    [`localAttendance_${memberId}`, JSON.stringify(next)],
  );
}

export async function getLocalAttendanceMark(memberId: string): Promise<LocalAttendanceState> {
  if (!memberId) {
    return { checkInDate: null, checkInAt: null, checkOutDate: null, checkOutAt: null };
  }
  const db = await getOfflineDb();
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM sync_meta WHERE key = ?`,
    [`localAttendance_${memberId}`],
  );
  if (!row?.value) {
    return { checkInDate: null, checkInAt: null, checkOutDate: null, checkOutAt: null };
  }
  try {
    return JSON.parse(row.value) as LocalAttendanceState;
  } catch {
    return { checkInDate: null, checkInAt: null, checkOutDate: null, checkOutAt: null };
  }
}

export async function clearLocalCheckOutMark(
  memberId: string,
  dateStr: string,
): Promise<void> {
  if (!memberId) return;
  const db = await getOfflineDb();
  const current = await getLocalAttendanceMark(memberId);
  if (current.checkOutDate !== dateStr && !current.checkOutAt) return;
  const next: LocalAttendanceState = {
    ...current,
    checkOutDate: null,
    checkOutAt: null,
  };
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)`,
    [`localAttendance_${memberId}`, JSON.stringify(next)],
  );
}

export async function getSeenNotificationIds(memberId: string): Promise<string[] | null> {
  const db = await getOfflineDb();
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM sync_meta WHERE key = ?`,
    [`seenNotifications_${memberId}`],
  );
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export async function saveSeenNotificationIds(memberId: string, ids: string[]): Promise<void> {
  const db = await getOfflineDb();
  const trimmed = Array.from(new Set(ids)).slice(-150);
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)`,
    [`seenNotifications_${memberId}`, JSON.stringify(trimmed)],
  );
}
