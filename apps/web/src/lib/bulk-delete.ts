'use client';

import { apiFetch } from './api-client';

export interface BulkDeleteResponse {
  deletedIds: string[];
  skipped: Array<{ id: string; reason: string }>;
}

export function toggleSelectedId(prev: string[], id: string): string[] {
  return prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
}

export function toggleSelectAllIds(prev: string[], visibleIds: string[]): string[] {
  if (visibleIds.length === 0) return [];
  const allSelected = visibleIds.every((id) => prev.includes(id));
  if (allSelected) {
    return prev.filter((id) => !visibleIds.includes(id));
  }
  return Array.from(new Set([...prev, ...visibleIds]));
}

export async function runBulkDeleteRequest(
  path: string,
  ids: string[],
  entityLabel: string,
): Promise<{ ok: boolean; notice: string | null; warning: string | null }> {
  if (ids.length === 0) {
    return { ok: false, notice: null, warning: null };
  }
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Delete ${ids.length} selected ${entityLabel}?`)
  ) {
    return { ok: false, notice: null, warning: null };
  }

  const res = await apiFetch<BulkDeleteResponse>(path, {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });

  const deletedCount = res.deletedIds.length;
  const skippedCount = res.skipped.length;
  const notice =
    deletedCount > 0 ? `Deleted ${deletedCount} ${entityLabel}.` : null;
  const warning =
    skippedCount > 0
      ? `${skippedCount} item(s) could not be deleted: ${res.skipped
          .slice(0, 2)
          .map((s) => s.reason)
          .join(' | ')}`
      : null;

  return { ok: true, notice, warning };
}
