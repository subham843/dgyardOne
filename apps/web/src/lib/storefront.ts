import type { LicensePlanTier } from '@dgyard/shared';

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

export interface StorefrontConfig {
  id: string;
  supportPhone: string;
  supportEmail: string;
  whatsappPhone: string;
  upiId: string | null;
  manualPaymentInstructions: string | null;
}

export interface StorefrontResponse {
  plans: StorefrontPlan[];
  config: StorefrontConfig;
  razorpayEnabled: boolean;
}

export type StorefrontOrderResponse = {
  id: string;
  reference: string;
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
};
