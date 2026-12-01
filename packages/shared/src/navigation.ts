import { PERMISSIONS, type PermissionCode } from './roles';

export interface SidebarNavItem {
  key: string;
  label: string;
  href: string;
  anyOfPermissions: PermissionCode[];
}

export const WEB_SIDEBAR_ITEMS: SidebarNavItem[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    href: '/dashboard',
    anyOfPermissions: [PERMISSIONS.DASHBOARD_VIEW],
  },
  {
    key: 'order-management',
    label: 'Order Management',
    href: '/orders',
    anyOfPermissions: [PERMISSIONS.ORDERS_VIEW_ALL, PERMISSIONS.ORDERS_VIEW_OWN],
  },
  {
    key: 'order-booking',
    label: 'Order Booking',
    href: '/order-booking',
    anyOfPermissions: [PERMISSIONS.ORDERS_BOOK],
  },
  {
    key: 'sales-billing',
    label: 'Sales & Billing',
    href: '/sales',
    anyOfPermissions: [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE],
  },
  {
    key: 'purchase-management',
    label: 'Purchase Management',
    href: '/purchases',
    anyOfPermissions: [PERMISSIONS.PURCHASE_VIEW],
  },
  {
    key: 'inventory',
    label: 'Inventory / Stock',
    href: '/inventory',
    anyOfPermissions: [PERMISSIONS.INVENTORY_VIEW],
  },
  {
    key: 'products-brands',
    label: 'Products & Brands',
    href: '/products',
    anyOfPermissions: [PERMISSIONS.PRODUCTS_VIEW],
  },
  {
    key: 'dealers',
    label: 'Dealers / Customers',
    href: '/dealers',
    anyOfPermissions: [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED],
  },
  {
    key: 'suppliers',
    label: 'Suppliers',
    href: '/suppliers',
    anyOfPermissions: [PERMISSIONS.SUPPLIERS_VIEW],
  },
  {
    key: 'collections',
    label: 'Payment Collection',
    href: '/collections',
    anyOfPermissions: [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.COLLECTIONS_CREATE],
  },
  {
    key: 'accounts',
    label: 'Accounts',
    href: '/accounts',
    anyOfPermissions: [PERMISSIONS.ACCOUNTING_VIEW],
  },
  {
    key: 'staff',
    label: 'Staff Management',
    href: '/staff',
    anyOfPermissions: [PERMISSIONS.STAFF_VIEW, PERMISSIONS.STAFF_MANAGE],
  },
  {
    key: 'payroll',
    label: 'Payroll & Holidays',
    href: '/payroll',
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
    anyOfPermissions: [PERMISSIONS.ATTENDANCE_VIEW_ALL, PERMISSIONS.ATTENDANCE_SELF],
  },
  {
    key: 'live-tracking',
    label: 'Live Staff Tracking',
    href: '/tracking',
    anyOfPermissions: [PERMISSIONS.LOCATION_VIEW_TEAM],
  },
  {
    key: 'field-visits',
    label: 'Field Visit Management',
    href: '/visits',
    anyOfPermissions: [PERMISSIONS.VISITS_VIEW_ALL, PERMISSIONS.VISITS_SELF],
  },
  {
    key: 'delivery',
    label: 'Delivery Management',
    href: '/deliveries',
    anyOfPermissions: [PERMISSIONS.DELIVERY_VIEW],
  },
  {
    key: 'expenses',
    label: 'Expenses',
    href: '/expenses',
    anyOfPermissions: [PERMISSIONS.EXPENSES_VIEW],
  },
  {
    key: 'reports',
    label: 'Reports',
    href: '/reports',
    anyOfPermissions: [
      PERMISSIONS.REPORTS_SALES,
      PERMISSIONS.REPORTS_INVENTORY,
      PERMISSIONS.REPORTS_FINANCIAL,
      PERMISSIONS.REPORTS_STAFF,
    ],
  },
  {
    key: 'notifications',
    label: 'Notifications',
    href: '/notifications',
    anyOfPermissions: [PERMISSIONS.NOTIFICATIONS_VIEW],
  },
  {
    key: 'settings',
    label: 'Settings',
    href: '/settings',
    anyOfPermissions: [PERMISSIONS.SETTINGS_VIEW, PERMISSIONS.SETTINGS_MANAGE],
  },
];
