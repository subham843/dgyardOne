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

export interface MobileBusinessProfile {
  id?: string;
  name: string;
  legalName?: string | null;
  tagline?: string | null;
  gstin?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pinCode?: string | null;
  logoDataUrl?: string | null;
  paymentQrDataUrl?: string | null;
  invoicePageSize?: string | null;
  invoiceFooterNote?: string | null;
  defaultPrintFormat?: 'CLASSIC' | 'MODERN' | 'COMPACT' | null;
  signatureDataUrl?: string | null;
  stampDataUrl?: string | null;
  signatoryName?: string | null;
  signatoryDesignation?: string | null;
  upiId?: string | null;
  upiPayeeName?: string | null;
  enableBatchNumber?: boolean;
  enableMfgDate?: boolean;
  enableExpiryDate?: boolean;
  allowNegativeStock?: boolean;
  workingHoursStart?: string;
  workingHoursEnd?: string;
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
  latitude?: number | null;
  longitude?: number | null;
  isLocationLocked?: boolean;
}

export interface CachedProduct {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  hsnCode?: string | null;
  purchasePrice?: number;
  mrp?: number;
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
  | 'CREATE_DEALER'
  | 'CREATE_SUPPLIER'
  | 'CREATE_PRODUCT'
  | 'CREATE_ORDER'
  | 'CREATE_SALES_INVOICE'
  | 'CREATE_PURCHASE_BILL'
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

export type MobileModuleKey =
  | 'home'
  | 'sales'
  | 'products'
  | 'orders'
  | 'apps'
  | 'purchases'
  | 'inventory'
  | 'dealers'
  | 'suppliers'
  | 'collections'
  | 'khata'
  | 'quotations'
  | 'challans'
  | 'deliveries'
  | 'visits'
  | 'attendance'
  | 'payroll'
  | 'expenses'
  | 'accounts'
  | 'daybook'
  | 'reports'
  | 'staff'
  | 'tracking'
  | 'notifications'
  | 'settings';
