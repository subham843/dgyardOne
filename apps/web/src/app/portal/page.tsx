'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  BILLING_CYCLE_LABELS,
  PLAN_TIER_LABELS,
  type LicenseBillingCycle,
  type LicensePlanTier,
} from '@dgyard/shared';
import { ExternalLink, Laptop, RefreshCw, ShieldCheck, Unplug } from 'lucide-react';
import { ErpShell } from '@/components/erp-shell';
import {
  LicenseActivationPanel,
  type LicenseStatusResponse,
} from '@/components/license-gate';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface CustomerOrderRow {
  id: string;
  reference: string;
  invoiceNumber: string | null;
  planTier: LicensePlanTier;
  billingCycle: LicenseBillingCycle;
  amount: number;
  status: string;
  createdAt: string;
}

export default function CustomerLicensePortalPage() {
  const { user, updateSessionSubscription } = useAuth();
  const [status, setStatus] = useState<LicenseStatusResponse | null>(null);
  const [orders, setOrders] = useState<CustomerOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadPortal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [licRes, ordRows] = await Promise.all([
        apiFetch<LicenseStatusResponse>('/licensing/status'),
        apiFetch<CustomerOrderRow[]>('/licensing/orders').catch(() => []),
      ]);
      setStatus(licRes);
      setOrders(ordRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load license portal');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  async function handleUnbindDevice(deviceId: string, label: string) {
    setBusyDeviceId(deviceId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/licensing/devices/${deviceId}/deactivate`, { method: 'POST' });
      setNotice(`Device "${label}" unbound cleanly. You can activate another PC now.`);
      await loadPortal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to surrender device');
    } finally {
      setBusyDeviceId(null);
    }
  }

  return (
    <ErpShell
      title="License, Devices & Billing Portal"
      subtitle="Manage your D.G.Yard One subscription, active PC hardware locks, renewals & SaaS GST invoices"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <ShieldCheck className="h-4 w-4 text-indigo-600" />
          <span>
            Company: <strong className="text-slate-900">{user?.business.name}</strong>
          </span>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void loadPortal()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <Link
            href="/purchase"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
          >
            Upgrade / Renew Plan <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700">
          {notice}
        </div>
      )}

      {status && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-slate-500">Current Edition</div>
            <div className="mt-1 text-base font-extrabold text-slate-900">
              {PLAN_TIER_LABELS[status.subscription.planTier]}
            </div>
            <div className="text-[11px] text-indigo-600 font-semibold">
              {BILLING_CYCLE_LABELS[status.subscription.billingCycle]} &bull; {status.subscription.status}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-slate-500">Validity Remaining</div>
            <div className="mt-1 text-base font-extrabold text-slate-900">
              {status.subscription.billingCycle === 'PERPETUAL'
                ? 'Lifetime'
                : status.subscription.daysRemaining !== null
                  ? `${status.subscription.daysRemaining} Days`
                  : '—'}
            </div>
            <div className="text-[11px] text-slate-500">
              {status.subscription.expiresAt
                ? `Expires ${new Date(status.subscription.expiresAt).toLocaleDateString('en-IN')}`
                : 'No expiry'}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-slate-500">Staff User Seats</div>
            <div className="mt-1 text-base font-extrabold text-slate-900">
              {status.limits.activeUsers} / {status.limits.maxUsers} Used
            </div>
            <div className="text-[11px] text-slate-500">Enforced on Staff creation</div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-slate-500">Registered Devices</div>
            <div className="mt-1 text-base font-extrabold text-slate-900">
              {status.limits.activeDevices} / {status.limits.maxDevices} Active
            </div>
            <div className="text-[11px] text-slate-500">Unbind an old PC anytime below</div>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          {/* Active Devices (Tally Surrender Flow) */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Laptop className="h-4 w-4 text-indigo-600" />
                Bound PCs &amp; Workstations
              </div>
              <span className="text-[11px] text-slate-500">Surrender PC to transfer license</span>
            </div>
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Device / Hardware ID</th>
                  <th className="px-4 py-2.5">Last Verified</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(!status || status.devices.length === 0) && (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                      No hardware-locked PCs registered yet.
                    </td>
                  </tr>
                )}
                {status?.devices.map((dev) => (
                  <tr key={dev.id}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">
                        {dev.deviceName || dev.platform || 'Workstation'}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {dev.machineFingerprint}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {new Date(dev.lastVerifiedAt).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={busyDeviceId === dev.id}
                        onClick={() =>
                          void handleUnbindDevice(dev.id, dev.deviceName || dev.machineFingerprint)
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <Unplug className="h-3 w-3" />
                        {busyDeviceId === dev.id ? 'Unbinding...' : 'Surrender / Unbind'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Purchase History & Invoices */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-900">
              Subscription Orders &amp; GST Invoices
            </div>
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Ref / Invoice</th>
                  <th className="px-4 py-2.5">Plan</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                      No website orders linked to this workspace yet.
                    </td>
                  </tr>
                )}
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="px-4 py-3">
                      <div className="font-bold">{ord.invoiceNumber || ord.reference}</div>
                      <div className="text-[11px] text-slate-500">
                        {new Date(ord.createdAt).toLocaleDateString('en-IN')} &bull; {ord.status}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {ord.planTier} ({ord.billingCycle})
                    </td>
                    <td className="px-4 py-3 text-right font-bold">
                      ₹{ord.amount.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/orders/track?reference=${encodeURIComponent(ord.reference)}`}
                        className="font-bold text-indigo-600 hover:underline"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="mb-2 text-sm font-bold text-slate-900">
              Activate / Apply Renewal License Key
            </h3>
            <p className="mb-4 text-xs text-slate-500">
              Enter a new license key or upload a signed <code>.cosmolicense</code> token to extend
              validity or unlock additional seats/modules.
            </p>
            <LicenseActivationPanel
              businessName={user?.business.name ?? 'D.G.Yard One'}
              onActivated={(live) => {
                if (live) updateSessionSubscription(live.subscription);
                void loadPortal();
              }}
            />
          </div>
        </div>
      </div>
    </ErpShell>
  );
}
