import { PERMISSIONS, type PermissionCode } from './roles';

export type SidebarNavGroupKey = 'CORE' | 'SUPPLY' | 'FINANCE' | 'TEAM';

export const WEB_SIDEBAR_GROUPS: Array<{ key: SidebarNavGroupKey; label: string }> = [
  { key: 'CORE', label: 'Sales' },
  { key: 'SUPPLY', label: 'Stock & Purchase' },
  { key: 'FINANCE', label: 'Money & Books' },
  { key: 'TEAM', label: 'Team & Settings' },
];

export interface SidebarNavItem {
  key: string;
  label: string;
  href: string;
  group: SidebarNavGroupKey;
  anyOfPermissions: PermissionCode[];
  featureFlag?: 'enableBomProduction';
}

export const WEB_SIDEBAR_ITEMS: SidebarNavItem[] = [
  {
    key: 'dashboard',
    label: 'Home',
    href: '/dashboard',
    group: 'CORE',
    anyOfPermissions: [PERMISSIONS.DASHBOARD_VIEW],
  },
  {
    key: 'pos-counter',
    label: 'POS Counter',
    href: '/pos',
    group: 'CORE',
    anyOfPermissions: [PERMISSIONS.SALES_CREATE],
  },
  {
    key: 'sales-billing',
    label: 'Sales Bills',
    href: '/sales',
    group: 'CORE',
    anyOfPermissions: [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE],
  },
  {
    key: 'quotations',
    label: 'Estimates',
    href: '/quotations',
    group: 'CORE',
    anyOfPermissions: [PERMISSIONS.SALES_VIEW, PERMISSIONS.ORDERS_BOOK],
  },
  {
    key: 'delivery-challans',
    label: 'Delivery Challans',
    href: '/delivery-challans',
    group: 'CORE',
    anyOfPermissions: [PERMISSIONS.SALES_CREATE, PERMISSIONS.DELIVERY_VIEW],
  },
  {
    key: 'order-booking',
    label: 'New Order',
    href: '/order-booking',
    group: 'CORE',
    anyOfPermissions: [PERMISSIONS.ORDERS_BOOK],
  },
  {
    key: 'order-management',
    label: 'Orders',
    href: '/orders',
    group: 'CORE',
    anyOfPermissions: [PERMISSIONS.ORDERS_VIEW_ALL, PERMISSIONS.ORDERS_VIEW_OWN],
  },
  {
    key: 'purchase-management',
    label: 'Purchases',
    href: '/purchases',
    group: 'SUPPLY',
    anyOfPermissions: [PERMISSIONS.PURCHASE_VIEW],
  },
  {
    key: 'inventory',
    label: 'Stock',
    href: '/inventory',
    group: 'SUPPLY',
    anyOfPermissions: [PERMISSIONS.INVENTORY_VIEW],
  },
  {
    key: 'manufacturing',
    label: 'Production',
    href: '/manufacturing',
    group: 'SUPPLY',
    anyOfPermissions: [PERMISSIONS.INVENTORY_ADJUST, PERMISSIONS.PRODUCTS_MANAGE],
    featureFlag: 'enableBomProduction',
  },
  {
    key: 'products-brands',
    label: 'Products',
    href: '/products',
    group: 'SUPPLY',
    anyOfPermissions: [PERMISSIONS.PRODUCTS_VIEW],
  },
  {
    key: 'dealers',
    label: 'Customers',
    href: '/dealers',
    group: 'FINANCE',
    anyOfPermissions: [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED],
  },
  {
    key: 'suppliers',
    label: 'Suppliers',
    href: '/suppliers',
    group: 'FINANCE',
    anyOfPermissions: [PERMISSIONS.SUPPLIERS_VIEW],
  },
  {
    key: 'collections',
    label: 'Payments In',
    href: '/collections',
    group: 'FINANCE',
    anyOfPermissions: [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.COLLECTIONS_CREATE],
  },
  {
    key: 'khata',
    label: 'Party Ledger & Reminders',
    href: '/khata',
    group: 'FINANCE',
    anyOfPermissions: [
      PERMISSIONS.COLLECTIONS_VIEW,
      PERMISSIONS.DEALERS_VIEW,
      PERMISSIONS.ACCOUNTING_VIEW,
    ],
  },
  {
    key: 'expenses',
    label: 'Expenses',
    href: '/expenses',
    group: 'FINANCE',
    anyOfPermissions: [PERMISSIONS.EXPENSES_VIEW],
  },
  {
    key: 'accounts',
    label: 'Accounts',
    href: '/accounts',
    group: 'FINANCE',
    anyOfPermissions: [PERMISSIONS.ACCOUNTING_VIEW],
  },
  {
    key: 'reports',
    label: 'Reports',
    href: '/reports',
    group: 'FINANCE',
    anyOfPermissions: [
      PERMISSIONS.REPORTS_SALES,
      PERMISSIONS.REPORTS_INVENTORY,
      PERMISSIONS.REPORTS_FINANCIAL,
      PERMISSIONS.REPORTS_STAFF,
    ],
  },
  {
    key: 'staff',
    label: 'Staff',
    href: '/staff',
    group: 'TEAM',
    anyOfPermissions: [PERMISSIONS.STAFF_VIEW, PERMISSIONS.STAFF_MANAGE],
  },
  {
    key: 'payroll',
    label: 'Salary & Payroll',
    href: '/payroll',
    group: 'TEAM',
    anyOfPermissions: [
      PERMISSIONS.STAFF_VIEW,
      PERMISSIONS.STAFF_MANAGE,
      PERMISSIONS.ACCOUNTING_VIEW,
    ],
  },
  {
    key: 'attendance',
    label: 'Attendance',
    href: '/attendance',
    group: 'TEAM',
    anyOfPermissions: [PERMISSIONS.ATTENDANCE_VIEW_ALL, PERMISSIONS.ATTENDANCE_SELF],
  },
  {
    key: 'live-tracking',
    label: 'Staff Map',
    href: '/tracking',
    group: 'TEAM',
    anyOfPermissions: [PERMISSIONS.LOCATION_VIEW_TEAM],
  },
  {
    key: 'field-visits',
    label: 'Field Visits',
    href: '/visits',
    group: 'TEAM',
    anyOfPermissions: [PERMISSIONS.VISITS_VIEW_ALL, PERMISSIONS.VISITS_SELF],
  },
  {
    key: 'delivery',
    label: 'Deliveries',
    href: '/deliveries',
    group: 'TEAM',
    anyOfPermissions: [PERMISSIONS.DELIVERY_VIEW],
  },
  {
    key: 'settings',
    label: 'Settings',
    href: '/settings',
    group: 'TEAM',
    anyOfPermissions: [PERMISSIONS.SETTINGS_MANAGE],
  },
];
