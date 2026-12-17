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
const USER_SESSION_LS_KEY = 'dgyard_user_session';

export function getActiveTenantScope(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(USER_SESSION_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { memberId?: string; business?: { id?: string } };
    if (parsed?.business?.id && parsed?.memberId) {
      return `${parsed.business.id}:${parsed.memberId}`;
    }
    return null;
  } catch {
    return null;
  }
}

function getScopedSnapshotKvKey(scope: string | null): string {
  return scope ? `${SNAPSHOT_KV_KEY}:${scope}` : SNAPSHOT_KV_KEY;
}

function getScopedCacheKey(path: string, scope: string): string {
  return `${scope}::${path}`;
}

function snapshotMatchesScope(snap: SyncPullSnapshot | null, scope: string | null): boolean {
  if (!snap || !scope) return false;
  const [bizId, memberId] = scope.split(':');
  const snapBizId = (snap.business as { id?: string } | undefined)?.id;
  if (snapBizId && snapBizId !== bizId) return false;
  const snapMemberId = (snap.user as { memberId?: string } | undefined)?.memberId;
  if (snapMemberId && snapMemberId !== memberId) return false;
  return Boolean(snapBizId || snapMemberId);
}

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
      const scope = getActiveTenantScope();
      const desktopDb = window.dgyardDesktop?.db;
      if (desktopDb) {
        const state = await desktopDb.getState();
        if (state.snapshot && snapshotMatchesScope(state.snapshot as unknown as SyncPullSnapshot, scope)) {
          memorySnapshot = state.snapshot as unknown as SyncPullSnapshot;
        }
        if (state.getCache && scope) {
          const scopePrefix = `${scope}::`;
          for (const [k, v] of Object.entries(state.getCache)) {
            if (k.startsWith(scopePrefix)) {
              memoryGetCache.set(k, v);
            }
          }
        }
      }

      if (!memorySnapshot && scope) {
        const idbSnapshot = await idbGet<SyncPullSnapshot>(STORE_KV, getScopedSnapshotKvKey(scope));
        if (idbSnapshot && snapshotMatchesScope(idbSnapshot, scope)) {
          memorySnapshot = idbSnapshot;
        }
      }

      if (scope) {
        const scopePrefix = `${scope}::`;
        const idbEntries = await idbGetAllEntries(STORE_GET_CACHE);
        for (const [k, v] of idbEntries) {
          if (k.startsWith(scopePrefix) && !memoryGetCache.has(k)) {
            memoryGetCache.set(k, v);
          }
        }
      }
      hydratedFromDesktopOrIdb = true;
    } catch {
      hydratedFromDesktopOrIdb = true;
    }
  })();

  return hydrationPromise;
}

