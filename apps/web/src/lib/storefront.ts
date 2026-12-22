import type { LicenseBillingCycle, LicensePlanTier } from '@dgyard/shared';

export interface StorefrontPlan {
  id: string;
  planTier: LicensePlanTier;
  title: string;
  description: string;
  monthlyPrice: number;
  yearlyPrice: number;
  perpetualPrice: number;
  monthlyOfferPrice: number | null;
  yearlyOfferPrice: number | null;
  perpetualOfferPrice: number | null;
  offerLabel: string | null;
  features: string[];
  maxUsers: number;
  maxDevices: number;
  isActive: boolean;
}

export interface StorefrontModuleRate {
  moduleKey: string;
  monthlyPrice: number;
  yearlyPrice: number;
  perpetualPrice: number;
  isActive: boolean;
}

export interface StorefrontConfig {
  id: string;
  supportPhone: string;
  supportEmail: string;
  whatsappPhone: string;
  upiId: string | null;
  manualPaymentInstructions: string | null;
  vendorLegalName: string | null;
  vendorGstin: string | null;
  vendorAddress: string | null;
  gstPercent: number;
  windowsDownloadUrl: string | null;
  androidDownloadUrl: string | null;
  playStoreUrl?: string | null;
}

export interface StorefrontResponse {
  plans: StorefrontPlan[];
  moduleRates: StorefrontModuleRate[];
  config: StorefrontConfig;
  razorpayEnabled: boolean;
}

export interface StorefrontOrderResponse {
  id: string;
  reference: string;
  baseAmount: number;
  discountAmount: number;
  gstAmount: number;
  amount: number;
  paymentMethod: 'RAZORPAY' | 'MANUAL' | 'WHATSAPP';
  status: string;
  razorpayOrderId: string | null;
  razorpayKeyId: string | null;
  razorpayEnabled: boolean;
  upiId: string | null;
  manualPaymentInstructions: string | null;
  supportEmail: string;
  supportPhone: string;
  whatsappUrl: string;
  planTitle: string;
}

export interface StorefrontOrderLookupResponse {
  order: {
    reference: string;
    invoiceNumber: string | null;
    status: string;
    customerName: string;
    customerEmail: string;
    customerMobile: string;
    companyName: string;
    customerGstin: string | null;
    planTier: LicensePlanTier;
    billingCycle: LicenseBillingCycle;
    selectedModules: string[];
    baseAmount: number;
    discountAmount: number;
    gstAmount: number;
    amount: number;
    paymentMethod: string;
    utrNumber: string | null;
    createdAt: string;
  };
  vendor: {
    legalName: string;
    gstin: string | null;
    address: string | null;
    supportEmail: string;
    supportPhone: string;
    gstPercent: number;
  };
  license: {
    licenseKey: string;
    signedToken: string;
    expiresAt: string | null;
    activatedAt: string | null;
    status: string;
  } | null;
}
