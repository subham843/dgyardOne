import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSupplierLedger } from './suppliers.ledger';

describe('buildSupplierLedger', () => {
  it('computes running payable balance across bills, returns, and payments', () => {
    const res = buildSupplierLedger(1000, [
      {
        id: '2',
        date: new Date('2026-11-05T10:00:00Z'),
        docType: 'SUPPLIER_PAYMENT',
        docNumber: 'SP-00001',
        amount: 1500,
      },
      {
        id: '1',
        date: new Date('2026-11-01T10:00:00Z'),
        docType: 'PURCHASE_BILL',
        docNumber: 'PB-00001',
        reference: 'INV-88',
        amount: 2500,
      },
      {
        id: '3',
        date: new Date('2026-11-06T10:00:00Z'),
        docType: 'PURCHASE_RETURN',
        docNumber: 'PR-00001',
        amount: 300,
      },
    ]);

    assert.equal(res.openingBalance, 1000);
    assert.equal(res.closingBalance, 1700);
    assert.equal(res.entries[0].runningBalance, 3500);
    assert.equal(res.entries[1].runningBalance, 2000);
    assert.equal(res.entries[2].runningBalance, 1700);
  });
});