export async function resetLocalBrowserCacheAndRehydrate(preserveOfflineAuth = true): Promise<void> {
  memoryGetCache.clear();
  memorySnapshot = null;
  hydratedFromDesktopOrIdb = false;
  hydrationPromise = null;
  await Promise.all([
    idbClearStore(STORE_KV),
    idbClearStore(STORE_GET_CACHE),
    ...(preserveOfflineAuth ? [] : [idbClearStore(STORE_AUTH)]),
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
  const scope = getActiveTenantScope();
  if (!scope) return null;
  const scopedKey = getScopedCacheKey(path, scope);
  if (memoryGetCache.has(scopedKey)) {
    return memoryGetCache.get(scopedKey) as T;
  }
  return null;
}

export async function setPersistentCachedGet(path: string, data: unknown): Promise<void> {
  const scope = getActiveTenantScope();
  if (!scope) return;
  const scopedKey = getScopedCacheKey(path, scope);
  memoryGetCache.set(scopedKey, data);
  await idbSet(STORE_GET_CACHE, scopedKey, data);
  try {
    await window.dgyardDesktop?.db?.setCacheEntry(scopedKey, data);
  } catch {
    // Non-fatal
  }
}

export function getLocalSnapshot(): SyncPullSnapshot | null {
  const scope = getActiveTenantScope();
  return snapshotMatchesScope(memorySnapshot, scope) ? memorySnapshot : null;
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
  const scope = getActiveTenantScope();
  const prevMatches = snapshotMatchesScope(memorySnapshot, scope);
  const replace = incoming.isFullSync || !memorySnapshot || !prevMatches;
  const prev = prevMatches ? memorySnapshot : null;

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
  await idbSet(STORE_KV, getScopedSnapshotKvKey(scope), merged);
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

  const snap = getLocalSnapshot();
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
    case '/khata/summary': {
      const biz = (snap.business || {}) as Record<string, unknown>;
      const dueDays = Number(biz.defaultDueDays ?? 30);
      const nowMs = Date.now();
      const cachedSummary = getPersistentCachedGet<Record<string, unknown>>('/khata/summary');
      const cachedEntries = Array.isArray(cachedSummary?.entries) ? cachedSummary.entries : [];

      const dealers = snap.dealers
        .filter((d) => d.isActive !== false)
        .map((d) => {
          const opening = Number(d.openingBalance ?? 0);
          const invs = snap.salesInvoices.filter((i) => i.dealerId === d.id && i.status !== 'CANCELLED');
          const billed = invs.reduce((s, i) => s + Number(i.totalAmount ?? 0), 0);
          const paid = snap.payments
            .filter((p) => p.dealerId === d.id)
            .reduce((s, p) => s + Number(p.amount ?? 0), 0);
          const netBalance = Number((opening + billed - paid).toFixed(2));
          let overdueAmount = 0;
          let maxOverdueDays = 0;
          for (const inv of invs) {
            const bal = Math.max(0, Number(inv.totalAmount ?? 0) - Number(inv.paidAmount ?? 0));
            if (bal <= 0.01) continue;
            const dueMs = inv.dueDate
              ? new Date(String(inv.dueDate)).getTime()
              : new Date(String(inv.invoiceDate || Date.now())).getTime() + dueDays * 86400_000;
            const days = Math.floor((nowMs - dueMs) / 86400_000);
            if (days > 0) {
              overdueAmount += bal;
              if (days > maxOverdueDays) maxOverdueDays = days;
            }
          }
          return {
            ...d,
            openingBalance: opening,
            creditLimit: Number(d.creditLimit ?? 0),
            netBalance,
            overdueAmount: Number(overdueAmount.toFixed(2)),
            maxOverdueDays,
          };
        });

      const suppliers = snap.suppliers
        .filter((s) => s.isActive !== false)
        .map((s) => {
          const opening = Number(s.openingBalance ?? 0);
          const billed = snap.purchaseBills
            .filter((b) => b.supplierId === s.id && b.status !== 'CANCELLED')
            .reduce((acc, b) => acc + Number(b.totalAmount ?? 0), 0);
          return {
            ...s,
            openingBalance: opening,
            netPayable: Number((opening + billed).toFixed(2)),
          };
        });

      return {
        business: biz,
        totals: {
          youWillGet: Number(
            dealers.filter((d) => d.netBalance > 0).reduce((s, d) => s + d.netBalance, 0).toFixed(2),
          ),
          youWillGive: Number(
            suppliers.filter((s) => s.netPayable > 0).reduce((s, x) => s + x.netPayable, 0).toFixed(2),
          ),
        },
        dealers,
        suppliers,
        entries: cachedEntries,
        reminderLogs: Array.isArray(cachedSummary?.reminderLogs) ? cachedSummary.reminderLogs : [],
      } as unknown as T;
    }
    case '/accounting/day-book': {
      const fromStr = params.get('from');
      const toStr = params.get('to');
      const typeFilter = (params.get('voucherType') || 'ALL').toUpperCase();
      const fromMs = fromStr ? new Date(`${fromStr}T00:00:00`).getTime() : 0;
      const toMs = toStr ? new Date(`${toStr}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;
      const inRange = (d: unknown) => {
        const ms = new Date(String(d || '')).getTime();
        return Number.isFinite(ms) && ms >= fromMs && ms <= toMs;
      };

      const rows: Array<Record<string, unknown>> = [];
      if (typeFilter === 'ALL' || typeFilter === 'SALES') {
        for (const s of snap.salesInvoices) {
          if (s.status === 'CANCELLED' || !inRange(s.invoiceDate)) continue;
          const dealer = snap.dealers.find((d) => d.id === s.dealerId);
          const amt = Number(s.totalAmount ?? 0);
          rows.push({
            id: `sale-${s.id}`,
            date: String(s.invoiceDate || ''),
            voucherNo: String(s.invoiceNumber || ''),
            voucherType: 'SALES',
            partyOrLedger: String(dealer?.shopName || dealer?.name || 'Customer'),
            narration: s.isGstInvoice !== false ? 'GST Tax Invoice' : 'Bill of Supply',
            debitAmount: amt,
            creditAmount: 0,
            amount: amt,
          });
        }
      }
      if (typeFilter === 'ALL' || typeFilter === 'PURCHASE') {
        for (const p of snap.purchaseBills) {
          if (p.status === 'CANCELLED' || !inRange(p.purchaseDate)) continue;
          const sup = snap.suppliers.find((x) => x.id === p.supplierId);
          const amt = Number(p.totalAmount ?? 0);
          rows.push({
            id: `pur-${p.id}`,
            date: String(p.purchaseDate || ''),
            voucherNo: String(p.billNumber || ''),
            voucherType: 'PURCHASE',
            partyOrLedger: String(sup?.name || 'Supplier'),
            narration: `Supplier Inv: ${String(p.supplierInvoiceNumber || '')}`,
            debitAmount: 0,
            creditAmount: amt,
            amount: amt,
          });
        }
      }
      if (typeFilter === 'ALL' || typeFilter === 'RECEIPT') {
        for (const r of snap.payments) {
          if (!inRange(r.paymentDate)) continue;
          const dealer = snap.dealers.find((d) => d.id === r.dealerId);
          const amt = Number(r.amount ?? 0);
          rows.push({
            id: `rcpt-${r.id}`,
            date: String(r.paymentDate || ''),
            voucherNo: String(r.receiptNumber || ''),
            voucherType: 'RECEIPT',
            partyOrLedger: String(dealer?.shopName || dealer?.name || 'Customer'),
            narration: String(r.remarks || `Receipt (${String(r.paymentMode || 'CASH')})`),
            debitAmount: amt,
            creditAmount: 0,
            amount: amt,
            mode: String(r.paymentMode || 'CASH'),
          });
        }
      }

      const filtered = search
        ? rows.filter((r) =>
            `${r.voucherNo || ''} ${r.partyOrLedger || ''} ${r.narration || ''}`
              .toLowerCase()
              .includes(search),
          )
        : rows;
      filtered.sort(
        (a, b) => new Date(String(b.date)).getTime() - new Date(String(a.date)).getTime(),
      );
      const sumType = (t: string) =>
        Number(
          filtered
            .filter((r) => r.voucherType === t)
            .reduce((acc, r) => acc + Number(r.amount || 0), 0)
            .toFixed(2),
        );

      return {
        rows: filtered,
        summary: {
          count: filtered.length,
          totalSales: sumType('SALES'),
          totalPurchases: sumType('PURCHASE'),
          totalReceipts: sumType('RECEIPT'),
          totalPayments: 0,
          totalExpenses: 0,
          totalKhata: 0,
        },
      } as unknown as T;
    }
    case '/accounting/ageing': {
      const biz = (snap.business || {}) as Record<string, unknown>;
      const dueDays = Number(biz.defaultDueDays ?? 30);
      const annualInterestPct = Number(biz.overdueInterestPercent ?? 0);
      const asOfStr = params.get('asOf');
      const asOfDate = asOfStr ? new Date(`${asOfStr}T23:59:59.999`) : new Date();
      const asOfMs = asOfDate.getTime();
      const mode = (params.get('type') || 'ALL').toUpperCase();

      const buildRow = (
        id: string,
        billNo: string,
        billDateRaw: unknown,
        dueDateRaw: unknown,
        partyId: string,
        partyName: string,
        mobile: string,
        total: number,
        paid: number,
        kind: 'RECEIVABLE' | 'PAYABLE',
      ) => {
        const pending = Number(Math.max(0, total - paid).toFixed(2));
        if (pending <= 0.01) return null;
        const billDate = new Date(String(billDateRaw || Date.now()));
        const effectiveDue = dueDateRaw
          ? new Date(String(dueDateRaw))
          : new Date(billDate.getTime() + dueDays * 86400_000);
        const overdueDays = Math.floor((asOfMs - effectiveDue.getTime()) / 86400_000);
        const bucket =
          overdueDays <= 0
            ? 'NOT_DUE'
            : overdueDays <= 30
              ? '0_30'
              : overdueDays <= 60
                ? '31_60'
                : overdueDays <= 90
                  ? '61_90'
                  : '90_PLUS';
        const interestAccrued =
          kind === 'RECEIVABLE' && overdueDays > 0 && annualInterestPct > 0
            ? Number(((pending * annualInterestPct * overdueDays) / (365 * 100)).toFixed(2))
            : 0;
        return {
          id,
          kind,
          billNo,
          billDate: billDate.toISOString(),
          dueDate: effectiveDue.toISOString(),
          partyId,
          partyName,
          mobile,
          totalAmount: total,
          pendingAmount: pending,
          overdueDays: Math.max(0, overdueDays),
          bucket,
          interestAccrued,
        };
      };

      const receivables =
        mode === 'ALL' || mode === 'RECEIVABLE'
          ? snap.salesInvoices
              .filter((i) => i.status !== 'CANCELLED')
              .map((inv) => {
                const d = snap.dealers.find((x) => x.id === inv.dealerId);
                return buildRow(
                  inv.id,
                  String(inv.invoiceNumber || ''),
                  inv.invoiceDate,
                  inv.dueDate,
                  String(inv.dealerId || ''),
                  String(d?.shopName || d?.name || 'Customer'),
                  String(d?.mobile || ''),
                  Number(inv.totalAmount ?? 0),
                  Number(inv.paidAmount ?? 0),
                  'RECEIVABLE',
                );
              })
              .filter((x): x is NonNullable<typeof x> => x !== null)
          : [];

      const payables =
        mode === 'ALL' || mode === 'PAYABLE'
          ? snap.purchaseBills
              .filter((b) => b.status !== 'CANCELLED')
              .map((pb) => {
                const s = snap.suppliers.find((x) => x.id === pb.supplierId);
                return buildRow(
                  pb.id,
                  String(pb.billNumber || ''),
                  pb.purchaseDate,
                  pb.dueDate,
                  String(pb.supplierId || ''),
                  String(s?.name || 'Supplier'),
                  String(s?.mobile || ''),
                  Number(pb.totalAmount ?? 0),
                  Number(pb.paidAmount ?? 0),
                  'PAYABLE',
                );
              })
              .filter((x): x is NonNullable<typeof x> => x !== null)
          : [];

      const summarize = (list: typeof receivables) => {
        let notDue = 0;
        let b0 = 0;
        let b31 = 0;
        let b61 = 0;
        let b90 = 0;
        let totalPending = 0;
        let totalInterest = 0;
        for (const r of list) {
          totalPending += r.pendingAmount;
          totalInterest += r.interestAccrued;
          if (r.bucket === 'NOT_DUE') notDue += r.pendingAmount;
          else if (r.bucket === '0_30') b0 += r.pendingAmount;
          else if (r.bucket === '31_60') b31 += r.pendingAmount;
          else if (r.bucket === '61_90') b61 += r.pendingAmount;
          else b90 += r.pendingAmount;
        }
        return {
          notDue: Number(notDue.toFixed(2)),
          bucket0_30: Number(b0.toFixed(2)),
          bucket31_60: Number(b31.toFixed(2)),
          bucket61_90: Number(b61.toFixed(2)),
          bucket90Plus: Number(b90.toFixed(2)),
          totalPending: Number(totalPending.toFixed(2)),
          totalInterest: Number(totalInterest.toFixed(2)),
        };
      };

      return {
        asOf: asOfDate.toISOString(),
        defaultDueDays: dueDays,
        annualInterestPercent: annualInterestPct,
        receivableSummary: summarize(receivables),
        payableSummary: summarize(payables),
        receivables,
        payables,
      } as unknown as T;
    }
    case '/accounting/cost-centres':
      return (getPersistentCachedGet<unknown[]>('/accounting/cost-centres') ?? []) as unknown as T;
    case '/accounting/cost-centres/pnl': {
      const centres = getPersistentCachedGet<Array<Record<string, unknown>>>('/accounting/cost-centres') ?? [];
      return centres.map((cc) => {
        const rev = snap.salesInvoices
          .filter((i) => i.costCentreId === cc.id && i.status !== 'CANCELLED')
          .reduce((s, i) => s + Number(i.subtotal ?? i.totalAmount ?? 0) - Number(i.discountAmount ?? 0), 0);
        const dir = snap.purchaseBills
          .filter((p) => p.costCentreId === cc.id && p.status !== 'CANCELLED')
          .reduce((s, p) => s + Number(p.subtotal ?? p.totalAmount ?? 0), 0);
        return {
          ...cc,
          revenue: Number(rev.toFixed(2)),
          directPurchases: Number(dir.toFixed(2)),
          expenses: 0,
          netProfit: Number((rev - dir).toFixed(2)),
        };
      }) as unknown as T;
    }
    case '/sales/coupons':
      return (getPersistentCachedGet<unknown[]>('/sales/coupons') ?? []) as unknown as T;
    case '/sales/recurring':
      return (getPersistentCachedGet<unknown[]>('/sales/recurring') ?? []) as unknown as T;
    case '/reports/gst/gstr3b': {
      const biz = (snap.business || {}) as Record<string, unknown>;
      const fromStr = params.get('from');
      const toStr = params.get('to');
      const fromMs = fromStr ? new Date(`${fromStr}T00:00:00`).getTime() : 0;
      const toMs = toStr ? new Date(`${toStr}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;
      const inRange = (d: unknown) => {
        const ms = new Date(String(d || '')).getTime();
        return Number.isFinite(ms) && ms >= fromMs && ms <= toMs;
      };
      let outwardTaxable = 0;
      let outwardGst = 0;
      let exemptOrNil = 0;
      let outwardRcm = 0;
      for (const inv of snap.salesInvoices) {
        if (inv.status === 'CANCELLED' || !inRange(inv.invoiceDate)) continue;
        const taxable = Math.max(0, Number(inv.subtotal ?? inv.totalAmount ?? 0) - Number(inv.discountAmount ?? 0));
        if (inv.isGstInvoice !== false) {
          outwardTaxable += taxable;
          outwardGst += Number(inv.taxAmount ?? 0);
        } else {
          exemptOrNil += taxable;
        }
        if (inv.isReverseCharge) outwardRcm += Number(inv.rcmTaxAmount ?? 0);
      }
      const purItc = snap.purchaseBills
        .filter((b) => b.status !== 'CANCELLED' && inRange(b.purchaseDate))
        .reduce((s, b) => s + Number(b.taxAmount ?? 0), 0);
      const purRcm = snap.purchaseBills
        .filter((b) => b.status !== 'CANCELLED' && inRange(b.purchaseDate) && b.isReverseCharge)
        .reduce((s, b) => s + Number(b.rcmTaxAmount ?? 0), 0);
      const rcmLiab = Number((outwardRcm + purRcm).toFixed(2));
      const netCashPayable = Math.max(0, outwardGst - purItc) + rcmLiab;
      const carryFwd = Math.max(0, purItc - outwardGst);
      const compRate = Number(biz.compositionRatePercent ?? 1);
      const compTurn = outwardTaxable + exemptOrNil;
      return {
        gstin: String(biz.gstin || ''),
        legalName: String(biz.legalName || biz.name || ''),
        gstScheme: String(biz.gstScheme || 'REGULAR'),
        compositionRatePercent: compRate,
        table3_1: {
          outwardTaxableSupplies: Number(outwardTaxable.toFixed(2)),
          outwardTaxTotal: Number(outwardGst.toFixed(2)),
          outwardCgst: Number((outwardGst / 2).toFixed(2)),
          outwardSgst: Number((outwardGst / 2).toFixed(2)),
          exemptZeroRatedSupplies: Number(exemptOrNil.toFixed(2)),
          inwardRcmLiability: rcmLiab,
        },
        table4_itc: {
          purchaseInputTax: Number(purItc.toFixed(2)),
          expenseInputTax: 0,
          itcReversedReturns: 0,
          netEligibleItc: Number(purItc.toFixed(2)),
          itcCgst: Number((purItc / 2).toFixed(2)),
          itcSgst: Number((purItc / 2).toFixed(2)),
        },
        taxPayable: {
          netCashGstPayable: Number(netCashPayable.toFixed(2)),
          itcCarryForward: Number(carryFwd.toFixed(2)),
          compositionTurnover: Number(compTurn.toFixed(2)),
          compositionTaxPayable: Number(((compTurn * compRate) / 100).toFixed(2)),
        },
      } as unknown as T;
    }
    case '/reports/profit-margins': {
      const stockValuation = snap.products
        .map((p) => {
          const qty = snap.inventoryBalances
            .filter((b) => b.productId === p.id)
            .reduce((s, b) => s + Number(b.quantity ?? 0), 0);
          const costVal = Number((qty * Number(p.purchasePrice ?? 0)).toFixed(2));
          const retVal = Number((qty * Number(p.sellingPrice ?? 0)).toFixed(2));
          return {
            productId: p.id,
            name: String(p.name || ''),
            sku: String(p.sku || ''),
            currentStock: qty,
            costValuation: costVal,
            retailValuation: retVal,
          };
        })
        .filter((x) => x.currentStock > 0)
        .sort((a, b) => b.costValuation - a.costValuation);
      const totalStockCostValue = stockValuation.reduce((s, r) => s + r.costValuation, 0);
      return {
        summary: {
          totalRevenue: 0,
          totalCost: 0,
          totalGrossProfit: 0,
          overallMarginPct: 0,
          totalStockCostValue: Number(totalStockCostValue.toFixed(2)),
        },
        itemMargins: [],
        partyMargins: [],
        stockValuation,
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
