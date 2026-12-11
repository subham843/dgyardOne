import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { EmptyNotice, IosSearchBar, SegmentedControl, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';

type DayBookTab = 'daybook' | 'ageing';

interface DayBookRow {
  id: string;
  date: string;
  voucherNo: string;
  voucherType: string;
  partyOrLedger: string;
  narration: string;
  debitAmount: number;
  creditAmount: number;
  amount: number;
}

interface DayBookRes {
  rows: DayBookRow[];
  summary: {
    count: number;
    totalSales: number;
    totalPurchases: number;
    totalReceipts: number;
    totalPayments: number;
    totalExpenses: number;
  };
}

interface AgeingBucketSummary {
  notDue: number;
  bucket0_30: number;
  bucket31_60: number;
  bucket61_90: number;
  bucket90Plus: number;
  totalPending: number;
  totalInterest: number;
}

interface AgeingBillRow {
  id: string;
  kind: 'RECEIVABLE' | 'PAYABLE';
  billNo: string;
  dueDate: string;
  partyName: string;
  pendingAmount: number;
  overdueDays: number;
  bucket: string;
  interestAccrued: number;
}

interface AgeingRes {
  annualInterestPercent?: number;
  receivableSummary: AgeingBucketSummary;
  payableSummary: AgeingBucketSummary;
  receivables: AgeingBillRow[];
  payables: AgeingBillRow[];
}

const VOUCHER_TYPES = ['ALL', 'SALES', 'PURCHASE', 'RECEIPT', 'PAYMENT', 'EXPENSE', 'KHATA'];

export function DayBookScreen({ online }: { online: boolean }) {
  const [tab, setTab] = useState<DayBookTab>('daybook');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [fromDate, setFromDate] = useState(new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(new Date().toISOString().slice(0, 10));
  const [voucherType, setVoucherType] = useState('ALL');
  const [search, setSearch] = useState('');

  const [dayBook, setDayBook] = useState<DayBookRes | null>(null);
  const [ageing, setAgeing] = useState<AgeingRes | null>(null);

  const loadData = useCallback(async () => {
    if (!online) {
      setError('Connect to internet to refresh Day Book & Bill-by-Bill Ageing.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        from: fromDate,
        to: toDate,
        voucherType,
        ...(search.trim() ? { search: search.trim() } : {}),
      }).toString();
      const [db, ag] = await Promise.all([
        mobileApiFetch<DayBookRes>(`/accounting/day-book?${qs}`),
        mobileApiFetch<AgeingRes>('/accounting/ageing?type=ALL'),
      ]);
      setDayBook(db);
      setAgeing(ag);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Day Book / Ageing');
    } finally {
      setLoading(false);
    }
  }, [fromDate, online, search, toDate, voucherType]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void loadData()} />}
    >
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { key: 'daybook', label: `Day Book (${dayBook?.rows.length ?? 0})` },
          { key: 'ageing', label: 'Bill Ageing' },
        ]}
      />

      {error ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      {tab === 'daybook' && (
        <View style={{ gap: 10 }}>
          <View style={styles.rowBetween}>
            <TextInput
              value={fromDate}
              onChangeText={setFromDate}
              placeholder="From YYYY-MM-DD"
              style={[commonStyles.input, { flex: 1 }]}
            />
            <TextInput
              value={toDate}
              onChangeText={setToDate}
              placeholder="To YYYY-MM-DD"
              style={[commonStyles.input, { flex: 1 }]}
            />
          </View>

          <IosSearchBar
            value={search}
            onChangeText={setSearch}
            placeholder="Filter voucher # or party..."
          />

          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {VOUCHER_TYPES.map((vt) => (
                <TouchableOpacity
                  key={vt}
                  onPress={() => setVoucherType(vt)}
                  style={[
                    styles.typeChip,
                    voucherType === vt && { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: voucherType === vt ? COLORS.primary : COLORS.muted,
                    }}
                  >
                    {vt}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          {dayBook && (
            <View style={styles.summaryStrip}>
              <View style={styles.sumCell}>
                <Text style={styles.sumLbl}>Sales</Text>
                <Text style={[styles.sumVal, { color: COLORS.emerald }]}>
                  {formatInr(dayBook.summary.totalSales)}
                </Text>
              </View>
              <View style={styles.sumCell}>
                <Text style={styles.sumLbl}>Purchase</Text>
                <Text style={[styles.sumVal, { color: COLORS.rose }]}>
                  {formatInr(dayBook.summary.totalPurchases)}
                </Text>
              </View>
              <View style={styles.sumCell}>
                <Text style={styles.sumLbl}>Receipts</Text>
                <Text style={[styles.sumVal, { color: COLORS.primary }]}>
                  {formatInr(dayBook.summary.totalReceipts)}
                </Text>
              </View>
            </View>
          )}

          {(dayBook?.rows ?? []).length === 0 ? (
            <EmptyNotice title="No vouchers in range" subtitle="Adjust dates or voucher type filter." />
          ) : (
            (dayBook?.rows ?? []).map((row) => (
              <View key={row.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partyName}>{row.partyOrLedger}</Text>
                    <Text style={styles.meta}>
                      {row.voucherNo} • {formatShortDate(row.date)} • {row.narration}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text
                      style={[
                        styles.amtTxt,
                        { color: row.debitAmount > 0 ? COLORS.emerald : COLORS.rose },
                      ]}
                    >
                      {formatInr(row.amount)}
                    </Text>
                    <StatusPill
                      label={row.voucherType}
                      tone={row.debitAmount > 0 ? 'indigo' : 'amber'}
                    />
                  </View>
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {tab === 'ageing' && ageing && (
        <View style={{ gap: 10 }}>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Receivables Ageing Summary</Text>
            <View style={styles.rowBetween}>
              <Text style={styles.meta}>Total Pending: {formatInr(ageing.receivableSummary.totalPending)}</Text>
              <Text style={[styles.meta, { color: COLORS.rose, fontWeight: '700' }]}>
                90+ Days: {formatInr(ageing.receivableSummary.bucket90Plus)}
              </Text>
            </View>
            <View style={[styles.rowBetween, { marginTop: 6 }]}>
              <Text style={styles.meta}>0-30d: {formatInr(ageing.receivableSummary.bucket0_30)}</Text>
              <Text style={styles.meta}>31-60d: {formatInr(ageing.receivableSummary.bucket31_60)}</Text>
              <Text style={styles.meta}>61-90d: {formatInr(ageing.receivableSummary.bucket61_90)}</Text>
            </View>
            {ageing.receivableSummary.totalInterest > 0 && (
              <Text style={[styles.meta, { color: COLORS.amber, fontWeight: '700', marginTop: 6 }]}>
                Accrued Overdue Interest ({ageing.annualInterestPercent}% p.a.):{' '}
                {formatInr(ageing.receivableSummary.totalInterest)}
              </Text>
            )}
          </View>

          {ageing.receivables.length === 0 ? (
            <EmptyNotice title="No pending receivable bills" subtitle="All customer invoices are settled." />
          ) : (
            ageing.receivables.map((b) => (
              <View key={b.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partyName}>{b.partyName}</Text>
                    <Text style={styles.meta}>
                      {b.billNo} • Due {formatShortDate(b.dueDate)}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={[styles.amtTxt, { color: COLORS.rose }]}>{formatInr(b.pendingAmount)}</Text>
                    <StatusPill
                      label={b.overdueDays > 0 ? `${b.overdueDays}d Overdue` : 'Not Due'}
                      tone={b.overdueDays > 30 ? 'rose' : b.overdueDays > 0 ? 'amber' : 'emerald'}
                    />
                  </View>
                </View>
              </View>
            ))
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  typeChip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  summaryStrip: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 8,
  },
  sumCell: { flex: 1, alignItems: 'center' },
  sumLbl: { fontSize: 10, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  sumVal: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  partyName: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  meta: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  amtTxt: { fontSize: 15, fontWeight: '800' },
});
