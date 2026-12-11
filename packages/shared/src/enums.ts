export const USER_ROLES = [
  'OWNER',
  'ACCOUNTANT',
  'SALES_MANAGER',
  'TELECALLER',
  'SALES_REP',
  'STORE_MANAGER',
] as const;

export type UserRoleCode = (typeof USER_ROLES)[number];

export const ORDER_SOURCES = ['PHONE', 'MARKET_VISIT', 'COUNTER'] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];

export const ORDER_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'PARTIALLY_FULFILLED',
  'DISPATCHED',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'ON_HOLD',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_MODES = ['CASH', 'UPI', 'CHEQUE', 'BANK_TRANSFER'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const CHEQUE_STATUSES = ['PENDING', 'DEPOSITED', 'CLEARED', 'BOUNCED'] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

export const ATTENDANCE_STATUSES = [
  'PRESENT',
  'LATE',
  'HALF_DAY',
  'ABSENT',
  'LEAVE',
  'WEEK_OFF',
  'HOLIDAY',
  'PENDING_APPROVAL',
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const WEEK_DAYS = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];

export const HOLIDAY_TYPES = ['FESTIVAL', 'NATIONAL', 'COMPANY'] as const;
export type HolidayType = (typeof HOLIDAY_TYPES)[number];

export const DELIVERY_STATUSES = [
  'PENDING_DELIVERY',
  'ASSIGNED',
  'DISPATCHED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'PARTIALLY_DELIVERED',
  'FAILED',
  'RETURNED',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const DELIVERY_MODES = [
  'STAFF_DELIVERY',
  'SELF_PICKUP',
  'TRANSPORT',
] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

export const STOCK_MOVEMENT_TYPES = [
  'PURCHASE_IN',
  'PURCHASE_RETURN_OUT',
  'SALE_OUT',
  'SALES_RETURN_IN',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'DAMAGED_OUT',
  'EXPIRED_OUT',
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const SYNC_STATES = ['SYNCED', 'PENDING_SYNC', 'FAILED_SYNC'] as const;
export type SyncState = (typeof SYNC_STATES)[number];

export const GST_SCHEMES = ['REGULAR', 'COMPOSITION', 'UNREGISTERED'] as const;
export type GstScheme = (typeof GST_SCHEMES)[number];

export const CREDIT_LIMIT_MODES = ['WARN', 'BLOCK'] as const;
export type CreditLimitMode = (typeof CREDIT_LIMIT_MODES)[number];

export const RECURRING_FREQUENCIES = ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'] as const;
export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export const KHATA_ENTRY_TYPES = ['GAVE', 'GOT'] as const;
export type KhataEntryType = (typeof KHATA_ENTRY_TYPES)[number];

export const SUPPORTED_CURRENCIES = [
  { code: 'INR', symbol: '₹', label: 'INR (₹) Indian Rupee' },
  { code: 'USD', symbol: '$', label: 'USD ($) US Dollar' },
  { code: 'AED', symbol: 'د.إ', label: 'AED UAE Dirham' },
  { code: 'EUR', symbol: '€', label: 'EUR (€) Euro' },
  { code: 'GBP', symbol: '£', label: 'GBP (£) British Pound' },
  { code: 'SGD', symbol: 'S$', label: 'SGD (S$) Singapore Dollar' },
] as const;
