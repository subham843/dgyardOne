import type { PermissionCode, UserRoleCode } from '@dgyard/shared';

export interface MobileSessionUser {
  profileId: string;
  memberId: string;
  fullName: string;
  mobile: string;
  email: string | null;
  roleCode: UserRoleCode;
  roleName: string;
  business: { id: string; name: string; tagline: string | null };
  branch: { id: string; name: string; code: string } | null;
  godown: { id: string; name: string; code: string } | null;
  permissions: PermissionCode[];
}

export interface CachedDealer {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  gstin: string | null;
  category: string | null;
  creditLimit: number;
  outstanding: number;
  city: string | null;
}

export interface CachedProduct {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  dealerPrice: number;
  sellingPrice: number;
  taxPercent: number;
  currentStock: number;
  brandName: string | null;
}

export interface CachedOrder {
  id: string;
  orderNumber: string;
  dealerId: string;
  dealerName: string;
  status: string;
  totalAmount: number;
  totalQuantity: number;
  orderDate: string;
}

export interface CachedInvoice {
  id: string;
  invoiceNumber: string;
  dealerId: string;
  dealerName: string;
  paymentStatus: string;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  invoiceDate: string;
}

export type SyncActionType =
  | 'CREATE_ORDER'
  | 'CREATE_COLLECTION'
  | 'START_VISIT'
  | 'END_VISIT'
  | 'LOCATION_PINGS'
  | 'ATTENDANCE_CHECK_IN'
  | 'ATTENDANCE_CHECK_OUT';

export interface SyncQueueRow {
  id: number;
  clientRequestId: string;
  actionType: SyncActionType;
  payloadJson: string;
  status: 'PENDING' | 'FAILED' | 'SYNCED';
  errorMessage: string | null;
  createdAt: string;
}

export interface SyncSettings {
  autoSync: boolean;
  lastSyncAt: string | null;
}
