import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PERMISSIONS, hasAnyPermission } from '@dgyard/shared';
import { EmptyNotice, SegmentedControl } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { COLORS, commonStyles, formatInr } from '../lib/theme';

type ReportTab = 'sales' | 'gst' | 'collections' | 'inventory' | 'staff';

export function ReportsScreen({
  online,
  permissions = [],
}: {
  online: boolean;
  permissions?: string[];
}) {
  const reportTabs = useMemo<Array<{ key: ReportTab; label: string }>>(() => {
    const tabs: Array<{ key: ReportTab; label: string }> = [];
    if (permissions.includes(PERMISSIONS.REPORTS_SALES)) {
      tabs.push({ key: 'sales', label: 'Sales' });
    }
    if (permissions.includes(PERMISSIONS.REPORTS_FINANCIAL)) {
      tabs.push({ key: 'gst', label: 'GST' });
    }
    if (hasAnyPermission(permissions, [PERMISSIONS.REPORTS_FINANCIAL, PERMISSIONS.REPORTS_SALES])) {
      tabs.push({ key: 'collections', label: 'Payments' });
    }
    if (permissions.includes(PERMISSIONS.REPORTS_INVENTORY)) {
      tabs.push({ key: 'inventory', label: 'Stock' });
    }
    if (permissions.includes(PERMISSIONS.REPORTS_STAFF)) {
      tabs.push({ key: 'staff', label: 'Staff' });
    }
    return tabs;
  }, [permissions]);

  const [tab, setTab] = useState<ReportTab>(reportTabs[0]?.key ?? 'sales');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (reportTabs.length > 0 && !reportTabs.some((t) => t.key === tab)) {
      setTab(reportTabs[0].key);
    }
  }, [reportTabs, tab]);

  const loadReport = useCallback(async () => {
    if (!online || reportTabs.length === 0) return;
    setLoading(true);
    try {
      const res = await mobileApiFetch<Record<string, unknown>>(`/reports/${tab}`);
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [online, tab, reportTabs.length]);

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
      {reportTabs.length > 0 ? (
        <SegmentedControl value={tab} onChange={setTab} options={reportTabs} />
      ) : (
        <EmptyNotice title="No Reports Permitted" subtitle="Your role does not have access to reports." />
      )}

      {!online ? (
        <EmptyNotice title="Offline Mode" subtitle="Connect to internet to view live reports." />
      ) : loading ? (
        <ActivityIndicator color={COLORS.primary} />
      ) : !data ? (
        <EmptyNotice title="Report unavailable" subtitle="No data found for this report." />
      ) : (
        <View style={{ gap: 12 }}>
          {entries.length > 0 && (
            <View style={commonStyles.card}>
              <Text style={commonStyles.cardTitle}>Summary</Text>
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
                Details ({rows.length})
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
