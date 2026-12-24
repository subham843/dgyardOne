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
import { Ionicons } from '@expo/vector-icons';
import { PERMISSIONS, hasAnyPermission, type StaffAttendancePhase } from '@dgyard/shared';
import { KpiMetricCard, SectionTitle, SegmentedControl, StatusPill } from '../components/IosUi';
import { PressableScale, SkeletonPulseCard, StaggerCard } from '../components/MotionMobile';
import { mobileApiFetch } from '../lib/api';
import {
  getCachedBusinessProfile,
  getCachedInvoices,
  getCachedOrders,
  getCachedProducts,
} from '../lib/offline-db';
import { COLORS, FONT, RADIUS, SHADOWS, commonStyles, formatInr } from '../lib/theme';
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

  type ShortTile = {
    key: MobileModuleKey;
    label: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    bg: string;
    fg: string;
    show: boolean;
  };
  const quickRaw: ShortTile[] = [
    { key: 'quotations', label: 'Estimate', icon: 'document-text-outline', bg: COLORS.violetSoft, fg: COLORS.violet, show: canCreateSales },
    { key: 'dealers', label: 'Parties', icon: 'people-outline', bg: COLORS.amberSoft, fg: COLORS.amber, show: canDealers },
    { key: 'products', label: 'Items', icon: 'cube-outline', bg: COLORS.primarySoft, fg: COLORS.primary, show: canProducts },
    { key: 'purchases', label: 'Purchase', icon: 'cart-outline', bg: COLORS.skySoft, fg: COLORS.sky, show: hasAnyPermission(perms, [PERMISSIONS.PURCHASE_VIEW, PERMISSIONS.PURCHASE_MANAGE]) },
    { key: 'orders', label: 'Orders', icon: 'bag-handle-outline', bg: COLORS.cardMuted, fg: COLORS.text, show: canOrders },
    { key: 'attendance', label: 'Check-In', icon: 'camera-outline', bg: COLORS.primarySoft, fg: COLORS.primary, show: user.roleCode !== 'OWNER' },
    { key: 'visits', label: 'Visits', icon: 'location-outline', bg: COLORS.amberSoft, fg: COLORS.amber, show: hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL]) },
    { key: 'expenses', label: 'Expenses', icon: 'card-outline', bg: COLORS.roseSoft, fg: COLORS.rose, show: hasAnyPermission(perms, [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.ATTENDANCE_SELF]) },
  ];
  const shortcuts = quickRaw.filter((s) => s.show).slice(0, 5);

  return (
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} />}
    >
      {/* 1. Compact Apple Business Card */}
      <StaggerCard index={0} style={styles.bizCard}>
        <View style={styles.logoFrame}>
          {logoDataUrl ? (
            <Image source={{ uri: logoDataUrl }} style={styles.logoImg} resizeMode="contain" />
          ) : (
            <Image
              source={require('../../assets/icon.png')}
              style={[styles.logoImg, { borderRadius: 9 }]}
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
        <StatusPill
          label={online ? 'Online' : 'Offline'}
          icon={online ? 'cloud-done-outline' : 'cloud-offline-outline'}
          tone={online ? 'emerald' : 'amber'}
        />
      </StaggerCard>

      {/* 2. Staff Attendance Strip */}
      {attendancePhase?.isStaff && (
        <StaggerCard
          index={1}
          style={[
            styles.attCard,
            attendancePhase.promptType === 'CHECK_OUT'
              ? { borderColor: '#FDE68A', backgroundColor: COLORS.amberSoft }
              : attendancePhase.promptType === 'CHECK_IN'
                ? { borderColor: '#C9DBD5', backgroundColor: COLORS.primarySoft }
                : { borderColor: '#BBF7D0', backgroundColor: COLORS.emeraldSoft },
          ]}
        >
          <View style={styles.attIconWrap}>
            <Ionicons
              name={attendancePhase.checkedOut ? 'checkmark-circle' : 'camera-outline'}
              size={15}
              color={
                attendancePhase.promptType === 'CHECK_OUT'
                  ? COLORS.amber
                  : attendancePhase.checkedOut
                    ? COLORS.emerald
                    : COLORS.primary
              }
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.attTitle}>
              {attendancePhase.promptType === 'CHECK_IN'
                ? 'Duty Check-In Due'
                : attendancePhase.promptType === 'CHECK_OUT'
                  ? `Shift Done (${workingHoursEnd})`
                  : attendancePhase.checkedOut
                    ? 'Attendance Done'
                    : `On Duty (${workingHoursStart}–${workingHoursEnd})`}
            </Text>
          </View>
          {attendancePhase.promptType === 'CHECK_IN' ||
          attendancePhase.promptType === 'CHECK_OUT' ? (
            <PressableScale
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
            </PressableScale>
          ) : (
            <PressableScale
              onPress={() => onNavigate('attendance')}
              style={[styles.attBtn, { backgroundColor: COLORS.emerald }]}
            >
              <Text style={styles.attBtnTxt}>View</Text>
            </PressableScale>
          )}
        </StaggerCard>
      )}

      {/* 3. Apple-Style 1-Tap Counter Actions */}
      {(canCreateSales || canCollections) && (
        <StaggerCard index={2} style={styles.counterRow}>
          {canCreateSales && (
            <PressableScale onPress={() => onNavigate('sales')} style={styles.primaryCounterBtn}>
              <Ionicons name="add-circle" size={16} color="#FFFFFF" />
              <Text style={styles.primaryCounterTxt}>New Bill</Text>
            </PressableScale>
          )}
          {canCollections ? (
            <PressableScale onPress={() => onNavigate('collections')} style={styles.secondaryCounterBtn}>
              <Ionicons name="wallet-outline" size={15} color={COLORS.violet} />
              <Text style={styles.secondaryCounterTxt}>Payment In</Text>
            </PressableScale>
          ) : canCreateSales ? (
            <PressableScale onPress={() => onNavigate('quotations')} style={styles.secondaryCounterBtn}>
              <Ionicons name="document-text-outline" size={15} color={COLORS.violet} />
              <Text style={styles.secondaryCounterTxt}>Estimate</Text>
            </PressableScale>
          ) : null}
        </StaggerCard>
      )}

      {/* 4. Period Toggle + Clean KPIs */}
      <View style={styles.rowBetween}>
        <Text style={styles.secHeading}>OVERVIEW</Text>
        <SegmentedControl
          value={preset}
          onChange={setPreset}
          options={[
            { key: 'today', label: 'Today', icon: 'today-outline' },
            { key: 'this_month', label: 'Month', icon: 'calendar-outline' },
          ]}
        />
      </View>

      {!summary ? (
        <View style={styles.kpiGrid}>
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonPulseCard key={idx} height={74} style={{ width: '48.4%' }} />
          ))}
        </View>
      ) : (
        <StaggerCard index={3} style={styles.kpiGrid}>
          {canCreateSales && (
            <KpiMetricCard
              label="Sales"
              value={formatInr(k?.totalSales)}
              icon="receipt-outline"
              tone="indigo"
              onPress={() => onNavigate('sales')}
            />
          )}
          {canCollections && (
            <KpiMetricCard
              label="Received"
              value={formatInr(k?.totalCollection)}
              icon="wallet-outline"
              tone="emerald"
              onPress={() => onNavigate('collections')}
            />
          )}
          {canDealers && (
            <KpiMetricCard
              label="Party Dues"
              value={formatInr(k?.dealerOutstanding)}
              icon="people-outline"
              tone="amber"
              onPress={() => onNavigate('dealers')}
            />
          )}
          {perms.includes(PERMISSIONS.INVENTORY_VIEW) ? (
            <KpiMetricCard
              label="Stock Value"
              value={formatInr(k?.totalStockValue)}
              sub={k?.lowStockProductsCount ? `${k.lowStockProductsCount} low` : undefined}
              icon="cube-outline"
              tone="violet"
              onPress={() => onNavigate('inventory')}
            />
          ) : canOrders ? (
            <KpiMetricCard
              label="Orders"
              value={formatInr(k?.totalOrders)}
              icon="bag-handle-outline"
              tone="sky"
              onPress={() => onNavigate('orders')}
            />
          ) : null}
        </StaggerCard>
      )}

      {/* 5. Apple Squircle Quick Access */}
      <SectionTitle title="Quick Access" actionLabel="All Modules" onAction={() => onNavigate('apps')} />
      <StaggerCard index={4} style={styles.chipGrid}>
        {shortcuts.map((s) => (
          <PressableScale
            key={s.key}
            onPress={() => onNavigate(s.key)}
            style={styles.quickChip}
          >
            <View style={[styles.chipDot, { backgroundColor: s.bg }]}>
              <Ionicons name={s.icon} size={15} color={s.fg} />
            </View>
            <Text numberOfLines={1} style={styles.quickChipTxt}>
              {s.label}
            </Text>
          </PressableScale>
        ))}
        <PressableScale onPress={() => onNavigate('apps')} style={styles.quickChip}>
          <View style={[styles.chipDot, { backgroundColor: COLORS.cardMuted }]}>
            <Ionicons name="grid-outline" size={14} color={COLORS.text} />
          </View>
          <Text numberOfLines={1} style={styles.quickChipTxt}>
            More
          </Text>
        </PressableScale>
      </StaggerCard>

      {/* 6. Compact Sync Card */}
      {(pendingCount > 0 || !online) && (
        <View style={styles.syncCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
            <Ionicons
              name={pendingCount > 0 ? 'sync-circle-outline' : 'cloud-offline-outline'}
              size={16}
              color={pendingCount > 0 ? COLORS.amber : COLORS.muted}
            />
            <Text numberOfLines={1} style={styles.syncTxt}>
              {pendingCount > 0 ? `${pendingCount} offline saved` : 'Offline mode'}
              {syncSettings.lastSyncAt
                ? ` • ${new Date(syncSettings.lastSyncAt).toLocaleTimeString('en-IN')}`
                : ''}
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
    padding: 11,
    ...SHADOWS.card,
  },
  logoFrame: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImg: { width: '100%', height: '100%' },
  bizName: { ...FONT.bold, fontSize: 13.5, color: COLORS.text, letterSpacing: -0.2 },
  userSub: { ...FONT.medium, fontSize: 10.5, color: COLORS.muted, marginTop: 1 },
  attCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  attIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attTitle: { ...FONT.bold, fontSize: 12, color: COLORS.text },
  attBtn: {
    borderRadius: RADIUS.sm,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  attBtnTxt: { ...FONT.bold, color: '#FFFFFF', fontSize: 11 },
  counterRow: {
    flexDirection: 'row',
    gap: 9,
  },
  primaryCounterBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.card,
  },
  primaryCounterTxt: {
    ...FONT.bold,
    color: '#FFFFFF',
    fontSize: 13,
  },
  secondaryCounterBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: COLORS.violetSoft,
    borderWidth: 1,
    borderColor: '#F3CFC1',
    borderRadius: RADIUS.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryCounterTxt: {
    ...FONT.bold,
    color: COLORS.violet,
    fontSize: 13,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  secHeading: {
    ...FONT.bold,
    fontSize: 11,
    color: COLORS.muted,
    letterSpacing: 0.45,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 9,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickChip: {
    width: '31.5%',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.lg,
    paddingHorizontal: 8,
    paddingVertical: 11,
    ...SHADOWS.card,
  },
  chipDot: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickChipTxt: { ...FONT.semibold, fontSize: 11, color: COLORS.text },
  syncCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  syncTxt: { ...FONT.medium, fontSize: 11, color: COLORS.muted, flex: 1 },
  syncBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  syncBtnTxt: { ...FONT.bold, color: '#FFFFFF', fontSize: 11 },
});
