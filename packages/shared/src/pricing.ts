export interface LineCalculationInput {
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
  taxPercent?: number;
  isGstApplicable?: boolean;
  isTaxInclusive?: boolean;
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
  const afterDiscount = round2(grossAmount - discountAmount);
  const taxableAmount =
    input.isTaxInclusive && taxPct > 0
      ? round2(afterDiscount / (1 + taxPct / 100))
      : afterDiscount;
  const taxAmount = input.isTaxInclusive
    ? round2(afterDiscount - taxableAmount)
    : round2((taxableAmount * taxPct) / 100);
  const netAmount = input.isTaxInclusive ? afterDiscount : round2(taxableAmount + taxAmount);

  return {
    grossAmount,
    discountAmount,
    taxableAmount,
    taxAmount,
    netAmount,
  };
}

export function applyBillDiscount(
  lines: Array<{ totals: LineCalculationResult; taxPercent: number }>,
  discountAmount: number,
  isTaxInclusive = false,
): LineCalculationResult[] {
  if (!Number.isFinite(discountAmount) || discountAmount < 0) {
    throw new Error('bill discount must be a non-negative number');
  }
  const discountBasis = (line: LineCalculationResult) =>
    isTaxInclusive ? line.netAmount : line.taxableAmount;
  const totalBasis = round2(lines.reduce((sum, line) => sum + discountBasis(line.totals), 0));
  if (discountAmount > totalBasis) {
    throw new Error('bill discount cannot exceed the bill amount before tax');
  }
  if (discountAmount === 0 || totalBasis === 0) return lines.map((line) => line.totals);

  let remaining = round2(discountAmount);
  return lines.map((line, index) => {
    const basis = discountBasis(line.totals);
    const allocatedDiscount =
      index === lines.length - 1
        ? remaining
        : Math.min(remaining, round2((discountAmount * basis) / totalBasis));
    remaining = round2(remaining - allocatedDiscount);
    const afterDiscount = round2(basis - allocatedDiscount);
    const taxPercent = line.taxPercent;
    const taxableAmount =
      isTaxInclusive && taxPercent > 0
        ? round2(afterDiscount / (1 + taxPercent / 100))
        : afterDiscount;
    const taxAmount = isTaxInclusive
      ? round2(afterDiscount - taxableAmount)
      : round2((taxableAmount * taxPercent) / 100);
    return {
      ...line.totals,
      discountAmount: round2(line.totals.discountAmount + allocatedDiscount),
      taxableAmount,
      taxAmount,
      netAmount: isTaxInclusive ? afterDiscount : round2(taxableAmount + taxAmount),
    };
  });
}
