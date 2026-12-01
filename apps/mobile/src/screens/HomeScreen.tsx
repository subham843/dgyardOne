import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { getOfflineCacheStats } from '../lib/offline-db';
import { COLORS, commonStyles } from '../lib/theme';
import type { MobileSessionUser, SyncSettings } from '../lib/types';

export type MobileTabKey =
  | 'home'
  | 'orders'
  | 'dealers'
  | 'visits'
  | 'attendance'
  | 'collections'
  | 'smartScan'
  | 'more';

export function HomeScreen({
  user,
  online,
  pendingCount,
  syncSettings,
  syncing,
  onSyncNow,
  onToggleAutoSync,
  onNavigate,
}: {
  user: MobileSessionUser;
  online: boolean;
  pendingCount: number;
  syncSettings: SyncSettings;
  syncing: boolean;
  onSyncNow: () => Promise<void>;
  onToggleAutoSync: (enabled: boolean) => Promise<void>;
  onNavigate: (tab: MobileTabKey) => void;
}) {
  const [dealerCount, setDealerCount] = useState(0);
  const [productCount, setProductCount] = useState(0);
  const [orderCount, setOrderCount] = useState(0);
  const [invoiceCount, setInvoiceCount] = useState(0);

  const loadCacheCounts = useCallback(async () => {
    const stats = await getOfflineCacheStats();
    setDealerCount(stats.dealers);
    setProductCount(stats.products);
    setOrderCount(stats.orders);
    setInvoiceCount(stats.invoices);
  }, []);

  useEffect(() => {
    void loadCacheCounts();
  }, [loadCacheCounts, syncSettings.lastSyncAt]);

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <View style={[commonStyles.card, styles.heroCard]}>
        <Text style={styles.heroBrand}>{user.business.name}</Text>
        <Text style={styles.heroName}>{user.fullName}</Text>
        <Text style={styles.heroRole}>
          {user.roleName} • {user.branch?.name ?? 'Main Branch'}
        </Text>
      </View>

      <View style={commonStyles.card}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={commonStyles.cardTitle}>Offline Sync Status</Text>
            <Text style={styles.subText}>
              {online ? 'Online (Cloud Connected)' : 'Offline Mode (Saving Locally)'} • Pending:{' '}
              <Text style={{ fontWeight: '800', color: pendingCount > 0 ? COLORS.amber : COLORS.emerald }}>
                {pendingCount}
              </Text>
            </Text>
            <Text style={styles.subText}>
              Last Sync:{' '}
              {syncSettings.lastSyncAt
                ? new Date(syncSettings.lastSyncAt).toLocaleString('en-IN')
                : 'Not synced yet'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void onSyncNow()}
            disabled={syncing}
            style={[styles.syncBtn, { opacity: syncing ? 0.6 : 1 }]}
          >
            {syncing ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.syncBtnText}>Sync Now</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={[styles.rowBetween, styles.switchRow]}>
          <Text style={styles.switchLabel}>Auto Sync when Online</Text>
          <Switch
            value={syncSettings.autoSync}
            onValueChange={(val) => void onToggleAutoSync(val)}
          />
        </View>
      </View>

      <View style={styles.statsRow}>
        <View style={[commonStyles.card, styles.statBox]}>
          <Text style={styles.statNum}>{dealerCount}</Text>
          <Text style={styles.statLbl}>Cached Dealers</Text>
        </View>
        <View style={[commonStyles.card, styles.statBox]}>
          <Text style={styles.statNum}>{productCount}</Text>
          <Text style={styles.statLbl}>Cached Products</Text>
        </View>
        <View style={[commonStyles.card, styles.statBox]}>
          <Text style={[styles.statNum, { color: pendingCount > 0 ? COLORS.amber : COLORS.emerald }]}>
            {pendingCount}
          </Text>
          <Text style={styles.statLbl}>Queued Offline</Text>
        </View>
      </View>

      <View style={styles.statsRow}>
        <View style={[commonStyles.card, styles.statBox]}>
          <Text style={styles.statNum}>{orderCount}</Text>
          <Text style={styles.statLbl}>Cached Orders</Text>
        </View>
        <View style={[commonStyles.card, styles.statBox]}>
          <Text style={styles.statNum}>{invoiceCount}</Text>
          <Text style={styles.statLbl}>Cached Invoices</Text>
        </View>
      </View>

      <View style={commonStyles.card}>
        <Text style={commonStyles.cardTitle}>Field Quick Actions</Text>
        <View style={styles.grid}>
          {[
            { tab: 'orders' as const, title: 'Book Order', sub: 'Offline / Online', color: '#eff6ff', fg: '#1d4ed8' },
            { tab: 'collections' as const, title: 'Collect Payment', sub: 'Cash / UPI / Cheque', color: '#ecfdf5', fg: '#047857' },
            { tab: 'visits' as const, title: 'Dealer Visit', sub: 'Check-In & Notes', color: '#fffbeb', fg: '#b45309' },
            { tab: 'attendance' as const, title: 'Attendance', sub: 'Selfie + GPS Duty', color: '#f5f3ff', fg: '#6d28d9' },
          ].map((item) => (
            <TouchableOpacity
              key={item.tab}
              onPress={() => onNavigate(item.tab)}
              style={[styles.actionTile, { backgroundColor: item.color }]}
            >
              <Text style={[styles.actionTitle, { color: item.fg }]}>{item.title}</Text>
              <Text style={styles.actionSub}>{item.sub}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  heroCard: { backgroundColor: COLORS.dark, borderColor: COLORS.dark },
  heroBrand: { color: '#93c5fd', fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  heroName: { color: '#ffffff', fontSize: 20, fontWeight: '800', marginTop: 4 },
  heroRole: { color: '#cbd5e1', fontSize: 12, marginTop: 3 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  subText: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  syncBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
  },
  syncBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  switchRow: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  switchLabel: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  statsRow: { flexDirection: 'row', gap: 8 },
  statBox: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  statNum: { fontSize: 19, fontWeight: '800', color: COLORS.text },
  statLbl: { fontSize: 11, color: COLORS.muted, marginTop: 2, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  actionTile: {
    width: '48%',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  actionTitle: { fontSize: 14, fontWeight: '700' },
  actionSub: { fontSize: 11, color: COLORS.muted, marginTop: 3 },
});
