'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PERMISSIONS } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { TallyLedgerView } from '@/components/TallyLedgerView';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { downloadCsv } from '@/lib/export-utils';
import { triggerCleanPrint } from '@/lib/invoice-print';
import { deriveTallyParticulars, formatTallyVoucherType } from '@/lib/ledger-print';
import { handleTallyEnter } from '@/lib/tally-keyboard';

type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

interface ChartAccount {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  isSystem: boolean;
  totalDebit: number;
  totalCredit: number;
  balance: number;
  balanceSide: 'DR' | 'CR';
}

interface TrialBalanceRes {
  rows: Array<{
    id: string;
    code: string;
    name: string;
    type: AccountType;
    debitBalance: number;
    creditBalance: number;
  }>;
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
}

interface ProfitLossRes {
  incomeRows: Array<{ id: string; code: string; name: string; amount: number }>;
  expenseRows: Array<{ id: string; code: string; name: string; amount: number }>;
  totalIncome: number;
  totalExpense: number;
  netProfit: number;
}

interface BalanceSheetRes {
  assetRows: Array<{ id: string; code: string; name: string; amount: number }>;
  liabilityRows: Array<{ id: string; code: string; name: string; amount: number }>;
  equityRows: Array<{ id: string; code: string; name: string; amount: number }>;
  netProfit: number;
  totalAssets: number;
  totalLiabilities: number;
  baseEquity: number;
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
}

interface LedgerRes {
  account: { id: string; code: string; name: string; type: AccountType; normalSide: 'DR' | 'CR' };
  openingBalance: number;
  closingBalance: number;
  totalDebit: number;
  totalCredit: number;
  entries: Array<{
    id: string;
    entryNumber: string;
    entryDate: string;
    referenceType: string | null;
    narration: string | null;
    memo: string | null;
    debit: number;
    credit: number;
    runningBalance: number;
  }>;
}

interface JournalRow {
  id: string;
  entryNumber: string;
  entryDate: string;
  referenceType: string | null;
  narration: string | null;
  totalDebit: number;
  totalCredit: number;
  lines: Array<{
    id: string;
    debit: number;
    credit: number;
    account: { code: string; name: string };
  }>;
}

interface BankAccRow {
  id: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string | null;
  openingBalance: number;
}

interface BankReconRes {
  account: BankAccRow;
  summary: {
    totalTransactions: number;
    reconciledCount: number;
    unreconciledCount: number;
    statementBalance: number;
  };
  transactions: Array<{
    id: string;
    txnDate: string;
    amount: number;
    txnType: string;
    referenceNo: string | null;
    isReconciled: boolean;
  }>;
}

type AccTab =
  | 'pnl'
  | 'balance'
  | 'trial'
  | 'daybook'
  | 'ageing'
  | 'vouchers'
  | 'costcentres'
  | 'cashbank'
  | 'reconcile'
  | 'fiscal'
  | 'ledger'
  | 'journals'
  | 'coa';
const todayStr = () => new Date().toISOString().slice(0, 10);

interface FiscalYearRow {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  isClosed: boolean;
  closedAt: string | null;
}

