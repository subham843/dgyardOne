export interface LineCalculationInput {
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
  taxPercent?: number;
  isGstApplicable?: boolean;
}

export interface LineCalculationResult {
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  netAmount: number;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Deterministic 2-decimal line calculation shared across UI previews and server validation.
 */
export function calculateLineTotals(input: LineCalculationInput): LineCalculationResult {
  if (input.quantity < 0 || input.unitPrice < 0) {
    throw new Error('Quantity and unitPrice must be non-negative');
  }
  const discountPct = input.discountPercent ?? 0;
  if (discountPct < 0 || discountPct > 100) {
    throw new Error('discountPercent must be between 0 and 100');
  }
  const taxPct = input.isGstApplicable === false ? 0 : (input.taxPercent ?? 0);
  if (taxPct < 0 || taxPct > 100) {
    throw new Error('taxPercent must be between 0 and 100');
  }

  const grossAmount = round2(input.quantity * input.unitPrice);
  const discountAmount = round2((grossAmount * discountPct) / 100);
  const taxableAmount = round2(grossAmount - discountAmount);
  const taxAmount = round2((taxableAmount * taxPct) / 100);
  const netAmount = round2(taxableAmount + taxAmount);

  return {
    grossAmount,
    discountAmount,
    taxableAmount,
    taxAmount,
    netAmount,
  };
}
