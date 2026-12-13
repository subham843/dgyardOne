import { BadRequestException } from '@nestjs/common';

export interface FefoBatchCandidate {
  batchId: string;
  batchNumber: string;
  availableQty: number;
  expiryDate: Date | null;
  createdAt: Date;
}

export interface FefoAllocationLine {
  batchId: string;
  batchNumber: string;
  quantity: number;
  expiryDate: Date | null;
}

/**
 * Sorts batches by First Expiry, First Out (FEFO):
 * earliest non-null expiryDate first, then oldest createdAt.
 */
export function sortBatchesFefo<T extends FefoBatchCandidate>(batches: readonly T[]): T[] {
  return [...batches].sort((a, b) => {
    if (a.expiryDate && b.expiryDate) {
      const diff = a.expiryDate.getTime() - b.expiryDate.getTime();
      if (diff !== 0) return diff;
    } else if (a.expiryDate && !b.expiryDate) {
      return -1;
    } else if (!a.expiryDate && b.expiryDate) {
      return 1;
    }
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

/**
 * Computes deterministic FEFO batch allocations for a requested dispatch quantity.
 */
export function allocateFefoBatches(
  candidates: readonly FefoBatchCandidate[],
  requiredQty: number,
  allowNegativeStock = false,
): FefoAllocationLine[] {
  if (requiredQty <= 0) {
    throw new BadRequestException('Quantity must be greater than zero');
  }

  const sorted = sortBatchesFefo(candidates).filter((c) => c.availableQty > 0);
  const allocations: FefoAllocationLine[] = [];
  let remaining = requiredQty;

  for (const batch of sorted) {
    if (remaining <= 0) break;
    const take = Math.min(batch.availableQty, remaining);
    if (take > 0) {
      allocations.push({
        batchId: batch.batchId,
        batchNumber: batch.batchNumber,
        quantity: take,
        expiryDate: batch.expiryDate,
      });
      remaining -= take;
    }
  }

  if (remaining > 0) {
    if (!allowNegativeStock || candidates.length === 0) {
      const totalAvailable = candidates.reduce((s, c) => s + Math.max(0, c.availableQty), 0);
      throw new BadRequestException(
        `Insufficient stock (required: ${requiredQty}, available: ${totalAvailable}). Please add stock first.`,
      );
    }
    const fallback = sortBatchesFefo(candidates)[0];
    const existing = allocations.find((a) => a.batchId === fallback.batchId);
    if (existing) {
      existing.quantity += remaining;
    } else {
      allocations.push({
        batchId: fallback.batchId,
        batchNumber: fallback.batchNumber,
        quantity: remaining,
        expiryDate: fallback.expiryDate,
      });
    }
  }

  return allocations;
}
