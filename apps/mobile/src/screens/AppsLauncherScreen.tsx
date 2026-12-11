import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { PERMISSIONS, hasAnyPermission } from '@dgyard/shared';
import { SectionTitle, StatusPill } from '../components/IosUi';
import { PressableScale, StaggerCard } from '../components/MotionMobile';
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
      title: 'Sales & Billing',
      subtitle: 'Invoices, Returns, PDF/Share',
      badge: 'INV',
      bg: COLORS.primarySoft,
      fg: COLORS.primary,
      visible: hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]),
    },
    {
      key: 'purchases',
      title: 'Purchases',
      subtitle: 'Bills, PO, GRN & Bill Scan',
      badge: 'PUR',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      visible: hasAnyPermission(perms, [PERMISSIONS.PURCHASE_VIEW, PERMISSIONS.PURCHASE_MANAGE]),
    },
    {
      key: 'products',
      title: perms.includes(PERMISSIONS.PRODUCTS_MANAGE) ? 'Products & Masters' : 'Product Catalog',
      subtitle: perms.includes(PERMISSIONS.PRODUCTS_MANAGE)
        ? 'Catalog, Barcode & OCR Scan'
        : 'Price List, MRP & Stock',
      badge: 'SKU',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.PRODUCTS_VIEW, PERMISSIONS.PRODUCTS_MANAGE]),
    },
    {
      key: 'inventory',
      title: 'Inventory & Stock',
      subtitle: 'Godowns, Batches, Transfers',
      badge: 'STK',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      visible: perms.includes(PERMISSIONS.INVENTORY_VIEW),
    },
    {
      key: 'orders',
      title: 'Order Management',
      subtitle: 'Book & Approve Orders',
      badge: 'ORD',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      visible: hasAnyPermission(perms, [PERMISSIONS.ORDERS_BOOK, PERMISSIONS.ORDERS_VIEW_OWN, PERMISSIONS.ORDERS_VIEW_ALL]),
    },
    {
      key: 'dealers',
      title: hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_MANAGE])
        ? 'Customers / Dealers'
        : 'Customers & Ledger',
      subtitle: hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_MANAGE])
        ? 'Parties, Limits & Ledger'
        : 'My Customers, Dues & Ledger',
      badge: 'CUS',
      bg: '#E0E7FF',
      fg: COLORS.primaryDark,
      visible: hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]),
    },
    {
      key: 'suppliers',
      title: 'Suppliers & Ledger',
      subtitle: 'Vendors & Payable Ledger',
      badge: 'SUP',
      bg: '#FCE7F3',
      fg: '#BE185D',
      visible: perms.includes(PERMISSIONS.SUPPLIERS_VIEW),
    },
    {
      key: 'quotations',
      title: 'Quotations & Estimates',
      subtitle: 'Proforma, WhatsApp & 1-Tap Invoice',
      badge: 'QT',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]),
    },
    {
      key: 'challans',
      title: 'Delivery Challans',
      subtitle: 'Dispatch, Job Work & Convert',
      badge: 'DC',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      visible: hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]),
    },
    {
      key: 'khata',
      title: 'Khata Book & Reminders',
      subtitle: 'You Gave/Got, WhatsApp & UPI',
      badge: 'KHT',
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
      title: 'Collections',
      subtitle: 'Receipts & Cheque Status',
      badge: 'PAY',
      bg: COLORS.emeraldSoft,
      fg: COLORS.emerald,
      visible: hasAnyPermission(perms, [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.COLLECTIONS_CREATE]),
    },
    {
      key: 'deliveries',
      title: 'Deliveries',
      subtitle: 'Dispatch Queue & Tracking',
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
      subtitle: 'Shop Check-In & Follow-up',
      badge: 'VST',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      visible: hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL]),
    },
    {
      key: 'attendance',
      title: 'Attendance',
      subtitle: 'Selfie + GPS Duty Punch',
      badge: 'ATN',
      bg: COLORS.violetSoft,
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.ATTENDANCE_SELF, PERMISSIONS.ATTENDANCE_VIEW_ALL]),
    },
    {
      key: 'payroll',
      title: 'Payroll',
      subtitle: 'Salaries, Bonus, OT & Slips',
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
      title: 'Expenses & Claims',
      subtitle: perms.includes(PERMISSIONS.EXPENSES_VIEW)
        ? 'Staff & Business Expenses'
        : 'Submit & Track Travel Claims',
      badge: 'EXP',
      bg: COLORS.roseSoft,
      fg: COLORS.rose,
      visible: hasAnyPermission(perms, [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.ATTENDANCE_SELF]),
    },
    {
      key: 'tracking',
      title: 'Staff & GPS Track',
      subtitle: 'Team Pings & Live Duty',
      badge: 'GPS',
      bg: COLORS.skySoft,
      fg: COLORS.sky,
      visible: hasAnyPermission(perms, [PERMISSIONS.LOCATION_VIEW_TEAM, PERMISSIONS.LOCATION_SHARE_SELF]),
    },
  ];
  const operationsModules = operationsRaw.filter((m) => m.visible);

  const financeRaw: AppTileItem[] = [
    {
      key: 'accounts',
      title: 'Accounts & Finance',
      subtitle: 'Cash/Bank Book, P&L, Ledger',
      badge: 'ACC',
      bg: '#F1F5F9',
      fg: COLORS.text,
      visible: perms.includes(PERMISSIONS.ACCOUNTING_VIEW),
    },
    {
      key: 'daybook',
      title: 'Day Book & Ageing',
      subtitle: 'All Vouchers & Due Buckets',
      badge: 'DAY',
      bg: COLORS.amberSoft,
      fg: COLORS.amber,
      visible: perms.includes(PERMISSIONS.ACCOUNTING_VIEW),
    },
    {
      key: 'reports',
      title: 'Business Reports',
      subtitle: 'Sales, GST, Stock & Staff',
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
      title: 'Staff Directory',
      subtitle: 'Roles, Branches & Team',
      badge: 'STF',
      bg: '#EDE9FE',
      fg: COLORS.violet,
      visible: hasAnyPermission(perms, [PERMISSIONS.STAFF_VIEW, PERMISSIONS.STAFF_MANAGE]),
    },
    {
      key: 'settings',
      title: perms.includes(PERMISSIONS.SETTINGS_MANAGE) ? 'Profile & Business Setup' : 'Profile & Settings',
      subtitle: perms.includes(PERMISSIONS.SETTINGS_MANAGE)
        ? 'Profile, Company Logo & App Updates'
        : pendingCount > 0
          ? `Profile, Sync (${pendingCount} pending) & Updates`
          : 'Profile, Alerts & App Updates',
      badge: 'SET',
      bg: '#E2E8F0',
      fg: COLORS.dark,
      visible: true,
    },
  ];
  const financeSystemModules = financeRaw.filter((m) => m.visible);

  const renderSection = (title: string, items: AppTileItem[], sectionIdx: number) => {
    if (items.length === 0) return null;
    return (
      <StaggerCard index={sectionIdx} style={{ gap: 10 }}>
        <SectionTitle title={title} />
        <View style={styles.grid}>
          {items.map((item) => (
            <PressableScale
              key={item.key}
              onPress={() => onOpenModule(item.key)}
              style={styles.tile}
            >
              <View style={[styles.badge, { backgroundColor: item.bg }]}>
                <Text style={[styles.badgeText, { color: item.fg }]}>{item.badge}</Text>
              </View>
              <Text style={styles.tileTitle}>{item.title}</Text>
              <Text numberOfLines={2} style={styles.tileSub}>
                {item.subtitle}
              </Text>
            </PressableScale>
          ))}
        </View>
      </StaggerCard>
    );
  };

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <StaggerCard index={0} style={styles.profileBanner}>
        <View style={{ flex: 1 }}>
          <Text style={styles.bizLabel}>{user.business.name}</Text>
          <Text style={styles.nameLabel}>{user.fullName}</Text>
          <Text style={styles.subLabel}>
            {user.roleName} • {user.mobile}
          </Text>
        </View>
        <StatusPill label="ALL APPS" tone="indigo" />
      </StaggerCard>

      {renderSection('Commerce, Billing & Inventory', commerceModules, 1)}
      {renderSection('Field Operations & Claims', operationsModules, 2)}
      {renderSection('Finance, Reports & System', financeSystemModules, 3)}

      <TouchableOpacity onPress={() => void onLogout()} style={styles.logoutBtn}>
        <Text style={styles.logoutText}>Sign Out of Workspace</Text>
      </TouchableOpacity>
      <View style={styles.footerBrand}>
        <Text style={styles.footerBrandTitle}>D.G.Yard One</Text>
        <Text style={styles.footerBrandSub}>Universal Business ERP</Text>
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
    padding: 16,
    ...SHADOWS.card,
  },
  bizLabel: { fontSize: 11, fontWeight: '700', color: COLORS.primary, textTransform: 'uppercase' },
  nameLabel: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 2 },
  subLabel: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  tile: {
    width: '48.2%',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 6,
    ...SHADOWS.card,
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  badgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  tileTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  tileSub: { fontSize: 11, color: COLORS.muted, lineHeight: 15 },
  logoutBtn: {
    marginTop: 8,
    backgroundColor: COLORS.roseSoft,
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: RADIUS.lg,
    paddingVertical: 14,
    alignItems: 'center',
  },
  logoutText: { color: COLORS.rose, fontSize: 14, fontWeight: '700' },
  footerBrand: { alignItems: 'center', paddingVertical: 8 },
  footerBrandTitle: { fontSize: 12, fontWeight: '800', color: COLORS.muted },
  footerBrandSub: { fontSize: 10, fontWeight: '600', color: COLORS.primary, marginTop: 1 },
});
