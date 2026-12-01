import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { PERMISSIONS, hasAnyPermission, type StaffAttendancePhase } from '@dgyard/shared';
import {
  KpiMetricCard,
  SectionTitle,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import {
  getCachedBusinessProfile,
  getCachedInvoices,
  getCachedOrders,
  getCachedProducts,
  getOfflineCacheStats,
} from '../lib/offline-db';
import { COLORS, RADIUS, SHADOWS, commonStyles, formatInr } from '../lib/theme';
import type { MobileModuleKey, MobileSessionUser, SyncSettings } from '../lib/types';

type RangePreset = 'today' | 'yesterday' | 'this_week' | 'this_month';

interface DashboardSummary {
  kpis: {
    totalSales: number;
    totalOrders: number;
    totalPurchase: number;
    totalCollection: number;
    dealerOutstanding: number;
    supplierOutstanding: number;
    totalStockValue: number;
    lowStockProductsCount: number;
    nearExpiryProductsCount: number;
    todayStaffAttendance: number;
    totalActiveStaff: number;
    staffCurrentlyOnDuty: number;
    dealerVisitsCount: number;
    pendingOrdersCount: number;
    pendingDeliveriesCount: number;
  };
}

export function HomeScreen({
  user,
  online,
  pendingCount,
  syncSettings,
  syncing,
  attendancePhase,
  workingHoursStart = '09:00',
  workingHoursEnd = '20:00',
  onTriggerAttendancePrompt,
  onSyncNow,
  onToggleAutoSync,
  onNavigate,
}: {
  user: MobileSessionUser;
  online: boolean;
  pendingCount: number;
  syncSettings: SyncSettings;
  syncing: boolean;
  attendancePhase?: StaffAttendancePhase;
  workingHoursStart?: string;
  workingHoursEnd?: string;
  onTriggerAttendancePrompt?: (mode: 'CHECK_IN' | 'CHECK_OUT') => void;
  onSyncNow: () => Promise<void>;
  onToggleAutoSync: (enabled: boolean) => Promise<void>;
  onNavigate: (tab: MobileModuleKey) => void;
}) {
  const perms = user.permissions;
  const [preset, setPreset] = useState<RangePreset>('today');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState({ dealers: 0, products: 0, orders: 0, invoices: 0 });
  const [refreshing, setRefreshing] = useState(false);

  const loadDashboard = useCallback(async () => {
    const [stats, biz, prods, ords, invs] = await Promise.all([
      getOfflineCacheStats(),
      getCachedBusinessProfile(),
      getCachedProducts(),
      getCachedOrders(),
      getCachedInvoices(),
    ]);
    setCacheStats(stats);
    if (biz?.logoDataUrl) setLogoDataUrl(biz.logoDataUrl);

    if (online) {
      try {
        const res = await mobileApiFetch<DashboardSummary>(`/dashboard/summary?preset=${preset}`);
        setSummary(res);
        return;
      } catch {
        // Fallback smoothly to offline SQLite metrics below
      }
    }

    const totalSales = invs.reduce((s, i) => s + i.totalAmount, 0);
    const totalOrders = ords.reduce((s, o) => s + o.totalAmount, 0);
    const totalStockValue = prods.reduce(
      (s, p) => s + p.currentStock * (p.purchasePrice ?? p.dealerPrice),
      0,
    );
    const lowStockProductsCount = prods.filter((p) => p.currentStock <= 5).length;
    setSummary({
      kpis: {
        totalSales,
        totalOrders,
        totalPurchase: 0,
        totalCollection: invs.reduce((s, i) => s + i.paidAmount, 0),
        dealerOutstanding: invs.reduce((s, i) => s + i.balanceAmount, 0),
        supplierOutstanding: 0,
        totalStockValue,
        lowStockProductsCount,
        nearExpiryProductsCount: 0,
        todayStaffAttendance: 0,
        totalActiveStaff: 0,
        staffCurrentlyOnDuty: 0,
        dealerVisitsCount: 0,
        pendingOrdersCount: ords.filter((o) =>
          ['PENDING', 'APPROVED', 'PARTIAL'].includes(o.status),
        ).length,
        pendingDeliveriesCount: 0,
      },
    });
  }, [online, preset]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, syncSettings.lastSyncAt]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await loadDashboard();
    } finally {
      setRefreshing(false);
    }
  }

  type QuickActionItem = {
    key: MobileModuleKey;
    title: string;
    sub: string;
    bg: string;
    fg: string;
    allow: boolean;
  };
  const quickRaw: QuickActionItem[] = [
    {
      key: 'sales',
      title: 'Sales Billing',
      sub: 'Invoice & Print/Share',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      allow: hasAnyPermission(perms, [PERMISSIONS.SALES_CREATE, PERMISSIONS.SALES_VIEW]),
    },
    {
      key: 'products',
      title: 'Product & Scan',
      sub: 'Add / Edit / Barcode',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      allow: hasAnyPermission(perms, [PERMISSIONS.PRODUCTS_VIEW, PERMISSIONS.PRODUCTS_MANAGE]),
    },
    {
      key: 'purchases',
      title: 'Purchase Bill',
      sub: 'Stock-In & OCR Scan',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      allow: hasAnyPermission(perms, [PERMISSIONS.PURCHASE_VIEW, PERMISSIONS.PURCHASE_MANAGE]),
    },
    {
      key: 'orders',
      title: 'Book Order',
      sub: 'Offline Cart & Approval',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      allow: hasAnyPermission(perms, [PERMISSIONS.ORDERS_BOOK, PERMISSIONS.ORDERS_VIEW_ALL, PERMISSIONS.ORDERS_VIEW_OWN]),
    },
    {
      key: 'collections',
      title: 'Collections',
      sub: 'Cash / UPI / Cheque',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      allow: hasAnyPermission(perms, [PERMISSIONS.COLLECTIONS_CREATE, PERMISSIONS.COLLECTIONS_VIEW]),
    },
    {
      key: 'inventory',
      title: 'Stock & Batches',
      sub: 'Godowns & Transfers',
      bg: '#F1F5F9',
      fg: COLORS.text,
      allow: perms.includes(PERMISSIONS.INVENTORY_VIEW),
    },
  ];
  const quickActions = quickRaw.filter((a) => a.allow);

  const k = summary?.kpis;

  return (
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} />}
    >
      {/* Apple-Style Obsidian Glass Executive Hero */}
      <View style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          {logoDataUrl ? (
            <View style={styles.logoFrame}>
              <Image source={{ uri: logoDataUrl }} style={styles.logoImg} resizeMode="contain" />
            </View>
          ) : (
            <View style={styles.heroBadge}>
              <Text style={styles.heroBadgeText}>✦</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.heroBiz}>
              {user.business.name}
            </Text>
            <Text style={styles.heroUser}>{user.fullName}</Text>
            <Text style={styles.heroRole}>
              {user.roleName} • {user.branch?.name ?? 'Main Branch'}
            </Text>
          </View>
          <StatusPill label={online ? 'CLOUD' : 'OFFLINE'} tone={online ? 'emerald' : 'amber'} />
        </View>

        <View style={styles.heroCacheRow}>
          <Text style={styles.heroCacheItem}>{cacheStats.products} Products</Text>
          <Text style={styles.heroDot}>•</Text>
          <Text style={styles.heroCacheItem}>{cacheStats.dealers} Dealers</Text>
          <Text style={styles.heroDot}>•</Text>
          <Text style={styles.heroCacheItem}>{cacheStats.invoices} Bills Cached</Text>
        </View>
      </View>

      {/* Staff Attendance Status Banner (Check-In Pending / End-of-Shift Check-Out Card) */}
      {attendancePhase?.isStaff && (
        <View
          style={[
            styles.attBannerCard,
            attendancePhase.promptType === 'CHECK_OUT'
              ? { borderColor: '#FCD34D', backgroundColor: '#FFFBEB' }
              : attendancePhase.promptType === 'CHECK_IN'
                ? { borderColor: '#C7D2FE', backgroundColor: '#EEF2FF' }
                : { borderColor: '#A7F3D0', backgroundColor: '#ECFDF5' },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.attBannerTitle}>
              {attendancePhase.promptType === 'CHECK_IN'
                ? 'Duty Check-In Pending'
                : attendancePhase.promptType === 'CHECK_OUT'
                  ? `Shift Ended (${workingHoursEnd}) — Check Out Due`
                  : attendancePhase.checkedOut
                    ? 'Duty Completed Today ✓'
                    : `On Duty (${workingHoursStart} – ${workingHoursEnd})`}
            </Text>
            <Text style={styles.attBannerSub}>
              {attendancePhase.promptType === 'CHECK_IN'
                ? 'Mark your Selfie + GPS Check-In to start your shift.'
                : attendancePhase.promptType === 'CHECK_OUT'
                  ? 'Working hours have ended. Capture selfie & GPS to Check Out.'
                  : attendancePhase.checkedOut
                    ? 'Both Check-In and Check-Out recorded for today.'
                    : `Check-Out option unlocks on dashboard after ${workingHoursEnd} IST.`}
            </Text>
          </View>
          {attendancePhase.promptType === 'CHECK_IN' ||
          attendancePhase.promptType === 'CHECK_OUT' ? (
            <TouchableOpacity
              onPress={() => onTriggerAttendancePrompt?.(attendancePhase.promptType as 'CHECK_IN' | 'CHECK_OUT')}
              style={[
                styles.attActionBtn,
                {
                  backgroundColor:
                    attendancePhase.promptType === 'CHECK_OUT' ? COLORS.amber : COLORS.primary,
                },
              ]}
            >
              <Text style={styles.attActionTxt}>
                {attendancePhase.promptType === 'CHECK_OUT' ? 'Check Out' : 'Check In'}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={() => onNavigate('attendance')}
              style={[styles.attActionBtn, { backgroundColor: COLORS.emerald }]}
            >
              <Text style={styles.attActionTxt}>View</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Date Range Segmented Control */}
      <SegmentedControl
        value={preset}
        onChange={setPreset}
        options={[
          { key: 'today', label: 'Today' },
          { key: 'yesterday', label: 'Yesterday' },
          { key: 'this_week', label: 'This Week' },
          { key: 'this_month', label: 'This Month' },
        ]}
      />

      {/* Executive KPI Grid */}
      <View style={styles.kpiGrid}>
        <KpiMetricCard
          label="Total Sales"
          value={formatInr(k?.totalSales)}
          sub="Tap to open Sales Register"
          tone="indigo"
          onPress={() => onNavigate('sales')}
        />
        <KpiMetricCard
          label="Collections"
          value={formatInr(k?.totalCollection)}
          sub="Payments received"
          tone="emerald"
          onPress={() => onNavigate('collections')}
        />
        <KpiMetricCard
          label="Dealer Receivable"
          value={formatInr(k?.dealerOutstanding)}
          sub="Total outstanding dues"
          tone="amber"
          onPress={() => onNavigate('dealers')}
        />
        <KpiMetricCard
          label="Stock Value"
          value={formatInr(k?.totalStockValue)}
          sub={`${k?.lowStockProductsCount ?? 0} Low Stock Items`}
          tone="violet"
          onPress={() => onNavigate('inventory')}
        />
        <KpiMetricCard
          label="Orders Booked"
          value={formatInr(k?.totalOrders)}
          sub={`${k?.pendingOrdersCount ?? 0} Pending Orders`}
          tone="sky"
          onPress={() => onNavigate('orders')}
        />
        <KpiMetricCard
          label="Purchase Bills"
          value={formatInr(k?.totalPurchase)}
          sub={`Payable: ${formatInr(k?.supplierOutstanding)}`}
          tone="rose"
          onPress={() => onNavigate('purchases')}
        />
      </View>

      {/* Quick Actions */}
      <SectionTitle title="Quick Launch" actionLabel="All Modules ›" onAction={() => onNavigate('apps')} />
      <View style={styles.actionGrid}>
        {quickActions.map((item) => (
          <TouchableOpacity
            key={item.key}
            activeOpacity={0.82}
            onPress={() => onNavigate(item.key)}
            style={[styles.actionTile, { backgroundColor: item.bg }]}
          >
            <Text style={[styles.actionTitle, { color: item.fg }]}>{item.title}</Text>
            <Text style={styles.actionSub}>{item.sub}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Offline Two-Way Sync Card */}
      <View style={commonStyles.card}>
        <View style={styles.syncHeader}>
          <View style={{ flex: 1 }}>
            <Text style={commonStyles.cardTitle}>Local Database &amp; Auto Sync</Text>
            <Text style={styles.syncSub}>
              Pending Queue:{' '}
              <Text style={{ fontWeight: '800', color: pendingCount > 0 ? COLORS.amber : COLORS.emerald }}>
                {pendingCount}
              </Text>{' '}
              • {syncSettings.lastSyncAt ? new Date(syncSettings.lastSyncAt).toLocaleTimeString('en-IN') : 'Not synced yet'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void onSyncNow()}
            disabled={syncing}
            style={[styles.syncBtn, { opacity: syncing ? 0.65 : 1 }]}
          >
            {syncing ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.syncBtnText}>Sync Now</Text>
            )}
          </TouchableOpacity>
        </View>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Auto Sync when Online</Text>
          <Switch
            value={syncSettings.autoSync}
            trackColor={{ false: '#CBD5E1', true: '#A5B4FC' }}
            thumbColor={syncSettings.autoSync ? COLORS.primary : '#F8FAFC'}
            onValueChange={(val) => void onToggleAutoSync(val)}
          />
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    backgroundColor: COLORS.darkCard,
    borderRadius: RADIUS.xl,
    padding: 18,
    gap: 12,
    ...SHADOWS.floating,
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoFrame: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImg: { width: '100%', height: '100%' },
  heroBadge: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBadgeText: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  heroBiz: { color: '#A5B4FC', fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  heroUser: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', marginTop: 1 },
  heroRole: { color: '#CBD5E1', fontSize: 11, marginTop: 2 },
  heroCacheRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
    paddingTop: 10,
  },
  heroCacheItem: { color: '#E2E8F0', fontSize: 11, fontWeight: '600' },
  heroDot: { color: '#64748B', fontSize: 10 },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  actionTile: {
    width: '48.2%',
    borderRadius: RADIUS.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(15, 23, 42, 0.06)',
  },
  actionTitle: { fontSize: 14, fontWeight: '800' },
  actionSub: { fontSize: 11, color: COLORS.muted, marginTop: 3 },
  syncHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  syncSub: { fontSize: 12, color: COLORS.muted, marginTop: -4 },
  syncBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADIUS.md,
  },
  syncBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  switchLabel: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  attBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    padding: 14,
  },
  attBannerTitle: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  attBannerSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2, lineHeight: 16 },
  attActionBtn: {
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  attActionTxt: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
});
