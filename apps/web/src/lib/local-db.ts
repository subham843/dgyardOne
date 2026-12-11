/**
 * Persistent local-first database layer for Web PWA + Electron (.exe).
 * - Uses browser IndexedDB (`dgyard_one_local_db`) for large persistent storage
 *   of master snapshots, transaction history, API GET caches, and salted offline credentials.
 * - Mirrors snapshots, cache entries, queue items, and offline auth to Electron's native
 *   file store (`window.dgyardDesktop.db`) when running inside the Windows `.exe`.
 */

import type {} from '@/types/desktop';

const IDB_NAME = 'dgyard_one_local_db';
const IDB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_GET_CACHE = 'get_cache';
const STORE_AUTH = 'auth_cache';

const SNAPSHOT_KV_KEY = 'sync_snapshot_v1';

export interface SyncPullSnapshot {
  serverTime: string;
  isFullSync: boolean;
  since: string | null;
  user?: unknown;
  business?: unknown;
  branches: Array<Record<string, unknown> & { id: string }>;
  godowns: Array<Record<string, unknown> & { id: string }>;
  companies: Array<Record<string, unknown> & { id: string }>;
  brands: Array<Record<string, unknown> & { id: string }>;
  categories: Array<Record<string, unknown> & { id: string }>;
  units: Array<Record<string, unknown> & { id: string }>;
  products: Array<Record<string, unknown> & { id: string }>;
  inventoryBalances: Array<Record<string, unknown> & { id: string }>;
  dealers: Array<Record<string, unknown> & { id: string }>;
  suppliers: Array<Record<string, unknown> & { id: string }>;
  salesOrders: Array<Record<string, unknown> & { id: string }>;
  salesInvoices: Array<Record<string, unknown> & { id: string }>;
  purchaseBills: Array<Record<string, unknown> & { id: string }>;
  payments: Array<Record<string, unknown> & { id: string }>;
}

interface OfflineAuthEntry<TUser = unknown> {
  salt: string;
  hash: string;
  user: TUser;
  savedAt: string;
}

