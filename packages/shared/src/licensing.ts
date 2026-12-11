export const LICENSE_PLAN_TIERS = ['OFFLINE', 'CLOUD', 'HYBRID'] as const;
export type LicensePlanTier = (typeof LICENSE_PLAN_TIERS)[number];

export const LICENSE_BILLING_CYCLES = [
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
  'CUSTOM',
  'PERPETUAL',
] as const;
export type LicenseBillingCycle = (typeof LICENSE_BILLING_CYCLES)[number];

export const SUBSCRIPTION_STATUSES = [
  'TRIAL',
  'ACTIVE',
  'GRACE',
  'EXPIRED',
  'SUSPENDED',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const LICENSE_KEY_STATUSES = ['ISSUED', 'ACTIVE', 'EXPIRED', 'REVOKED'] as const;
export type LicenseKeyStatus = (typeof LICENSE_KEY_STATUSES)[number];

export const BILLING_CYCLE_DAYS: Record<LicenseBillingCycle, number> = {
  WEEKLY: 7,
  MONTHLY: 30,
  QUARTERLY: 90,
  YEARLY: 365,
  CUSTOM: 30,
  PERPETUAL: 36500,
};

export const BILLING_CYCLE_LABELS: Record<LicenseBillingCycle, string> = {
  WEEKLY: '1 Week (7 Days)',
  MONTHLY: 'Monthly (30 Days)',
  QUARTERLY: 'Quarterly (90 Days)',
  YEARLY: 'Yearly (365 Days)',
  CUSTOM: 'Custom Duration',
  PERPETUAL: 'Lifetime / Perpetual',
};

export const PLAN_TIER_LABELS: Record<LicensePlanTier, string> = {
  OFFLINE: 'Offline Desktop Only',
  CLOUD: 'Cloud Sync (Web + Mobile + PC)',
  HYBRID: 'Hybrid Pro (Offline + Cloud Sync)',
};

export interface SignedLicensePayload {
  v: 1;
  licenseId: string;
  licenseKey: string;
  businessId: string;
  businessName: string;
  planTier: LicensePlanTier;
  billingCycle: LicenseBillingCycle;
  durationDays: number;
  maxUsers: number;
  maxDevices: number;
  machineFingerprint: string | null;
  enabledModules?: string[];
  issuedAt: string;
  expiresAt: string | null;
}

export interface SubscriptionHealth {
  planTier: LicensePlanTier;
  billingCycle: LicenseBillingCycle;
  status: SubscriptionStatus;
  expiresAt: string | null;
  daysRemaining: number | null;
  isBlocked: boolean;
  isExpiringSoon: boolean;
  cloudAllowed: boolean;
  enabledModules?: string[];
}

export function isModuleEntitled(
  enabledModules: string[] | null | undefined,
  moduleKey: string,
): boolean {
  if (!enabledModules || enabledModules.length === 0) return true;
  if (enabledModules.includes('*')) return true;
  if (moduleKey === 'dashboard' || moduleKey === 'settings') return true;
  if (moduleKey === 'khata') {
    return (
      enabledModules.includes('khata') ||
      enabledModules.includes('collections') ||
      enabledModules.includes('dealers')
    );
  }
  return enabledModules.includes(moduleKey);
}

export function computeSaaSOrderTotals(params: {
  baseAmount: number;
  discountPercent?: number;
  maxDiscountAmount?: number | null;
  gstPercent?: number;
}) {
  const base = Math.max(0, Math.round(params.baseAmount));
  const rawDisc =
    params.discountPercent && params.discountPercent > 0
      ? Math.round((base * Math.min(100, params.discountPercent)) / 100)
      : 0;
  const discountAmount =
    params.maxDiscountAmount && params.maxDiscountAmount > 0
      ? Math.min(rawDisc, params.maxDiscountAmount)
      : rawDisc;
  const taxable = Math.max(0, base - discountAmount);
  const gstPct = Math.max(0, params.gstPercent ?? 18);
  const gstAmount = Math.round((taxable * gstPct) / 100);
  const totalAmount = taxable + gstAmount;
  return {
    baseAmount: base,
    discountAmount,
    taxableAmount: taxable,
    gstPercent: gstPct,
    gstAmount,
    totalAmount,
  };
}

export function resolveDurationDays(
  billingCycle: LicenseBillingCycle,
  customDays?: number | null,
): number {
  if (billingCycle === 'CUSTOM' && customDays && customDays > 0) {
    return Math.round(customDays);
  }
  return BILLING_CYCLE_DAYS[billingCycle] ?? 30;
}

export function computeSubscriptionHealth(params: {
  planTier: LicensePlanTier;
  billingCycle: LicenseBillingCycle;
  status: SubscriptionStatus;
  expiresAt: Date | string | null | undefined;
  graceDays?: number;
  nowMs?: number;
  enabledModules?: string[];
}): SubscriptionHealth {
  const nowMs = params.nowMs ?? Date.now();
  const graceDays = params.graceDays ?? 0;
  const expiresMs = params.expiresAt ? new Date(params.expiresAt).getTime() : null;
  const expiresIso = expiresMs && Number.isFinite(expiresMs) ? new Date(expiresMs).toISOString() : null;

  let effectiveStatus: SubscriptionStatus = params.status;
  let daysRemaining: number | null = null;

  if (expiresMs !== null && Number.isFinite(expiresMs)) {
    const diffMs = expiresMs - nowMs;
    daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    if (effectiveStatus !== 'SUSPENDED') {
      if (diffMs <= 0) {
        const graceUntilMs = expiresMs + graceDays * 24 * 60 * 60 * 1000;
        effectiveStatus = graceDays > 0 && nowMs <= graceUntilMs ? 'GRACE' : 'EXPIRED';
      }
    }
  }

  const isBlocked = effectiveStatus === 'EXPIRED' || effectiveStatus === 'SUSPENDED';
  const isExpiringSoon =
    !isBlocked && daysRemaining !== null && daysRemaining <= 7 && params.billingCycle !== 'PERPETUAL';

  return {
    planTier: params.planTier,
    billingCycle: params.billingCycle,
    status: effectiveStatus,
    expiresAt: expiresIso,
    daysRemaining,
    isBlocked,
    isExpiringSoon,
    cloudAllowed: params.planTier === 'CLOUD' || params.planTier === 'HYBRID',
    ...(params.enabledModules ? { enabledModules: params.enabledModules } : {}),
  };
}
