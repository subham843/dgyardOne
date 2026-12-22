'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BILLING_CYCLE_LABELS,
  LICENSE_BILLING_CYCLES,
  LICENSE_PLAN_TIERS,
  PLAN_TIER_LABELS,
  WEB_SIDEBAR_GROUPS,
  WEB_SIDEBAR_ITEMS,
  type LicenseBillingCycle,
  type LicensePlanTier,
  type SubscriptionHealth,
} from '@dgyard/shared';
import {
  Building2,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  LogIn,
  Mail,
  Plus,
  RefreshCw,
  Save,
  ShieldBan,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { StorefrontResponse } from '@/lib/storefront';

interface PlatformSummary {
  totalCompanies: number;
  activeCount: number;
  expiringSoonCount: number;
  blockedCount: number;
  cloudCount: number;
  offlineCount: number;
  totalLicenses: number;
  activeDevices: number;
  totalRevenueInr?: number;
  paidOrdersCount?: number;
  pendingOrdersCount?: number;
}

interface TenantRow {
  id: string;
  name: string;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  createdAt: string;
  maxUsers: number;
  maxDevices: number;
  subscription: SubscriptionHealth;
  counts: {
    members: number;
    invoices: number;
    devices: number;
  };
  latestLicense: {
    id: string;
    licenseKey: string;
    signedToken: string;
    status: string;
    planTier: LicensePlanTier;
    billingCycle: LicenseBillingCycle;
    expiresAt: string | null;
  } | null;
}

interface LicenseRow {
  id: string;
  businessId: string;
  licenseKey: string;
  signedToken: string;
  planTier: LicensePlanTier;
  billingCycle: LicenseBillingCycle;
  durationDays: number;
  maxUsers: number;
  maxDevices: number;
  boundFingerprint: string | null;
  status: string;
  activatedAt: string | null;
  expiresAt: string | null;
  notes: string | null;
  createdAt: string;
  boundEmail?: string | null;
  customerCompanyName?: string | null;
  business: { id: string; name: string } | null;
  _count: { deviceActivations: number };
}

interface StorefrontOrderRow {
  id: string;
  reference: string;
  invoiceNumber?: string | null;
  utrNumber?: string | null;
  customerName: string;
  customerEmail: string;
  customerMobile: string;
  companyName: string;
  planTier: LicensePlanTier;
  billingCycle: LicenseBillingCycle;
  amount: number;
  paymentMethod: string;
  status: string;
  createdAt: string;
}

interface CouponRow {
  id: string;
  code: string;
  discountPercent: number;
  maxDiscountAmount: number | null;
  expiresAt: string | null;
  isActive: boolean;
  usageCount: number;
}

interface TenantMemberRow {
  memberId: string;
  profileId: string;
  fullName: string;
  mobile: string;
  email: string | null;
  roleCode: string;
  roleName: string;
  branchName: string | null;
  godownName: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
}

interface DeviceActivationRow {
  id: string;
  machineFingerprint: string;
  deviceName: string | null;
  platform: string | null;
  isActive: boolean;
  lastVerifiedAt: string;
  business: { id: string; name: string };
  licenseKey: { id: string; licenseKey: string; planTier: LicensePlanTier };
}

function downloadLicenseFile(businessName: string, licenseKey: string, signedToken: string) {
  const safeName = businessName.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 32);
  const blob = new Blob([signedToken], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}-${licenseKey}.cosmolicense`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function PlatformAdminPage({ standalone = false }: { standalone?: boolean }) {
  const { user, impersonateCompanyMember } = useAuth();
  const [impersonatingTarget, setImpersonatingTarget] = useState<string | null>(null);
  const [staffModalCompany, setStaffModalCompany] = useState<TenantRow | null>(null);
  const [staffModalMembers, setStaffModalMembers] = useState<TenantMemberRow[]>([]);
  const [staffModalLoading, setStaffModalLoading] = useState(false);
  const [staffModalSearch, setStaffModalSearch] = useState('');
  const [summary, setSummary] = useState<PlatformSummary | null>(null);
  const [companies, setCompanies] = useState<TenantRow[]>([]);
  const [licenses, setLicenses] = useState<LicenseRow[]>([]);
  const [devices, setDevices] = useState<DeviceActivationRow[]>([]);
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [mobileRelease, setMobileRelease] = useState({
    latestVersion: '0.2.2',
    minVersion: '',
    apkUrl: '',
    releaseNotes: '',
    forceUpdate: false,
    notifyAllUsers: true,
  });
  const [savingRelease, setSavingRelease] = useState(false);
  const [storefront, setStorefront] = useState<StorefrontResponse | null>(null);
  const [storefrontOrders, setStorefrontOrders] = useState<StorefrontOrderRow[]>([]);
  const [showStorefrontEditor, setShowStorefrontEditor] = useState(false);
  const [savingStorefront, setSavingStorefront] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [couponDiscount, setCouponDiscount] = useState('20');
  const [couponMaxDisc, setCouponMaxDisc] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [showOnboard, setShowOnboard] = useState(false);
  const [creatingCompany, setCreatingCompany] = useState(false);
  const [companyForm, setCompanyForm] = useState({
    businessName: '',
    gstin: '',
    city: '',
    state: '',
    ownerName: '',
    ownerMobile: '',
    ownerEmail: '',
    ownerPassword: '',
    planTier: 'CLOUD' as LicensePlanTier,
    billingCycle: 'YEARLY' as LicenseBillingCycle,
    durationDays: '365',
    maxUsers: '15',
    maxDevices: '5',
    boundFingerprint: '',
  });

  const [issuingKey, setIssuingKey] = useState(false);
  const [issuingCustomerKey, setIssuingCustomerKey] = useState(false);
  const [customerKeyForm, setCustomerKeyForm] = useState({
    customerEmail: '',
    planTier: 'CLOUD' as LicensePlanTier,
    billingCycle: 'YEARLY' as LicenseBillingCycle,
    durationDays: '365',
    maxUsers: '15',
    maxDevices: '5',
  });
  const [keyForm, setKeyForm] = useState({
    businessId: '',
    planTier: 'OFFLINE' as LicensePlanTier,
    billingCycle: 'MONTHLY' as LicenseBillingCycle,
    durationDays: '30',
    maxUsers: '10',
    maxDevices: '1',
    boundFingerprint: '',
    notes: '',
  });

  const loadAll = useCallback(async () => {
    if (!user?.isPlatformAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const [sum, bizList, licList, shop, orders, devList, cpnList, appRel] = await Promise.all([
        apiFetch<PlatformSummary>('/platform/summary'),
        apiFetch<TenantRow[]>(`/platform/businesses${qs}`),
        apiFetch<LicenseRow[]>('/platform/licenses'),
        apiFetch<StorefrontResponse>('/platform/storefront'),
        apiFetch<StorefrontOrderRow[]>('/platform/storefront/orders'),
        apiFetch<DeviceActivationRow[]>('/platform/devices').catch(() => []),
        apiFetch<CouponRow[]>('/platform/coupons').catch(() => []),
        apiFetch<{
          latestVersion: string;
          minVersion: string | null;
          apkUrl: string | null;
          releaseNotes: string | null;
          forceUpdate: boolean;
        }>('/business/app-release').catch(() => null),
      ]);
      setSummary(sum);
      setCompanies(bizList);
      setLicenses(licList);
      setStorefront(shop);
      setStorefrontOrders(orders);
      setDevices(devList);
      setCoupons(cpnList);
      if (appRel) {
        setMobileRelease((prev) => ({
          ...prev,
          latestVersion: appRel.latestVersion || '0.2.2',
          minVersion: appRel.minVersion ?? '',
          apkUrl: appRel.apkUrl ?? '',
          releaseNotes: appRel.releaseNotes ?? '',
          forceUpdate: Boolean(appRel.forceUpdate),
        }));
      }
      setKeyForm((prev) => ({
        ...prev,
        businessId: prev.businessId || bizList[0]?.id || '',
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform data');
    } finally {
      setLoading(false);
    }
  }, [user?.isPlatformAdmin, search]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function copyText(id: string, value: string) {
    await navigator.clipboard.writeText(value).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  async function handleOnboardCompany(e: React.FormEvent) {
    e.preventDefault();
    setCreatingCompany(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        business: { id: string; name: string };
        owner: { mobile: string };
        license: { licenseKey: string; signedToken: string };
      }>('/platform/businesses', {
        method: 'POST',
        body: JSON.stringify({
          businessName: companyForm.businessName,
          gstin: companyForm.gstin || undefined,
          city: companyForm.city || undefined,
          state: companyForm.state || undefined,
          ownerName: companyForm.ownerName,
          ownerMobile: companyForm.ownerMobile,
          ownerEmail: companyForm.ownerEmail || undefined,
          ownerPassword: companyForm.ownerPassword,
          planTier: companyForm.planTier,
          billingCycle: companyForm.billingCycle,
          durationDays:
            companyForm.billingCycle === 'CUSTOM' ? Number(companyForm.durationDays || 30) : undefined,
          maxUsers: Number(companyForm.maxUsers || 10),
          maxDevices: Number(companyForm.maxDevices || 3),
          boundFingerprint: companyForm.boundFingerprint || undefined,
        }),
      });
      setNotice(
        `Onboarded "${res.business.name}" (Owner Login: ${res.owner.mobile}) • Initial Key: ${res.license.licenseKey}`,
      );
      setShowOnboard(false);
      setCompanyForm({
        businessName: '',
        gstin: '',
        city: '',
        state: '',
        ownerName: '',
        ownerMobile: '',
        ownerEmail: '',
        ownerPassword: '',
        planTier: 'CLOUD',
        billingCycle: 'YEARLY',
        durationDays: '365',
        maxUsers: '15',
        maxDevices: '5',
        boundFingerprint: '',
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create company');
    } finally {
      setCreatingCompany(false);
    }
  }

  async function handleQuickSubscriptionUpdate(
    company: TenantRow,
    patch: {
      planTier?: LicensePlanTier;
      billingCycle?: LicenseBillingCycle;
      subscriptionStatus?: 'ACTIVE' | 'SUSPENDED';
      extendFromNow?: boolean;
    },
  ) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/platform/businesses/${company.id}/subscription`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setNotice(`Updated subscription for ${company.name}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update subscription');
    }
  }

  async function handleIssueCustomerKey(e: React.FormEvent) {
    e.preventDefault();
    setIssuingCustomerKey(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<LicenseRow>('/platform/licenses/customer', {
        method: 'POST',
        body: JSON.stringify({
          customerEmail: customerKeyForm.customerEmail,
          planTier: customerKeyForm.planTier,
          billingCycle: customerKeyForm.billingCycle,
          durationDays:
            customerKeyForm.billingCycle === 'CUSTOM'
              ? Number(customerKeyForm.durationDays || 365)
              : undefined,
          maxUsers: Number(customerKeyForm.maxUsers || 15),
          maxDevices: Number(customerKeyForm.maxDevices || 5),
        }),
      });
      setNotice(
        `Issued license ${created.licenseKey} to ${customerKeyForm.customerEmail}. Send them /activate.`,
      );
      setCustomerKeyForm((prev) => ({ ...prev, customerEmail: '' }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue customer license');
    } finally {
      setIssuingCustomerKey(false);
    }
  }

  async function handleIssueKey(e: React.FormEvent) {
    e.preventDefault();
    if (!keyForm.businessId) return;
    setIssuingKey(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<LicenseRow>('/platform/licenses', {
        method: 'POST',
        body: JSON.stringify({
          businessId: keyForm.businessId,
          planTier: keyForm.planTier,
          billingCycle: keyForm.billingCycle,
          durationDays:
            keyForm.billingCycle === 'CUSTOM' ? Number(keyForm.durationDays || 30) : undefined,
          maxUsers: Number(keyForm.maxUsers || 10),
          maxDevices: Number(keyForm.maxDevices || 1),
          boundFingerprint: keyForm.boundFingerprint.trim() || undefined,
          notes: keyForm.notes.trim() || undefined,
        }),
      });
      setNotice(`Generated License Key: ${created.licenseKey}`);
      setKeyForm((prev) => ({ ...prev, boundFingerprint: '', notes: '' }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate license key');
    } finally {
      setIssuingKey(false);
    }
  }

  async function handleRevoke(licenseId: string, licenseKey: string) {
    setError(null);
    try {
      await apiFetch(`/platform/licenses/${licenseId}/revoke`, { method: 'PATCH' });
      setNotice(`Revoked license ${licenseKey}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke license');
    }
  }

  function updateStorefrontPlan(
    planTier: LicensePlanTier,
    patch: Partial<StorefrontResponse['plans'][number]>,
  ) {
    setStorefront((current) =>
      current
        ? {
            ...current,
            plans: current.plans.map((plan) =>
              plan.planTier === planTier ? { ...plan, ...patch } : plan,
            ),
          }
        : current,
    );
  }

  function updateModuleRate(
    moduleKey: string,
    patch: Partial<StorefrontResponse['moduleRates'][number]>,
  ) {
    setStorefront((current) =>
      current
        ? {
            ...current,
            moduleRates: current.moduleRates.map((rate) =>
              rate.moduleKey === moduleKey ? { ...rate, ...patch } : rate,
            ),
          }
        : current,
    );
  }

  async function saveStorefront() {
    if (!storefront) return;
    setSavingStorefront(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await apiFetch<StorefrontResponse>('/platform/storefront', {
        method: 'PATCH',
        body: JSON.stringify({
          plans: storefront.plans,
          moduleRates: storefront.moduleRates,
          config: storefront.config,
        }),
      });
      setStorefront(saved);
      setNotice('Plan pricing, module rates and payment details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save storefront settings');
    } finally {
      setSavingStorefront(false);
    }
  }

  async function approveStorefrontOrder(order: StorefrontOrderRow) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/platform/storefront/orders/${order.id}/approve`, { method: 'PATCH' });
      setNotice(`Payment approved and license issued for ${order.customerEmail}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not approve purchase');
    }
  }

  async function handleCreateCoupon(e: React.FormEvent) {
    e.preventDefault();
    if (!couponCode.trim()) return;
    setError(null);
    try {
      await apiFetch('/platform/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: couponCode.trim().toUpperCase(),
          discountPercent: Math.min(100, Math.max(1, Number(couponDiscount) || 10)),
          maxDiscountAmount: Number(couponMaxDisc) > 0 ? Number(couponMaxDisc) : null,
        }),
      });
      setCouponCode('');
      setCouponMaxDisc('');
      setNotice('Promo coupon created cleanly.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create coupon');
    }
  }

  async function handleToggleCoupon(id: string) {
    setError(null);
    try {
      await apiFetch(`/platform/coupons/${id}/toggle`, { method: 'PATCH' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle coupon');
    }
  }

  async function handleDeactivateDevice(deviceId: string) {
    setError(null);
    try {
      await apiFetch(`/platform/devices/${deviceId}/deactivate`, { method: 'PATCH' });
      setNotice('PC binding removed. Customer can activate on a new PC now.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unbind PC');
    }
  }

  async function handleResendEmail(licenseId: string) {
    setError(null);
    try {
      const res = await apiFetch<{ email: string; sent: boolean }>(
        `/platform/licenses/${licenseId}/resend-email`,
        { method: 'POST' },
      );
      setNotice(
        res.sent
          ? `License email sent to ${res.email}.`
          : `License prepared for ${res.email} (set RESEND_API_KEY on API host to enable auto email).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend license email');
    }
  }

  async function openStaffLoginModal(company: TenantRow) {
    setError(null);
    setStaffModalCompany(company);
    setStaffModalMembers([]);
    setStaffModalSearch('');
    setStaffModalLoading(true);
    try {
      const res = await apiFetch<{ business: { id: string; name: string }; members: TenantMemberRow[] }>(
        `/platform/businesses/${company.id}/members`,
      );
      setStaffModalMembers(Array.isArray(res.members) ? res.members : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load company staff');
    } finally {
      setStaffModalLoading(false);
    }
  }

  async function handleDirectLogin(company: { id: string; name: string }, member?: TenantMemberRow) {
    setError(null);
    const busyId = member ? member.memberId : company.id;
    setImpersonatingTarget(busyId);
    try {
      await impersonateCompanyMember(company.id, member?.memberId, {
        companyName: company.name,
        memberName: member?.fullName,
        roleName: member?.roleName,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Direct login failed');
      setImpersonatingTarget(null);
    }
  }

  if (!standalone) {
    return null;
  }

  if (!user?.isPlatformAdmin) {
    return (
      <ErpShell title="Platform Admin" subtitle="Restricted Vendor Area">
        <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <ShieldBan className="mx-auto h-10 w-10 text-rose-500" />
          <h2 className="mt-3 text-base font-bold text-slate-900">
            D.G.Yard Platform Admin Only
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Only authorized D.G.Yard vendor accounts can onboard tenant companies and issue
            signed software licenses.
          </p>
        </div>
      </ErpShell>
    );
  }

  return (
    <>
      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {summary && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {[
            { label: 'Total Companies', val: summary.totalCompanies, tone: 'text-slate-900' },
            { label: 'Active Plans', val: summary.activeCount, tone: 'text-emerald-700' },
            { label: 'Expiring <= 7d', val: summary.expiringSoonCount, tone: 'text-amber-700' },
            { label: 'Expired / Paused', val: summary.blockedCount, tone: 'text-rose-700' },
            { label: 'Cloud / Hybrid', val: summary.cloudCount, tone: 'text-indigo-700' },
            { label: 'Active PCs', val: summary.activeDevices, tone: 'text-violet-700' },
            {
              label: 'SaaS Revenue',
              val: `₹${(summary.totalRevenueInr ?? 0).toLocaleString('en-IN')}`,
              tone: 'text-emerald-700',
            },
            {
              label: 'Pending Orders',
              val: summary.pendingOrdersCount ?? 0,
              tone: 'text-amber-700',
            },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-2xl border border-slate-200/80 bg-white/90 p-4 shadow-sm"
            >
              <div className="text-[11px] font-semibold text-slate-500">{card.label}</div>
              <div className={`mt-1 text-2xl font-extrabold ${card.tone}`}>{card.val}</div>
            </div>
          ))}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, GSTIN, mobile..."
            className="w-64 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowStorefrontEditor((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 shadow-sm hover:bg-slate-50"
          >
            <Save className="h-4 w-4" />
            {showStorefrontEditor ? 'Close Storefront Settings' : 'Website Pricing & Offers'}
          </button>
          <button
            type="button"
            onClick={() => setShowOnboard((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:from-indigo-500 hover:to-violet-500"
          >
            <Plus className="h-4 w-4" />
            <span>{showOnboard ? 'Close Onboarding Form' : 'Add New Customer Company'}</span>
          </button>
        </div>
      </div>

      {showStorefrontEditor && storefront && (
        <section className="mb-6 rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">Website plans, module rates &amp; payment details</h2>
              <p className="mt-1 text-[11px] text-slate-500">Saved prices are shown on the customer website.</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-[10px] font-bold ${storefront.razorpayEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
              Razorpay {storefront.razorpayEnabled ? 'configured' : 'needs API keys in server environment'}
            </span>
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            {storefront.plans.map((plan) => (
              <div key={plan.planTier} className="rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide">{plan.planTier}</h3>
                  <label className="flex items-center gap-1.5 text-[10px] font-semibold">
                    <input type="checkbox" checked={plan.isActive} onChange={(e) => updateStorefrontPlan(plan.planTier, { isActive: e.target.checked })} />
                    Show on website
                  </label>
                </div>
                <input value={plan.title} onChange={(e) => updateStorefrontPlan(plan.planTier, { title: e.target.value })} placeholder="Plan display name" className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold" />
                <textarea value={plan.description} onChange={(e) => updateStorefrontPlan(plan.planTier, { description: e.target.value })} placeholder="Short plan description" rows={2} className="mt-2 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {([
                    ['Monthly', 'monthlyPrice', 'monthlyOfferPrice'],
                    ['Yearly', 'yearlyPrice', 'yearlyOfferPrice'],
                    ['Lifetime', 'perpetualPrice', 'perpetualOfferPrice'],
                  ] as const).map(([label, priceKey, offerKey]) => (
                    <div key={priceKey} className="space-y-1">
                      <span className="text-[9px] font-bold text-slate-500">{label} ₹</span>
                      <input type="number" min={0} value={plan[priceKey]} onChange={(e) => updateStorefrontPlan(plan.planTier, { [priceKey]: Number(e.target.value) })} placeholder="Price" className="w-full rounded-lg border border-slate-300 px-2 py-2 text-[10px]" />
                      <input type="number" min={0} value={plan[offerKey] ?? ''} onChange={(e) => updateStorefrontPlan(plan.planTier, { [offerKey]: e.target.value ? Number(e.target.value) : null })} placeholder="Offer price" className="w-full rounded-lg border border-emerald-200 bg-emerald-50/50 px-2 py-2 text-[10px]" />
                    </div>
                  ))}
                </div>
                <input value={plan.offerLabel ?? ''} onChange={(e) => updateStorefrontPlan(plan.planTier, { offerLabel: e.target.value || null })} placeholder="Offer badge (e.g. Launch offer)" className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <textarea value={plan.features.join('\n')} onChange={(e) => updateStorefrontPlan(plan.planTier, { features: e.target.value.split('\n').map((feature) => feature.trim()).filter(Boolean) })} placeholder="One feature per line" rows={4} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label className="text-[9px] font-bold text-slate-500">Max users<input type="number" min={1} value={plan.maxUsers} onChange={(e) => updateStorefrontPlan(plan.planTier, { maxUsers: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-xs text-slate-900" /></label>
                  <label className="text-[9px] font-bold text-slate-500">Max devices<input type="number" min={1} value={plan.maxDevices} onChange={(e) => updateStorefrontPlan(plan.planTier, { maxDevices: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-xs text-slate-900" /></label>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 rounded-xl border border-slate-200 p-4">
            <div className="mb-4">
              <h3 className="text-xs font-extrabold text-slate-900">Individual ERP module rates</h3>
              <p className="mt-1 text-[10px] text-slate-500">Set monthly, yearly and lifetime prices for each module.</p>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              {WEB_SIDEBAR_GROUPS.map((group) => (
                <section key={group.key} className="overflow-hidden rounded-lg border border-slate-200">
                  <h4 className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[10px] font-extrabold uppercase tracking-wide text-slate-700">{group.label}</h4>
                  <div className="divide-y divide-slate-100">
                    {WEB_SIDEBAR_ITEMS.filter((item) => item.group === group.key).map((item) => {
                      const rate = storefront.moduleRates.find((value) => value.moduleKey === item.key);
                      if (!rate) return null;
                      return (
                        <div key={item.key} className="grid items-center gap-2 px-3 py-2.5 sm:grid-cols-[minmax(120px,1fr)_repeat(3,minmax(75px,100px))_auto]">
                          <span className="text-[10px] font-semibold text-slate-700">{item.label}</span>
                          {([
                            ['Monthly', 'monthlyPrice'],
                            ['Yearly', 'yearlyPrice'],
                            ['Lifetime', 'perpetualPrice'],
                          ] as const).map(([label, priceKey]) => (
                            <label key={priceKey} className="text-[8px] font-bold text-slate-500">
                              <span className="block">{label} ₹</span>
                              <input
                                aria-label={`${item.label} ${label} rate`}
                                type="number"
                                min={0}
                                value={rate[priceKey]}
                                onChange={(e) => updateModuleRate(item.key, { [priceKey]: Number(e.target.value) })}
                                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-[10px] text-slate-900"
                              />
                            </label>
                          ))}
                          <label className="flex items-center gap-1 text-[9px] font-semibold text-slate-500">
                            <input type="checkbox" checked={rate.isActive} onChange={(e) => updateModuleRate(item.key, { isActive: e.target.checked })} />
                            Show
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
          <div className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
            <label className="text-[10px] font-bold text-slate-600">Support phone<input value={storefront.config.supportPhone} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, supportPhone: e.target.value } }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600">Support email<input type="email" value={storefront.config.supportEmail} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, supportEmail: e.target.value } }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600">WhatsApp number<input value={storefront.config.whatsappPhone} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, whatsappPhone: e.target.value } }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600">UPI ID<input value={storefront.config.upiId ?? ''} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, upiId: e.target.value || null } }))} placeholder="business@upi" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600">Vendor Legal Name<input value={storefront.config.vendorLegalName ?? ''} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, vendorLegalName: e.target.value || null } }))} placeholder="D.G.Yard Solutions" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600">Vendor GSTIN<input value={storefront.config.vendorGstin ?? ''} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, vendorGstin: e.target.value.toUpperCase() || null } }))} placeholder="Optional 15-char GSTIN" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs uppercase" /></label>
            <label className="text-[10px] font-bold text-slate-600">GST Rate (%)<input type="number" min={0} max={40} value={storefront.config.gstPercent ?? 18} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, gstPercent: Number(e.target.value) } }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600">Windows Installer (.exe URL)<input value={storefront.config.windowsDownloadUrl ?? ''} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, windowsDownloadUrl: e.target.value || null } }))} placeholder="https://..." className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600">Android APK Download URL<input value={storefront.config.androidDownloadUrl ?? ''} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, androidDownloadUrl: e.target.value || null } }))} placeholder="https://..." className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600 sm:col-span-2">Google Play Store URL<input value={storefront.config.playStoreUrl ?? ''} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, playStoreUrl: e.target.value || null } }))} placeholder="https://play.google.com/store/apps/details?id=com.dgyard.erp" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600 sm:col-span-2">Vendor Billing Address<input value={storefront.config.vendorAddress ?? ''} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, vendorAddress: e.target.value || null } }))} placeholder="Full registered billing address for SaaS invoices" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
            <label className="text-[10px] font-bold text-slate-600 sm:col-span-2">Manual payment instructions<textarea value={storefront.config.manualPaymentInstructions ?? ''} onChange={(e) => setStorefront((s) => s && ({ ...s, config: { ...s.config, manualPaymentInstructions: e.target.value || null } }))} rows={3} placeholder="Bank transfer or UPI payment instructions" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
          </div>
          <div className="mt-4 flex justify-end">
            <button type="button" onClick={() => void saveStorefront()} disabled={savingStorefront} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"><Save className="h-3.5 w-3.5" />{savingStorefront ? 'Saving…' : 'Save website settings'}</button>
          </div>

          <div className="mt-6 border-t border-slate-200 pt-5">
            <h3 className="text-xs font-extrabold text-slate-900">Global Mobile APK Release (Super Admin Only)</h3>
            <p className="mt-0.5 text-[11px] text-slate-500">Push Android APK version &amp; force-update prompt to mobile users.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="text-[10px] font-bold text-slate-600">Latest Version<input value={mobileRelease.latestVersion} onChange={(e) => setMobileRelease((p) => ({ ...p, latestVersion: e.target.value }))} placeholder="0.2.3" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
              <label className="text-[10px] font-bold text-slate-600">Min Version<input value={mobileRelease.minVersion} onChange={(e) => setMobileRelease((p) => ({ ...p, minVersion: e.target.value }))} placeholder="0.2.0" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
              <label className="text-[10px] font-bold text-slate-600">Direct APK URL<input value={mobileRelease.apkUrl} onChange={(e) => setMobileRelease((p) => ({ ...p, apkUrl: e.target.value }))} placeholder="https://..." className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
              <label className="text-[10px] font-bold text-slate-600 sm:col-span-2">Release Notes<input value={mobileRelease.releaseNotes} onChange={(e) => setMobileRelease((p) => ({ ...p, releaseNotes: e.target.value }))} placeholder="What's new..." className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" /></label>
              <div className="flex flex-col justify-end gap-1.5 text-[11px]">
                <label className="flex items-center gap-1.5 font-semibold text-slate-700"><input type="checkbox" checked={mobileRelease.forceUpdate} onChange={(e) => setMobileRelease((p) => ({ ...p, forceUpdate: e.target.checked }))} /> Force Update</label>
                <button
                  type="button"
                  disabled={savingRelease}
                  onClick={async () => {
                    setSavingRelease(true);
                    setError(null);
                    setNotice(null);
                    try {
                      await apiFetch('/business/app-release', {
                        method: 'PATCH',
                        body: JSON.stringify({
                          latestVersion: mobileRelease.latestVersion.trim(),
                          minVersion: mobileRelease.minVersion.trim() || null,
                          apkUrl: mobileRelease.apkUrl.trim() || null,
                          releaseNotes: mobileRelease.releaseNotes.trim() || null,
                          forceUpdate: mobileRelease.forceUpdate,
                          notifyAllUsers: mobileRelease.notifyAllUsers,
                        }),
                      });
                      setNotice(`Mobile APK v${mobileRelease.latestVersion} published.`);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to save APK release');
                    } finally {
                      setSavingRelease(false);
                    }
                  }}
                  className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingRelease ? 'Publishing...' : 'Publish Mobile Release'}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-6 border-t border-slate-200 pt-5">
            <h3 className="text-xs font-extrabold text-slate-900">Promo Coupons &amp; Discount Codes</h3>
            <form onSubmit={(e) => void handleCreateCoupon(e)} className="mt-2 flex flex-wrap gap-2">
              <input value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} placeholder="Code e.g. LAUNCH20" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs uppercase" />
              <input type="number" min={1} max={100} value={couponDiscount} onChange={(e) => setCouponDiscount(e.target.value)} placeholder="Disc %" className="w-24 rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
              <input type="number" min={1} value={couponMaxDisc} onChange={(e) => setCouponMaxDisc(e.target.value)} placeholder="Max ₹ cap (opt)" className="w-32 rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
              <button type="submit" className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-bold text-white">Add Coupon</button>
            </form>
            {coupons.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {coupons.map((cpn) => (
                  <button
                    key={cpn.id}
                    type="button"
                    onClick={() => void handleToggleCoupon(cpn.id)}
                    className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold ${
                      cpn.isActive
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-slate-100 text-slate-500 line-through'
                    }`}
                  >
                    {cpn.code} ({cpn.discountPercent}% off &bull; {cpn.usageCount} used)
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {storefrontOrders.some((order) => order.status !== 'PAID') && (
        <section className="mb-6 overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm">
          <div className="border-b border-amber-100 bg-amber-50 px-4 py-3 text-xs font-extrabold text-amber-950">Website purchase requests · verify manual payments &amp; UTR before issuing license</div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-[11px]">
              <thead className="text-[9px] uppercase text-slate-500"><tr><th className="px-4 py-2">Customer</th><th className="px-4 py-2">Plan</th><th className="px-4 py-2">Payment &amp; UTR</th><th className="px-4 py-2">Reference</th><th className="px-4 py-2">Action</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{storefrontOrders.filter((order) => order.status !== 'PAID').map((order) => <tr key={order.id}><td className="px-4 py-3"><b>{order.customerName}</b><div className="text-slate-500">{order.customerEmail} · {order.customerMobile}</div><div className="text-slate-500">{order.companyName}</div></td><td className="px-4 py-3">{order.planTier} / {order.billingCycle}<div>₹{order.amount.toLocaleString('en-IN')}</div></td><td className="px-4 py-3">{order.paymentMethod}<div className="text-amber-700 font-semibold">{order.status}</div>{order.utrNumber && <div className="font-mono text-[10px] text-indigo-700">UTR: {order.utrNumber}</div>}</td><td className="px-4 py-3 font-mono">{order.reference}</td><td className="px-4 py-3">{order.paymentMethod === 'RAZORPAY' ? <span className="text-slate-400">Awaiting payment</span> : <button type="button" onClick={() => void approveStorefrontOrder(order)} className="rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-700">Verify &amp; issue license</button>}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      {showOnboard && (
        <form
          onSubmit={(e) => void handleOnboardCompany(e)}
          className="mb-6 rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm"
        >
          <div className="mb-4 flex items-center gap-2">
            <Building2 className="h-5 w-5 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Onboard New Company + Owner + Initial License Key
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              required
              placeholder="Company Name *"
              value={companyForm.businessName}
              onChange={(e) => setCompanyForm((p) => ({ ...p, businessName: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              placeholder="GSTIN (Optional)"
              value={companyForm.gstin}
              onChange={(e) => setCompanyForm((p) => ({ ...p, gstin: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              placeholder="City"
              value={companyForm.city}
              onChange={(e) => setCompanyForm((p) => ({ ...p, city: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              placeholder="State"
              value={companyForm.state}
              onChange={(e) => setCompanyForm((p) => ({ ...p, state: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />

            <input
              required
              placeholder="Owner Full Name *"
              value={companyForm.ownerName}
              onChange={(e) => setCompanyForm((p) => ({ ...p, ownerName: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              required
              placeholder="Owner Mobile (Login ID) *"
              value={companyForm.ownerMobile}
              onChange={(e) => setCompanyForm((p) => ({ ...p, ownerMobile: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="email"
              placeholder="Owner Email (Optional)"
              value={companyForm.ownerEmail}
              onChange={(e) => setCompanyForm((p) => ({ ...p, ownerEmail: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              required
              type="password"
              placeholder="Owner Password (min 6 chars) *"
              value={companyForm.ownerPassword}
              onChange={(e) => setCompanyForm((p) => ({ ...p, ownerPassword: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />

            <select
              value={companyForm.planTier}
              onChange={(e) =>
                setCompanyForm((p) => ({ ...p, planTier: e.target.value as LicensePlanTier }))
              }
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
            >
              {LICENSE_PLAN_TIERS.map((tier) => (
                <option key={tier} value={tier}>
                  {PLAN_TIER_LABELS[tier]}
                </option>
              ))}
            </select>

            <select
              value={companyForm.billingCycle}
              onChange={(e) =>
                setCompanyForm((p) => ({
                  ...p,
                  billingCycle: e.target.value as LicenseBillingCycle,
                }))
              }
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
            >
              {LICENSE_BILLING_CYCLES.map((cycle) => (
                <option key={cycle} value={cycle}>
                  {BILLING_CYCLE_LABELS[cycle]}
                </option>
              ))}
            </select>

            {companyForm.billingCycle === 'CUSTOM' && (
              <input
                type="number"
                min={1}
                placeholder="Valid Days"
                value={companyForm.durationDays}
                onChange={(e) => setCompanyForm((p) => ({ ...p, durationDays: e.target.value }))}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            )}

            <input
              type="number"
              min={1}
              placeholder="Max Users"
              value={companyForm.maxUsers}
              onChange={(e) => setCompanyForm((p) => ({ ...p, maxUsers: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min={1}
              placeholder="Max Devices"
              value={companyForm.maxDevices}
              onChange={(e) => setCompanyForm((p) => ({ ...p, maxDevices: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              placeholder="Lock to PC Hardware Code REQ-... (Optional)"
              value={companyForm.boundFingerprint}
              onChange={(e) =>
                setCompanyForm((p) => ({ ...p, boundFingerprint: e.target.value }))
              }
              className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs sm:col-span-2"
            />
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={creatingCompany}
              className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {creatingCompany ? 'Creating Isolated Workspace...' : 'Create Company & Issue License'}
            </button>
          </div>
        </form>
      )}

      <div className="mb-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Company</th>
              <th className="px-4 py-3">Edition / Cycle</th>
              <th className="px-4 py-3">Status &amp; Validity</th>
              <th className="px-4 py-3">Usage</th>
              <th className="px-4 py-3">Latest Key</th>
              <th className="px-4 py-3">Quick Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {companies.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3">
                  <div className="font-bold text-slate-900">{c.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {c.phone || '—'} {c.city ? `• ${c.city}` : ''} {c.gstin ? `• ${c.gstin}` : ''}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      c.subscription.cloudAllowed
                        ? 'bg-indigo-100 text-indigo-800'
                        : 'bg-slate-200 text-slate-800'
                    }`}
                  >
                    {c.subscription.planTier}
                  </span>
                  <div className="mt-1 text-[11px] text-slate-600">
                    {BILLING_CYCLE_LABELS[c.subscription.billingCycle]}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      c.subscription.isBlocked
                        ? 'bg-rose-100 text-rose-700'
                        : c.subscription.isExpiringSoon
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {c.subscription.status}
                  </span>
                  <div className="mt-1 text-[11px] text-slate-600">
                    {c.subscription.expiresAt
                      ? `${new Date(c.subscription.expiresAt).toLocaleDateString('en-IN')} (${Math.max(0, c.subscription.daysRemaining ?? 0)}d)`
                      : 'Perpetual'}
                  </div>
                </td>
                <td className="px-4 py-3 text-[11px] text-slate-700">
                  <div>
                    Users: {c.counts.members}/{c.maxUsers}
                  </div>
                  <div>
                    PCs: {c.counts.devices}/{c.maxDevices} • Bills: {c.counts.invoices}
                  </div>
                </td>
                <td className="px-4 py-3">
                  {c.latestLicense ? (
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => void copyText(c.latestLicense!.id, c.latestLicense!.licenseKey)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                      >
                        <span>{c.latestLicense.licenseKey}</span>
                        <Copy className="h-3 w-3" />
                      </button>
                      {copiedId === c.latestLicense.id && (
                        <div className="text-[10px] font-semibold text-emerald-700">Copied!</div>
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-400">No key issued</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="mb-1.5 flex flex-wrap gap-1">
                    <button
                      type="button"
                      disabled={impersonatingTarget !== null}
                      onClick={() => void handleDirectLogin(c)}
                      title="Open this company's Owner / Super Admin ERP without password"
                      className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <LogIn className="h-3 w-3" />
                      {impersonatingTarget === c.id ? 'Opening...' : 'Owner Login'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void openStaffLoginModal(c)}
                      title="Choose Owner or any staff member to login without credentials"
                      className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-800 hover:bg-indigo-100"
                    >
                      <Users className="h-3 w-3" />
                      Staff ({c.counts.members})
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        void handleQuickSubscriptionUpdate(c, {
                          billingCycle: 'WEEKLY',
                          subscriptionStatus: 'ACTIVE',
                        })
                      }
                      className="rounded border border-slate-300 px-2 py-1 text-[10px] font-semibold hover:bg-slate-100"
                    >
                      +1W
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleQuickSubscriptionUpdate(c, {
                          billingCycle: 'MONTHLY',
                          subscriptionStatus: 'ACTIVE',
                        })
                      }
                      className="rounded border border-slate-300 px-2 py-1 text-[10px] font-semibold hover:bg-slate-100"
                    >
                      +1M
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleQuickSubscriptionUpdate(c, {
                          billingCycle: 'YEARLY',
                          subscriptionStatus: 'ACTIVE',
                        })
                      }
                      className="rounded border border-slate-300 px-2 py-1 text-[10px] font-semibold hover:bg-slate-100"
                    >
                      +1Y
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleQuickSubscriptionUpdate(c, {
                          planTier: c.subscription.cloudAllowed ? 'OFFLINE' : 'CLOUD',
                        })
                      }
                      className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      {c.subscription.cloudAllowed ? 'Set Offline' : 'Enable Cloud'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleQuickSubscriptionUpdate(c, {
                          subscriptionStatus:
                            c.subscription.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED',
                        })
                      }
                      className={`rounded px-2 py-1 text-[10px] font-semibold ${
                        c.subscription.status === 'SUSPENDED'
                          ? 'bg-emerald-600 text-white'
                          : 'border border-rose-200 bg-rose-50 text-rose-700'
                      }`}
                    >
                      {c.subscription.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <form
          onSubmit={(e) => void handleIssueCustomerKey(e)}
          className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900">Issue License to Customer</h2>
          </div>
          <p className="text-[11px] text-slate-500">
            Customer receives a license key to self-register their workspace or renew an existing subscription.
          </p>
          <input
            required
            type="email"
            value={customerKeyForm.customerEmail}
            onChange={(e) =>
              setCustomerKeyForm((p) => ({ ...p, customerEmail: e.target.value }))
            }
            placeholder="Customer Email *"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={customerKeyForm.planTier}
              onChange={(e) =>
                setCustomerKeyForm((p) => ({
                  ...p,
                  planTier: e.target.value as LicensePlanTier,
                }))
              }
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
            >
              {LICENSE_PLAN_TIERS.map((tier) => (
                <option key={tier} value={tier}>{tier}</option>
              ))}
            </select>
            <select
              value={customerKeyForm.billingCycle}
              onChange={(e) =>
                setCustomerKeyForm((p) => ({
                  ...p,
                  billingCycle: e.target.value as LicenseBillingCycle,
                }))
              }
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
            >
              {LICENSE_BILLING_CYCLES.map((cycle) => (
                <option key={cycle} value={cycle}>{cycle}</option>
              ))}
            </select>
          </div>
          {customerKeyForm.billingCycle === 'CUSTOM' && (
            <input
              type="number"
              min={1}
              value={customerKeyForm.durationDays}
              onChange={(e) =>
                setCustomerKeyForm((p) => ({ ...p, durationDays: e.target.value }))
              }
              placeholder="Valid days"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-[11px] font-semibold text-slate-600">
              <span>Maximum Users</span>
              <input
                type="number"
                min={1}
                value={customerKeyForm.maxUsers}
                onChange={(e) =>
                  setCustomerKeyForm((p) => ({ ...p, maxUsers: e.target.value }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-slate-600">
              <span>Maximum Devices / PCs</span>
              <input
                type="number"
                min={1}
                value={customerKeyForm.maxDevices}
                onChange={(e) =>
                  setCustomerKeyForm((p) => ({ ...p, maxDevices: e.target.value }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={issuingCustomerKey}
            className="w-full rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {issuingCustomerKey ? 'Issuing...' : 'Issue License by Email'}
          </button>
        </form>
        <form
          onSubmit={(e) => void handleIssueKey(e)}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Generate Signed License Key
            </h2>
          </div>
          <p className="text-[11px] text-slate-500">
            Generate a signed activation key (`CTRK-...`) + Ed25519 offline `.cosmolicense` token
            for any company and validity period.
          </p>

          <select
            required
            value={keyForm.businessId}
            onChange={(e) => setKeyForm((p) => ({ ...p, businessId: e.target.value }))}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium"
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={keyForm.planTier}
              onChange={(e) =>
                setKeyForm((p) => ({ ...p, planTier: e.target.value as LicensePlanTier }))
              }
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
            >
              {LICENSE_PLAN_TIERS.map((tier) => (
                <option key={tier} value={tier}>
                  {tier}
                </option>
              ))}
            </select>

            <select
              value={keyForm.billingCycle}
              onChange={(e) =>
                setKeyForm((p) => ({ ...p, billingCycle: e.target.value as LicenseBillingCycle }))
              }
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
            >
              {LICENSE_BILLING_CYCLES.map((cycle) => (
                <option key={cycle} value={cycle}>
                  {BILLING_CYCLE_LABELS[cycle]}
                </option>
              ))}
            </select>
          </div>

          {keyForm.billingCycle === 'CUSTOM' && (
            <input
              type="number"
              min={1}
              placeholder="Custom Valid Days"
              value={keyForm.durationDays}
              onChange={(e) => setKeyForm((p) => ({ ...p, durationDays: e.target.value }))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          )}

          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min={1}
              placeholder="Max Users"
              value={keyForm.maxUsers}
              onChange={(e) => setKeyForm((p) => ({ ...p, maxUsers: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min={1}
              placeholder="Max PCs"
              value={keyForm.maxDevices}
              onChange={(e) => setKeyForm((p) => ({ ...p, maxDevices: e.target.value }))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <input
            placeholder="Bind to Hardware Code REQ-... (Optional)"
            value={keyForm.boundFingerprint}
            onChange={(e) => setKeyForm((p) => ({ ...p, boundFingerprint: e.target.value }))}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
          />
          <input
            placeholder="Remarks / Invoice Ref (Optional)"
            value={keyForm.notes}
            onChange={(e) => setKeyForm((p) => ({ ...p, notes: e.target.value }))}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />

          <button
            type="submit"
            disabled={issuingKey}
            className="w-full rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {issuingKey ? 'Signing Key...' : 'Generate Signed License'}
          </button>
        </form>

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Issued License Keys Registry
          </div>
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Company &amp; Key</th>
                <th className="px-4 py-2.5">Plan</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Offline File / Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {licenses.map((lic) => (
                <tr key={lic.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-bold text-slate-900">
                      {lic.business?.name || lic.customerCompanyName || lic.boundEmail || 'Unbound Customer Key'}
                    </div>
                    <div className="font-mono text-[11px] font-semibold text-indigo-700">
                      {lic.licenseKey}
                    </div>
                    {lic.boundEmail && (
                      <div className="text-[10px] text-slate-500">{lic.boundEmail}</div>
                    )}
                    {lic.boundFingerprint && (
                      <div className="font-mono text-[10px] text-slate-500">
                        HW: {lic.boundFingerprint}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-[11px]">
                    <div className="font-semibold">{lic.planTier}</div>
                    <div className="text-slate-500">{BILLING_CYCLE_LABELS[lic.billingCycle]}</div>
                  </td>
                  <td className="px-4 py-2.5 text-[11px]">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        lic.status === 'REVOKED'
                          ? 'bg-rose-100 text-rose-700'
                          : lic.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      {lic.status}
                    </span>
                    <div className="mt-1 text-slate-500">
                      {lic.expiresAt
                        ? `Exp: ${new Date(lic.expiresAt).toLocaleDateString('en-IN')}`
                        : 'Lifetime'}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyText(`tok-${lic.id}`, lic.signedToken)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[10px] font-semibold hover:bg-slate-50"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedId === `tok-${lic.id}` ? 'Copied Token' : 'Copy Token'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadLicenseFile(
                            lic.business?.name || lic.customerCompanyName || 'DGYardOne',
                            lic.licenseKey,
                            lic.signedToken,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <Download className="h-3 w-3" />
                        .cosmolicense
                      </button>
                      {lic.boundEmail && (
                        <button
                          type="button"
                          onClick={() => void handleResendEmail(lic.id)}
                          className="rounded border border-slate-300 px-2 py-1 text-[10px] font-semibold hover:bg-slate-50"
                        >
                          Resend Email
                        </button>
                      )}
                      {lic.status !== 'REVOKED' && (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(lic.id, lic.licenseKey)}
                          className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {devices.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-900">
            Bound PCs &amp; Hardware Activations ({devices.filter((d) => d.isActive).length} Active)
          </div>
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Company &amp; Key</th>
                <th className="px-4 py-2.5">Device / Hardware ID</th>
                <th className="px-4 py-2.5">Last Seen</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {devices.filter((d) => d.isActive).map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-bold">{d.business.name}</div>
                    <div className="font-mono text-[10px] text-indigo-700">{d.licenseKey.licenseKey}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div>{d.deviceName || d.platform || 'Workstation'}</div>
                    <div className="font-mono text-[10px] text-slate-500">{d.machineFingerprint}</div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {new Date(d.lastVerifiedAt).toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDeactivateDevice(d.id)}
                      className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
                    >
                      Unbind PC
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {staffModalCompany && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Direct Passwordless Login — {staffModalCompany.name}
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Sign in directly as the company Owner / Super Admin or any active staff member without ID or password.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStaffModalCompany(null)}
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                aria-label="Close staff modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-slate-100 px-5 py-3">
              <input
                value={staffModalSearch}
                onChange={(e) => setStaffModalSearch(e.target.value)}
                placeholder="Search by staff name, mobile, email, or role..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {staffModalLoading ? (
                <div className="py-10 text-center text-xs font-semibold text-slate-500">
                  Loading company users...
                </div>
              ) : (
                <div className="space-y-2">
                  {staffModalMembers
                    .filter((m) => {
                      const q = staffModalSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        m.fullName.toLowerCase().includes(q) ||
                        m.roleName.toLowerCase().includes(q) ||
                        m.roleCode.toLowerCase().includes(q) ||
                        m.mobile.toLowerCase().includes(q) ||
                        (m.email && m.email.toLowerCase().includes(q))
                      );
                    })
                    .map((m) => (
                      <div
                        key={m.memberId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 hover:border-indigo-200 hover:bg-indigo-50/30"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-900">{m.fullName}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                m.roleCode === 'OWNER'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {m.roleName}
                            </span>
                            {!m.isActive && (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                Inactive
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            <span>{m.mobile}</span>
                            {m.email && <span>• {m.email}</span>}
                            {m.branchName && <span>• Branch: {m.branchName}</span>}
                            {m.lastLoginAt && (
                              <span>
                                • Last login: {new Date(m.lastLoginAt).toLocaleDateString('en-IN')}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!m.isActive || impersonatingTarget !== null}
                          onClick={() => void handleDirectLogin(staffModalCompany, m)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <LogIn className="h-3.5 w-3.5" />
                          {impersonatingTarget === m.memberId
                            ? 'Logging in...'
                            : m.roleCode === 'OWNER'
                              ? 'Open Owner Panel'
                              : 'Login as Staff'}
                        </button>
                      </div>
                    ))}
                  {!staffModalLoading && staffModalMembers.length === 0 && (
                    <div className="py-10 text-center text-xs text-slate-500">
                      No staff accounts found in this company.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
