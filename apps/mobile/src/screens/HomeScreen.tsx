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
import { PERMISSIONS, hasAnyPermission, type StaffAttendancePhase } from '@dgyard/shared';
import {
  KpiMetricCard,
  SectionTitle,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import { SkeletonPulseCard } from '../components/MotionMobile';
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
  onToggleAutoSync: _onToggleAutoSync,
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
        // Offline SQLite fallback below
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

  const canCreateSales = hasAnyPermission(perms, [PERMISSIONS.SALES_CREATE, PERMISSIONS.SALES_VIEW]);
  const canManageProducts = perms.includes(PERMISSIONS.PRODUCTS_MANAGE);
  const canManageDealers = perms.includes(PERMISSIONS.DEALERS_MANAGE);
  const canViewAllDealers = perms.includes(PERMISSIONS.DEALERS_VIEW);
  const canCollections = hasAnyPermission(perms, [
    PERMISSIONS.COLLECTIONS_CREATE,
    PERMISSIONS.COLLECTIONS_VIEW,
  ]);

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
      title: 'Sales Bill',
      sub: 'Invoice & PDF',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      allow: canCreateSales,
    },
    {
      key: 'quotations',
      title: 'Estimate',
      sub: 'Quote & Convert',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      allow: canCreateSales,
    },
    {
      key: 'products',
      title: canManageProducts ? 'Items & Scan' : 'Item Rates',
      sub: canManageProducts ? 'Add / Barcode' : 'Rate & Stock',
      bg: COLORS.cardMuted,
      fg: COLORS.text,
      allow: hasAnyPermission(perms, [PERMISSIONS.PRODUCTS_VIEW, PERMISSIONS.PRODUCTS_MANAGE]),
    },
    {
      key: 'dealers',
      title: canViewAllDealers || canManageDealers ? 'Parties' : 'My Parties',
      sub: 'Dues & Ledger',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      allow: hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]),
    },
    {
      key: 'purchases',
      title: 'Purchase',
      sub: 'Stock-In Bill',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      allow: hasAnyPermission(perms, [PERMISSIONS.PURCHASE_VIEW, PERMISSIONS.PURCHASE_MANAGE]),
    },
    {
      key: 'collections',
      title: 'Payment In',
      sub: 'Cash / UPI',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      allow: canCollections,
    },
    {
      key: 'orders',
      title: perms.includes(PERMISSIONS.ORDERS_BOOK) ? 'Book Order' : 'Orders',
      sub: 'Order Status',
      bg: COLORS.cardMuted,
      fg: COLORS.text,
      allow: hasAnyPermission(perms, [
        PERMISSIONS.ORDERS_BOOK,
        PERMISSIONS.ORDERS_VIEW_ALL,
        PERMISSIONS.ORDERS_VIEW_OWN,
      ]),
    },
    {
      key: 'visits',
      title: 'Visits',
      sub: 'Shop Check-In',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      allow: hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL]),
    },
    {
      key: 'attendance',
      title: 'Check-In',
      sub: attendancePhase?.checkedIn ? 'Marked Today' : 'Selfie Punch',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      allow: user.roleCode !== 'OWNER',
    },
    {
      key: 'inventory',
      title: 'Stock',
      sub: 'Godown & Batch',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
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
      {/* Compact Business Header Card */}
      <View style={styles.bizCard}>
        <View style={styles.logoFrame}>
          {logoDataUrl ? (
            <Image source={{ uri: logoDataUrl }} style={styles.logoImg} resizeMode="contain" />
          ) : (
            <Image
              source={require('../../assets/icon.png')}
              style={[styles.logoImg, { borderRadius: 10 }]}
              resizeMode="cover"
            />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={styles.bizName}>
            {user.business.name}
          </Text>
          <Text numberOfLines={1} style={styles.userSub}>
            {user.fullName} • {user.roleName}
          </Text>
        </View>
        <StatusPill label={online ? 'Online' : 'Offline'} tone={online ? 'emerald' : 'amber'} />
      </View>

      {/* Easy-Invoice 1-Tap Counter Strip */}
      {(canCreateSales || canCollections) && (
        <View style={styles.counterBar}>
          {canCreateSales && (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => onNavigate('sales')}
              style={styles.counterPrimaryBtn}
            >
              <Text style={styles.counterPrimaryTxt}>+ New Invoice</Text>
            </TouchableOpacity>
          )}
          {canCollections ? (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => onNavigate('collections')}
              style={styles.counterSecondaryBtn}
            >
              <Text style={styles.counterSecondaryTxt}>+ Payment In</Text>
            </TouchableOpacity>
          ) : canCreateSales ? (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => onNavigate('quotations')}
              style={styles.counterSecondaryBtn}
            >
              <Text style={styles.counterSecondaryTxt}>+ Estimate</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      {/* Staff Attendance Check-In/Out Strip */}
      {attendancePhase?.isStaff && (
        <View
          style={[
            styles.attBannerCard,
            attendancePhase.promptType === 'CHECK_OUT'
              ? { borderColor: '#FDE68A', backgroundColor: COLORS.amberSoft }
              : attendancePhase.promptType === 'CHECK_IN'
                ? { borderColor: '#C9DBD5', backgroundColor: COLORS.primarySoft }
                : { borderColor: '#BBF7D0', backgroundColor: COLORS.emeraldSoft },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.attBannerTitle}>
              {attendancePhase.promptType === 'CHECK_IN'
                ? 'Check-In Due'
                : attendancePhase.promptType === 'CHECK_OUT'
                  ? `Shift Done (${workingHoursEnd}) • Check Out`
                  : attendancePhase.checkedOut
                    ? 'Attendance Done ✓'
                    : `On Duty (${workingHoursStart}–${workingHoursEnd})`}
            </Text>
            <Text style={styles.attBannerSub}>
              {attendancePhase.promptType === 'CHECK_IN'
                ? 'Capture selfie + GPS to start.'
                : attendancePhase.promptType === 'CHECK_OUT'
                  ? 'Capture selfie + GPS to check out.'
                  : attendancePhase.checkedOut
                    ? 'Check-In & Check-Out saved.'
                    : `Check-Out opens at ${workingHoursEnd}.`}
            </Text>
          </View>
          {attendancePhase.promptType === 'CHECK_IN' ||
          attendancePhase.promptType === 'CHECK_OUT' ? (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() =>
                onTriggerAttendancePrompt?.(attendancePhase.promptType as 'CHECK_IN' | 'CHECK_OUT')
              }
              style={[
                styles.attActionBtn,
                {
                  backgroundColor:
                    attendancePhase.promptType === 'CHECK_OUT' ? COLORS.violet : COLORS.primary,
                },
              ]}
            >
              <Text style={styles.attActionTxt}>
                {attendancePhase.promptType === 'CHECK_OUT' ? 'Check Out' : 'Check In'}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => onNavigate('attendance')}
              style={[styles.attActionBtn, { backgroundColor: COLORS.emerald }]}
            >
              <Text style={styles.attActionTxt}>View</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Date Filter */}
      <SegmentedControl
        value={preset}
        onChange={setPreset}
        options={[
          { key: 'today', label: 'Today' },
          { key: 'yesterday', label: 'Yesterday' },
          { key: 'this_week', label: '7 Days' },
          { key: 'this_month', label: 'Month' },
        ]}
      />

      {/* Metrics Grid */}
      {!summary ? (
        <View style={styles.kpiGrid}>
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonPulseCard key={idx} height={86} style={{ width: '48.2%' }} />
          ))}
        </View>
      ) : (
        <View style={styles.kpiGrid}>
          {canCreateSales && (
            <KpiMetricCard
              label="Sales"
              value={formatInr(k?.totalSales)}
              sub="Bills register"
              tone="indigo"
              onPress={() => onNavigate('sales')}
            />
          )}
          {canCollections && (
            <KpiMetricCard
              label="Received"
              value={formatInr(k?.totalCollection)}
              sub="Payments in"
              tone="emerald"
              onPress={() => onNavigate('collections')}
            />
          )}
          {hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]) && (
            <KpiMetricCard
              label="Party Dues"
              value={formatInr(k?.dealerOutstanding)}
              sub="Pending balance"
              tone="amber"
              onPress={() => onNavigate('dealers')}
            />
          )}
          {perms.includes(PERMISSIONS.INVENTORY_VIEW) && (
            <KpiMetricCard
              label="Stock Value"
              value={formatInr(k?.totalStockValue)}
              sub={`${k?.lowStockProductsCount ?? 0} low stock`}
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
              label="Orders"
              value={formatInr(k?.totalOrders)}
              sub={`${k?.pendingOrdersCount ?? 0} pending`}
              tone="sky"
              onPress={() => onNavigate('orders')}
            />
          )}
          {perms.includes(PERMISSIONS.PURCHASE_VIEW) && (
            <KpiMetricCard
              label="Purchases"
              value={formatInr(k?.totalPurchase)}
              sub={`Due: ${formatInr(k?.supplierOutstanding)}`}
              tone="rose"
              onPress={() => onNavigate('purchases')}
            />
          )}
        </View>
      )}

      {/* Quick Shortcuts */}
      <SectionTitle title="Quick Shortcuts" actionLabel="All ›" onAction={() => onNavigate('apps')} />
      <View style={styles.actionGrid}>
        {quickActions.map((item) => (
          <TouchableOpacity
            key={item.key}
            activeOpacity={0.8}
            onPress={() => onNavigate(item.key)}
            style={[styles.actionTile, { backgroundColor: '#FFFFFF' }]}
          >
            <View style={[styles.actionDot, { backgroundColor: item.bg }]}>
              <Text style={[styles.actionDotTxt, { color: item.fg }]}>›</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={styles.actionTitle}>
                {item.title}
              </Text>
              <Text numberOfLines={1} style={styles.actionSub}>
                {item.sub}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>

      {/* Static 7-Day Chart */}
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
              <Text style={styles.trendTitle}>Last 7 Days</Text>
              <View style={styles.legendRow}>
                <Text style={styles.legendSales}>■ Sales</Text>
                <Text style={styles.legendColl}>■ Paid</Text>
              </View>
            </View>
            <View style={styles.trendPlot}>
              {(() => {
                const maxVal = Math.max(
                  100,
                  ...summary.trend.flatMap((t) => [t.sales, t.collections]),
                );
                return summary.trend.map((pt) => {
                  const sPct = Math.max(6, Math.min(100, (pt.sales / maxVal) * 100));
                  const cPct = Math.max(6, Math.min(100, (pt.collections / maxVal) * 100));
                  return (
                    <View key={pt.date} style={styles.trendCol}>
                      <View style={styles.trendBarsRow}>
                        <View style={[styles.trendBar, { height: `${sPct}%`, backgroundColor: COLORS.primary }]} />
                        <View style={[styles.trendBar, { height: `${cPct}%`, backgroundColor: COLORS.emerald }]} />
                      </View>
                      <Text style={styles.trendLbl}>{pt.label}</Text>
                    </View>
                  );
                });
              })()}
            </View>
          </View>
        )}

      {/* Offline Sync Strip */}
      {(pendingCount > 0 || !online) && (
        <View style={commonStyles.card}>
          <View style={styles.syncHeader}>
            <View style={{ flex: 1 }}>
              <Text style={commonStyles.cardTitle}>Sync Status</Text>
              <Text style={styles.syncSub}>
                <Text style={{ fontWeight: '700', color: pendingCount > 0 ? COLORS.amber : COLORS.emerald }}>
                  {pendingCount} pending
                </Text>{' '}
                • {syncSettings.lastSyncAt ? new Date(syncSettings.lastSyncAt).toLocaleTimeString('en-IN') : 'Offline'}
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
                <Text style={styles.syncBtnText}>Sync</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bizCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
    ...SHADOWS.card,
  },
  logoFrame: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImg: { width: '100%', height: '100%' },
  bizName: { fontSize: 15, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  userSub: { fontSize: 12, fontWeight: '500', color: COLORS.muted, marginTop: 1 },
  counterBar: {
    flexDirection: 'row',
    gap: 10,
  },
  counterPrimaryBtn: {
    flex: 1,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterPrimaryTxt: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  counterSecondaryBtn: {
    flex: 1,
    backgroundColor: COLORS.violetSoft,
    borderWidth: 1,
    borderColor: '#F3CFC1',
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterSecondaryTxt: {
    color: COLORS.violet,
    fontSize: 14,
    fontWeight: '800',
  },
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
    gap: 9,
  },
  actionTile: {
    width: '48.4%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: RADIUS.md,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  actionDot: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionDotTxt: { fontSize: 17, fontWeight: '800', lineHeight: 19 },
  actionTitle: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  actionSub: { fontSize: 11, color: COLORS.muted, marginTop: 1 },
  syncHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  syncSub: { fontSize: 12, color: COLORS.muted, marginTop: -2 },
  syncBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADIUS.md,
  },
  syncBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  attBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: 12,
  },
  attBannerTitle: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  attBannerSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 1 },
  attActionBtn: {
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  attActionTxt: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  trendHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  trendTitle: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  legendRow: { flexDirection: 'row', gap: 10 },
  legendSales: { fontSize: 10, fontWeight: '700', color: COLORS.primary },
  legendColl: { fontSize: 10, fontWeight: '700', color: COLORS.emerald },
  trendPlot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', height: 86, paddingTop: 6 },
  trendCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  trendBarsRow: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 3, width: '100%', justifyContent: 'center' },
  trendBar: { width: 8, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  trendLbl: { marginTop: 5, fontSize: 10, fontWeight: '700', color: COLORS.muted },
});
