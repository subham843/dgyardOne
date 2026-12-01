export type AccountKind = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export interface AccountBalanceInput {
  id: string;
  code: string;
  name: string;
  type: AccountKind;
  totalDebit: number;
  totalCredit: number;
}

export interface TrialBalanceRow {
  id: string;
  code: string;
  name: string;
  type: AccountKind;
  debitBalance: number;
  creditBalance: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function isDebitNormalAccount(type: AccountKind): boolean {
  return type === 'ASSET' || type === 'EXPENSE';
}

export function buildTrialBalance(accounts: AccountBalanceInput[]): {
  rows: TrialBalanceRow[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
} {
  let totalDebit = 0;
  let totalCredit = 0;

  const rows: TrialBalanceRow[] = accounts
    .map((acc) => {
      const net = round2(acc.totalDebit - acc.totalCredit);
      const debitBalance = net > 0 ? net : 0;
      const creditBalance = net < 0 ? round2(-net) : 0;
      totalDebit = round2(totalDebit + debitBalance);
      totalCredit = round2(totalCredit + creditBalance);
      return {
        id: acc.id,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        debitBalance,
        creditBalance,
      };
    })
    .filter((r) => r.debitBalance > 0 || r.creditBalance > 0);

  return {
    rows,
    totalDebit,
    totalCredit,
    isBalanced: Math.abs(totalDebit - totalCredit) < 0.05,
  };
}

export function buildProfitAndLoss(accounts: AccountBalanceInput[]) {
  const incomeRows = accounts
    .filter((a) => a.type === 'INCOME')
    .map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      amount: round2(a.totalCredit - a.totalDebit),
    }))
    .filter((r) => r.amount !== 0);

  const expenseRows = accounts
    .filter((a) => a.type === 'EXPENSE')
    .map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      amount: round2(a.totalDebit - a.totalCredit),
    }))
    .filter((r) => r.amount !== 0);

  const totalIncome = round2(incomeRows.reduce((s, r) => s + r.amount, 0));
  const totalExpense = round2(expenseRows.reduce((s, r) => s + r.amount, 0));
  const netProfit = round2(totalIncome - totalExpense);

  return {
    incomeRows,
    expenseRows,
    totalIncome,
    totalExpense,
    netProfit,
  };
}

export function buildBalanceSheet(accounts: AccountBalanceInput[], netProfit: number) {
  const assetRows = accounts
    .filter((a) => a.type === 'ASSET')
    .map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      amount: round2(a.totalDebit - a.totalCredit),
    }))
    .filter((r) => r.amount !== 0);

  const liabilityRows = accounts
    .filter((a) => a.type === 'LIABILITY')
    .map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      amount: round2(a.totalCredit - a.totalDebit),
    }))
    .filter((r) => r.amount !== 0);

  const equityRows = accounts
    .filter((a) => a.type === 'EQUITY')
    .map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      amount: round2(a.totalCredit - a.totalDebit),
    }))
    .filter((r) => r.amount !== 0);

  const totalAssets = round2(assetRows.reduce((s, r) => s + r.amount, 0));
  const totalLiabilities = round2(liabilityRows.reduce((s, r) => s + r.amount, 0));
  const baseEquity = round2(equityRows.reduce((s, r) => s + r.amount, 0));
  const totalLiabilitiesAndEquity = round2(totalLiabilities + baseEquity + netProfit);

  return {
    assetRows,
    liabilityRows,
    equityRows,
    netProfit: round2(netProfit),
    totalAssets,
    totalLiabilities,
    baseEquity,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.05,
  };
}
