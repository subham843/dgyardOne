import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBillDiscount, calculateLineTotals } from './pricing';

test('calculates tax-inclusive prices and applies bill discount before splitting tax', () => {
  const inclusive = calculateLineTotals({
    quantity: 1,
    unitPrice: 118,
    taxPercent: 18,
    isTaxInclusive: true,
  });
  assert.deepEqual(inclusive, {
    grossAmount: 118,
    discountAmount: 0,
    taxableAmount: 100,
    taxAmount: 18,
    netAmount: 118,
  });

  const [discounted] = applyBillDiscount(
    [{ totals: inclusive, taxPercent: 18 }],
    10,
    true,
  );
  assert.deepEqual(discounted, {
    grossAmount: 118,
    discountAmount: 10,
    taxableAmount: 91.53,
    taxAmount: 16.47,
    netAmount: 108,
  });
});

test('applies exclusive bill discounts to taxable value and recalculates tax', () => {
  const exclusive = calculateLineTotals({
    quantity: 1,
    unitPrice: 100,
    taxPercent: 18,
  });
  const [discounted] = applyBillDiscount([{ totals: exclusive, taxPercent: 18 }], 10);
  assert.deepEqual(discounted, {
    grossAmount: 100,
    discountAmount: 10,
    taxableAmount: 90,
    taxAmount: 16.2,
    netAmount: 106.2,
  });
});

test('rejects bill discounts above the pre-tax amount', () => {
  const line = calculateLineTotals({ quantity: 1, unitPrice: 100, taxPercent: 0 });
  assert.throws(() => applyBillDiscount([{ totals: line, taxPercent: 0 }], 101), /exceed/);
});
