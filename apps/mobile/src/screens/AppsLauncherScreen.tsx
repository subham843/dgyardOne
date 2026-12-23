import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { PERMISSIONS, hasAnyPermission } from '@dgyard/shared';
import { SectionTitle, StatusPill } from '../components/IosUi';
import { COLORS, RADIUS, SHADOWS, commonStyles } from '../lib/theme';
import type { MobileModuleKey, MobileSessionUser } from '../lib/types';

interface AppTileItem {
  key: MobileModuleKey;
  title: string;
  subtitle: string;
  badge: string;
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
      subtitle: 'Create & share GST bills',
      badge: 'INV',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      visible: hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]),
    },
    {
      key: 'quotations',
      title: 'Estimates',
      subtitle: 'Quotes & convert to bill',
      badge: 'EST',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]),
    },
    {
      key: 'challans',
      title: 'Challans',
      subtitle: 'Delivery slips',
      badge: 'DC',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      visible: hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]),
    },
    {
      key: 'purchases',
      title: 'Purchases',
      subtitle: 'Supplier bills & scan',
      badge: 'PUR',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      visible: hasAnyPermission(perms, [PERMISSIONS.PURCHASE_VIEW, PERMISSIONS.PURCHASE_MANAGE]),
    },
    {
      key: 'products',
      title: 'Items',
      subtitle: perms.includes(PERMISSIONS.PRODUCTS_MANAGE) ? 'Rates & barcode scan' : 'Rate & stock list',
      badge: 'SKU',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      visible: hasAnyPermission(perms, [PERMISSIONS.PRODUCTS_VIEW, PERMISSIONS.PRODUCTS_MANAGE]),
    },
    {
      key: 'inventory',
      title: 'Stock',
      subtitle: 'Batches & transfers',
      badge: 'STK',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      visible: perms.includes(PERMISSIONS.INVENTORY_VIEW),
    },
    {
      key: 'orders',
      title: 'Orders',
      subtitle: 'Book & approve orders',
      badge: 'ORD',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      visible: hasAnyPermission(perms, [PERMISSIONS.ORDERS_BOOK, PERMISSIONS.ORDERS_VIEW_OWN, PERMISSIONS.ORDERS_VIEW_ALL]),
    },
    {
      key: 'dealers',
      title: 'Parties',
      subtitle: 'Customers & dues',
      badge: 'PTY',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]),
    },
    {
      key: 'suppliers',
      title: 'Suppliers',
      subtitle: 'Vendor accounts',
      badge: 'SUP',
      bg: COLORS.roseSoft,
      fg: COLORS.rose,
      visible: perms.includes(PERMISSIONS.SUPPLIERS_VIEW),
    },
    {
      key: 'khata',
      title: 'Party Ledger',
      subtitle: 'Khata & reminders',
      badge: 'LED',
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
      badge: 'PAY',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      visible: hasAnyPermission(perms, [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.COLLECTIONS_CREATE]),
    },
    {
      key: 'deliveries',
      title: 'Deliveries',
      subtitle: 'Dispatch & tracking',
      badge: 'DLV',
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
      badge: 'VST',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      visible: hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL]),
    },
    {
      key: 'attendance',
      title: 'Attendance',
      subtitle: 'Selfie + GPS punch',
      badge: 'ATN',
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
      badge: 'SAL',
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
      badge: 'EXP',
      bg: COLORS.roseSoft,
      fg: COLORS.rose,
      visible: hasAnyPermission(perms, [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.ATTENDANCE_SELF]),
    },
    {
      key: 'tracking',
      title: 'Staff Map',
      subtitle: 'Live duty status',
      badge: 'GPS',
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
      badge: 'ACC',
      bg: COLORS.cardMuted,
      fg: COLORS.text,
      visible: perms.includes(PERMISSIONS.ACCOUNTING_VIEW),
    },
    {
      key: 'daybook',
      title: 'Day Book',
      subtitle: 'Daily entries & dues',
      badge: 'DAY',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      visible: perms.includes(PERMISSIONS.ACCOUNTING_VIEW),
    },
    {
      key: 'reports',
      title: 'Reports',
      subtitle: 'Sales & GST summary',
      badge: 'RPT',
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
      badge: 'STF',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.STAFF_VIEW, PERMISSIONS.STAFF_MANAGE]),
    },
    {
      key: 'settings',
      title: 'Settings',
      subtitle: pendingCount > 0 ? `${pendingCount} offline pending` : 'Profile, sync & app',
      badge: 'SET',
      bg: COLORS.cardMuted,
      fg: COLORS.text,
      visible: true,
    },
  ];
  const financeSystemModules = financeRaw.filter((m) => m.visible);

  const renderSection = (title: string, items: AppTileItem[]) => {
    if (items.length === 0) return null;
    return (
      <View style={{ gap: 8 }}>
        <SectionTitle title={title} />
        <View style={styles.grid}>
          {items.map((item) => (
            <TouchableOpacity
              key={item.key}
              activeOpacity={0.8}
              onPress={() => onOpenModule(item.key)}
              style={styles.tile}
            >
              <View style={[styles.badge, { backgroundColor: item.bg }]}>
                <Text style={[styles.badgeText, { color: item.fg }]}>{item.badge}</Text>
              </View>
              <Text style={styles.tileTitle}>{item.title}</Text>
              <Text numberOfLines={1} style={styles.tileSub}>
                {item.subtitle}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  };

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <View style={styles.profileBanner}>
        <View style={{ flex: 1 }}>
          <Text style={styles.bizLabel}>{user.business.name}</Text>
          <Text style={styles.nameLabel}>{user.fullName}</Text>
          <Text style={styles.subLabel}>
            {user.roleName} • {user.mobile}
          </Text>
        </View>
        <StatusPill label="MENU" tone="indigo" />
      </View>

      {renderSection('Billing & Parties', commerceModules)}
      {renderSection('Field & Team', operationsModules)}
      {renderSection('Accounts & Setup', financeSystemModules)}

      <TouchableOpacity onPress={() => void onLogout()} style={styles.logoutBtn}>
        <Text style={styles.logoutText}>Sign Out</Text>
      </TouchableOpacity>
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
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    ...SHADOWS.card,
  },
  bizLabel: { fontSize: 11, fontWeight: '700', color: COLORS.primary, textTransform: 'uppercase' },
  nameLabel: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginTop: 1 },
  subLabel: { fontSize: 12, color: COLORS.muted, marginTop: 1 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 9,
  },
  tile: {
    width: '48.4%',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 4,
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  tileTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  tileSub: { fontSize: 11, color: COLORS.muted },
  logoutBtn: {
    marginTop: 6,
    backgroundColor: COLORS.roseSoft,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  logoutText: { color: COLORS.rose, fontSize: 14, fontWeight: '700' },
  footerBrand: { alignItems: 'center', paddingVertical: 6 },
  footerBrandTitle: { fontSize: 12, fontWeight: '700', color: COLORS.muted },
});
