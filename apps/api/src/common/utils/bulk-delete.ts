export interface BulkDeleteResult {
  deletedIds: string[];
  skipped: Array<{ id: string; reason: string }>;
}

/**
 * Deletes records sequentially using their individual relational-integrity delete helper,
 * collecting cleanly deleted IDs and per-record skip reasons (e.g. active FK references).
 */
export async function executeBulkDelete(
  ids: string[],
  deleteOne: (id: string) => Promise<unknown>,
): Promise<BulkDeleteResult> {
  const deletedIds: string[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  for (const id of Array.from(new Set(ids))) {
    try {
      await deleteOne(id);
      deletedIds.push(id);
    } catch (err) {
      skipped.push({
        id,
        reason: err instanceof Error ? err.message : 'Cannot delete record',
      });
    }
  }
  return { deletedIds, skipped };
}