export default function AccountsPage() {
  const { user } = useAuth();
  const canManage = user?.permissions.includes(PERMISSIONS.ACCOUNTING_MANAGE) ?? false;

  const [tab, setTab] = useState<AccTab>('pnl');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayStr());
  const [accounts, setAccounts] = useState<ChartAccount[]>([]);
  const [trial, setTrial] = useState<TrialBalanceRes | null>(null);
  const [pnl, setPnl] = useState<ProfitLossRes | null>(null);
  const [balanceSheet, setBalanceSheet] = useState<BalanceSheetRes | null>(null);
  const [cashBook, setCashBook] = useState<LedgerRes | null>(null);
  const [bankBook, setBankBook] = useState<LedgerRes | null>(null);
  const [bookChoice, setBookChoice] = useState<'cash' | 'bank'>('cash');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [accountLedger, setAccountLedger] = useState<LedgerRes | null>(null);
  const [journals, setJournals] = useState<JournalRow[]>([]);
  const [banks, setBanks] = useState<BankAccRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Manual Journal Voucher (F7)
  const [jvDate, setJvDate] = useState(todayStr());
  const [jvNarration, setJvNarration] = useState('');
  const [jvLines, setJvLines] = useState<
    Array<{ accountId: string; side: 'DR' | 'CR'; amount: string; memo: string }>
  >([
    { accountId: '', side: 'DR', amount: '', memo: '' },
    { accountId: '', side: 'CR', amount: '', memo: '' },
  ]);

  // New Account form
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<AccountType>('EXPENSE');

  // New Bank form
  const [bankName, setBankName] = useState('');
  const [bankAccNo, setBankAccNo] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');

  // Bank Reconciliation state
  const [reconBankId, setReconBankId] = useState('');
  const [reconData, setReconData] = useState<BankReconRes | null>(null);
  const [reconCsvText, setReconCsvText] = useState('');
  const [reconLoading, setReconLoading] = useState(false);

  // Fiscal Year Closing state
  const [fiscalYears, setFiscalYears] = useState<FiscalYearRow[]>([]);
  // Day Book, Ageing, Contra/Party Notes & Cost Centres
  const [dayBook, setDayBook] = useState<{
    rows: Array<{
      id: string;
      date: string;
      voucherNo: string;
      voucherType: string;
      partyOrLedger: string;
      narration: string;
      debitAmount: number;
      creditAmount: number;
      amount: number;
      mode?: string;
      costCentre?: string | null;
    }>;
    summary: Record<string, number>;
  } | null>(null);
  const [dayType, setDayType] = useState('ALL');
  const [daySearch, setDaySearch] = useState('');
  const [ageingData, setAgeingData] = useState<{
    defaultDueDays: number;
    annualInterestPercent: number;
    receivableSummary: Record<string, number>;
    payableSummary: Record<string, number>;
    receivables: Array<Record<string, unknown>>;
    payables: Array<Record<string, unknown>>;
  } | null>(null);
  const [ageingKind, setAgeingKind] = useState<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  const [costCentres, setCostCentres] = useState<
    Array<{ id: string; code: string; name: string; revenue: number; directPurchases: number; expenses: number; netProfit: number }>
  >([]);
  const [ccForm, setCcForm] = useState({ code: '', name: '', description: '' });
  const [contraForm, setContraForm] = useState({
    entryDate: todayStr(),
    fromAccount: 'CASH' as 'CASH' | 'BANK',
    toAccount: 'BANK' as 'CASH' | 'BANK',
    amount: '',
    narration: '',
    costCentreId: '',
  });
  const [noteForm, setNoteForm] = useState({
    noteType: 'DEBIT_NOTE' as 'DEBIT_NOTE' | 'CREDIT_NOTE',
    partyType: 'DEALER' as 'DEALER' | 'SUPPLIER',
    partyId: '',
    entryDate: todayStr(),
    taxableAmount: '',
    taxAmount: '0',
    narration: '',
    costCentreId: '',
  });
  const [partyDealers, setPartyDealers] = useState<Array<{ id: string; shopName: string; name: string }>>([]);
  const [partySuppliers, setPartySuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [fyForm, setFyForm] = useState(() => {
    const y = new Date().getFullYear();
    const startYear = new Date().getMonth() >= 3 ? y : y - 1;
    return {
      label: `FY ${startYear}-${String(startYear + 1).slice(-2)}`,
      startDate: `${startYear}-04-01`,
      endDate: `${startYear + 1}-03-31`,
      nextLabel: `FY ${startYear + 1}-${String(startYear + 2).slice(-2)}`,
      nextStartDate: `${startYear + 1}-04-01`,
      nextEndDate: `${startYear + 2}-03-31`,
      resetVoucherNumbers: true,
    };
  });
  const [fyClosingBusy, setFyClosingBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const qStr = qs.toString() ? `?${qs.toString()}` : '';

      const [accs, tb, pl, bs, cb, bb, jvs, bks, fys, ccPnl] = await Promise.all([
        apiFetch<ChartAccount[]>('/accounting/accounts'),
        apiFetch<TrialBalanceRes>(`/accounting/trial-balance${qStr}`),
        apiFetch<ProfitLossRes>(`/accounting/profit-loss${qStr}`),
        apiFetch<BalanceSheetRes>(`/accounting/balance-sheet${to ? `?asOf=${to}` : ''}`),
        apiFetch<LedgerRes>(`/accounting/cash-book${qStr}`),
        apiFetch<LedgerRes>(`/accounting/bank-book${qStr}`),
        apiFetch<JournalRow[]>(`/accounting/journals${qStr}`),
        apiFetch<BankAccRow[]>('/accounting/bank-accounts'),
        apiFetch<FiscalYearRow[]>('/accounting/fiscal-years').catch(() => []),
        apiFetch<
          Array<{ id: string; code: string; name: string; revenue: number; directPurchases: number; expenses: number; netProfit: number }>
        >(`/accounting/cost-centres/pnl${qStr}`).catch(() => []),
      ]);
      setAccounts(accs);
      setTrial(tb);
      setPnl(pl);
      setBalanceSheet(bs);
      setCashBook(cb);
      setBankBook(bb);
      setJournals(jvs);
      setBanks(bks);
      setFiscalYears(fys);
      setCostCentres(ccPnl);
      if (!selectedAccountId && accs[0]) setSelectedAccountId(accs[0].id);
      if (!reconBankId && bks[0]) setReconBankId(bks[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load accounting books');
    }
  }, [from, to, selectedAccountId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!selectedAccountId) return;
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const qStr = qs.toString() ? `?${qs.toString()}` : '';
    void apiFetch<LedgerRes>(`/accounting/ledger/${selectedAccountId}${qStr}`)
      .then(setAccountLedger)
      .catch(() => {});
  }, [selectedAccountId, from, to]);

  useEffect(() => {
    if (tab === 'daybook') {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      if (dayType !== 'ALL') qs.set('voucherType', dayType);
      if (daySearch.trim()) qs.set('search', daySearch.trim());
      void apiFetch<typeof dayBook>(`/accounting/day-book?${qs.toString()}`)
        .then(setDayBook)
        .catch(() => {});
    } else if (tab === 'ageing') {
      void apiFetch<typeof ageingData>(`/accounting/ageing${to ? `?asOf=${to}` : ''}`)
        .then(setAgeingData)
        .catch(() => {});
    } else if (tab === 'vouchers' && partyDealers.length === 0) {
      void Promise.all([
        apiFetch<Array<{ id: string; shopName: string; name: string }>>('/dealers').catch(() => []),
        apiFetch<Array<{ id: string; name: string }>>('/suppliers').catch(() => []),
      ]).then(([dlrs, sups]) => {
        setPartyDealers(dlrs);
        setPartySuppliers(sups);
      });
    }
  }, [tab, from, to, dayType, daySearch, partyDealers.length]);

  const accountOptions: TallyOption[] = useMemo(
    () =>
      accounts.map((a) => ({
        value: a.id,
        label: `${a.code} — ${a.name}`,
        sublabel: `${a.type} • ₹${Math.abs(a.balance).toFixed(0)} ${a.balanceSide}`,
      })),
    [accounts],
  );

  const jvTotals = useMemo(() => {
    let dr = 0;
    let cr = 0;
    for (const l of jvLines) {
      const amt = Math.max(0, Number(l.amount) || 0);
      if (l.side === 'DR') dr += amt;
      else cr += amt;
    }
    return {
      dr: Number(dr.toFixed(2)),
      cr: Number(cr.toFixed(2)),
      balanced: dr > 0 && Math.abs(dr - cr) < 0.01,
    };
  }, [jvLines]);

  const submitJournal = useCallback(async () => {
    setError(null);
    setSuccess(null);
    const valid = jvLines.filter((l) => l.accountId && Number(l.amount) > 0);
    if (!jvNarration.trim() || valid.length < 2 || !jvTotals.balanced) {
      setError('Enter narration, at least 2 ledger lines, and ensure Total Debit equals Credit.');
      return;
    }
    try {
      const created = await apiFetch<{ entryNumber: string }>('/accounting/journals', {
        method: 'POST',
        body: JSON.stringify({
          entryDate: jvDate,
          narration: jvNarration.trim(),
          lines: valid.map((l) => ({
            accountId: l.accountId,
            debit: l.side === 'DR' ? Number(l.amount) : 0,
            credit: l.side === 'CR' ? Number(l.amount) : 0,
            memo: l.memo.trim() || undefined,
          })),
        }),
      });
      setJvNarration('');
      setJvLines([
        { accountId: '', side: 'DR', amount: '', memo: '' },
        { accountId: '', side: 'CR', amount: '', memo: '' },
      ]);
      setSuccess(`Journal Voucher ${created.entryNumber} posted.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post journal entry');
    }
  }, [jvLines, jvNarration, jvTotals, jvDate, loadAll]);

  useEffect(() => {
    if (tab !== 'journals' || !canManage) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void submitJournal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, canManage, submitJournal]);

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/accounting/accounts', {
        method: 'POST',
        body: JSON.stringify({ code: newCode, name: newName, type: newType }),
      });
      setNewCode('');
      setNewName('');
      setSuccess('Ledger account added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create account');
    }
  }

  async function handleCreateBank(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/accounting/bank-accounts', {
        method: 'POST',
        body: JSON.stringify({
          bankName,
          accountNumber: bankAccNo,
          ifscCode: bankIfsc || undefined,
        }),
      });
      setBankName('');
      setBankAccNo('');
      setBankIfsc('');
      setSuccess('Bank account saved.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add bank account');
    }
  }

  const activeBook = bookChoice === 'cash' ? cashBook : bankBook;

  const loadReconciliation = useCallback(async (bankId: string) => {
    if (!bankId) return;
    setReconLoading(true);
    try {
      const res = await apiFetch<BankReconRes>(`/accounting/bank-reconciliation/${bankId}`);
      setReconData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bank statement');
    } finally {
      setReconLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'reconcile' && reconBankId) {
      void loadReconciliation(reconBankId);
    }
  }, [tab, reconBankId, loadReconciliation]);

  async function handleImportStatementCsv(e: React.FormEvent) {
    e.preventDefault();
    if (!reconBankId) return;
    setError(null);
    setSuccess(null);
    const lines = reconCsvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const transactions: Array<{
      txnDate: string;
      amount: number;
      txnType: 'DEBIT' | 'CREDIT';
      referenceNo?: string;
    }> = [];
    for (const raw of lines) {
      if (raw.toLowerCase().startsWith('date')) continue;
      const parts = raw.split(',').map((s) => s.trim());
      if (parts.length < 3) continue;
      const [dateStr, typeOrDesc, amtOrType, maybeRef] = parts;
      const maybeAmt = Number(amtOrType);
      let txnType: 'DEBIT' | 'CREDIT' = 'CREDIT';
      let amount = 0;
      let referenceNo: string | undefined;
      if (Number.isFinite(maybeAmt) && maybeAmt > 0) {
        amount = maybeAmt;
        txnType = typeOrDesc.toUpperCase().startsWith('D') ? 'DEBIT' : 'CREDIT';
        referenceNo = maybeRef || undefined;
      } else {
        const altAmt = Number(typeOrDesc);
        if (!Number.isFinite(altAmt) || altAmt <= 0) continue;
        amount = altAmt;
        txnType = amtOrType.toUpperCase().startsWith('D') ? 'DEBIT' : 'CREDIT';
        referenceNo = maybeRef || undefined;
      }
      if (!Number.isNaN(Date.parse(dateStr))) {
        transactions.push({ txnDate: dateStr, amount, txnType, referenceNo });
      }
    }
    if (transactions.length === 0) {
      setError('Paste valid rows: YYYY-MM-DD, CREDIT|DEBIT, Amount, Reference (optional)');
      return;
    }
    try {
      const res = await apiFetch<{ importedCount: number }>('/accounting/bank-reconciliation/import', {
        method: 'POST',
        body: JSON.stringify({ bankAccountId: reconBankId, transactions }),
      });
      setReconCsvText('');
      setSuccess(`Imported ${res.importedCount} statement rows.`);
      await loadReconciliation(reconBankId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import bank statement');
    }
  }

  async function toggleReconStatus(id: string, isReconciled: boolean) {
    setError(null);
    try {
      await apiFetch(`/accounting/bank-transactions/${id}/reconcile`, {
        method: 'PATCH',
        body: JSON.stringify({ isReconciled }),
      });
      if (reconBankId) await loadReconciliation(reconBankId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle reconciliation');
    }
  }

  return (
    <ErpShell
      title="Accounting & Financial Books"
      subtitle="Profit & Loss, Balance Sheet, Trial Balance, Cash/Bank Books, Ledgers & Manual Journal Vouchers"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 print:hidden">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'pnl' as const, label: 'Profit & Loss' },
            { key: 'balance' as const, label: 'Balance Sheet' },
            { key: 'trial' as const, label: 'Trial Balance' },
            { key: 'daybook' as const, label: 'Day Book' },
            { key: 'ageing' as const, label: 'Bill Ageing' },
            { key: 'vouchers' as const, label: 'Contra / Notes' },
            { key: 'costcentres' as const, label: `Cost Centres (${costCentres.length})` },
            { key: 'cashbank' as const, label: 'Cash & Bank Book' },
            { key: 'reconcile' as const, label: 'Bank Reconciliation' },
            { key: 'fiscal' as const, label: 'FY Closing' },
            { key: 'ledger' as const, label: 'Account Ledger' },
            { key: 'journals' as const, label: `Journal Book (${journals.length})` },
            { key: 'coa' as const, label: `Chart of Accounts (${accounts.length})` },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === t.key ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1"
            title="From Date"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1"
            title="To Date"
          />
          <button
            type="button"
            onClick={() => triggerCleanPrint()}
            className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
          >
            Print / PDF
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {success}
        </div>
      )}

      {tab === 'pnl' && pnl && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Total Income</div>
              <div className="mt-1 text-2xl font-bold text-emerald-700">
                ₹{pnl.totalIncome.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Total Expenses</div>
              <div className="mt-1 text-2xl font-bold text-rose-700">
                ₹{pnl.totalExpense.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Net Profit / Loss</div>
              <div
                className={`mt-1 text-2xl font-bold ${
                  pnl.netProfit >= 0 ? 'text-blue-700' : 'text-rose-700'
                }`}
              >
                ₹{pnl.netProfit.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800">Income Accounts</h3>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'profit-and-loss',
                      ['Section', 'Code', 'Account', 'Amount'],
                      [
                        ...pnl.incomeRows.map((r) => ['Income', r.code, r.name, r.amount]),
                        ...pnl.expenseRows.map((r) => ['Expense', r.code, r.name, r.amount]),
                        ['Summary', '', 'Net Profit', pnl.netProfit],
                      ],
                    )
                  }
                  className="text-xs font-semibold text-blue-600 hover:underline print:hidden"
                >
                  Export CSV
                </button>
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {pnl.incomeRows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 text-slate-600">{r.code}</td>
                      <td className="py-2 font-medium">{r.name}</td>
                      <td className="py-2 text-right font-semibold">₹{r.amount.toFixed(2)}</td>
                    </tr>
                  ))}
                  {pnl.incomeRows.length === 0 && (
                    <tr>
                      <td colSpan={3} className="py-4 text-center text-xs text-slate-400">
                        No income entries in selected range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-bold text-slate-800">Expense Accounts</h3>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {pnl.expenseRows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 text-slate-600">{r.code}</td>
                      <td className="py-2 font-medium">{r.name}</td>
                      <td className="py-2 text-right font-semibold">₹{r.amount.toFixed(2)}</td>
                    </tr>
                  ))}
                  {pnl.expenseRows.length === 0 && (
                    <tr>
                      <td colSpan={3} className="py-4 text-center text-xs text-slate-400">
                        No expense entries in selected range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'balance' && balanceSheet && (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
            <span>
              Total Assets: <strong>₹{balanceSheet.totalAssets.toFixed(2)}</strong> • Liabilities +
              Equity + Net Profit:{' '}
              <strong>₹{balanceSheet.totalLiabilitiesAndEquity.toFixed(2)}</strong>
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-bold ${
                balanceSheet.isBalanced
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {balanceSheet.isBalanced ? 'Balanced' : 'Difference Detected'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-bold text-slate-800">Assets</h3>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {balanceSheet.assetRows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 text-slate-500">{r.code}</td>
                      <td className="py-2 font-medium">{r.name}</td>
                      <td className="py-2 text-right font-semibold">₹{r.amount.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-bold text-slate-800">Liabilities & Equity</h3>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {balanceSheet.liabilityRows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 text-slate-500">{r.code}</td>
                      <td className="py-2 font-medium">{r.name}</td>
                      <td className="py-2 text-right font-semibold">₹{r.amount.toFixed(2)}</td>
                    </tr>
                  ))}
                  {balanceSheet.equityRows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 text-slate-500">{r.code}</td>
                      <td className="py-2 font-medium">{r.name}</td>
                      <td className="py-2 text-right font-semibold">₹{r.amount.toFixed(2)}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50">
                    <td className="py-2 text-slate-500">—</td>
                    <td className="py-2 font-bold">Current Period Net Profit</td>
                    <td className="py-2 text-right font-bold text-blue-700">
                      ₹{balanceSheet.netProfit.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'trial' && trial && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 text-xs">
            <span className="font-bold text-slate-800">
              Trial Balance ({trial.isBalanced ? 'Matched' : 'Out of Balance'})
            </span>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'trial-balance',
                  ['Code', 'Account', 'Type', 'Debit', 'Credit'],
                  trial.rows.map((r) => [r.code, r.name, r.type, r.debitBalance, r.creditBalance]),
                )
              }
              className="font-semibold text-blue-600 hover:underline print:hidden"
            >
              Export CSV
            </button>
          </div>
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Account Name</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3 text-right">Debit ₹</th>
                <th className="px-4 py-3 text-right">Credit ₹</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trial.rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5 text-slate-500">{r.code}</td>
                  <td className="px-4 py-2.5 font-medium">{r.name}</td>
                  <td className="px-4 py-2.5 text-xs">{r.type}</td>
                  <td className="px-4 py-2.5 text-right">
                    {r.debitBalance > 0 ? `₹${r.debitBalance.toFixed(2)}` : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {r.creditBalance > 0 ? `₹${r.creditBalance.toFixed(2)}` : '—'}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-bold">
                <td colSpan={3} className="px-4 py-3 text-right">
                  Total:
                </td>
                <td className="px-4 py-3 text-right">₹{trial.totalDebit.toFixed(2)}</td>
                <td className="px-4 py-3 text-right">₹{trial.totalCredit.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {tab === 'cashbank' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setBookChoice('cash')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  bookChoice === 'cash'
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-300 bg-white text-slate-700'
                }`}
              >
                Cash Book (1001) • ₹{(cashBook?.closingBalance ?? 0).toFixed(2)}
              </button>
              <button
                type="button"
                onClick={() => setBookChoice('bank')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  bookChoice === 'bank'
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-300 bg-white text-slate-700'
                }`}
              >
                Bank Book (1002) • ₹{(bankBook?.closingBalance ?? 0).toFixed(2)}
              </button>
            </div>
            {activeBook && (
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `${bookChoice}-book`,
                    ['Entry #', 'Date', 'Narration', 'Debit', 'Credit', 'Balance'],
                    activeBook.entries.map((e) => [
                      e.entryNumber,
                      new Date(e.entryDate).toLocaleDateString('en-IN'),
                      e.narration,
                      e.debit,
                      e.credit,
                      e.runningBalance,
                    ]),
                  )
                }
                className="text-xs font-semibold text-blue-600 hover:underline print:hidden"
              >
                Export CSV
              </button>
            )}
          </div>

          {activeBook && <LedgerTable ledger={activeBook} periodLabel={from || to ? `${from || 'Start'} to ${to || 'Today'}` : undefined} />}

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-sm font-bold text-slate-800">Business Bank Accounts</h3>
            {canManage && (
              <form
                onKeyDown={handleTallyEnter}
                onSubmit={handleCreateBank}
                className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-4"
              >
                <input
                  required
                  data-tally-field="true"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="Bank Name *"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
                <input
                  required
                  data-tally-field="true"
                  value={bankAccNo}
                  onChange={(e) => setBankAccNo(e.target.value)}
                  placeholder="Account Number *"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
                <input
                  data-tally-field="true"
                  value={bankIfsc}
                  onChange={(e) => setBankIfsc(e.target.value)}
                  placeholder="IFSC Code"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  + Add Bank Account
                </button>
              </form>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
              {banks.map((b) => (
                <div key={b.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="font-bold text-slate-900">{b.bankName}</div>
                  <div className="text-slate-600">A/c: {b.accountNumber}</div>
                  {b.ifscCode && <div className="text-slate-500">IFSC: {b.ifscCode}</div>}
                </div>
              ))}
              {banks.length === 0 && (
                <div className="text-slate-500">No bank accounts added yet.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              Select Account Ledger (Type to search)
            </label>
            <div className="max-w-md">
              <TallyCombobox
                options={accountOptions}
                value={selectedAccountId}
                onChange={setSelectedAccountId}
                placeholder="Type account code or name..."
              />
            </div>
          </div>
          {accountLedger && <LedgerTable ledger={accountLedger} periodLabel={from || to ? `${from || 'Start'} to ${to || 'Today'}` : undefined} />}
        </div>
      )}

      {tab === 'journals' && (
        <div className="space-y-6">
          {canManage && (
            <form
              onKeyDown={handleTallyEnter}
              onSubmit={(e) => {
                e.preventDefault();
                void submitJournal();
              }}
              className="rounded-xl border-2 border-slate-300 bg-white shadow-sm overflow-visible"
            >
              <div className="flex items-center justify-between rounded-t-lg bg-slate-800 px-4 py-2 text-xs text-white">
                <span className="font-bold">MANUAL JOURNAL VOUCHER (F7)</span>
                <span className="text-slate-300">Ctrl+S: Post Voucher</span>
              </div>
              <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
                <input
                  type="date"
                  required
                  data-tally-field="true"
                  value={jvDate}
                  onChange={(e) => setJvDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
                <input
                  required
                  data-tally-field="true"
                  value={jvNarration}
                  onChange={(e) => setJvNarration(e.target.value)}
                  placeholder="Voucher Narration * (e.g. Owner Capital / Bank Deposit)"
                  className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-100 text-left font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2 w-24">Dr / Cr</th>
                    <th className="px-3 py-2">Ledger Account</th>
                    <th className="px-3 py-2 w-32 text-right">Amount ₹</th>
                    <th className="px-3 py-2">Memo</th>
                    <th className="px-2 py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {jvLines.map((line, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-1.5">
                        <select
                          data-tally-field="true"
                          value={line.side}
                          onChange={(e) =>
                            setJvLines((prev) => {
                              const copy = [...prev];
                              copy[idx] = { ...copy[idx], side: e.target.value as 'DR' | 'CR' };
                              return copy;
                            })
                          }
                          className="w-full rounded border border-slate-300 px-2 py-1 font-semibold"
                        >
                          <option value="DR">DR</option>
                          <option value="CR">CR</option>
                        </select>
                      </td>
                      <td className="px-3 py-1.5">
                        <TallyCombobox
                          options={accountOptions}
                          value={line.accountId}
                          onChange={(val) =>
                            setJvLines((prev) => {
                              const copy = [...prev];
                              copy[idx] = { ...copy[idx], accountId: val };
                              return copy;
                            })
                          }
                          placeholder="Type ledger name or code..."
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          data-tally-field="true"
                          value={line.amount}
                          onChange={(e) =>
                            setJvLines((prev) => {
                              const copy = [...prev];
                              copy[idx] = { ...copy[idx], amount: e.target.value };
                              return copy;
                            })
                          }
                          className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          data-tally-field="true"
                          value={line.memo}
                          onChange={(e) =>
                            setJvLines((prev) => {
                              const copy = [...prev];
                              copy[idx] = { ...copy[idx], memo: e.target.value };
                              return copy;
                            })
                          }
                          placeholder="Optional"
                          className="w-full rounded border border-slate-300 px-2 py-1"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        {jvLines.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setJvLines((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-rose-600"
                          >
                            ×
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-lg border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setJvLines((prev) => [
                      ...prev,
                      { accountId: '', side: 'CR', amount: '', memo: '' },
                    ])
                  }
                  className="rounded border border-slate-300 bg-white px-3 py-1.5 font-semibold"
                >
                  + Add Line
                </button>
                <div className="flex items-center gap-4">
                  <span>DR: ₹{jvTotals.dr.toFixed(2)}</span>
                  <span>CR: ₹{jvTotals.cr.toFixed(2)}</span>
                  <button
                    type="submit"
                    disabled={!jvTotals.balanced}
                    className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
                  >
                    Post Voucher (Ctrl+S)
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Voucher #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Narration & Entries</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {journals.map((j) => (
                  <tr key={j.id}>
                    <td className="px-4 py-3 font-medium">{j.entryNumber}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {new Date(j.entryDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-slate-900">{j.narration}</div>
                      <div className="mt-1 space-y-0.5 text-slate-600">
                        {j.lines.map((l) => (
                          <div key={l.id}>
                            {l.account.code} {l.account.name}:{' '}
                            {l.debit > 0 ? `DR ₹${l.debit.toFixed(2)}` : `CR ₹${l.credit.toFixed(2)}`}
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      ₹{j.totalDebit.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'coa' && (
        <div className="space-y-4">
          {canManage && (
            <form
              onKeyDown={handleTallyEnter}
              onSubmit={handleCreateAccount}
              className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4"
            >
              <input
                required
                data-tally-field="true"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Code (e.g. 5200) *"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <input
                required
                data-tally-field="true"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Account Name *"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <select
                data-tally-field="true"
                value={newType}
                onChange={(e) => setNewType(e.target.value as AccountType)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white"
              >
                + Add Ledger
              </button>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Ledger Name</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Total Debit</th>
                  <th className="px-4 py-3 text-right">Total Credit</th>
                  <th className="px-4 py-3 text-right">Closing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-medium">{a.code}</td>
                    <td className="px-4 py-2.5">{a.name}</td>
                    <td className="px-4 py-2.5 text-xs">{a.type}</td>
                    <td className="px-4 py-2.5 text-right">₹{a.totalDebit.toFixed(2)}</td>
                    <td className="px-4 py-2.5 text-right">₹{a.totalCredit.toFixed(2)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">
                      ₹{Math.abs(a.balance).toFixed(2)} {a.balanceSide}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'reconcile' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-slate-700">Select Bank Account:</label>
              <select
                value={reconBankId}
                onChange={(e) => setReconBankId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {banks.length === 0 && <option value="">No bank accounts added yet</option>}
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bankName} (••••{b.accountNumber.slice(-4)})
                  </option>
                ))}
              </select>
            </div>
            {reconData && (
              <div className="flex flex-wrap gap-4 text-xs">
                <span>
                  Total Txns: <strong>{reconData.summary.totalTransactions}</strong>
                </span>
                <span className="text-emerald-700">
                  Reconciled: <strong>{reconData.summary.reconciledCount}</strong>
                </span>
                <span className="text-amber-700">
                  Pending: <strong>{reconData.summary.unreconciledCount}</strong>
                </span>
                <span className="text-slate-900">
                  Statement Bal: <strong>₹{reconData.summary.statementBalance.toFixed(2)}</strong>
                </span>
              </div>
            )}
          </div>

          {canManage && reconBankId && (
            <form
              onSubmit={handleImportStatementCsv}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Import Bank Statement Rows (CSV)</h3>
                  <p className="text-xs text-slate-500">
                    Format per line: <code>YYYY-MM-DD, CREDIT|DEBIT, Amount, Reference/UTR</code>
                  </p>
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Import Statement Rows
                </button>
              </div>
              <textarea
                rows={3}
                value={reconCsvText}
                onChange={(e) => setReconCsvText(e.target.value)}
                placeholder={'2026-12-01, CREDIT, 12500.00, UTR882194\n2026-12-02, DEBIT, 3200.00, NEFT-RENT'}
                className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
              />
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Reference / UTR</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Reconcile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reconLoading && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                      Loading statement...
                    </td>
                  </tr>
                )}
                {!reconLoading && (!reconData || reconData.transactions.length === 0) && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                      No bank statement rows imported for this account yet.
                    </td>
                  </tr>
                )}
                {!reconLoading &&
                  reconData?.transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        {new Date(tx.txnDate).toLocaleDateString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-semibold">{tx.txnType}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        {tx.referenceNo || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                        ₹{tx.amount.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${
                            tx.isReconciled
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {tx.isReconciled ? 'Reconciled' : 'Pending'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => void toggleReconStatus(tx.id, !tx.isReconciled)}
                            className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {tx.isReconciled ? 'Unmark' : 'Mark Reconciled'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'fiscal' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Close Financial Year &amp; Carry Forward Books
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Automatically calculates Net Profit/Loss for the selected Financial Year, posts a
                  closing journal entry to Capital (`3000`), locks the period, and optionally resets
                  invoice &amp; voucher sequences to `1`.
                </p>
              </div>
              {error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {error}
                </div>
              )}
              {success && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                  {success}
                </div>
              )}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setError(null);
                  setSuccess(null);
                  setFyClosingBusy(true);
                  try {
                    const res = await apiFetch<{
                      netProfit: number;
                      voucherReset: boolean;
                    }>('/accounting/fiscal-years/close', {
                      method: 'POST',
                      body: JSON.stringify(fyForm),
                    });
                    setSuccess(
                      `${fyForm.label} closed cleanly! Net P&L transferred: ₹${Number(res.netProfit ?? 0).toLocaleString('en-IN')}${
                        res.voucherReset ? ' • Document voucher numbers reset for new FY.' : ''
                      }`,
                    );
                    await loadAll();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Unable to close fiscal year');
                  } finally {
                    setFyClosingBusy(false);
                  }
                }}
                className="space-y-3 text-xs"
              >
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">Closing FY Label</label>
                    <input
                      required
                      value={fyForm.label}
                      onChange={(e) => setFyForm({ ...fyForm, label: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">Start Date</label>
                    <input
                      type="date"
                      required
                      value={fyForm.startDate}
                      onChange={(e) => setFyForm({ ...fyForm, startDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">End Date</label>
                    <input
                      type="date"
                      required
                      value={fyForm.endDate}
                      onChange={(e) => setFyForm({ ...fyForm, endDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">Next FY Label</label>
                    <input
                      value={fyForm.nextLabel}
                      onChange={(e) => setFyForm({ ...fyForm, nextLabel: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">Next Start</label>
                    <input
                      type="date"
                      value={fyForm.nextStartDate}
                      onChange={(e) => setFyForm({ ...fyForm, nextStartDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">Next End</label>
                    <input
                      type="date"
                      value={fyForm.nextEndDate}
                      onChange={(e) => setFyForm({ ...fyForm, nextEndDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={fyForm.resetVoucherNumbers}
                    onChange={(e) => setFyForm({ ...fyForm, resetVoucherNumbers: e.target.checked })}
                  />
                  Reset Invoice, Purchase, Order &amp; Receipt sequences to 1 for the new year
                </label>
                {canManage && (
                  <button
                    type="submit"
                    disabled={fyClosingBusy}
                    className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {fyClosingBusy ? 'Closing Books...' : 'Close Financial Year & Post Entry'}
                  </button>
                )}
              </form>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Recorded Financial Years</h3>
              {fiscalYears.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No Financial Year periods created yet. Closing your first period records it here.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {fiscalYears.map((fy) => (
                    <div key={fy.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{fy.label}</div>
                        <div className="text-[11px] text-slate-500">
                          {new Date(fy.startDate).toLocaleDateString('en-IN')} &ndash;{' '}
                          {new Date(fy.endDate).toLocaleDateString('en-IN')}
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          fy.isClosed
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {fy.isClosed ? 'Closed & Carried Forward' : 'Active'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'daybook' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 print:hidden">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={dayType}
                onChange={(e) => setDayType(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
              >
                {['ALL', 'SALES', 'PURCHASE', 'RECEIPT', 'PAYMENT', 'EXPENSE', 'KHATA', 'CONTRA', 'DEBIT_NOTE', 'CREDIT_NOTE', 'JOURNAL'].map((vt) => (
                  <option key={vt} value={vt}>
                    {vt.replace('_', ' ')}
                  </option>
                ))}
              </select>
              <input
                value={daySearch}
                onChange={(e) => setDaySearch(e.target.value)}
                placeholder="Search voucher # or party..."
                className="w-56 rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            {dayBook && (
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'day-book',
                    ['Date', 'Voucher #', 'Type', 'Party / Ledger', 'Narration', 'Amount'],
                    dayBook.rows.map((r) => [
                      new Date(r.date).toLocaleDateString('en-IN'),
                      r.voucherNo,
                      r.voucherType,
                      r.partyOrLedger,
                      r.narration,
                      r.amount,
                    ]),
                  )
                }
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Export CSV
              </button>
            )}
          </div>

          {dayBook && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              {[
                { label: 'Vouchers', val: `${dayBook.summary.count ?? 0}` },
                { label: 'Sales', val: `₹${(dayBook.summary.totalSales ?? 0).toFixed(0)}` },
                { label: 'Purchases', val: `₹${(dayBook.summary.totalPurchases ?? 0).toFixed(0)}` },
                { label: 'Receipts', val: `₹${(dayBook.summary.totalReceipts ?? 0).toFixed(0)}` },
                { label: 'Payments', val: `₹${(dayBook.summary.totalPayments ?? 0).toFixed(0)}` },
                { label: 'Expenses', val: `₹${(dayBook.summary.totalExpenses ?? 0).toFixed(0)}` },
              ].map((k) => (
                <div key={k.label} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                  <div className="text-[11px] font-semibold text-slate-500">{k.label}</div>
                  <div className="mt-0.5 text-sm font-black text-slate-900 tabular-nums">{k.val}</div>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Vch #</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Party / Particulars</th>
                  <th className="px-4 py-3">Narration</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(dayBook?.rows ?? []).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-slate-600">{new Date(r.date).toLocaleDateString('en-IN')}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{r.voucherNo}</td>
                    <td className="px-4 py-2.5">
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        {r.voucherType}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {r.partyOrLedger}
                      {r.costCentre && <span className="ml-1.5 text-[10px] text-slate-500">[{r.costCentre}]</span>}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{r.narration}</td>
                    <td className="px-4 py-2.5 text-right font-bold tabular-nums">₹{r.amount.toFixed(2)}</td>
                  </tr>
                ))}
                {(!dayBook || dayBook.rows.length === 0) && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      No transactions in this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ageing' && ageingData && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex gap-2">
              {(['RECEIVABLE', 'PAYABLE'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setAgeingKind(k)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    ageingKind === k ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  {k === 'RECEIVABLE' ? 'Customer Receivables' : 'Supplier Payables'}
                </button>
              ))}
            </div>
            <div className="text-xs text-slate-500">
              Credit Terms: {ageingData.defaultDueDays}d • Overdue Interest: {ageingData.annualInterestPercent}% p.a.
            </div>
          </div>

          {(() => {
            const s = ageingKind === 'RECEIVABLE' ? ageingData.receivableSummary : ageingData.payableSummary;
            const list = ageingKind === 'RECEIVABLE' ? ageingData.receivables : ageingData.payables;
            return (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                  {[
                    { label: 'Not Due', val: s.notDue ?? 0, cls: 'text-slate-900' },
                    { label: '0–30 Days', val: s.bucket0_30 ?? 0, cls: 'text-amber-700' },
                    { label: '31–60 Days', val: s.bucket31_60 ?? 0, cls: 'text-orange-700' },
                    { label: '61–90 Days', val: s.bucket61_90 ?? 0, cls: 'text-rose-700' },
                    { label: '90+ Days', val: s.bucket90Plus ?? 0, cls: 'text-red-800' },
                    { label: 'Total Pending', val: s.totalPending ?? 0, cls: 'text-indigo-900' },
                  ].map((b) => (
                    <div key={b.label} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                      <div className="text-[11px] font-semibold text-slate-500">{b.label}</div>
                      <div className={`mt-0.5 text-sm font-black tabular-nums ${b.cls}`}>₹{b.val.toFixed(2)}</div>
                    </div>
                  ))}
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Bill #</th>
                        <th className="px-4 py-3">Party</th>
                        <th className="px-4 py-3">Bill Date / Due</th>
                        <th className="px-4 py-3 text-right">Overdue</th>
                        <th className="px-4 py-3 text-right">Pending</th>
                        <th className="px-4 py-3 text-right">Interest</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.map((b) => (
                        <tr key={String(b.id)}>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">{String(b.billNo)}</td>
                          <td className="px-4 py-2.5">{String(b.partyName)}</td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {new Date(String(b.billDate)).toLocaleDateString('en-IN')} →{' '}
                            {new Date(String(b.dueDate)).toLocaleDateString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold text-rose-700">
                            {Number(b.overdueDays) > 0 ? `${String(b.overdueDays)} days` : 'Within Terms'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                            ₹{Number(b.pendingAmount).toFixed(2)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                            ₹{Number(b.interestAccrued ?? 0).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {tab === 'vouchers' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              setSuccess(null);
              try {
                const res = await apiFetch<{ entryNumber: string }>('/accounting/vouchers/contra', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...contraForm,
                    amount: Number(contraForm.amount),
                    costCentreId: contraForm.costCentreId || undefined,
                  }),
                });
                setSuccess(`Contra Voucher ${res.entryNumber} posted!`);
                setContraForm((f) => ({ ...f, amount: '', narration: '' }));
                await loadAll();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Contra failed');
              }
            }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">Contra Voucher (Cash ↔ Bank Transfer)</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">From Account</label>
                <select
                  value={contraForm.fromAccount}
                  onChange={(e) => {
                    const fromA = e.target.value as 'CASH' | 'BANK';
                    setContraForm((f) => ({ ...f, fromAccount: fromA, toAccount: fromA === 'CASH' ? 'BANK' : 'CASH' }));
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="CASH">Cash Account (1001)</option>
                  <option value="BANK">Bank Account (1002)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">To Account</label>
                <select
                  value={contraForm.toAccount}
                  onChange={(e) => setContraForm((f) => ({ ...f, toAccount: e.target.value as 'CASH' | 'BANK' }))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="BANK">Bank Account (1002)</option>
                  <option value="CASH">Cash Account (1001)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Date</label>
                <input
                  type="date"
                  value={contraForm.entryDate}
                  onChange={(e) => setContraForm((f) => ({ ...f, entryDate: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Amount (₹) *</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={contraForm.amount}
                  onChange={(e) => setContraForm((f) => ({ ...f, amount: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-bold"
                />
              </div>
            </div>
            <input
              value={contraForm.narration}
              onChange={(e) => setContraForm((f) => ({ ...f, narration: e.target.value }))}
              placeholder="Narration (e.g. Cash deposited to HDFC Bank)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={!canManage}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Post Contra Voucher
            </button>
          </form>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              setSuccess(null);
              try {
                const res = await apiFetch<{ entryNumber: string }>('/accounting/vouchers/party-note', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...noteForm,
                    taxableAmount: Number(noteForm.taxableAmount),
                    taxAmount: Number(noteForm.taxAmount || 0),
                    costCentreId: noteForm.costCentreId || undefined,
                  }),
                });
                setSuccess(`${noteForm.noteType.replace('_', ' ')} ${res.entryNumber} posted!`);
                setNoteForm((f) => ({ ...f, taxableAmount: '', taxAmount: '0', narration: '' }));
                await loadAll();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Note posting failed');
              }
            }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">Standalone Debit / Credit Note Voucher</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <select
                value={noteForm.noteType}
                onChange={(e) => setNoteForm((f) => ({ ...f, noteType: e.target.value as 'DEBIT_NOTE' | 'CREDIT_NOTE' }))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold"
              >
                <option value="DEBIT_NOTE">Debit Note</option>
                <option value="CREDIT_NOTE">Credit Note</option>
              </select>
              <select
                value={noteForm.partyType}
                onChange={(e) => setNoteForm((f) => ({ ...f, partyType: e.target.value as 'DEALER' | 'SUPPLIER', partyId: '' }))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="DEALER">Customer / Dealer</option>
                <option value="SUPPLIER">Supplier</option>
              </select>
              <select
                required
                value={noteForm.partyId}
                onChange={(e) => setNoteForm((f) => ({ ...f, partyId: e.target.value }))}
                className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="">-- Select Party --</option>
                {noteForm.partyType === 'DEALER'
                  ? partyDealers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.shopName || d.name}
                      </option>
                    ))
                  : partySuppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
              </select>
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                placeholder="Taxable ₹ *"
                value={noteForm.taxableAmount}
                onChange={(e) => setNoteForm((f) => ({ ...f, taxableAmount: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="GST Tax ₹"
                value={noteForm.taxAmount}
                onChange={(e) => setNoteForm((f) => ({ ...f, taxAmount: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
            </div>
            <input
              required
              value={noteForm.narration}
              onChange={(e) => setNoteForm((f) => ({ ...f, narration: e.target.value }))}
              placeholder="Reason / rate difference / scheme adjustment *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={!canManage}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Post Note Voucher
            </button>
          </form>
        </div>
      )}

      {tab === 'costcentres' && (
        <div className="space-y-4">
          {canManage && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                setSuccess(null);
                try {
                  await apiFetch('/accounting/cost-centres', {
                    method: 'POST',
                    body: JSON.stringify(ccForm),
                  });
                  setSuccess(`Cost Centre "${ccForm.name}" created.`);
                  setCcForm({ code: '', name: '', description: '' });
                  await loadAll();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to create cost centre');
                }
              }}
              className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm text-xs"
            >
              <div>
                <label className="mb-1 block font-semibold">Code *</label>
                <input
                  required
                  value={ccForm.code}
                  onChange={(e) => setCcForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="DEPT-01"
                  className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Department / Project Name *</label>
                <input
                  required
                  value={ccForm.name}
                  onChange={(e) => setCcForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Retail Showroom / Online Division"
                  className="w-60 rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700"
              >
                + Add Cost Centre
              </button>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Cost Centre / Department</th>
                  <th className="px-4 py-3 text-right">Sales Revenue</th>
                  <th className="px-4 py-3 text-right">Direct Purchases</th>
                  <th className="px-4 py-3 text-right">Expenses</th>
                  <th className="px-4 py-3 text-right">Net Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {costCentres.map((cc) => (
                  <tr key={cc.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold">{cc.code}</td>
                    <td className="px-4 py-2.5 font-bold text-slate-900">{cc.name}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">₹{cc.revenue.toFixed(2)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">₹{cc.directPurchases.toFixed(2)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">₹{cc.expenses.toFixed(2)}</td>
                    <td
                      className={`px-4 py-2.5 text-right font-bold tabular-nums ${
                        cc.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      ₹{cc.netProfit.toFixed(2)}
                    </td>
                  </tr>
                ))}
                {costCentres.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      Create cost centres above and tag them on Bills or Expenses to view department P&amp;L.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ErpShell>
  );
}

