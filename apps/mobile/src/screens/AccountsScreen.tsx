import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { EmptyNotice, SegmentedControl, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { COLORS, commonStyles, formatInr } from '../lib/theme';

type AccTab = 'pl' | 'bs' | 'tb' | 'cash' | 'coa';

interface ChartAccount {
  id: string;
  code: string;
  name: string;
  type: string;
  balance: number;
  balanceSide: 'DR' | 'CR';
}

interface TrialBalanceRes {
  rows: Array<{ id: string; code: string; name: string; debitBalance: number; creditBalance: number }>;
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
  totalAssets: number;
  totalLiabilitiesAndEquity: number;
  netProfit: number;
  isBalanced: boolean;
}

interface CashLedgerRes {
  closingBalance: number;
  totalDebit: number;
  totalCredit: number;
}

export function AccountsScreen({ online }: { online: boolean }) {
  const [tab, setTab] = useState<AccTab>('pl');
  const [accounts, setAccounts] = useState<ChartAccount[]>([]);
  const [tb, setTb] = useState<TrialBalanceRes | null>(null);
  const [pl, setPl] = useState<ProfitLossRes | null>(null);
  const [bs, setBs] = useState<BalanceSheetRes | null>(null);
  const [cash, setCash] = useState<CashLedgerRes | null>(null);
  const [bank, setBank] = useState<CashLedgerRes | null>(null);
  const [loading, setLoading] = useState(false);

  const loadAccounts = useCallback(async () => {
    if (!online) return;
    setLoading(true);
    try {
      const [coaRes, tbRes, plRes, bsRes, cashRes, bankRes] = await Promise.all([
        mobileApiFetch<ChartAccount[]>('/accounting/accounts'),
        mobileApiFetch<TrialBalanceRes>('/accounting/trial-balance'),
        mobileApiFetch<ProfitLossRes>('/accounting/profit-loss'),
        mobileApiFetch<BalanceSheetRes>('/accounting/balance-sheet'),
        mobileApiFetch<CashLedgerRes>('/accounting/cash-book'),
        mobileApiFetch<CashLedgerRes>('/accounting/bank-book'),
      ]);
      setAccounts(coaRes);
      setTb(tbRes);
      setPl(plRes);
      setBs(bsRes);
      setCash(cashRes);
      setBank(bankRes);
    } catch {
      // ignore if restricted
    } finally {
      setLoading(false);
    }
  }, [online]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { key: 'pl', label: 'P&L' },
          { key: 'bs', label: 'Balance Sheet' },
          { key: 'tb', label: 'Trial Bal' },
          { key: 'cash', label: 'Cash/Bank' },
          { key: 'coa', label: 'COA' },
        ]}
      />

      {!online ? (
        <EmptyNotice title="Offline Mode" subtitle="Connect to internet to view live accounting statements." />
      ) : loading ? (
        <ActivityIndicator color={COLORS.primary} />
      ) : null}

      {tab === 'pl' && pl && (
        <View style={{ gap: 10 }}>
          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={commonStyles.cardTitle}>Profit &amp; Loss Statement</Text>
              <StatusPill
                label={`Net ${pl.netProfit >= 0 ? 'Profit' : 'Loss'}: ${formatInr(pl.netProfit)}`}
                tone={pl.netProfit >= 0 ? 'emerald' : 'rose'}
              />
            </View>
            <Text style={styles.sub}>
              Income: {formatInr(pl.totalIncome)} • Expense: {formatInr(pl.totalExpense)}
            </Text>
          </View>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Income Accounts</Text>
            {pl.incomeRows.map((r) => (
              <View key={r.id} style={styles.lineRow}>
                <Text style={styles.lineLbl}>{r.name}</Text>
                <Text style={[styles.lineVal, { color: COLORS.emerald }]}>{formatInr(r.amount)}</Text>
              </View>
            ))}
          </View>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Expense Accounts</Text>
            {pl.expenseRows.map((r) => (
              <View key={r.id} style={styles.lineRow}>
                <Text style={styles.lineLbl}>{r.name}</Text>
                <Text style={[styles.lineVal, { color: COLORS.rose }]}>{formatInr(r.amount)}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {tab === 'bs' && bs && (
        <View style={{ gap: 10 }}>
          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={commonStyles.cardTitle}>Balance Sheet</Text>
              <StatusPill label={bs.isBalanced ? 'BALANCED' : 'UNBALANCED'} tone={bs.isBalanced ? 'emerald' : 'rose'} />
            </View>
            <Text style={styles.sub}>
              Assets: {formatInr(bs.totalAssets)} • Liab &amp; Equity: {formatInr(bs.totalLiabilitiesAndEquity)}
            </Text>
          </View>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Assets</Text>
            {bs.assetRows.map((r) => (
              <View key={r.id} style={styles.lineRow}>
                <Text style={styles.lineLbl}>{r.name}</Text>
                <Text style={styles.lineVal}>{formatInr(r.amount)}</Text>
              </View>
            ))}
          </View>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Liabilities</Text>
            {bs.liabilityRows.map((r) => (
              <View key={r.id} style={styles.lineRow}>
                <Text style={styles.lineLbl}>{r.name}</Text>
                <Text style={styles.lineVal}>{formatInr(r.amount)}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {tab === 'tb' && tb && (
        <View style={commonStyles.card}>
          <View style={styles.rowBetween}>
            <Text style={commonStyles.cardTitle}>Trial Balance</Text>
            <StatusPill label={tb.isBalanced ? 'TALLIED' : 'MISMATCH'} tone={tb.isBalanced ? 'emerald' : 'rose'} />
          </View>
          <Text style={[styles.sub, { marginBottom: 8 }]}>
            Dr: {formatInr(tb.totalDebit)} • Cr: {formatInr(tb.totalCredit)}
          </Text>
          {tb.rows.map((r) => (
            <View key={r.id} style={styles.lineRow}>
              <Text style={styles.lineLbl}>{r.name}</Text>
              <Text style={styles.lineVal}>
                {r.debitBalance > 0 ? `${formatInr(r.debitBalance)} Dr` : `${formatInr(r.creditBalance)} Cr`}
              </Text>
            </View>
          ))}
        </View>
      )}

      {tab === 'cash' && (
        <View style={{ gap: 10 }}>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Cash Book Summary</Text>
            <Text style={styles.bigAmt}>{formatInr(cash?.closingBalance)}</Text>
            <Text style={styles.sub}>
              Inflow (Dr): {formatInr(cash?.totalDebit)} • Outflow (Cr): {formatInr(cash?.totalCredit)}
            </Text>
          </View>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Bank Book Summary</Text>
            <Text style={styles.bigAmt}>{formatInr(bank?.closingBalance)}</Text>
            <Text style={styles.sub}>
              Inflow (Dr): {formatInr(bank?.totalDebit)} • Outflow (Cr): {formatInr(bank?.totalCredit)}
            </Text>
          </View>
        </View>
      )}

      {tab === 'coa' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Chart of Accounts ({accounts.length})</Text>
          {accounts.map((a) => (
            <View key={a.id} style={styles.lineRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.lineLbl}>{a.name}</Text>
                <Text style={styles.sub}>{a.code} • {a.type}</Text>
              </View>
              <Text style={styles.lineVal}>
                {formatInr(a.balance)} {a.balanceSide}
              </Text>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  sub: { fontSize: 11, color: COLORS.muted },
  lineRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
  },
  lineLbl: { fontSize: 13, fontWeight: '600', color: COLORS.text, flex: 1 },
  lineVal: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  bigAmt: { fontSize: 22, fontWeight: '800', color: COLORS.primary, marginBottom: 4 },
});
