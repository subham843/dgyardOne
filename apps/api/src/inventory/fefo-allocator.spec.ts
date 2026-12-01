import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { allocateFefoBatches } from './fefo-allocator';

describe('allocateFefoBatches (FEFO)', () => {
  const batches = [
    {
      batchId: 'b-late',
      batchNumber: 'B-DEC',
      availableQty: 20,
      expiryDate: new Date('2027-12-01'),
      createdAt: new Date('2026-10-01'),
    },
    {
      batchId: 'b-early',
      batchNumber: 'B-JAN',
      availableQty: 8,
      expiryDate: new Date('2027-01-15'),
      createdAt: new Date('2026-11-01'),
    },
    {
      batchId: 'b-noexp',
      batchNumber: 'B-NONE',
      availableQty: 10,
      expiryDate: null,
      createdAt: new Date('2026-09-01'),
    },
  ];

  it('picks earliest expiring batch first and splits across next expiring batch', () => {
    const plan = allocateFefoBatches(batches, 15, false);
    assert.deepEqual(
      plan.map((p) => ({ batchNumber: p.batchNumber, quantity: p.quantity })),
      [
        { batchNumber: 'B-JAN', quantity: 8 },
        { batchNumber: 'B-DEC', quantity: 7 },
      ],
    );
  });

  it('throws when stock is insufficient and negative stock is disallowed', () => {
    assert.throws(() => allocateFefoBatches(batches, 50, false), /Insufficient stock/);
  });

  it('allows negative overflow onto earliest batch only when allowNegativeStock is true', () => {
    const plan = allocateFefoBatches(batches, 45, true);
    const total = plan.reduce((s, p) => s + p.quantity, 0);
    assert.equal(total, 45);
  });
});
