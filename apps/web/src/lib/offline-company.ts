import {
  INDUSTRY_PRESETS,
  PERMISSIONS,
  type IndustryProfileCode,
} from '@dgyard/shared';
import type { SessionUser } from '@/lib/auth-context';
import { resetLocalBrowserCacheAndRehydrate } from '@/lib/local-db';

export interface CreateOfflineCompanyParams {
  companyName: string;
  gstin?: string;
  city?: string;
  industryType: IndustryProfileCode;
  adminName: string;
  adminMobile: string;
  adminPassword: string;
}

export async function createDesktopOfflineCompany(params: CreateOfflineCompanyParams): Promise<{
  sessionUser: SessionUser;
  companyName: string;
}> {
  const dc = typeof window !== 'undefined' ? window.dgyardDesktop?.dataCenter : undefined;
  if (!dc) {
    throw new Error('Multi-company offline vault is available only inside D.G.Yard One Desktop.');
  }

  const cleanCompany = params.companyName.trim();
  const cleanAdmin = params.adminName.trim() || 'Owner Admin';
  const cleanMobile = params.adminMobile.trim();
  const cleanPassword = params.adminPassword;
  if (cleanCompany.length < 2) throw new Error('Company name must be at least 2 characters.');
  if (cleanMobile.length < 6) throw new Error('Enter a valid login mobile or username (min 6 chars).');
  if (cleanPassword.length < 4) throw new Error('Password must be at least 4 characters.');

  const preset = INDUSTRY_PRESETS[params.industryType] ?? INDUSTRY_PRESETS.GENERAL_TRADING;
  const suffix = Math.random().toString(36).slice(2, 10);
  const businessId = `offline-biz-${suffix}`;
  const branchId = `offline-branch-${suffix}`;
  const godownId = `offline-godown-${suffix}`;
  const profileId = `offline-profile-${suffix}`;
  const memberId = `offline-member-${suffix}`;
  const nowIso = new Date().toISOString();
  const trialExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const sessionUser: SessionUser = {
    profileId,
    memberId,
    fullName: cleanAdmin,
    mobile: cleanMobile,
    email: null,
    roleCode: 'OWNER',
    roleName: 'Owner (Offline Local Vault)',
    business: {
      id: businessId,
      name: cleanCompany,
      tagline: preset.shortLabel,
    },
    subscription: {
      planTier: 'OFFLINE',
      billingCycle: 'MONTHLY',
      status: 'TRIAL',
      expiresAt: trialExpires,
      daysRemaining: 7,
      isBlocked: false,
      isExpiringSoon: false,
      cloudAllowed: false,
    },
    branch: { id: branchId, name: 'Main Branch', code: 'MAIN' },
    godown: { id: godownId, name: 'Main Godown', code: 'GDN-1' },
    permissions: Object.values(PERMISSIONS),
  };

  const seedSnapshot = {
    serverTime: nowIso,
    isFullSync: true,
    since: null,
    user: sessionUser,
    business: {
      id: businessId,
      name: cleanCompany,
      legalName: cleanCompany,
      tagline: preset.shortLabel,
      gstin: params.gstin?.trim().toUpperCase() || null,
      phone: cleanMobile,
      city: params.city?.trim() || null,
      industryType: params.industryType,
      ...preset.flags,
      allowNegativeStock: false,
      invoicePageSize: 'A4',
    },
    branches: [{ id: branchId, businessId, name: 'Main Branch', code: 'MAIN', isDefault: true }],
    godowns: [{ id: godownId, branchId, name: 'Main Godown', code: 'GDN-1', isDefault: true }],
    companies: [],
    brands: [],
    categories: [],
    units: [],
    products: [],
    inventoryBalances: [],
    dealers: [],
    suppliers: [],
    salesOrders: [],
    salesInvoices: [],
    purchaseBills: [],
    payments: [],
  };

  await dc.createCompany({
    name: cleanCompany,
    gstin: params.gstin?.trim().toUpperCase() || undefined,
    city: params.city?.trim() || undefined,
    industryType: params.industryType,
    mode: 'OFFLINE_LOCAL',
    seedSnapshot,
    offlineAuth: {
      identifier: cleanMobile,
      password: cleanPassword,
      user: sessionUser,
    },
  });

  await resetLocalBrowserCacheAndRehydrate();
  return { sessionUser, companyName: cleanCompany };
}
