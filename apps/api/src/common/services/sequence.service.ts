import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export function formatSequenceNumber(prefix: string, seqNumber: number): string {
  return `${prefix}${String(seqNumber).padStart(5, '0')}`;
}

@Injectable()
export class SequenceService {
  /**
   * Atomically increments and returns the next unique document number inside an active transaction.
   */
  async nextNumber(
    tx: Prisma.TransactionClient,
    businessId: string,
    docType: string,
    defaultPrefix: string,
  ): Promise<string> {
    const seq = await tx.documentSequence.upsert({
      where: { businessId_docType: { businessId, docType } },
      update: { lastNumber: { increment: 1 } },
      create: {
        businessId,
        docType,
        prefix: defaultPrefix,
        lastNumber: 1,
      },
    });
    return formatSequenceNumber(seq.prefix, seq.lastNumber);
  }
}
