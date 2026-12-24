import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PERMISSIONS, hasAnyPermission } from '@dgyard/shared';
import { SectionTitle, StatusPill } from '../components/IosUi';
import { PressableScale, StaggerCard } from '../components/MotionMobile';
import { COLORS, FONT, RADIUS, SHADOWS, commonStyles } from '../lib/theme';
import type { MobileModuleKey, MobileSessionUser } from '../lib/types';

interface AppTileItem {
  key: MobileModuleKey;
  title: string;
  subtitle: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  bg: string;
  fg: string;
  visible: boolean;
}

export function AppsLauncherScreen({
  user,
  pendingCount,
  onOpenModule,
  onLogout,
}: {
  user: MobileSessionUser;
  pendingCount: number;
  onOpenModule: (module: MobileModuleKey) => void;
  onLogout: () => Promise<void>;
}) {
  const perms = user.permissions;

  const commerceRaw: AppTileItem[] = [
    {
      key: 'sales',
      title: 'Sales Bills',
      subtitle: 'Invoices & GST share',
      icon: 'receipt-outline',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      visible: hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]),
    },
    {
      key: 'quotations',
      title: 'Estimates',
      subtitle: 'Quotes & convert to bill',
      icon: 'document-text-outline',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]),
    },
    {
      key: 'challans',
      title: 'Delivery Challans',
      subtitle: 'Dispatch slips',
      icon: 'car-outline',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      visible: hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]),
    },
    {
      key: 'purchases',
      title: 'Purchases',
      subtitle: 'Supplier bills & scan',
      icon: 'cart-outline',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      visible: hasAnyPermission(perms, [PERMISSIONS.PURCHASE_VIEW, PERMISSIONS.PURCHASE_MANAGE]),
    },
    {
      key: 'products',
      title: 'Items & Rates',
      subtitle: perms.includes(PERMISSIONS.PRODUCTS_MANAGE) ? 'Catalog & barcode' : 'Price & stock list',
      icon: 'cube-outline',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      visible: hasAnyPermission(perms, [PERMISSIONS.PRODUCTS_VIEW, PERMISSIONS.PRODUCTS_MANAGE]),
    },
    {
      key: 'inventory',
      title: 'Stock',
      subtitle: 'Batches & godowns',
      icon: 'layers-outline',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      visible: perms.includes(PERMISSIONS.INVENTORY_VIEW),
    },
    {
      key: 'orders',
      title: 'Orders',
      subtitle: 'Book & approve',
      icon: 'bag-handle-outline',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      visible: hasAnyPermission(perms, [PERMISSIONS.ORDERS_BOOK, PERMISSIONS.ORDERS_VIEW_OWN, PERMISSIONS.ORDERS_VIEW_ALL]),
    },
    {
      key: 'dealers',
      title: 'Parties',
      subtitle: 'Customers & dues',
      icon: 'people-outline',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]),
    },
    {
      key: 'suppliers',
      title: 'Suppliers',
      subtitle: 'Vendor accounts',
      icon: 'business-outline',
      bg: COLORS.roseSoft,
      fg: COLORS.rose,
      visible: perms.includes(PERMISSIONS.SUPPLIERS_VIEW),
    },
    {
      key: 'khata',
      title: 'Party Ledger',
      subtitle: 'Khata & reminders',
      icon: 'book-outline',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      visible: hasAnyPermission(perms, [
        PERMISSIONS.COLLECTIONS_VIEW,
        PERMISSIONS.DEALERS_VIEW,
        PERMISSIONS.ACCOUNTING_VIEW,
      ]),
    },
    {
      key: 'collections',
      title: 'Payments In',
      subtitle: 'Cash, UPI & cheque',
      icon: 'wallet-outline',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      visible: hasAnyPermission(perms, [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.COLLECTIONS_CREATE]),
    },
    {
      key: 'deliveries',
      title: 'Deliveries',
      subtitle: 'Dispatch tracking',
      icon: 'navigate-outline',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      visible: perms.includes(PERMISSIONS.DELIVERY_VIEW),
    },
  ];
  const commerceModules = commerceRaw.filter((m) => m.visible);

  const operationsRaw: AppTileItem[] = [
    {
      key: 'visits',
      title: 'Field Visits',
      subtitle: 'Shop check-in log',
      icon: 'location-outline',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      visible: hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL]),
    },
    {
      key: 'attendance',
      title: 'Attendance',
      subtitle: 'Selfie + GPS punch',
      icon: 'camera-outline',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      visible: user.roleCode !== 'OWNER',
    },
    {
      key: 'payroll',
      title: hasAnyPermission(perms, [PERMISSIONS.STAFF_VIEW, PERMISSIONS.STAFF_MANAGE, PERMISSIONS.ACCOUNTING_VIEW])
        ? 'Payroll'
        : 'My Payslips',
      subtitle: 'Salary slips & OT',
      icon: 'cash-outline',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      visible: hasAnyPermission(perms, [
        PERMISSIONS.STAFF_VIEW,
        PERMISSIONS.STAFF_MANAGE,
        PERMISSIONS.ACCOUNTING_VIEW,
        PERMISSIONS.ATTENDANCE_SELF,
      ]),
    },
    {
      key: 'expenses',
      title: perms.includes(PERMISSIONS.EXPENSES_VIEW) ? 'Expenses' : 'My Claims',
      subtitle: 'Daily spend & claims',
      icon: 'card-outline',
      bg: COLORS.roseSoft,
      fg: COLORS.rose,
      visible: hasAnyPermission(perms, [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.ATTENDANCE_SELF]),
    },
    {
      key: 'tracking',
      title: 'Staff Map',
      subtitle: 'Live duty status',
      icon: 'map-outline',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      visible: perms.includes(PERMISSIONS.LOCATION_VIEW_TEAM),
    },
  ];
  const operationsModules = operationsRaw.filter((m) => m.visible);

  const financeRaw: AppTileItem[] = [
    {
      key: 'accounts',
      title: 'Accounts',
      subtitle: 'Cash book & profit',
      icon: 'briefcase-outline',
      bg: COLORS.cardMuted,
      fg: COLORS.text,
      visible: perms.includes(PERMISSIONS.ACCOUNTING_VIEW),
    },
    {
      key: 'daybook',
      title: 'Day Book',
      subtitle: 'Daily entries & dues',
      icon: 'today-outline',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      visible: perms.includes(PERMISSIONS.ACCOUNTING_VIEW),
    },
    {
      key: 'reports',
      title: 'Reports',
      subtitle: 'Sales & GST summary',
      icon: 'bar-chart-outline',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      visible: hasAnyPermission(perms, [
        PERMISSIONS.REPORTS_SALES,
        PERMISSIONS.REPORTS_INVENTORY,
        PERMISSIONS.REPORTS_FINANCIAL,
        PERMISSIONS.REPORTS_STAFF,
      ]),
    },
    {
      key: 'staff',
      title: 'Staff',
      subtitle: 'Team & permissions',
      icon: 'id-card-outline',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.STAFF_VIEW, PERMISSIONS.STAFF_MANAGE]),
    },
    {
      key: 'settings',
      title: 'Settings',
      subtitle: pendingCount > 0 ? `${pendingCount} offline pending` : 'Profile, sync & app',
      icon: 'settings-outline',
      bg: COLORS.cardMuted,
      fg: COLORS.text,
      visible: true,
    },
  ];
  const financeSystemModules = financeRaw.filter((m) => m.visible);

  // Apple iOS Settings-style grouped list sections
  const renderGroupedSection = (title: string, items: AppTileItem[], sectionIdx: number) => {
    if (items.length === 0) return null;
    return (
      <StaggerCard index={sectionIdx} style={{ gap: 6 }}>
        <SectionTitle title={title} />
        <View style={styles.groupCard}>
          {items.map((item, idx) => (
            <PressableScale
              key={item.key}
              onPress={() => onOpenModule(item.key)}
              style={[
                styles.groupRow,
                idx < items.length - 1 && styles.groupRowBorder,
              ]}
            >
              <View style={[styles.squircle, { backgroundColor: item.bg }]}>
                <Ionicons name={item.icon} size={15} color={item.fg} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{item.title}</Text>
                <Text numberOfLines={1} style={styles.rowSub}>
                  {item.subtitle}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={14} color={COLORS.mutedLight} />
            </PressableScale>
          ))}
        </View>
      </StaggerCard>
    );
  };

  const isStaffMember = user.roleCode !== 'OWNER';
  const roleBadgeLabel =
    user.roleCode === 'OWNER'
      ? 'OWNER'
      : user.roleCode.replace(/_/g, ' ');

  const sectionLabels =
    user.roleCode === 'SALES_REP'
      ? { first: 'Field Sales', second: 'My Duty & Claims', third: 'Account & App' }
      : user.roleCode === 'STORE_MANAGER'
        ? { first: 'Inventory & Dispatch', second: 'My Duty & Claims', third: 'Account & App' }
        : user.roleCode === 'TELECALLER'
          ? { first: 'Order Desk & Catalog', second: 'My Duty & Claims', third: 'Account & App' }
          : user.roleCode === 'ACCOUNTANT'
            ? { first: 'Billing, Purchase & Parties', second: 'My Duty & Claims', third: 'Accounts & Reports' }
            : isStaffMember
              ? { first: 'Sales & Parties', second: 'Team & Duty', third: 'Reports & App' }
              : { first: 'Billing & Parties', second: 'Team & Operations', third: 'Accounts & Setup' };

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <StaggerCard index={0} style={styles.profileBanner}>
        <View style={styles.avatar}>
          <Ionicons name="person" size={18} color={COLORS.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.bizLabel}>{user.business.name}</Text>
          <Text style={styles.nameLabel}>{user.fullName}</Text>
          <Text style={styles.subLabel}>
            {user.roleName} • {user.mobile}
          </Text>
        </View>
        <StatusPill label={roleBadgeLabel} icon="shield-outline" tone="indigo" />
      </StaggerCard>

      {renderGroupedSection(sectionLabels.first, commerceModules, 1)}
      {renderGroupedSection(sectionLabels.second, operationsModules, 2)}
      {renderGroupedSection(sectionLabels.third, financeSystemModules, 3)}

      <PressableScale onPress={() => void onLogout()} style={styles.logoutBtn}>
        <Ionicons name="log-out-outline" size={15} color={COLORS.rose} />
        <Text style={styles.logoutText}>Sign Out</Text>
      </PressableScale>
      <View style={styles.footerBrand}>
        <Text style={styles.footerBrandTitle}>D.G.Yard One</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  profileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
    ...SHADOWS.card,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bizLabel: { ...FONT.bold, fontSize: 10, color: COLORS.primary, textTransform: 'uppercase' },
  nameLabel: { ...FONT.bold, fontSize: 14, color: COLORS.text, marginTop: 1 },
  subLabel: { ...FONT.medium, fontSize: 11, color: COLORS.muted, marginTop: 1 },
  groupCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.card,
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  groupRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.cardMuted,
  },
  squircle: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { ...FONT.semibold, fontSize: 12.5, color: COLORS.text },
  rowSub: { ...FONT.regular, fontSize: 10.5, color: COLORS.muted, marginTop: 1 },
  logoutBtn: {
    marginTop: 6,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: COLORS.roseSoft,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADIUS.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutText: { ...FONT.bold, color: COLORS.rose, fontSize: 12.5 },
  footerBrand: { alignItems: 'center', paddingVertical: 6 },
  footerBrandTitle: { ...FONT.semibold, fontSize: 10.5, color: COLORS.muted },
});