const memoryGetCache = new Map<string, unknown>();
let memorySnapshot: SyncPullSnapshot | null = null;
let hydratedFromDesktopOrIdb = false;
let hydrationPromise: Promise<void> | null = null;

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
        if (!db.objectStoreNames.contains(STORE_GET_CACHE)) {
          db.createObjectStore(STORE_GET_CACHE);
        }
        if (!db.objectStoreNames.contains(STORE_AUTH)) {
          db.createObjectStore(STORE_AUTH);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(storeName: string, key: string, value: unknown): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGetAllEntries(storeName: string): Promise<Array<[string, unknown]>> {
  const db = await openIdb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const keysReq = store.getAllKeys();
      const valsReq = store.getAll();
      tx.oncomplete = () => {
        const keys = (keysReq.result || []) as string[];
        const vals = (valsReq.result || []) as unknown[];
        resolve(keys.map((k, idx) => [String(k), vals[idx]]));
      };
      tx.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbClearStore(storeName: string): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Pure TypeScript SHA-256 fallback for environments where `crypto.subtle`
 * is unavailable (e.g., plain HTTP LAN preview).
 */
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

async function deriveSaltedHash(password: string, salt: string): Promise<string> {
  const material = `${salt}:dgyard-one:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    let digest = await crypto.subtle.digest('SHA-256', encoder.encode(material));
    // Multiple rounds for stronger offline resistance without blocking UI
    for (let round = 0; round < 3; round++) {
      digest = await crypto.subtle.digest('SHA-256', digest);
    }
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let acc = sha256HexSync(material);
  for (let round = 0; round < 3; round++) {
    acc = sha256HexSync(acc);
  }
  return acc;
}

function randomSaltHex(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
}

export async function hydrateLocalDatabase(): Promise<void> {
  if (typeof window === 'undefined' || hydratedFromDesktopOrIdb) return;
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    try {
      const desktopDb = window.dgyardDesktop?.db;
      if (desktopDb) {
        const state = await desktopDb.getState();
        if (state.snapshot) {
          memorySnapshot = state.snapshot as unknown as SyncPullSnapshot;
        }
        if (state.getCache) {
          for (const [k, v] of Object.entries(state.getCache)) {
            memoryGetCache.set(k, v);
          }
        }
      }

      if (!memorySnapshot) {
        const idbSnapshot = await idbGet<SyncPullSnapshot>(STORE_KV, SNAPSHOT_KV_KEY);
        if (idbSnapshot) memorySnapshot = idbSnapshot;
      }

      const idbEntries = await idbGetAllEntries(STORE_GET_CACHE);
      for (const [k, v] of idbEntries) {
        if (!memoryGetCache.has(k)) {
          memoryGetCache.set(k, v);
        }
      }
      hydratedFromDesktopOrIdb = true;
    } catch {
      hydratedFromDesktopOrIdb = true;
    }
  })();

  return hydrationPromise;
}

export async function resetLocalBrowserCacheAndRehydrate(): Promise<void> {
  memoryGetCache.clear();
  memorySnapshot = null;
  hydratedFromDesktopOrIdb = false;
  hydrationPromise = null;
  await Promise.all([
    idbClearStore(STORE_KV),
    idbClearStore(STORE_GET_CACHE),
    idbClearStore(STORE_AUTH),
  ]);
  await hydrateLocalDatabase();
}

export async function saveOfflineLoginCredentials<
  TUser extends { mobile?: string; email?: string | null },
>(identifier: string, password: string, user: TUser): Promise<void> {
  if (typeof window === 'undefined' || !password) return;
  const keys = new Set<string>();
  if (identifier.trim()) keys.add(identifier.trim().toLowerCase());
  if (user.mobile?.trim()) keys.add(user.mobile.trim().toLowerCase());
  if (user.email?.trim()) keys.add(user.email.trim().toLowerCase());

  if (keys.size > 0) {
    const salt = randomSaltHex();
    const hash = await deriveSaltedHash(password, salt);
    const entry: OfflineAuthEntry<TUser> = {
      salt,
      hash,
      user,
      savedAt: new Date().toISOString(),
    };
    for (const k of keys) {
      await idbSet(STORE_AUTH, k, entry);
    }
  }

  try {
    await window.dgyardDesktop?.db?.saveAuth(identifier, password, user);
  } catch {
    // Non-fatal if desktop IPC unavailable
  }
}

export async function verifyOfflineLoginCredentials<TUser>(
  identifier: string,
  password: string,
): Promise<TUser | null> {
  if (typeof window === 'undefined') return null;
  const key = identifier.trim().toLowerCase();
  if (!key || !password) return null;

  try {
    const desktopDb = window.dgyardDesktop?.db;
    if (desktopDb) {
      const desktopResult = await desktopDb.verifyOfflineLogin(key, password);
      return desktopResult?.ok && desktopResult.user ? (desktopResult.user as TUser) : null;
    }
  } catch {
    // Fall back to IndexedDB verifier
  }

  const entry = await idbGet<OfflineAuthEntry<TUser>>(STORE_AUTH, key);
  if (!entry) return null;
  const candidate = await deriveSaltedHash(password, entry.salt);
  if (candidate !== entry.hash) return null;
  return entry.user;
}

export function getPersistentCachedGet<T>(path: string): T | null {
  if (memoryGetCache.has(path)) {
    return memoryGetCache.get(path) as T;
  }
  return null;
}

export async function setPersistentCachedGet(path: string, data: unknown): Promise<void> {
  memoryGetCache.set(path, data);
  await idbSet(STORE_GET_CACHE, path, data);
  try {
    await window.dgyardDesktop?.db?.setCacheEntry(path, data);
  } catch {
    // Non-fatal
  }
}

export function getLocalSnapshot(): SyncPullSnapshot | null {
  return memorySnapshot;
}

function upsertArrayById<T extends { id: string }>(
  existing: T[] | undefined,
  incoming: T[] | undefined,
  replaceAll: boolean,
): T[] {
  if (replaceAll) return incoming ? [...incoming] : [];
  const map = new Map<string, T>();
  for (const row of existing || []) {
    if (row?.id) map.set(row.id, row);
  }
  for (const row of incoming || []) {
    if (row?.id) map.set(row.id, row);
  }
  return Array.from(map.values());
}

export async function mergeSyncPullSnapshot(
  incoming: SyncPullSnapshot,
): Promise<SyncPullSnapshot> {
  await hydrateLocalDatabase();
  const replace = incoming.isFullSync || !memorySnapshot;
  const prev = memorySnapshot;

  const merged: SyncPullSnapshot = {
    serverTime: incoming.serverTime,
    isFullSync: false,
    since: incoming.serverTime,
    user: incoming.user ?? prev?.user,
    business: incoming.business ?? prev?.business,
    branches: upsertArrayById(prev?.branches, incoming.branches, replace),
    godowns: upsertArrayById(prev?.godowns, incoming.godowns, replace),
    companies: upsertArrayById(prev?.companies, incoming.companies, replace),
    brands: upsertArrayById(prev?.brands, incoming.brands, replace),
    categories: upsertArrayById(prev?.categories, incoming.categories, replace),
    units: upsertArrayById(prev?.units, incoming.units, replace),
    products: upsertArrayById(prev?.products, incoming.products, replace),
    inventoryBalances: upsertArrayById(prev?.inventoryBalances, incoming.inventoryBalances, replace),
    dealers: upsertArrayById(prev?.dealers, incoming.dealers, replace),
    suppliers: upsertArrayById(prev?.suppliers, incoming.suppliers, replace),
    salesOrders: upsertArrayById(prev?.salesOrders, incoming.salesOrders, replace),
    salesInvoices: upsertArrayById(prev?.salesInvoices, incoming.salesInvoices, replace),
    purchaseBills: upsertArrayById(prev?.purchaseBills, incoming.purchaseBills, replace),
    payments: upsertArrayById(prev?.payments, incoming.payments, replace),
  };

  memorySnapshot = merged;
  await idbSet(STORE_KV, SNAPSHOT_KV_KEY, merged);
  try {
    await window.dgyardDesktop?.db?.saveSnapshot(merged);
  } catch {
    // Non-fatal
  }

  // Prime primary GET caches directly from the merged snapshot
  const ordersSummary = {
    count: merged.salesOrders.length,
    totalAmount: merged.salesOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0),
    totalQuantity: merged.salesOrders.reduce((s, o) => s + Number(o.totalQuantity || 0), 0),
  };

  await Promise.all([
    setPersistentCachedGet('/masters/branches', merged.branches),
    setPersistentCachedGet('/masters/godowns', merged.godowns),
    setPersistentCachedGet('/inventory/godowns', merged.godowns),
    setPersistentCachedGet('/masters/companies', merged.companies),
    setPersistentCachedGet('/masters/brands', merged.brands),
    setPersistentCachedGet('/masters/categories', merged.categories),
    setPersistentCachedGet('/masters/units', merged.units),
    setPersistentCachedGet('/masters/products', merged.products),
    setPersistentCachedGet(
      '/masters/products?activeOnly=true',
      merged.products.filter((p) => p.isActive !== false),
    ),
    setPersistentCachedGet('/dealers', merged.dealers),
    setPersistentCachedGet('/suppliers', merged.suppliers),
    setPersistentCachedGet('/orders?', { summary: ordersSummary, orders: merged.salesOrders }),
    setPersistentCachedGet('/sales/invoices', merged.salesInvoices),
    setPersistentCachedGet('/purchases/bills', merged.purchaseBills),
    setPersistentCachedGet('/collections', merged.payments),
    ...(merged.business
      ? [setPersistentCachedGet('/business/preferences', merged.business)]
      : []),
  ]);

  return merged;
}

/**
 * Queries the local IndexedDB snapshot when the network or database is offline.
 * Returns null if no snapshot is available or the path requires live server computation.
 */
export function queryLocalSnapshotGet<T>(path: string): T | null {
  const cached = getPersistentCachedGet<T>(path);
  if (cached !== null) return cached;

  const snap = memorySnapshot;
  if (!snap) return null;

  const [basePath, queryStr] = path.split('?');
  const params = new URLSearchParams(queryStr || '');
  const search = (params.get('search') || '').trim().toLowerCase();

  switch (basePath) {
    case '/dealers': {
      const dealerId = params.get('dealerId');
      let list = snap.dealers;
      if (dealerId) list = list.filter((d) => d.id === dealerId);
      if (search) {
        list = list.filter((d) =>
          `${d.name || ''} ${d.shopName || ''} ${d.mobile || ''} ${d.city || ''}`
            .toLowerCase()
            .includes(search),
        );
      }
      return list.map((d) => ({
        ...d,
        creditLimit: Number(d.creditLimit ?? 0),
        openingBalance: Number(d.openingBalance ?? 0),
        outstanding: Number(d.outstanding ?? d.openingBalance ?? 0),
      })) as unknown as T;
    }
    case '/suppliers': {
      let list = snap.suppliers;
      if (search) {
        list = list.filter((s) =>
          `${s.name || ''} ${s.mobile || ''} ${s.city || ''}`.toLowerCase().includes(search),
        );
      }
      return list.map((s) => ({
        ...s,
        openingBalance: Number(s.openingBalance ?? 0),
        outstanding: Number(s.outstanding ?? s.openingBalance ?? 0),
      })) as unknown as T;
    }
    case '/masters/products': {
      let list = snap.products;
      if (params.get('activeOnly') === 'true') {
        list = list.filter((p) => p.isActive !== false);
      }
      if (search) {
        list = list.filter((p) =>
          `${p.name || ''} ${p.sku || ''} ${p.barcode || ''}`.toLowerCase().includes(search),
        );
      }
      return list.map((p) => ({
        ...p,
        purchasePrice: Number(p.purchasePrice ?? 0),
        dealerPrice: Number(p.dealerPrice ?? 0),
        sellingPrice: Number(p.sellingPrice ?? 0),
        mrp: Number(p.mrp ?? 0),
        taxPercent: Number(p.taxPercent ?? 0),
        currentStock: Number(p.currentStock ?? 0),
      })) as unknown as T;
    }
    case '/masters/brands':
      return snap.brands as unknown as T;
    case '/masters/companies':
      return snap.companies as unknown as T;
    case '/masters/categories':
      return snap.categories as unknown as T;
    case '/masters/units':
      return snap.units as unknown as T;
    case '/masters/godowns':
    case '/inventory/godowns':
      return snap.godowns as unknown as T;
    case '/masters/branches':
      return snap.branches as unknown as T;
    case '/business/preferences':
      return (snap.business ?? null) as unknown as T;
    case '/orders': {
      let list = snap.salesOrders;
      const status = params.get('status');
      const orderSource = params.get('orderSource');
      if (status) list = list.filter((o) => o.status === status);
      if (orderSource) list = list.filter((o) => o.orderSource === orderSource);
      return {
        summary: {
          count: list.length,
          totalAmount: list.reduce((s, o) => s + Number(o.totalAmount || 0), 0),
          totalQuantity: list.reduce((s, o) => s + Number(o.totalQuantity || 0), 0),
        },
        orders: list,
      } as unknown as T;
    }
    case '/sales/invoices': {
      const dealerId = params.get('dealerId');
      const list = dealerId
        ? snap.salesInvoices.filter((inv) => inv.dealerId === dealerId)
        : snap.salesInvoices;
      return list.map((inv) => {
        const d = snap.dealers.find((x) => x.id === inv.dealerId);
        const total = Number(inv.totalAmount ?? 0);
        const paid = Number(inv.paidAmount ?? 0);
        return {
          ...inv,
          subtotal: Number((inv as Record<string, unknown>).subtotal ?? total),
          discountAmount: Number((inv as Record<string, unknown>).discountAmount ?? 0),
          taxAmount: Number((inv as Record<string, unknown>).taxAmount ?? 0),
          totalAmount: total,
          paidAmount: paid,
          balanceAmount: Number(
            (inv as Record<string, unknown>).balanceAmount ?? Math.max(0, total - paid),
          ),
          status: (inv as Record<string, unknown>).status ?? inv.paymentStatus ?? 'UNPAID',
          salesOrder: (inv as Record<string, unknown>).salesOrder ?? null,
          dealer: (inv as Record<string, unknown>).dealer ?? {
            id: inv.dealerId,
            name: d?.name ?? 'Customer',
            shopName: d?.shopName ?? 'Customer',
            mobile: d?.mobile ?? '',
            gstin: d?.gstin ?? null,
          },
          items: Array.isArray((inv as Record<string, unknown>).items)
            ? (inv as Record<string, unknown>).items
            : [],
        };
      }) as unknown as T;
    }
    case '/purchases/bills':
      return snap.purchaseBills.map((b) => {
        const sup = snap.suppliers.find((x) => x.id === b.supplierId);
        const total = Number(b.totalAmount ?? 0);
        const paid = Number(b.paidAmount ?? 0);
        return {
          ...b,
          totalAmount: total,
          paidAmount: paid,
          supplierInvoiceNumber:
            (b as Record<string, unknown>).supplierInvoiceNumber ??
            (b as Record<string, unknown>).supplierBillNumber ??
            '',
          status: (b as Record<string, unknown>).status ?? b.paymentStatus ?? 'UNPAID',
          supplier: (b as Record<string, unknown>).supplier ?? {
            id: b.supplierId,
            name: sup?.name ?? 'Supplier',
          },
          items: Array.isArray((b as Record<string, unknown>).items)
            ? (b as Record<string, unknown>).items
            : [],
        };
      }) as unknown as T;
    case '/collections':
      return snap.payments as unknown as T;
    case '/inventory/stock': {
      const balances = snap.inventoryBalances.map((b) => {
        const product = snap.products.find((p) => p.id === b.productId);
        const godown = snap.godowns.find((g) => g.id === b.godownId);
        return {
          ...b,
          product: product ?? null,
          godown: godown ?? null,
        };
      });
      return balances as unknown as T;
    }
    case '/dashboard/summary': {
      const preset = (params.get('preset') || 'today') as string;
      const nowIso = new Date().toISOString();
      const totalSales = snap.salesInvoices.reduce(
        (sum, inv) => sum + Number(inv.totalAmount || 0),
        0,
      );
      const totalOrders = snap.salesOrders.reduce(
        (sum, ord) => sum + Number(ord.totalAmount || 0),
        0,
      );
      const totalPurchase = snap.purchaseBills.reduce(
        (sum, b) => sum + Number(b.totalAmount || 0),
        0,
      );
      const totalCollection = snap.payments.reduce(
        (sum, p) => sum + Number(p.amount || 0),
        0,
      );
      const dealerOutstanding = snap.dealers.reduce(
        (sum, d) => sum + Number(d.openingBalance || 0),
        0,
      );
      const supplierOutstanding = snap.suppliers.reduce(
        (sum, s) => sum + Number(s.openingBalance || 0),
        0,
      );
      const totalStockValue = snap.inventoryBalances.reduce(
        (sum, b) => sum + Number(b.quantity || 0) * Number(b.purchaseCost || 0),
        0,
      );
      const lowStockProductsCount = snap.products.filter(
        (p) => Number(p.currentStock || 0) <= Number(p.minStockLevel ?? 5),
      ).length;
      const pendingOrdersCount = snap.salesOrders.filter((o) =>
        ['PENDING', 'APPROVED', 'PARTIAL'].includes(String(o.status || '')),
      ).length;

      return {
        range: {
          preset,
          from: params.get('from') || nowIso,
          to: params.get('to') || nowIso,
        },
        kpis: {
          totalSales,
          totalOrders,
          totalPurchase,
          totalCollection,
          dealerOutstanding,
          supplierOutstanding,
          totalStockValue,
          lowStockProductsCount,
          nearExpiryProductsCount: 0,
          todayStaffAttendance: 0,
          totalActiveStaff: 0,
          staffCurrentlyOnDuty: 0,
          dealerVisitsCount: 0,
          pendingOrdersCount,
          pendingDeliveriesCount: 0,
        },
      } as unknown as T;
    }
    default:
      return null;
  }
}

export async function getDesktopSyncQueueMirror<T>(): Promise<T[] | null> {
  try {
    const state = await window.dgyardDesktop?.db?.getState();
    if (state && Array.isArray(state.queue)) {
      return state.queue as T[];
    }
  } catch {
    // ignore
  }
  return null;
}

export async function saveDesktopSyncQueueMirror(queue: unknown[]): Promise<void> {
  await idbSet(STORE_KV, 'sync_queue_v1', queue);
  try {
    await window.dgyardDesktop?.db?.setQueue(queue);
  } catch {
    // ignore
  }
}

export async function saveDesktopSyncMetaMirror(patch: Record<string, unknown>): Promise<void> {
  await idbSet(STORE_KV, 'sync_meta_v1', patch);
  try {
    await window.dgyardDesktop?.db?.setMeta(patch);
  } catch {
    // ignore
  }
}

export function getSnapshotCounts(): {
  products: number;
  dealers: number;
  suppliers: number;
  salesInvoices: number;
  salesOrders: number;
  purchaseBills: number;
  payments: number;
} {
  const s = memorySnapshot;
  return {
    products: s?.products.length ?? 0,
    dealers: s?.dealers.length ?? 0,
    suppliers: s?.suppliers.length ?? 0,
    salesInvoices: s?.salesInvoices.length ?? 0,
    salesOrders: s?.salesOrders.length ?? 0,
    purchaseBills: s?.purchaseBills.length ?? 0,
    payments: s?.payments.length ?? 0,
  };
}
