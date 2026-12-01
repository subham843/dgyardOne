export interface DealerLedgerSourceItem {
  id: string;
  date: Date;
  docType: 'SALES_INVOICE' | 'PAYMENT' | 'CREDIT_NOTE';
  docNumber: string;
  reference?: string | null;
  amount: number;
}

export interface DealerLedgerRow {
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
 * Chronological Dealer Receivable Ledger.
 * Debit increases dealer receivable (Sales Invoice);
 * Credit reduces dealer receivable (Settled Payment / Credit Note).
 */
export function buildDealerLedger(
  openingBalance: number,
  items: DealerLedgerSourceItem[],
): { openingBalance: number; closingBalance: number; entries: DealerLedgerRow[] } {
  const sorted = [...items].sort((a, b) => a.date.getTime() - b.date.getTime());
  let running = round2(openingBalance);

  const entries: DealerLedgerRow[] = sorted.map((item) => {
    const debit = item.docType === 'SALES_INVOICE' ? round2(item.amount) : 0;
    const credit = item.docType !== 'SALES_INVOICE' ? round2(item.amount) : 0;
    running = round2(running + debit - credit);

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
