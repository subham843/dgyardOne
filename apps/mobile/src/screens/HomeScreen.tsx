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
import { KpiMetricCard, SegmentedControl, StatusPill } from '../components/IosUi';
import { SkeletonPulseCard } from '../components/MotionMobile';
import { mobileApiFetch } from '../lib/api';
import {
  getCachedBusinessProfile,
  getCachedInvoices,
  getCachedOrders,
  getCachedProducts,
} from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatInr } from '../lib/theme';
import type { MobileModuleKey, MobileSessionUser, SyncSettings } from '../lib/types';

type RangePreset = 'today' | 'this_month';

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
    pendingOrdersCount: number;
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
        pendingOrdersCount: ords.filter((o) =>
          ['PENDING', 'APPROVED', 'PARTIAL'].includes(o.status),
        ).length,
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
  const canCollections = hasAnyPermission(perms, [
    PERMISSIONS.COLLECTIONS_CREATE,
    PERMISSIONS.COLLECTIONS_VIEW,
  ]);
  const canDealers = hasAnyPermission(perms, [
    PERMISSIONS.DEALERS_VIEW,
    PERMISSIONS.DEALERS_VIEW_ASSIGNED,
  ]);
  const canProducts = hasAnyPermission(perms, [
    PERMISSIONS.PRODUCTS_VIEW,
    PERMISSIONS.PRODUCTS_MANAGE,
  ]);
  const canOrders = hasAnyPermission(perms, [
    PERMISSIONS.ORDERS_BOOK,
    PERMISSIONS.ORDERS_VIEW_ALL,
    PERMISSIONS.ORDERS_VIEW_OWN,
  ]);

  const k = summary?.kpis;

  // Keep Home super clean: show up to 4 essential shortcuts only
  type ShortTile = { key: MobileModuleKey; label: string; bg: string; fg: string; show: boolean };
  const quickRaw: ShortTile[] = [
    { key: 'quotations', label: 'Estimate', bg: COLORS.violetSoft, fg: COLORS.violet, show: canCreateSales },
    { key: 'dealers', label: 'Parties', bg: COLORS.amberSoft, fg: COLORS.amber, show: canDealers },
    { key: 'products', label: 'Items', bg: COLORS.primarySoft, fg: COLORS.primary, show: canProducts },
    { key: 'purchases', label: 'Purchase', bg: COLORS.skySoft, fg: COLORS.sky, show: hasAnyPermission(perms, [PERMISSIONS.PURCHASE_VIEW, PERMISSIONS.PURCHASE_MANAGE]) },
    { key: 'orders', label: 'Orders', bg: COLORS.cardMuted, fg: COLORS.text, show: canOrders },
    { key: 'attendance', label: 'Check-In', bg: COLORS.primarySoft, fg: COLORS.primary, show: user.roleCode !== 'OWNER' },
    { key: 'visits', label: 'Visits', bg: COLORS.amberSoft, fg: COLORS.amber, show: hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL]) },
    { key: 'expenses', label: 'Expenses', bg: COLORS.roseSoft, fg: COLORS.rose, show: hasAnyPermission(perms, [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.ATTENDANCE_SELF]) },
  ];
  const shortcuts = quickRaw.filter((s) => s.show).slice(0, 5);

  return (
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} />}
    >
      {/* 1. Compact Business Card */}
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

      {/* 2. Staff Attendance Banner (only for non-owner staff) */}
      {attendancePhase?.isStaff && (
        <View
          style={[
            styles.attCard,
            attendancePhase.promptType === 'CHECK_OUT'
              ? { borderColor: '#FDE68A', backgroundColor: COLORS.amberSoft }
              : attendancePhase.promptType === 'CHECK_IN'
                ? { borderColor: '#C9DBD5', backgroundColor: COLORS.primarySoft }
                : { borderColor: '#BBF7D0', backgroundColor: COLORS.emeraldSoft },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.attTitle}>
              {attendancePhase.promptType === 'CHECK_IN'
                ? 'Duty Check-In Due'
                : attendancePhase.promptType === 'CHECK_OUT'
                  ? `Shift Done (${workingHoursEnd}) • Check Out`
                  : attendancePhase.checkedOut
                    ? 'Attendance Done ✓'
                    : `On Duty (${workingHoursStart}–${workingHoursEnd})`}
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
                styles.attBtn,
                {
                  backgroundColor:
                    attendancePhase.promptType === 'CHECK_OUT' ? COLORS.violet : COLORS.primary,
                },
              ]}
            >
              <Text style={styles.attBtnTxt}>
                {attendancePhase.promptType === 'CHECK_OUT' ? 'Check Out' : 'Check In'}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => onNavigate('attendance')}
              style={[styles.attBtn, { backgroundColor: COLORS.emerald }]}
            >
              <Text style={styles.attBtnTxt}>View</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* 3. Primary 1-Tap Counter Actions */}
      {(canCreateSales || canCollections) && (
        <View style={styles.counterRow}>
          {canCreateSales && (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => onNavigate('sales')}
              style={styles.primaryCounterBtn}
            >
              <Text style={styles.primaryCounterTxt}>+ New Bill</Text>
            </TouchableOpacity>
          )}
          {canCollections ? (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => onNavigate('collections')}
              style={styles.secondaryCounterBtn}
            >
              <Text style={styles.secondaryCounterTxt}>+ Payment In</Text>
            </TouchableOpacity>
          ) : canCreateSales ? (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => onNavigate('quotations')}
              style={styles.secondaryCounterBtn}
            >
              <Text style={styles.secondaryCounterTxt}>+ Estimate</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      {/* 4. Simple Today / Month Summary */}
      <View style={styles.rowBetween}>
        <Text style={styles.secHeading}>Summary</Text>
        <SegmentedControl
          value={preset}
          onChange={setPreset}
          options={[
            { key: 'today', label: 'Today' },
            { key: 'this_month', label: 'This Month' },
          ]}
        />
      </View>

      {!summary ? (
        <View style={styles.kpiGrid}>
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonPulseCard key={idx} height={78} style={{ width: '48.2%' }} />
          ))}
        </View>
      ) : (
        <View style={styles.kpiGrid}>
          {canCreateSales && (
            <KpiMetricCard
              label="Sales"
              value={formatInr(k?.totalSales)}
              tone="indigo"
              onPress={() => onNavigate('sales')}
            />
          )}
          {canCollections && (
            <KpiMetricCard
              label="Received"
              value={formatInr(k?.totalCollection)}
              tone="emerald"
              onPress={() => onNavigate('collections')}
            />
          )}
          {canDealers && (
            <KpiMetricCard
              label="Party Dues"
              value={formatInr(k?.dealerOutstanding)}
              tone="amber"
              onPress={() => onNavigate('dealers')}
            />
          )}
          {perms.includes(PERMISSIONS.INVENTORY_VIEW) ? (
            <KpiMetricCard
              label="Stock Value"
              value={formatInr(k?.totalStockValue)}
              sub={k?.lowStockProductsCount ? `${k.lowStockProductsCount} low` : undefined}
              tone="violet"
              onPress={() => onNavigate('inventory')}
            />
          ) : canOrders ? (
            <KpiMetricCard
              label="Orders"
              value={formatInr(k?.totalOrders)}
              tone="sky"
              onPress={() => onNavigate('orders')}
            />
          ) : null}
        </View>
      )}

      {/* 5. Clean Quick Links Row */}
      <View style={styles.rowBetween}>
        <Text style={styles.secHeading}>Quick Access</Text>
        <TouchableOpacity onPress={() => onNavigate('apps')}>
          <Text style={styles.moreLink}>All Modules ›</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.chipGrid}>
        {shortcuts.map((s) => (
          <TouchableOpacity
            key={s.key}
            activeOpacity={0.8}
            onPress={() => onNavigate(s.key)}
            style={styles.quickChip}
          >
            <View style={[styles.chipDot, { backgroundColor: s.bg }]}>
              <Text style={[styles.chipDotTxt, { color: s.fg }]}>›</Text>
            </View>
            <Text numberOfLines={1} style={styles.quickChipTxt}>
              {s.label}
            </Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => onNavigate('apps')}
          style={styles.quickChip}
        >
          <View style={[styles.chipDot, { backgroundColor: COLORS.cardMuted }]}>
            <Text style={[styles.chipDotTxt, { color: COLORS.text }]}>⊞</Text>
          </View>
          <Text numberOfLines={1} style={styles.quickChipTxt}>
            More
          </Text>
        </TouchableOpacity>
      </View>

      {/* 6. Compact Sync Banner (only when needed) */}
      {(pendingCount > 0 || !online) && (
        <View style={styles.syncCard}>
          <Text style={styles.syncTxt}>
            {pendingCount > 0 ? `${pendingCount} offline saved` : 'Offline mode'}
            {syncSettings.lastSyncAt
              ? ` • ${new Date(syncSettings.lastSyncAt).toLocaleTimeString('en-IN')}`
              : ''}
          </Text>
          <TouchableOpacity
            onPress={() => void onSyncNow()}
            disabled={syncing || !online}
            style={[styles.syncBtn, { opacity: syncing || !online ? 0.55 : 1 }]}
          >
            {syncing ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.syncBtnTxt}>Sync</Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bizCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
  },
  logoFrame: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImg: { width: '100%', height: '100%' },
  bizName: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  userSub: { fontSize: 12, color: COLORS.muted, marginTop: 1 },
  attCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  attTitle: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  attBtn: {
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  attBtnTxt: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  counterRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryCounterBtn: {
    flex: 1,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryCounterTxt: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  secondaryCounterBtn: {
    flex: 1,
    backgroundColor: COLORS.violetSoft,
    borderWidth: 1,
    borderColor: '#F3CFC1',
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondaryCounterTxt: {
    color: COLORS.violet,
    fontSize: 15,
    fontWeight: '800',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  secHeading: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  moreLink: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickChip: {
    width: '31.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 9,
    paddingVertical: 11,
  },
  chipDot: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipDotTxt: { fontSize: 13, fontWeight: '800' },
  quickChipTxt: { flex: 1, fontSize: 12, fontWeight: '700', color: COLORS.text },
  syncCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  syncTxt: { fontSize: 12, fontWeight: '600', color: COLORS.muted },
  syncBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  syncBtnTxt: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
});
