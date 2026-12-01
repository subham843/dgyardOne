import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDealerLedger } from './dealer-ledger';

describe('buildDealerLedger', () => {
  it('computes running receivable balance across invoices, payments, and credit notes', () => {
    const res = buildDealerLedger(500, [
      {
        id: 'inv-1',
        date: new Date('2026-11-01T10:00:00Z'),
        docType: 'SALES_INVOICE',
        docNumber: 'INV-00001',
        amount: 2000,
      },
      {
        id: 'pay-1',
        date: new Date('2026-11-02T10:00:00Z'),
        docType: 'PAYMENT',
        docNumber: 'RCP-00001',
        reference: 'UPI',
        amount: 1200,
      },
      {
        id: 'cn-1',
        date: new Date('2026-11-03T10:00:00Z'),
        docType: 'CREDIT_NOTE',
        docNumber: 'CN-00001',
        amount: 300,
      },
    ]);

    assert.equal(res.openingBalance, 500);
    assert.equal(res.closingBalance, 1000);
    assert.equal(res.entries[0].runningBalance, 2500);
    assert.equal(res.entries[1].runningBalance, 1300);
    assert.equal(res.entries[2].runningBalance, 1000);
  });
});
