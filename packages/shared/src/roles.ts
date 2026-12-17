import type { UserRoleCode } from './enums';

export const PERMISSIONS = {
  DASHBOARD_VIEW: 'dashboard:view',

  ORDERS_VIEW_ALL: 'orders:view_all',
  ORDERS_VIEW_OWN: 'orders:view_own',
  ORDERS_BOOK: 'orders:book',
  ORDERS_APPROVE: 'orders:approve',
  ORDERS_DISPATCH: 'orders:dispatch',
  ORDERS_CANCEL: 'orders:cancel',

  SALES_VIEW: 'sales:view',
  SALES_CREATE: 'sales:create',
  SALES_RETURN: 'sales:return',
  DISCOUNT_APPROVE: 'discount:approve',

  PURCHASE_VIEW: 'purchase:view',
  PURCHASE_MANAGE: 'purchase:manage',

  INVENTORY_VIEW: 'inventory:view',
  INVENTORY_RECEIVE: 'inventory:receive',
  INVENTORY_ADJUST: 'inventory:adjust',
  INVENTORY_DISPATCH: 'inventory:dispatch',

  PRODUCTS_VIEW: 'products:view',
  PRODUCTS_MANAGE: 'products:manage',

  DEALERS_VIEW: 'dealers:view',
  DEALERS_VIEW_ASSIGNED: 'dealers:view_assigned',
  DEALERS_MANAGE: 'dealers:manage',
  DEALERS_ASSIGN: 'dealers:assign',
  CREDIT_LIMIT_APPROVE: 'credit_limit:approve',

  SUPPLIERS_VIEW: 'suppliers:view',
  SUPPLIERS_MANAGE: 'suppliers:manage',

  COLLECTIONS_VIEW: 'collections:view',
  COLLECTIONS_CREATE: 'collections:create',
  COLLECTIONS_REVERSE: 'collections:reverse',
  CHEQUE_CLEARANCE: 'collections:cheque_clearance',

  ACCOUNTING_VIEW: 'accounting:view',
  ACCOUNTING_MANAGE: 'accounting:manage',
  EXPENSES_VIEW: 'expenses:view',
  EXPENSES_MANAGE: 'expenses:manage',

  STAFF_VIEW: 'staff:view',
  STAFF_MANAGE: 'staff:manage',
  ROLES_MANAGE: 'roles:manage',

  ATTENDANCE_SELF: 'attendance:self',
  ATTENDANCE_VIEW_ALL: 'attendance:view_all',
  ATTENDANCE_CORRECT: 'attendance:correct',

  LOCATION_SHARE_SELF: 'location:share_self',
  LOCATION_VIEW_TEAM: 'location:view_team',

  VISITS_SELF: 'visits:self',
  VISITS_VIEW_ALL: 'visits:view_all',

  DELIVERY_VIEW: 'delivery:view',
  DELIVERY_MANAGE: 'delivery:manage',

  REPORTS_SALES: 'reports:sales',
  REPORTS_INVENTORY: 'reports:inventory',
  REPORTS_FINANCIAL: 'reports:financial',
  REPORTS_STAFF: 'reports:staff',

  NOTIFICATIONS_VIEW: 'notifications:view',
  SETTINGS_VIEW: 'settings:view',
  SETTINGS_MANAGE: 'settings:manage',
  AUDIT_LOGS_VIEW: 'audit_logs:view',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: PermissionCode[] = Object.values(PERMISSIONS);

export const ROLE_METADATA: Record<
  UserRoleCode,
  { label: string; description: string }
> = {
  OWNER: {
    label: 'Owner / Super Admin',
    description: 'Full business access across all branches, finance, staff, and settings.',
  },
  ACCOUNTANT: {
    label: 'Accountant',
    description: 'Purchases, sales invoices, collections, ledgers, expenses, and financial reports.',
  },
  SALES_MANAGER: {
    label: 'Sales Manager',
    description: 'Manage sales reps, dealer assignments, order approvals, attendance & field tracking.',
  },
  TELECALLER: {
    label: 'Order Booking Operator / Telecaller',
    description: 'Receive phone/counter orders, search dealers & prices, view own order history.',
  },
  SALES_REP: {
    label: 'Sales Representative',
    description: 'Mobile field visits, attendance, GPS sharing, dealer orders, and payment collection.',
  },
  STORE_MANAGER: {
    label: 'Store / Inventory Manager',
    description: 'Stock receipts, batch/FEFO inventory, adjustments, dispatch, damaged & expired stock.',
  },
};

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRoleCode, PermissionCode[]> = {
  OWNER: ALL_PERMISSIONS,

  ACCOUNTANT: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.PURCHASE_VIEW,
    PERMISSIONS.PURCHASE_MANAGE,
    PERMISSIONS.SUPPLIERS_VIEW,
    PERMISSIONS.SUPPLIERS_MANAGE,
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.SALES_CREATE,
    PERMISSIONS.SALES_RETURN,
    PERMISSIONS.DEALERS_VIEW,
    PERMISSIONS.COLLECTIONS_VIEW,
    PERMISSIONS.COLLECTIONS_CREATE,
    PERMISSIONS.COLLECTIONS_REVERSE,
    PERMISSIONS.CHEQUE_CLEARANCE,
    PERMISSIONS.ACCOUNTING_VIEW,
    PERMISSIONS.ACCOUNTING_MANAGE,
    PERMISSIONS.EXPENSES_VIEW,
    PERMISSIONS.EXPENSES_MANAGE,
    PERMISSIONS.REPORTS_SALES,
    PERMISSIONS.REPORTS_FINANCIAL,
    PERMISSIONS.ATTENDANCE_SELF,
    PERMISSIONS.NOTIFICATIONS_VIEW,
  ],

  SALES_MANAGER: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.ORDERS_VIEW_ALL,
    PERMISSIONS.ORDERS_BOOK,
    PERMISSIONS.ORDERS_APPROVE,
    PERMISSIONS.ORDERS_CANCEL,
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.PRODUCTS_VIEW,
    PERMISSIONS.DEALERS_VIEW,
    PERMISSIONS.DEALERS_MANAGE,
    PERMISSIONS.DEALERS_ASSIGN,
    PERMISSIONS.COLLECTIONS_VIEW,
    PERMISSIONS.STAFF_VIEW,
    PERMISSIONS.ATTENDANCE_SELF,
    PERMISSIONS.ATTENDANCE_VIEW_ALL,
    PERMISSIONS.ATTENDANCE_CORRECT,
    PERMISSIONS.LOCATION_VIEW_TEAM,
    PERMISSIONS.VISITS_VIEW_ALL,
    PERMISSIONS.DELIVERY_VIEW,
    PERMISSIONS.REPORTS_SALES,
    PERMISSIONS.REPORTS_STAFF,
    PERMISSIONS.NOTIFICATIONS_VIEW,
  ],

  TELECALLER: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.ORDERS_VIEW_OWN,
    PERMISSIONS.ORDERS_BOOK,
    PERMISSIONS.PRODUCTS_VIEW,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.DEALERS_VIEW,
    PERMISSIONS.ATTENDANCE_SELF,
    PERMISSIONS.NOTIFICATIONS_VIEW,
  ],

  SALES_REP: [
    PERMISSIONS.ORDERS_VIEW_OWN,
    PERMISSIONS.ORDERS_BOOK,
    PERMISSIONS.PRODUCTS_VIEW,
    PERMISSIONS.DEALERS_VIEW_ASSIGNED,
    PERMISSIONS.COLLECTIONS_CREATE,
    PERMISSIONS.ATTENDANCE_SELF,
    PERMISSIONS.LOCATION_SHARE_SELF,
    PERMISSIONS.VISITS_SELF,
    PERMISSIONS.NOTIFICATIONS_VIEW,
  ],

  STORE_MANAGER: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.ORDERS_VIEW_ALL,
    PERMISSIONS.ORDERS_DISPATCH,
    PERMISSIONS.PURCHASE_VIEW,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.INVENTORY_RECEIVE,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.INVENTORY_DISPATCH,
    PERMISSIONS.PRODUCTS_VIEW,
    PERMISSIONS.PRODUCTS_MANAGE,
    PERMISSIONS.DELIVERY_VIEW,
    PERMISSIONS.DELIVERY_MANAGE,
    PERMISSIONS.ATTENDANCE_SELF,
    PERMISSIONS.REPORTS_INVENTORY,
    PERMISSIONS.NOTIFICATIONS_VIEW,
  ],
};

export function hasAllPermissions(
  userPermissions: readonly string[],
  required: readonly PermissionCode[],
): boolean {
  if (required.length === 0) return true;
  const set = new Set(userPermissions);
  return required.every((perm) => set.has(perm));
}

export function hasAnyPermission(
  userPermissions: readonly string[],
  required: readonly PermissionCode[],
): boolean {
  if (required.length === 0) return true;
  const set = new Set(userPermissions);
  return required.some((perm) => set.has(perm));
}
