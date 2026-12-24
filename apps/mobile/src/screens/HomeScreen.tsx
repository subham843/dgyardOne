import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PERMISSIONS, hasAnyPermission, type StaffAttendancePhase } from '@dgyard/shared';
import { KpiMetricCard, SectionTitle, SegmentedControl } from '../components/IosUi';
import { PressableScale, SkeletonPulseCard, StaggerCard } from '../components/MotionMobile';
import { mobileApiFetch } from '../lib/api';
import {
  getCachedDealers,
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
    pendingDeliveriesCount?: number;
    dealerVisitsCount?: number;
  };
}

interface RoleHomeProfile {
  badge: string;
  badgeIcon: React.ComponentProps<typeof Ionicons>['name'];
  primaryCta: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; target: MobileModuleKey } | null;
  secondaryCta: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; target: MobileModuleKey } | null;
  shortcutKeys: MobileModuleKey[];
}

const ROLE_HOME_PROFILES: Record<MobileSessionUser['roleCode'], RoleHomeProfile> = {
  OWNER: {
    badge: 'Owner Command Desk',
    badgeIcon: 'shield-checkmark-outline',
    primaryCta: { label: 'New Bill', icon: 'add-circle', target: 'sales' },
    secondaryCta: { label: 'Payment In', icon: 'wallet-outline', target: 'collections' },
    shortcutKeys: ['quotations', 'purchases', 'dealers', 'staff', 'tracking', 'accounts', 'reports'],
  },
  ACCOUNTANT: {
    badge: 'Accounts & GST Desk',
    badgeIcon: 'calculator-outline',
    primaryCta: { label: 'New Bill', icon: 'receipt-outline', target: 'sales' },
    secondaryCta: { label: 'Add Purchase', icon: 'cart-outline', target: 'purchases' },
    shortcutKeys: ['collections', 'khata', 'daybook', 'accounts', 'expenses', 'reports', 'attendance'],
  },
  SALES_MANAGER: {
    badge: 'Sales Manager Hub',
    badgeIcon: 'trending-up-outline',
    primaryCta: { label: 'Approve Orders', icon: 'bag-handle-outline', target: 'orders' },
    secondaryCta: { label: 'Parties & Team', icon: 'people-outline', target: 'dealers' },
    shortcutKeys: ['sales', 'tracking', 'visits', 'deliveries', 'reports', 'products', 'attendance'],
  },
  SALES_REP: {
    badge: 'Field Sales Workspace',
    badgeIcon: 'compass-outline',
    primaryCta: { label: 'Start Shop Visit', icon: 'location-outline', target: 'visits' },
    secondaryCta: { label: 'Book Order', icon: 'bag-handle-outline', target: 'orders' },
    shortcutKeys: ['collections', 'dealers', 'products', 'attendance', 'expenses', 'payroll'],
  },
  STORE_MANAGER: {
    badge: 'Store & Dispatch Hub',
    badgeIcon: 'cube-outline',
    primaryCta: { label: 'Manage Stock', icon: 'layers-outline', target: 'inventory' },
    secondaryCta: { label: 'Deliveries', icon: 'car-outline', target: 'deliveries' },
    shortcutKeys: ['purchases', 'products', 'orders', 'attendance', 'expenses', 'payroll'],
  },
  TELECALLER: {
    badge: 'Order Booking Desk',
    badgeIcon: 'call-outline',
    primaryCta: { label: 'Book Order', icon: 'bag-handle-outline', target: 'orders' },
    secondaryCta: { label: 'Party Lookup', icon: 'people-outline', target: 'dealers' },
    shortcutKeys: ['products', 'inventory', 'attendance', 'expenses', 'payroll'],
  },
};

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
  const roleCode = user.roleCode;
  const roleProfile = ROLE_HOME_PROFILES[roleCode] ?? ROLE_HOME_PROFILES.SALES_REP;

  const [preset, setPreset] = useState<RangePreset>('today');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [localCounts, setLocalCounts] = useState({ dealers: 0, products: 0, orders: 0 });
  const [refreshing, setRefreshing] = useState(false);

  const loadDashboard = useCallback(async () => {
    const [dealers, prods, ords, invs] = await Promise.all([
      getCachedDealers(),
      getCachedProducts(),
      getCachedOrders(),
      getCachedInvoices(),
    ]);
    setLocalCounts({ dealers: dealers.length, products: prods.length, orders: ords.length });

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
    const totalStockValue = prods.reduce(
      (s, p) => s + p.currentStock * (p.purchasePrice ?? p.dealerPrice),
      0,
    );
    const lowStockProductsCount = prods.filter((p) => p.currentStock <= 5).length;
    setSummary({
      kpis: {
        totalSales,
        totalOrders: ords.length,
        totalPurchase: 0,
        totalCollection: invs.reduce((s, i) => s + i.paidAmount, 0),
        dealerOutstanding: invs.reduce((s, i) => s + i.balanceAmount, 0),
        supplierOutstanding: 0,
        totalStockValue,
        lowStockProductsCount,
        pendingOrdersCount: ords.filter((o) =>
          ['PENDING', 'APPROVED', 'PARTIAL', 'SUBMITTED'].includes(o.status),
        ).length,
        pendingDeliveriesCount: 0,
        dealerVisitsCount: 0,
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

  const SHORTCUT_META: Record<
    MobileModuleKey,
    { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; bg: string; fg: string; show: boolean }
  > = {
    home: { label: 'Home', icon: 'home-outline', bg: COLORS.cardMuted, fg: COLORS.text, show: false },
    apps: { label: 'More', icon: 'grid-outline', bg: COLORS.cardMuted, fg: COLORS.text, show: false },
    notifications: { label: 'Alerts', icon: 'notifications-outline', bg: COLORS.cardMuted, fg: COLORS.text, show: false },
    settings: { label: 'Settings', icon: 'settings-outline', bg: COLORS.cardMuted, fg: COLORS.text, show: true },
    sales: { label: 'Bills', icon: 'receipt-outline', bg: COLORS.primarySoft, fg: COLORS.primary, show: canCreateSales },
    quotations: { label: 'Estimate', icon: 'document-text-outline', bg: COLORS.violetSoft, fg: COLORS.violet, show: canCreateSales },
    challans: { label: 'Challans', icon: 'car-outline', bg: COLORS.skySoft, fg: COLORS.sky, show: canCreateSales },
    purchases: { label: 'Purchase', icon: 'cart-outline', bg: COLORS.skySoft, fg: COLORS.sky, show: hasAnyPermission(perms, [PERMISSIONS.PURCHASE_VIEW, PERMISSIONS.PURCHASE_MANAGE]) },
    inventory: { label: 'Stock', icon: 'layers-outline', bg: COLORS.emeraldSoft, fg: COLORS.emerald, show: perms.includes(PERMISSIONS.INVENTORY_VIEW) },
    products: {
      label: perms.includes(PERMISSIONS.PRODUCTS_MANAGE) ? 'Items' : 'Item Rates',
      icon: 'cube-outline',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      show: canProducts,
    },
    orders: { label: 'Orders', icon: 'bag-handle-outline', bg: COLORS.amberSoft, fg: COLORS.amber, show: canOrders },
    dealers: {
      label: perms.includes(PERMISSIONS.DEALERS_VIEW) ? 'Parties' : 'My Parties',
      icon: 'people-outline',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      show: canDealers,
    },
    suppliers: { label: 'Suppliers', icon: 'business-outline', bg: COLORS.roseSoft, fg: COLORS.rose, show: perms.includes(PERMISSIONS.SUPPLIERS_VIEW) },
    collections: { label: 'Collect', icon: 'wallet-outline', bg: COLORS.emeraldSoft, fg: COLORS.emerald, show: canCollections },
    khata: {
      label: 'Khata',
      icon: 'book-outline',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      show: hasAnyPermission(perms, [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.DEALERS_VIEW, PERMISSIONS.ACCOUNTING_VIEW]),
    },
    deliveries: { label: 'Delivery', icon: 'navigate-outline', bg: COLORS.skySoft, fg: COLORS.sky, show: perms.includes(PERMISSIONS.DELIVERY_VIEW) },
    visits: { label: 'Visits', icon: 'location-outline', bg: COLORS.amberSoft, fg: COLORS.amber, show: hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL]) },
    attendance: { label: 'Check-In', icon: 'camera-outline', bg: COLORS.primarySoft, fg: COLORS.primary, show: roleCode !== 'OWNER' },
    payroll: {
      label: hasAnyPermission(perms, [PERMISSIONS.STAFF_VIEW, PERMISSIONS.ACCOUNTING_VIEW]) ? 'Payroll' : 'Payslips',
      icon: 'cash-outline',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      show: hasAnyPermission(perms, [PERMISSIONS.STAFF_VIEW, PERMISSIONS.ACCOUNTING_VIEW, PERMISSIONS.ATTENDANCE_SELF]),
    },
    expenses: {
      label: perms.includes(PERMISSIONS.EXPENSES_VIEW) ? 'Expenses' : 'My Claims',
      icon: 'card-outline',
      bg: COLORS.roseSoft,
      fg: COLORS.rose,
      show: hasAnyPermission(perms, [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.ATTENDANCE_SELF]),
    },
    accounts: { label: 'Accounts', icon: 'briefcase-outline', bg: COLORS.cardMuted, fg: COLORS.text, show: perms.includes(PERMISSIONS.ACCOUNTING_VIEW) },
    daybook: { label: 'Day Book', icon: 'today-outline', bg: COLORS.amberSoft, fg: COLORS.amber, show: perms.includes(PERMISSIONS.ACCOUNTING_VIEW) },
    reports: {
      label: 'Reports',
      icon: 'bar-chart-outline',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      show: hasAnyPermission(perms, [PERMISSIONS.REPORTS_SALES, PERMISSIONS.REPORTS_INVENTORY, PERMISSIONS.REPORTS_FINANCIAL, PERMISSIONS.REPORTS_STAFF]),
    },
    staff: { label: 'Staff', icon: 'id-card-outline', bg: COLORS.violetSoft, fg: COLORS.violet, show: hasAnyPermission(perms, [PERMISSIONS.STAFF_VIEW, PERMISSIONS.STAFF_MANAGE]) },
    tracking: { label: 'Staff Map', icon: 'map-outline', bg: COLORS.skySoft, fg: COLORS.sky, show: perms.includes(PERMISSIONS.LOCATION_VIEW_TEAM) },
  };

  const shortcuts = roleProfile.shortcutKeys
    .map((key) => ({ key, ...SHORTCUT_META[key] }))
    .filter((item) => item.show)
    .slice(0, 5);

  const primaryCta =
    roleProfile.primaryCta && SHORTCUT_META[roleProfile.primaryCta.target].show
      ? roleProfile.primaryCta
      : null;
  const secondaryCta =
    roleProfile.secondaryCta && SHORTCUT_META[roleProfile.secondaryCta.target].show
      ? roleProfile.secondaryCta
      : null;

  const k = summary?.kpis;

  function renderRoleKpis() {
    if (!summary) {
      return (
        <View style={styles.kpiGrid}>
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonPulseCard key={idx} height={74} style={{ width: '48.4%' }} />
          ))}
        </View>
      );
    }

    if (roleCode === 'SALES_REP') {
      return (
        <StaggerCard index={3} style={styles.kpiGrid}>
          <KpiMetricCard
            label="Field Visits"
            value={String(k?.dealerVisitsCount ?? 0)}
            sub={preset === 'today' ? 'Today logged' : 'This month'}
            icon="location-outline"
            tone="amber"
            onPress={() => onNavigate('visits')}
          />
          <KpiMetricCard
            label="Orders Booked"
            value={String(k?.totalOrders ?? localCounts.orders)}
            sub={k?.pendingOrdersCount ? `${k.pendingOrdersCount} pending` : undefined}
            icon="bag-handle-outline"
            tone="indigo"
            onPress={() => onNavigate('orders')}
          />
          <KpiMetricCard
            label="My Parties"
            value={String(localCounts.dealers)}
            sub="Assigned shops"
            icon="people-outline"
            tone="violet"
            onPress={() => onNavigate('dealers')}
          />
          <KpiMetricCard
            label="Payment Entry"
            value="Collect"
            sub="Cash / UPI / Cheque"
            icon="wallet-outline"
            tone="emerald"
            onPress={() => onNavigate('collections')}
          />
        </StaggerCard>
      );
    }

    if (roleCode === 'STORE_MANAGER') {
      return (
        <StaggerCard index={3} style={styles.kpiGrid}>
          <KpiMetricCard
            label="Stock Value"
            value={formatInr(k?.totalStockValue)}
            sub={k?.lowStockProductsCount ? `${k.lowStockProductsCount} low stock` : undefined}
            icon="layers-outline"
            tone="violet"
            onPress={() => onNavigate('inventory')}
          />
          <KpiMetricCard
            label="Pending Orders"
            value={String(k?.pendingOrdersCount ?? 0)}
            sub="Ready to dispatch"
            icon="bag-handle-outline"
            tone="indigo"
            onPress={() => onNavigate('orders')}
          />
          <KpiMetricCard
            label="Deliveries"
            value={String(k?.pendingDeliveriesCount ?? 0)}
            sub="Open dispatches"
            icon="car-outline"
            tone="sky"
            onPress={() => onNavigate('deliveries')}
          />
          <KpiMetricCard
            label="Catalog Items"
            value={String(localCounts.products)}
            sub="Active SKUs"
            icon="cube-outline"
            tone="emerald"
            onPress={() => onNavigate('products')}
          />
        </StaggerCard>
      );
    }

    if (roleCode === 'TELECALLER') {
      return (
        <StaggerCard index={3} style={styles.kpiGrid}>
          <KpiMetricCard
            label="Orders Booked"
            value={String(k?.totalOrders ?? localCounts.orders)}
            sub={k?.pendingOrdersCount ? `${k.pendingOrdersCount} pending` : undefined}
            icon="bag-handle-outline"
            tone="indigo"
            onPress={() => onNavigate('orders')}
          />
          <KpiMetricCard
            label="Active Parties"
            value={String(localCounts.dealers)}
            sub="Search directory"
            icon="people-outline"
            tone="amber"
            onPress={() => onNavigate('dealers')}
          />
          <KpiMetricCard
            label="Item Rates"
            value={String(localCounts.products)}
            sub="Check prices & stock"
            icon="pricetag-outline"
            tone="emerald"
            onPress={() => onNavigate('products')}
          />
          <KpiMetricCard
            label="Low Stock Alerts"
            value={String(k?.lowStockProductsCount ?? 0)}
            sub="Check before booking"
            icon="alert-circle-outline"
            tone="violet"
            onPress={() => onNavigate('inventory')}
          />
        </StaggerCard>
      );
    }

    if (roleCode === 'ACCOUNTANT') {
      return (
        <StaggerCard index={3} style={styles.kpiGrid}>
          <KpiMetricCard
            label="Sales"
            value={formatInr(k?.totalSales)}
            icon="receipt-outline"
            tone="indigo"
            onPress={() => onNavigate('sales')}
          />
          <KpiMetricCard
            label="Collected"
            value={formatInr(k?.totalCollection)}
            icon="wallet-outline"
            tone="emerald"
            onPress={() => onNavigate('collections')}
          />
          <KpiMetricCard
            label="Party Dues"
            value={formatInr(k?.dealerOutstanding)}
            icon="people-outline"
            tone="amber"
            onPress={() => onNavigate('khata')}
          />
          <KpiMetricCard
            label="Supplier Payable"
            value={formatInr(k?.supplierOutstanding)}
            sub={k?.totalPurchase ? `${formatInr(k.totalPurchase)} purchased` : undefined}
            icon="cart-outline"
            tone="violet"
            onPress={() => onNavigate('purchases')}
          />
        </StaggerCard>
      );
    }

    if (roleCode === 'SALES_MANAGER') {
      return (
        <StaggerCard index={3} style={styles.kpiGrid}>
          <KpiMetricCard
            label="Sales"
            value={formatInr(k?.totalSales)}
            icon="receipt-outline"
            tone="indigo"
            onPress={() => onNavigate('sales')}
          />
          <KpiMetricCard
            label="Orders"
            value={String(k?.totalOrders ?? 0)}
            sub={k?.pendingOrdersCount ? `${k.pendingOrdersCount} pending` : undefined}
            icon="bag-handle-outline"
            tone="sky"
            onPress={() => onNavigate('orders')}
          />
          <KpiMetricCard
            label="Party Dues"
            value={formatInr(k?.dealerOutstanding)}
            icon="people-outline"
            tone="amber"
            onPress={() => onNavigate('dealers')}
          />
          <KpiMetricCard
            label="Field Visits"
            value={String(k?.dealerVisitsCount ?? 0)}
            icon="location-outline"
            tone="emerald"
            onPress={() => onNavigate('visits')}
          />
        </StaggerCard>
      );
    }

    // OWNER default
    return (
      <StaggerCard index={3} style={styles.kpiGrid}>
        <KpiMetricCard
          label="Sales"
          value={formatInr(k?.totalSales)}
          icon="receipt-outline"
          tone="indigo"
          onPress={() => onNavigate('sales')}
        />
        <KpiMetricCard
          label="Received"
          value={formatInr(k?.totalCollection)}
          icon="wallet-outline"
          tone="emerald"
          onPress={() => onNavigate('collections')}
        />
        <KpiMetricCard
          label="Party Dues"
          value={formatInr(k?.dealerOutstanding)}
          icon="people-outline"
          tone="amber"
          onPress={() => onNavigate('dealers')}
        />
        <KpiMetricCard
          label="Stock Value"
          value={formatInr(k?.totalStockValue)}
          sub={k?.lowStockProductsCount ? `${k.lowStockProductsCount} low` : undefined}
          icon="cube-outline"
          tone="violet"
          onPress={() => onNavigate('inventory')}
        />
      </StaggerCard>
    );
  }

  return (
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} />}
    >
      {/* 1. Role Workspace Badge + Staff Attendance (No duplicate D.G.Yard One header bar) */}
      <StaggerCard index={0} style={styles.roleStrip}>
        <View style={styles.rolePill}>
          <Ionicons name={roleProfile.badgeIcon} size={13} color={COLORS.primary} />
          <Text style={styles.rolePillTxt}>{roleProfile.badge}</Text>
        </View>
        {user.branch?.name ? (
          <Text numberOfLines={1} style={styles.branchTxt}>
            {user.branch.name}
          </Text>
        ) : null}
      </StaggerCard>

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
                ? 'Duty Check-In Required'
                : attendancePhase.promptType === 'CHECK_OUT'
                  ? `Shift Done (${workingHoursEnd}) — Check Out`
                  : attendancePhase.checkedOut
                    ? 'Today Duty Completed'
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

      {/* 2. Role-Specific 1-Tap Action Row */}
      {(primaryCta || secondaryCta) && (
        <StaggerCard index={2} style={styles.counterRow}>
          {primaryCta && (
            <PressableScale
              onPress={() => onNavigate(primaryCta.target)}
              style={styles.primaryCounterBtn}
            >
              <Ionicons name={primaryCta.icon} size={16} color="#FFFFFF" />
              <Text style={styles.primaryCounterTxt}>{primaryCta.label}</Text>
            </PressableScale>
          )}
          {secondaryCta && (
            <PressableScale
              onPress={() => onNavigate(secondaryCta.target)}
              style={styles.secondaryCounterBtn}
            >
              <Ionicons name={secondaryCta.icon} size={15} color={COLORS.violet} />
              <Text style={styles.secondaryCounterTxt}>{secondaryCta.label}</Text>
            </PressableScale>
          )}
        </StaggerCard>
      )}

      {/* 3. Period Toggle + Role-Specific KPIs */}
      <View style={styles.rowBetween}>
        <Text style={styles.secHeading}>
          {roleCode === 'OWNER'
            ? 'BUSINESS OVERVIEW'
            : roleCode === 'SALES_REP'
              ? 'MY FIELD ACTIVITY'
              : roleCode === 'STORE_MANAGER'
                ? 'WAREHOUSE & DISPATCH'
                : roleCode === 'ACCOUNTANT'
                  ? 'ACCOUNTS & CASHFLOW'
                  : 'WORKSPACE OVERVIEW'}
        </Text>
        <SegmentedControl
          value={preset}
          onChange={setPreset}
          options={[
            { key: 'today', label: 'Today', icon: 'today-outline' },
            { key: 'this_month', label: 'Month', icon: 'calendar-outline' },
          ]}
        />
      </View>

      {renderRoleKpis()}

      {/* 4. Role Quick Access */}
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

      {/* 5. Compact Sync Card */}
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
  roleStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: '#C9DBD5',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  rolePillTxt: { ...FONT.bold, fontSize: 11, color: COLORS.primary },
  branchTxt: { ...FONT.medium, fontSize: 11, color: COLORS.muted, flexShrink: 1 },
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
