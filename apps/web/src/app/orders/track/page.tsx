'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Copy, Download, Printer, Search, ShieldCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import type { StorefrontOrderLookupResponse } from '@/lib/storefront';

export default function OrderTrackerPage() {
  const [reference, setReference] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<StorefrontOrderLookupResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [utr, setUtr] = useState('');
  const [utrMsg, setUtrMsg] = useState<string | null>(null);

  const performLookup = useCallback(async (refVal: string, emailVal: string) => {
    if (!refVal.trim() || !emailVal.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<StorefrontOrderLookupResponse>(
        `/storefront/orders/lookup?reference=${encodeURIComponent(refVal.trim())}&email=${encodeURIComponent(emailVal.trim())}`,
      );
      setData(res);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'Order not found');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const refParam = q.get('reference') || '';
    const emailParam = q.get('email') || '';
    if (refParam) setReference(refParam);
    if (emailParam) setEmail(emailParam);
    if (refParam && emailParam) {
      void performLookup(refParam, emailParam);
    }
  }, [performLookup]);

  function downloadLicense() {
    if (!data?.license) return;
    const blob = new Blob([data.license.signedToken], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.order.companyName.replace(/[^a-z0-9-_]+/gi, '_')}-${data.license.licenseKey}.cosmolicense`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function submitPendingUtr(e: React.FormEvent) {
    e.preventDefault();
    if (!data || !utr.trim()) return;
    setError(null);
    setUtrMsg(null);
    try {
      await apiFetch(`/storefront/orders/${encodeURIComponent(data.order.reference)}/utr`, {
        method: 'POST',
        body: JSON.stringify({ email: data.order.customerEmail, utrNumber: utr.trim() }),
      });
      setUtrMsg('UTR reference updated. Verification usually completes shortly.');
      await performLookup(data.order.reference, data.order.customerEmail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit UTR');
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between print:hidden">
          <Link href="/" className="text-xs font-bold text-indigo-600 hover:underline">
            ← Back to D.G.Yard One Home
          </Link>
          <Link href="/login" className="text-xs font-bold text-slate-700 hover:text-indigo-600">
            Customer Login
          </Link>
        </div>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm print:hidden">
          <h1 className="text-xl font-extrabold text-slate-900">
            Track Order, Recover License Key &amp; Download GST Invoice
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Enter your Order Reference (e.g. <code>DGY-...</code>) and registered email address.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void performLookup(reference, email);
            }}
            className="mt-4 grid gap-3 sm:grid-cols-3"
          >
            <input
              required
              value={reference}
              onChange={(e) => setReference(e.target.value.toUpperCase())}
              placeholder="Order Reference (DGY-...)"
              className="rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-xs uppercase"
            />
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Registered Email"
              className="rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {loading ? 'Checking...' : 'Find Order'}
            </button>
          </form>

          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}
          {utrMsg && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700">
              {utrMsg}
            </div>
          )}
        </section>

        {data && (
          <>
            {data.license ? (
              <section className="rounded-3xl border border-emerald-200 bg-emerald-50/60 p-6 print:hidden">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                      <CheckCircle2 className="h-4 w-4" />
                      License Ready ({data.license.status})
                    </div>
                    <div className="mt-1 font-mono text-lg font-extrabold text-slate-900">
                      {data.license.licenseKey}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600">
                      {data.license.expiresAt
                        ? `Valid till ${new Date(data.license.expiresAt).toLocaleDateString('en-IN')}`
                        : 'Lifetime Validity'}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(data.license!.licenseKey);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copied ? 'Copied' : 'Copy Key'}
                    </button>
                    <button
                      type="button"
                      onClick={downloadLicense}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-bold text-indigo-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      .cosmolicense
                    </button>
                    {!data.license.activatedAt && (
                      <Link
                        href={`/activate?licenseKey=${encodeURIComponent(data.license.licenseKey)}&email=${encodeURIComponent(data.order.customerEmail)}`}
                        className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                      >
                        Activate Now →
                      </Link>
                    )}
                  </div>
                </div>
              </section>
            ) : (
              <section className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-xs print:hidden">
                <div className="font-bold text-amber-900">
                  Order Status: {data.order.status.replace('_', ' ')}
                </div>
                <p className="mt-1 text-amber-800">
                  License key &amp; Tax Invoice unlock once payment is confirmed.
                  {data.order.utrNumber ? ` Submitted UTR: ${data.order.utrNumber}` : ''}
                </p>
                <form onSubmit={submitPendingUtr} className="mt-3 flex gap-2">
                  <input
                    value={utr}
                    onChange={(e) => setUtr(e.target.value)}
                    placeholder="Enter / update UPI UTR Reference #"
                    className="flex-1 rounded-xl border border-amber-300 bg-white px-3 py-2"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-amber-700 px-4 py-2 font-bold text-white"
                  >
                    Save UTR
                  </button>
                </form>
              </section>
            )}

            {/* Printable SaaS Tax Invoice */}
            <section className="rounded-3xl border border-slate-300 bg-white p-6 shadow-sm print:border-0 print:shadow-none">
              <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 print:hidden">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <ShieldCheck className="h-4 w-4 text-indigo-600" />
                  Official Tax Invoice / Order Summary
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print / Save PDF
                </button>
              </div>

              <div className="flex flex-wrap justify-between gap-4 border-b border-slate-200 pb-4 text-xs">
                <div>
                  <div className="text-lg font-extrabold text-slate-900">{data.vendor.legalName}</div>
                  {data.vendor.address && <div className="text-slate-600">{data.vendor.address}</div>}
                  {data.vendor.gstin && <div className="font-semibold">GSTIN: {data.vendor.gstin}</div>}
                  <div className="text-slate-600">
                    {data.vendor.supportEmail} &bull; {data.vendor.supportPhone}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-extrabold uppercase text-indigo-700">
                    {data.order.status === 'PAID' ? 'TAX INVOICE' : 'PROFORMA ORDER'}
                  </div>
                  <div className="mt-1 font-bold">
                    {data.order.invoiceNumber || data.order.reference}
                  </div>
                  <div>Date: {new Date(data.order.createdAt).toLocaleDateString('en-IN')}</div>
                  <div>Status: {data.order.status}</div>
                </div>
              </div>

              <div className="my-4 rounded-xl bg-slate-50 p-3 text-xs">
                <div className="font-bold uppercase text-slate-500 text-[10px]">Billed To</div>
                <div className="font-bold text-slate-900">{data.order.companyName}</div>
                <div>
                  {data.order.customerName} ({data.order.customerEmail} &bull; {data.order.customerMobile})
                </div>
                {data.order.customerGstin && (
                  <div className="font-semibold">Customer GSTIN: {data.order.customerGstin}</div>
                )}
              </div>

              <table className="min-w-full border border-slate-200 text-xs">
                <thead className="bg-slate-100 text-left font-bold uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Service Description</th>
                    <th className="px-3 py-2">SAC Code</th>
                    <th className="px-3 py-2 text-right">Amount (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold">
                        D.G.Yard One ERP Software Subscription — {data.order.planTier} ({data.order.billingCycle})
                      </div>
                      {data.order.selectedModules.length > 0 && (
                        <div className="text-[11px] text-slate-500">
                          Modules: {data.order.selectedModules.join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">998314</td>
                    <td className="px-3 py-2.5 text-right font-semibold">
                      ₹{data.order.baseAmount.toLocaleString('en-IN')}
                    </td>
                  </tr>
                  {data.order.discountAmount > 0 && (
                    <tr>
                      <td className="px-3 py-2 text-emerald-700" colSpan={2}>
                        Promotional Discount
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-700">
                        -₹{data.order.discountAmount.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td className="px-3 py-2 text-slate-600" colSpan={2}>
                      IGST / GST ({data.vendor.gstPercent}%)
                    </td>
                    <td className="px-3 py-2 text-right">
                      ₹{data.order.gstAmount.toLocaleString('en-IN')}
                    </td>
                  </tr>
                  <tr className="bg-slate-50 font-extrabold text-slate-900">
                    <td className="px-3 py-2.5" colSpan={2}>
                      Grand Total
                    </td>
                    <td className="px-3 py-2.5 text-right text-sm">
                      ₹{data.order.amount.toLocaleString('en-IN')}
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
