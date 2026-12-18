import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { PERMISSIONS, hasAnyPermission, type StaffAttendancePhase } from '@dgyard/shared';
import {
  KpiMetricCard,
  SectionTitle,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import { PressableScale, SkeletonPulseCard, StaggerCard } from '../components/MotionMobile';
import { mobileApiFetch } from '../lib/api';
import {
  getCachedBusinessProfile,
  getCachedInvoices,
  getCachedOrders,
  getCachedProducts,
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
  trend?: Array<{ date: string; label: string; sales: number; collections: number }>;
}

function AnimatedMiniBar({ pct, color }: { pct: number; color: string }) {
  const reduced = useReducedMotion();
  const h = useSharedValue(reduced ? pct : 6);

  useEffect(() => {
    h.value = reduced ? pct : withTiming(pct, { duration: 420 });
  }, [pct, reduced, h]);

  const barStyle = useAnimatedStyle(() => ({
    height: `${h.value}%`,
    backgroundColor: color,
  }));

  return <Animated.View style={[styles.trendBar, barStyle]} />;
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
  const [refreshing, setRefreshing] = useState(false);

  const loadDashboard = useCallback(async () => {
    const [biz, prods, ords, invs] = await Promise.all([
      getCachedBusinessProfile(),
      getCachedProducts(),
      getCachedOrders(),
      getCachedInvoices(),
    ]);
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
  const canManageProducts = perms.includes(PERMISSIONS.PRODUCTS_MANAGE);
  const canManageDealers = perms.includes(PERMISSIONS.DEALERS_MANAGE);
  const canViewAllDealers = perms.includes(PERMISSIONS.DEALERS_VIEW);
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
      title: canManageProducts ? 'Product & Scan' : 'Product Catalog',
      sub: canManageProducts ? 'Add / Edit / Barcode' : 'Rate List & Stock',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      allow: hasAnyPermission(perms, [PERMISSIONS.PRODUCTS_VIEW, PERMISSIONS.PRODUCTS_MANAGE]),
    },
    {
      key: 'dealers',
      title: canViewAllDealers || canManageDealers ? 'Customers / Dealers' : 'My Customers',
      sub: 'Directory & Ledger',
      bg: '#E0E7FF',
      fg: COLORS.primaryDark,
      allow: hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]),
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
      title: perms.includes(PERMISSIONS.ORDERS_BOOK) ? 'Book Order' : 'Orders',
      sub: perms.includes(PERMISSIONS.ORDERS_APPROVE) ? 'Orders & Approvals' : 'Book & Track Orders',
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
      key: 'visits',
      title: 'Field Visits',
      sub: 'Customer Check-In',
      bg: '#FEF3C7',
      fg: '#B45309',
      allow: hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL]),
    },
    {
      key: 'attendance',
      title: 'Selfie Check-In',
      sub: attendancePhase?.checkedIn ? 'Duty Marked • View / Check Out' : 'Attendance & GPS Punch',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      allow: user.roleCode !== 'OWNER',
    },
    {
      key: 'inventory',
      title: 'Stock & Batches',
      sub: perms.includes(PERMISSIONS.INVENTORY_DISPATCH) ? 'Godowns & Transfers' : 'Stock Availability',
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
      {/* Bright Pearl Aurora Glass Executive Hero */}
      <StaggerCard index={0} style={styles.heroCard}>
        <View style={styles.heroGlowIndigo} pointerEvents="none" />
        <View style={styles.heroGlowRose} pointerEvents="none" />
        <View style={styles.heroSpecular} pointerEvents="none" />
        <View style={styles.heroTopRow}>
          {logoDataUrl ? (
            <View style={styles.logoFrame}>
              <Image source={{ uri: logoDataUrl }} style={styles.logoImg} resizeMode="contain" />
            </View>
          ) : (
            <View style={styles.logoFrame}>
              <Image
                source={require('../../assets/icon.png')}
                style={[styles.logoImg, { borderRadius: 12 }]}
                resizeMode="cover"
              />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.heroBiz}>
              {user.business.name}
            </Text>
            <Text style={styles.heroUser}>{user.fullName}</Text>
            <Text style={styles.heroRole}>
              {user.roleName} • D.G.Yard One
            </Text>
          </View>
          <StatusPill label={online ? 'Online' : 'Offline'} tone={online ? 'emerald' : 'amber'} />
        </View>
      </StaggerCard>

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
      {!summary ? (
        <View style={styles.kpiGrid}>
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonPulseCard key={idx} height={92} style={{ width: '48.2%' }} />
          ))}
        </View>
      ) : (
        <View style={styles.kpiGrid}>
          {hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]) && (
            <KpiMetricCard
              label="Total Sales"
              value={formatInr(k?.totalSales)}
              sub="Tap to open Sales Register"
              tone="indigo"
              onPress={() => onNavigate('sales')}
            />
          )}
          {hasAnyPermission(perms, [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.COLLECTIONS_CREATE]) && (
            <KpiMetricCard
              label="Collections"
              value={formatInr(k?.totalCollection)}
              sub="Payments received"
              tone="emerald"
              onPress={() => onNavigate('collections')}
            />
          )}
          {hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]) && (
            <KpiMetricCard
              label={canViewAllDealers ? 'Customer Receivable' : 'Customer Dues'}
              value={formatInr(k?.dealerOutstanding)}
              sub={canViewAllDealers ? 'Total outstanding dues' : 'Assigned customer dues'}
              tone="amber"
              onPress={() => onNavigate('dealers')}
            />
          )}
          {perms.includes(PERMISSIONS.INVENTORY_VIEW) && (
            <KpiMetricCard
              label="Stock Value"
              value={formatInr(k?.totalStockValue)}
              sub={`${k?.lowStockProductsCount ?? 0} Low Stock Items`}
              tone="violet"
              onPress={() => onNavigate('inventory')}
            />
          )}
          {hasAnyPermission(perms, [
            PERMISSIONS.ORDERS_BOOK,
            PERMISSIONS.ORDERS_VIEW_ALL,
            PERMISSIONS.ORDERS_VIEW_OWN,
          ]) && (
            <KpiMetricCard
              label="Orders Booked"
              value={formatInr(k?.totalOrders)}
              sub={`${k?.pendingOrdersCount ?? 0} Pending Orders`}
              tone="sky"
              onPress={() => onNavigate('orders')}
            />
          )}
          {perms.includes(PERMISSIONS.PURCHASE_VIEW) && (
            <KpiMetricCard
              label="Purchase Bills"
              value={formatInr(k?.totalPurchase)}
              sub={`Payable: ${formatInr(k?.supplierOutstanding)}`}
              tone="rose"
              onPress={() => onNavigate('purchases')}
            />
          )}
        </View>
      )}

      {summary?.trend &&
        summary.trend.length > 0 &&
        hasAnyPermission(perms, [
          PERMISSIONS.SALES_VIEW,
          PERMISSIONS.SALES_CREATE,
          PERMISSIONS.COLLECTIONS_VIEW,
          PERMISSIONS.ACCOUNTING_VIEW,
          PERMISSIONS.REPORTS_SALES,
          PERMISSIONS.REPORTS_FINANCIAL,
        ]) && (
        <View style={commonStyles.card}>
          <View style={styles.trendHead}>
            <Text style={styles.trendTitle}>7-Day Sales vs Collections</Text>
            <View style={styles.legendRow}>
              <Text style={styles.legendSales}>■ Sales</Text>
              <Text style={styles.legendColl}>■ Coll.</Text>
            </View>
          </View>
          <View style={styles.trendPlot}>
            {(() => {
              const maxVal = Math.max(
                100,
                ...summary.trend.flatMap((t) => [t.sales, t.collections]),
              );
              return summary.trend.map((pt) => (
                <View key={pt.date} style={styles.trendCol}>
                  <View style={styles.trendBarsRow}>
                    <AnimatedMiniBar
                      pct={Math.max(6, Math.min(100, (pt.sales / maxVal) * 100))}
                      color={COLORS.primary}
                    />
                    <AnimatedMiniBar
                      pct={Math.max(6, Math.min(100, (pt.collections / maxVal) * 100))}
                      color={COLORS.emerald}
                    />
                  </View>
                  <Text style={styles.trendLbl}>{pt.label}</Text>
                </View>
              ));
            })()}
          </View>
        </View>
      )}

      {/* Quick Actions */}
      <SectionTitle title="Quick Launch" actionLabel="All Modules ›" onAction={() => onNavigate('apps')} />
      <StaggerCard index={2} style={styles.actionGrid}>
        {quickActions.map((item) => (
          <PressableScale
            key={item.key}
            onPress={() => onNavigate(item.key)}
            style={[styles.actionTile, { backgroundColor: item.bg }]}
          >
            <View style={styles.actionTileTop}>
              <Text style={[styles.actionTitle, { color: item.fg }]}>{item.title}</Text>
              <Text style={[styles.actionChevron, { color: item.fg }]}>›</Text>
            </View>
            <Text style={styles.actionSub}>{item.sub}</Text>
          </PressableScale>
        ))}
      </StaggerCard>

      {(pendingCount > 0 || !online) && (
        <View style={commonStyles.card}>
          <View style={styles.syncHeader}>
            <View style={{ flex: 1 }}>
              <Text style={commonStyles.cardTitle}>Offline Changes</Text>
              <Text style={styles.syncSub}>
                <Text style={{ fontWeight: '800', color: pendingCount > 0 ? COLORS.amber : COLORS.emerald }}>
                  {pendingCount} saved offline
                </Text>{' '}
                • {syncSettings.lastSyncAt ? `Last synced ${new Date(syncSettings.lastSyncAt).toLocaleTimeString('en-IN')}` : 'Waiting for internet'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => void onSyncNow()}
              disabled={syncing || !online}
              style={[styles.syncBtn, { opacity: syncing || !online ? 0.55 : 1 }]}
            >
              {syncing ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.syncBtnText}>Sync Now</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: RADIUS.xl,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    padding: 18,
    gap: 12,
    ...SHADOWS.floating,
  },
  heroGlowIndigo: {
    position: 'absolute',
    top: -45,
    right: -35,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(99, 102, 241, 0.14)',
  },
  heroGlowRose: {
    position: 'absolute',
    bottom: -55,
    left: -30,
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: 'rgba(244, 114, 182, 0.12)',
  },
  heroSpecular: {
    position: 'absolute',
    top: 0,
    left: 22,
    right: 22,
    height: 2,
    backgroundColor: '#FFFFFF',
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoFrame: {
    width: 50,
    height: 50,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.primarySoft,
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.card,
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
  heroBiz: { color: COLORS.primary, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  heroUser: { color: COLORS.text, fontSize: 18, fontWeight: '800', marginTop: 1, letterSpacing: -0.3 },
  heroRole: { color: COLORS.muted, fontSize: 11, fontWeight: '600', marginTop: 2 },
  heroCacheRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(99, 102, 241, 0.12)',
    paddingTop: 10,
  },
  heroCacheItem: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '600' },
  heroDot: { color: COLORS.mutedLight, fontSize: 10 },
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
    padding: 15,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    ...SHADOWS.card,
  },
  actionTileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actionChevron: { fontSize: 16, fontWeight: '800', opacity: 0.65 },
  actionTitle: { fontSize: 14, fontWeight: '800', letterSpacing: -0.2 },
  actionSub: { fontSize: 11, color: COLORS.muted, marginTop: 4 },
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
  trendHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  trendTitle: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  legendRow: { flexDirection: 'row', gap: 10 },
  legendSales: { fontSize: 10, fontWeight: '700', color: COLORS.primary },
  legendColl: { fontSize: 10, fontWeight: '700', color: COLORS.emerald },
  trendPlot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', height: 92, paddingTop: 6 },
  trendCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  trendBarsRow: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 3, width: '100%', justifyContent: 'center' },
  trendBar: { width: 8, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  trendLbl: { marginTop: 6, fontSize: 10, fontWeight: '700', color: COLORS.muted },
});
