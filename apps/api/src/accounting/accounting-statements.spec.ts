import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBalanceSheet,
  buildProfitAndLoss,
  buildTrialBalance,
  type AccountBalanceInput,
} from './accounting-statements';

describe('accounting-statements', () => {
  const sample: AccountBalanceInput[] = [
    { id: '1', code: '1001', name: 'Cash', type: 'ASSET', totalDebit: 15000, totalCredit: 3000 },
    { id: '2', code: '1100', name: 'Receivable', type: 'ASSET', totalDebit: 8000, totalCredit: 5000 },
    { id: '3', code: '2100', name: 'Payable', type: 'LIABILITY', totalDebit: 2000, totalCredit: 7000 },
    { id: '4', code: '4000', name: 'Sales', type: 'INCOME', totalDebit: 0, totalCredit: 13000 },
    { id: '5', code: '5100', name: 'Expenses', type: 'EXPENSE', totalDebit: 3000, totalCredit: 0 },
  ];

  it('builds balanced trial balance', () => {
    const tb = buildTrialBalance(sample);
    assert.equal(tb.totalDebit, 18000);
    assert.equal(tb.totalCredit, 18000);
    assert.equal(tb.isBalanced, true);
  });

  it('builds profit & loss and reconciling balance sheet', () => {
    const pnl = buildProfitAndLoss(sample);
    assert.equal(pnl.totalIncome, 13000);
    assert.equal(pnl.totalExpense, 3000);
    assert.equal(pnl.netProfit, 10000);

    const bs = buildBalanceSheet(sample, pnl.netProfit);
    assert.equal(bs.totalAssets, 15000);
    assert.equal(bs.totalLiabilities, 5000);
    assert.equal(bs.totalLiabilitiesAndEquity, 15000);
    assert.equal(bs.isBalanced, true);
  });
});
