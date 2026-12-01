export function parseSinceTimestamp(since?: string): Date | null {
  if (!since || !since.trim()) return null;
  const parsed = new Date(since.trim());
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

const ID_KEYS = [
  'dealerId',
  'supplierId',
  'productId',
  'salesOrderId',
  'salesInvoiceId',
  'purchaseBillId',
  'companyId',
  'brandId',
  'categoryId',
  'unitId',
  'branchId',
  'godownId',
];

export function remapLocalIdsInPayload<T extends Record<string, unknown>>(
  payload: T,
  idMap: Record<string, string>,
): T {
  const clone: Record<string, unknown> = { ...payload };

  for (const key of ID_KEYS) {
    const val = clone[key];
    if (typeof val === 'string' && idMap[val]) {
      clone[key] = idMap[val];
    }
  }

  for (const listKey of ['items', 'allocations'] as const) {
    const arr = clone[listKey];
    if (Array.isArray(arr)) {
      clone[listKey] = arr.map((entry) => {
        if (!entry || typeof entry !== 'object') return entry;
        const item = { ...(entry as Record<string, unknown>) };
        for (const key of ID_KEYS) {
          const val = item[key];
          if (typeof val === 'string' && idMap[val]) {
            item[key] = idMap[val];
          }
        }
        return item;
      });
    }
  }

  return clone as T;
}

export function normalizeSyncErrorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const response = (err as { response?: unknown }).response;
    if (response && typeof response === 'object' && 'message' in response) {
      const m = (response as { message?: string | string[] }).message;
      if (Array.isArray(m)) return m.join(', ');
      if (typeof m === 'string') return m;
    }
  }
  if (err instanceof Error) {
    const msg = err.message || '';
    if (msg.includes('prisma.') && msg.includes('invocation:')) {
      const lastMeaningful = msg
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .pop();
      return lastMeaningful ? `Unable to sync entry (${lastMeaningful.slice(0, 140)})` : 'Unable to sync entry';
    }
    return msg;
  }
  return 'Sync processing error';
}
