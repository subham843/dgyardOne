import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { EmptyNotice, SegmentedControl } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { COLORS, commonStyles, formatInr } from '../lib/theme';

type ReportTab = 'sales' | 'gst' | 'inventory' | 'collections' | 'staff';

export function ReportsScreen({ online }: { online: boolean }) {
  const [tab, setTab] = useState<ReportTab>('sales');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  const loadReport = useCallback(async () => {
    if (!online) return;
    setLoading(true);
    try {
      const url = tab === 'inventory' ? '/reports/inventory' : `/reports/${tab}`;
      const res = await mobileApiFetch<Record<string, unknown>>(url);
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [online, tab]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const entries = data ? Object.entries(data).filter(([, v]) => typeof v !== 'object' || v === null) : [];
  const listKey = data
    ? Object.keys(data).find((k) => Array.isArray(data[k]))
    : undefined;
  const rows = listKey ? ((data?.[listKey] as Array<Record<string, unknown>>) || []) : [];

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { key: 'sales', label: 'Sales' },
          { key: 'gst', label: 'GST' },
          { key: 'inventory', label: 'Stock' },
          { key: 'collections', label: 'Collections' },
          { key: 'staff', label: 'Staff' },
        ]}
      />

      {!online ? (
        <EmptyNotice title="Offline Mode" subtitle="Connect to internet to view live analytical reports." />
      ) : loading ? (
        <ActivityIndicator color={COLORS.primary} />
      ) : !data ? (
        <EmptyNotice title="Report unavailable" subtitle="Insufficient permissions or no data." />
      ) : (
        <View style={{ gap: 12 }}>
          {entries.length > 0 && (
            <View style={commonStyles.card}>
              <Text style={commonStyles.cardTitle}>Summary Metrics</Text>
              {entries.map(([k, v]) => (
                <View key={k} style={styles.row}>
                  <Text style={styles.key}>{k.replace(/([A-Z])/g, ' $1')}</Text>
                  <Text style={styles.val}>
                    {typeof v === 'number' && /amount|total|tax|value|due|collection|sales/i.test(k)
                      ? formatInr(v)
                      : String(v ?? '-')}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {rows.length > 0 && (
            <View style={commonStyles.card}>
              <Text style={commonStyles.cardTitle}>
                Breakdown ({rows.length} rows)
              </Text>
              {rows.slice(0, 60).map((item, idx) => {
                const label =
                  (item.shopName as string) ||
                  (item.name as string) ||
                  (item.fullName as string) ||
                  (item.invoiceNumber as string) ||
                  (item.month as string) ||
                  `Row #${idx + 1}`;
                const amt =
                  (item.totalAmount as number) ??
                  (item.totalSales as number) ??
                  (item.stockValue as number) ??
                  (item.amount as number) ??
                  (item.outstanding as number);
                return (
                  <View key={idx} style={styles.row}>
                    <Text numberOfLines={1} style={[styles.key, { flex: 1 }]}>
                      {label}
                    </Text>
                    {amt !== undefined && <Text style={styles.val}>{formatInr(amt)}</Text>}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  key: { fontSize: 12, fontWeight: '600', color: COLORS.muted, textTransform: 'capitalize' },
  val: { fontSize: 13, fontWeight: '700', color: COLORS.text },
});