function LedgerTable({
  ledger,
  periodLabel,
}: {
  ledger: LedgerRes;
  periodLabel?: string;
}) {
  return (
    <TallyLedgerView
      ledger={{
        title: `${ledger.account.type} LEDGER ACCOUNT`,
        accountName: `${ledger.account.code} — ${ledger.account.name}`,
        accountMeta: `Normal Side: ${ledger.account.normalSide}`,
        periodLabel,
        normalSide: ledger.account.normalSide,
        openingBalance: ledger.openingBalance,
        closingBalance: ledger.closingBalance,
        entries: ledger.entries.map((e) => {
          const ref = e.referenceType || 'MANUAL_JOURNAL';
          const part = deriveTallyParticulars(ref, e.debit, e.credit, e.narration || e.memo);
          return {
            id: e.id,
            date: e.entryDate,
            particulars: part.label,
            vchType: formatTallyVoucherType(ref),
            vchNo: e.entryNumber,
            narration: part.sub ?? e.narration ?? e.memo,
            debit: e.debit,
            credit: e.credit,
            runningBalance: e.runningBalance,
          };
        }),
      }}
      onExportCsv={() =>
        downloadCsv(
          `ledger-${ledger.account.code}`,
          ['Date', 'Vch Type', 'Vch No', 'Particulars', 'Debit', 'Credit', 'Balance'],
          ledger.entries.map((e) => [
            new Date(e.entryDate).toLocaleDateString('en-IN'),
            formatTallyVoucherType(e.referenceType),
            e.entryNumber,
            e.narration ?? e.memo ?? '',
            e.debit,
            e.credit,
            e.runningBalance,
          ]),
        )
      }
    />
  );
}
