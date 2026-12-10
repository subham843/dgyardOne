'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BILLING_CYCLE_LABELS,
  LICENSE_BILLING_CYCLES,
  LICENSE_PLAN_TIERS,
  PLAN_TIER_LABELS,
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
  Plus,
  RefreshCw,
  ShieldBan,
  ShieldCheck,
} from 'lucide-react';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface PlatformSummary {
  totalCompanies: number;
  activeCount: number;
  expiringSoonCount: number;
  blockedCount: number;
  cloudCount: number;
  offlineCount: number;
  totalLicenses: number;
  activeDevices: number;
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
  business: { id: string; name: string };
  _count: { deviceActivations: number };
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

export default function PlatformAdminPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<PlatformSummary | null>(null);
  const [companies, setCompanies] = useState<TenantRow[]>([]);
  const [licenses, setLicenses] = useState<LicenseRow[]>([]);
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
      const [sum, bizList, licList] = await Promise.all([
        apiFetch<PlatformSummary>('/platform/summary'),
        apiFetch<TenantRow[]>(`/platform/businesses${qs}`),
        apiFetch<LicenseRow[]>('/platform/licenses'),
      ]);
      setSummary(sum);
      setCompanies(bizList);
      setLicenses(licList);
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
    <ErpShell
      title="Companies & License Command Center"
      subtitle="D.G.Yard Vendor Portal — Multi-Tenant Onboarding, Offline/Cloud Plans & Ed25519 License Keys"
    >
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
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Total Companies', val: summary.totalCompanies, tone: 'text-slate-900' },
            { label: 'Active Plans', val: summary.activeCount, tone: 'text-emerald-700' },
            { label: 'Expiring <= 7d', val: summary.expiringSoonCount, tone: 'text-amber-700' },
            { label: 'Expired / Paused', val: summary.blockedCount, tone: 'text-rose-700' },
            { label: 'Cloud / Hybrid', val: summary.cloudCount, tone: 'text-indigo-700' },
            { label: 'Active PCs', val: summary.activeDevices, tone: 'text-violet-700' },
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

        <button
          type="button"
          onClick={() => setShowOnboard((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:from-indigo-500 hover:to-violet-500"
        >
          <Plus className="h-4 w-4" />
          <span>{showOnboard ? 'Close Onboarding Form' : 'Add New Customer Company'}</span>
        </button>
      </div>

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
                    <div className="font-bold text-slate-900">{lic.business.name}</div>
                    <div className="font-mono text-[11px] font-semibold text-indigo-700">
                      {lic.licenseKey}
                    </div>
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
                          downloadLicenseFile(lic.business.name, lic.licenseKey, lic.signedToken)
                        }
                        className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <Download className="h-3 w-3" />
                        .cosmolicense
                      </button>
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
    </ErpShell>
  );
}
