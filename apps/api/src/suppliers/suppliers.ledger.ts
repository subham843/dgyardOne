export interface LedgerSourceItem {
  id: string;
  date: Date;
  docType: 'PURCHASE_BILL' | 'PURCHASE_RETURN' | 'SUPPLIER_PAYMENT';
  docNumber: string;
  reference?: string | null;
  amount: number;
}

export interface SupplierLedgerRow {
  id: string;
  date: string;
  docType: string;
  docNumber: string;
  reference: string | null;
  debit: number;
  credit: number;
  runningBalance: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Builds chronological supplier ledger entries.
 * Credit increases supplier payable (bills); Debit reduces payable (returns/payments).
 */
export function buildSupplierLedger(
  openingBalance: number,
  items: LedgerSourceItem[],
): { openingBalance: number; closingBalance: number; entries: SupplierLedgerRow[] } {
  const sorted = [...items].sort((a, b) => a.date.getTime() - b.date.getTime());
  let running = round2(openingBalance);

  const entries: SupplierLedgerRow[] = sorted.map((item) => {
    const credit = item.docType === 'PURCHASE_BILL' ? round2(item.amount) : 0;
    const debit = item.docType !== 'PURCHASE_BILL' ? round2(item.amount) : 0;
    running = round2(running + credit - debit);

    return {
      id: item.id,
      date: item.date.toISOString(),
      docType: item.docType,
      docNumber: item.docNumber,
      reference: item.reference ?? null,
      debit,
      credit,
      runningBalance: running,
    };
  });

  return {
    openingBalance: round2(openingBalance),
    closingBalance: running,
    entries,
  };
}
