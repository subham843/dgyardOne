'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  CreditCard,
  Landmark,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MessageCircle,
  Phone,
  ShieldCheck,
  Tag,
  UserRound,
} from 'lucide-react';
import {
  LICENSE_PLAN_TIERS,
  WEB_SIDEBAR_ITEMS,
  computeSaaSOrderTotals,
  type LicensePlanTier,
} from '@dgyard/shared';
import { UpiQrBadge } from '@/components/upi-qr';
import { apiFetch } from '@/lib/api-client';
import type { StorefrontOrderResponse, StorefrontResponse } from '@/lib/storefront';

type PriceCycle = 'MONTHLY' | 'YEARLY' | 'PERPETUAL';
type PaymentChoice = 'RAZORPAY' | 'MANUAL' | 'WHATSAPP';

interface RazorpayPaymentResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  order_id: string;
  prefill: { name: string; email: string; contact: string };
  theme: { color: string };
  handler: (response: RazorpayPaymentResponse) => void | Promise<void>;
  modal: { ondismiss: () => void };
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => { open: () => void };
  }
}

const cycleLabel: Record<PriceCycle, string> = {
  MONTHLY: 'Monthly',
  YEARLY: 'Yearly',
  PERPETUAL: 'Lifetime',
};

function getPrice(
  plan: StorefrontResponse['plans'][number],
  cycle: PriceCycle,
) {
  const price =
    cycle === 'MONTHLY'
      ? plan.monthlyPrice
      : cycle === 'YEARLY'
        ? plan.yearlyPrice
        : plan.perpetualPrice;
  const offer =
    cycle === 'MONTHLY'
      ? plan.monthlyOfferPrice
      : cycle === 'YEARLY'
        ? plan.yearlyOfferPrice
        : plan.perpetualOfferPrice;
  return offer ?? price;
}

export default function PurchasePage() {
  const [storefront, setStorefront] = useState<StorefrontResponse | null>(null);
  const [planTier, setPlanTier] = useState<LicensePlanTier>('HYBRID');
  const [cycle, setCycle] = useState<PriceCycle>('YEARLY');
  const [selectedModules, setSelectedModules] = useState<string[]>([]);
  const [paymentChoice, setPaymentChoice] = useState<PaymentChoice>('RAZORPAY');
  const [form, setForm] = useState({
    customerName: '',
    customerEmail: '',
    customerMobile: '',
    companyName: '',
    customerGstin: '',
  });
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountPercent: number;
    maxDiscountAmount: number | null;
  } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualOrder, setManualOrder] = useState<StorefrontOrderResponse | null>(null);
  const [utrNumber, setUtrNumber] = useState('');
  const [utrSubmitted, setUtrSubmitted] = useState(false);
  const [utrBusy, setUtrBusy] = useState(false);

  const [paidLicense, setPaidLicense] = useState<{
    licenseKey: string;
    email: string;
    reference: string;
    invoiceNumber?: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams(window.location.search);
    const initialPlan = query.get('plan');
    const initialCycle = query.get('cycle');
    if (initialPlan && LICENSE_PLAN_TIERS.includes(initialPlan as LicensePlanTier)) {
      setPlanTier(initialPlan as LicensePlanTier);
    }
    if (initialCycle && ['MONTHLY', 'YEARLY', 'PERPETUAL'].includes(initialCycle)) {
      setCycle(initialCycle as PriceCycle);
    }
    void apiFetch<StorefrontResponse>('/storefront')
      .then((result) => {
        if (active) {
          setStorefront(result);
          if (!result.razorpayEnabled) setPaymentChoice('MANUAL');
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load plans'));
    return () => {
      active = false;
    };
  }, []);

  const plan = useMemo(
    () => storefront?.plans.find((item) => item.planTier === planTier && item.isActive) ?? null,
    [storefront, planTier],
  );

  const pricedModules = useMemo(() => {
    if (!storefront?.moduleRates) return [];
    return WEB_SIDEBAR_ITEMS.map((item) => {
      const rate = storefront.moduleRates.find((r) => r.moduleKey === item.key);
      if (!rate || !rate.isActive) return null;
      const price =
        cycle === 'MONTHLY'
          ? rate.monthlyPrice
          : cycle === 'YEARLY'
            ? rate.yearlyPrice
            : rate.perpetualPrice;
      if (price <= 0) return null;
      return { key: item.key, label: item.label, price };
    }).filter((x): x is { key: string; label: string; price: number } => Boolean(x));
  }, [storefront, cycle]);

  const totals = useMemo(() => {
    const planBase = plan ? getPrice(plan, cycle) : 0;
    const moduleAddonTotal = selectedModules.reduce((sum, key) => {
      const hit = pricedModules.find((m) => m.key === key);
      return sum + (hit?.price ?? 0);
    }, 0);
    return computeSaaSOrderTotals({
      baseAmount: planBase + moduleAddonTotal,
      discountPercent: appliedCoupon?.discountPercent ?? 0,
      maxDiscountAmount: appliedCoupon?.maxDiscountAmount ?? null,
      gstPercent: storefront?.config.gstPercent ?? 18,
    });
  }, [plan, cycle, selectedModules, pricedModules, appliedCoupon, storefront?.config.gstPercent]);

  async function handleApplyCoupon() {
    setCouponError(null);
    if (!couponInput.trim()) return;
    try {
      const res = await apiFetch<{
        code: string;
        discountPercent: number;
        maxDiscountAmount: number | null;
      }>('/storefront/validate-coupon', {
        method: 'POST',
        body: JSON.stringify({ code: couponInput.trim() }),
      });
      setAppliedCoupon(res);
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err instanceof Error ? err.message : 'Invalid coupon');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setManualOrder(null);
    setUtrSubmitted(false);
    try {
      const order = await apiFetch<StorefrontOrderResponse>('/storefront/orders', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          customerGstin: form.customerGstin.trim() || undefined,
          planTier,
          billingCycle: cycle,
          paymentMethod: paymentChoice,
          selectedModules: selectedModules.length > 0 ? selectedModules : undefined,
          couponCode: appliedCoupon?.code || undefined,
        }),
      });

      if (paymentChoice === 'WHATSAPP') {
        window.location.assign(order.whatsappUrl);
        return;
      }

      if (paymentChoice === 'MANUAL') {
        setManualOrder(order);
        setBusy(false);
        return;
      }

      if (!order.razorpayEnabled || !order.razorpayKeyId || !order.razorpayOrderId) {
        throw new Error('Online checkout is not configured yet. Choose Manual UPI or WhatsApp.');
      }

      if (!window.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://checkout.razorpay.com/v1/checkout.js';
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Could not load secure payment checkout'));
          document.body.appendChild(script);
        });
      }
      if (!window.Razorpay) throw new Error('Secure payment checkout is unavailable');

      const checkout = new window.Razorpay({
        key: order.razorpayKeyId,
        amount: order.amount * 100,
        currency: 'INR',
        name: 'D.G.Yard One',
        description: `${order.planTitle} · ${cycleLabel[cycle]}`,
        order_id: order.razorpayOrderId,
        prefill: {
          name: form.customerName,
          email: form.customerEmail,
          contact: form.customerMobile,
        },
        theme: { color: '#4f46e5' },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (response) => {
          try {
            const result = await apiFetch<{
              success: boolean;
              reference: string;
              invoiceNumber?: string;
              licenseKey?: string;
            }>('/storefront/payments/verify', {
              method: 'POST',
              body: JSON.stringify(response),
            });
            if (!result.licenseKey) {
              throw new Error('Payment confirmed, please check /orders/track with your reference.');
            }
            setPaidLicense({
              licenseKey: result.licenseKey,
              email: form.customerEmail,
              reference: result.reference || order.reference,
              invoiceNumber: result.invoiceNumber,
            });
          } catch (verificationError) {
            setError(
              verificationError instanceof Error
                ? verificationError.message
                : 'Payment verification failed',
            );
          } finally {
            setBusy(false);
          }
        },
      });
      checkout.open();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start your purchase');
      setBusy(false);
    }
  }

  async function handleSubmitUtr(e: React.FormEvent) {
    e.preventDefault();
    if (!manualOrder || !utrNumber.trim()) return;
    setUtrBusy(true);
    setError(null);
    try {
      await apiFetch(`/storefront/orders/${encodeURIComponent(manualOrder.reference)}/utr`, {
        method: 'POST',
        body: JSON.stringify({
          email: form.customerEmail,
          utrNumber: utrNumber.trim(),
        }),
      });
      setUtrSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save UTR');
    } finally {
      setUtrBusy(false);
    }
  }

  if (paidLicense) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10 text-white">
        <section className="w-full max-w-lg rounded-3xl border border-white/10 bg-white/[0.06] p-8 text-center shadow-2xl backdrop-blur-xl">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
          <h1 className="mt-5 text-2xl font-bold">License Purchased &amp; Ready</h1>
          <p className="mt-2 text-xs text-slate-300">
            Order Reference: <strong>{paidLicense.reference}</strong>
            {paidLicense.invoiceNumber ? ` · Invoice: ${paidLicense.invoiceNumber}` : ''}
          </p>
          <div className="mt-5 rounded-xl border border-white/15 bg-black/30 p-4 font-mono text-base font-bold text-indigo-200">
            {paidLicense.licenseKey}
          </div>
          <Link
            href={`/activate?licenseKey=${encodeURIComponent(paidLicense.licenseKey)}&email=${encodeURIComponent(paidLicense.email)}`}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-500 px-5 py-3 text-sm font-bold text-white hover:bg-indigo-400"
          >
            Activate Your Workspace <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href={`/orders/track?reference=${encodeURIComponent(paidLicense.reference)}&email=${encodeURIComponent(paidLicense.email)}`}
            className="mt-3 inline-flex w-full items-center justify-center rounded-2xl border border-white/20 px-5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            View &amp; Print GST Tax Invoice
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/cosmotrack-logo.png" alt="D.G.Yard One" className="h-8 w-8 rounded-xl" />
            <span className="font-extrabold">D.G.Yard One</span>
          </Link>
          <div className="flex items-center gap-4 text-xs font-bold">
            <Link href="/orders/track" className="text-slate-600 hover:text-indigo-600">
              Track Order
            </Link>
            <Link href="/login" className="text-indigo-600 hover:underline">
              Customer Login
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 lg:grid-cols-[1fr_390px] sm:px-6">
        <section>
          <Link
            href="/#pricing"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-indigo-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to plans
          </Link>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-950">
            Configure &amp; Purchase Your License
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Instant activation key + offline `.cosmolicense` file + GST Tax Invoice.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-5">
            {/* Step 1: Plan + Billing Cycle */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-extrabold text-slate-900">01 · Select Edition &amp; Billing</h2>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                {(storefront?.plans.filter((item) => item.isActive) ?? []).map((item) => (
                  <button
                    key={item.planTier}
                    type="button"
                    onClick={() => setPlanTier(item.planTier)}
                    className={`rounded-xl border p-3 text-left transition ${
                      planTier === item.planTier
                        ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <span className="block text-xs font-extrabold">{item.title}</span>
                    <span className="mt-1 block text-[11px] text-slate-500">
                      {item.maxUsers} users &bull; {item.maxDevices} devices
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {(['MONTHLY', 'YEARLY', 'PERPETUAL'] as PriceCycle[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setCycle(value)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-bold ${
                      cycle === value
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {cycleLabel[value]}
                  </button>
                ))}
              </div>

              {pricedModules.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <div className="text-xs font-bold text-slate-700">
                    Optional Add-On Modules ({cycleLabel[cycle]})
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {pricedModules.map((m) => {
                      const checked = selectedModules.includes(m.key);
                      return (
                        <label
                          key={m.key}
                          className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                            checked
                              ? 'border-indigo-500 bg-indigo-50/70'
                              : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2 font-medium">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedModules((prev) =>
                                  checked ? prev.filter((k) => k !== m.key) : [...prev, m.key],
                                )
                              }
                            />
                            {m.label}
                          </span>
                          <span className="font-bold text-indigo-700">+₹{m.price}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Step 2: Workspace & Billing Details */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-extrabold text-slate-900">02 · Customer &amp; GST Billing Details</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {[
                  { key: 'customerName', label: 'Your Full Name *', icon: UserRound, type: 'text', required: true },
                  { key: 'companyName', label: 'Business / Company Name *', icon: Building2, type: 'text', required: true },
                  { key: 'customerEmail', label: 'Email Address (For License) *', icon: Mail, type: 'email', required: true },
                  { key: 'customerMobile', label: 'Mobile Number *', icon: Phone, type: 'tel', required: true },
                ].map((field) => {
                  const Icon = field.icon;
                  return (
                    <label key={field.key} className="relative block">
                      <span className="mb-1 block text-[11px] font-bold text-slate-600">{field.label}</span>
                      <Icon className="absolute left-3 top-[33px] h-4 w-4 text-slate-400" />
                      <input
                        required={field.required}
                        type={field.type}
                        value={form[field.key as keyof typeof form]}
                        onChange={(e) => setForm((prev) => ({ ...prev, [field.key]: e.target.value }))}
                        className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-xs focus:border-indigo-500 focus:outline-none"
                      />
                    </label>
                  );
                })}
                <label className="relative block sm:col-span-2">
                  <span className="mb-1 block text-[11px] font-bold text-slate-600">
                    Company GSTIN (Optional — for GST Input Credit on Tax Invoice)
                  </span>
                  <input
                    value={form.customerGstin}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, customerGstin: e.target.value.toUpperCase() }))
                    }
                    placeholder="e.g. 27ABCDE1234F1Z5"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs uppercase"
                  />
                </label>
              </div>
            </section>

            {/* Step 3: Payment Mode */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-extrabold text-slate-900">03 · Payment Method</h2>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                {([
                  { value: 'RAZORPAY', label: 'Online Instant Pay', icon: CreditCard, desc: 'UPI, Card, Netbanking' },
                  { value: 'MANUAL', label: 'UPI QR / Bank Transfer', icon: Landmark, desc: 'Pay & submit UTR' },
                  { value: 'WHATSAPP', label: 'Sales Assisted', icon: MessageCircle, desc: 'WhatsApp billing desk' },
                ] as const).map((option) => {
                  const Icon = option.icon;
                  const unavailable = option.value === 'RAZORPAY' && !storefront?.razorpayEnabled;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      disabled={unavailable}
                      onClick={() => setPaymentChoice(option.value)}
                      className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                        paymentChoice === option.value
                          ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <Icon className="h-4 w-4 text-indigo-600" />
                      <span className="mt-2 block text-xs font-extrabold">{option.label}</span>
                      <span className="mt-0.5 block text-[10px] text-slate-500">
                        {unavailable ? 'Use UPI or WhatsApp' : option.desc}
                      </span>
                    </button>
                  );
                })}
              </div>

              {manualOrder && (
                <div className="mt-4 space-y-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="font-extrabold text-amber-950">
                        Order Created &bull; Ref: {manualOrder.reference}
                      </div>
                      <div className="text-slate-700">
                        Pay Exact Amount: <strong>₹{manualOrder.amount.toLocaleString('en-IN')}</strong>
                      </div>
                      {manualOrder.upiId && (
                        <div className="text-slate-700">
                          UPI ID: <strong className="font-mono">{manualOrder.upiId}</strong>
                        </div>
                      )}
                      {manualOrder.manualPaymentInstructions && (
                        <div className="whitespace-pre-line text-slate-600">
                          {manualOrder.manualPaymentInstructions}
                        </div>
                      )}
                    </div>
                    {manualOrder.upiId && (
                      <UpiQrBadge
                        upiId={manualOrder.upiId}
                        payeeName="D.G.Yard One"
                        amount={manualOrder.amount}
                        reference={manualOrder.reference}
                        size={96}
                      />
                    )}
                  </div>

                  {utrSubmitted ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800 font-semibold">
                      UTR <strong>{utrNumber}</strong> submitted! Once verified, your key will appear on{' '}
                      <Link
                        href={`/orders/track?reference=${encodeURIComponent(manualOrder.reference)}&email=${encodeURIComponent(form.customerEmail)}`}
                        className="underline"
                      >
                        Track Order &amp; Invoice
                      </Link>
                      .
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 border-t border-amber-200 pt-3">
                      <input
                        value={utrNumber}
                        onChange={(e) => setUtrNumber(e.target.value)}
                        placeholder="Enter 12-digit UPI UTR / Bank Ref #"
                        className="flex-1 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={utrBusy || !utrNumber.trim()}
                        onClick={(e) => void handleSubmitUtr(e)}
                        className="rounded-xl bg-amber-700 px-4 py-2 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-50"
                      >
                        {utrBusy ? 'Submitting...' : 'Submit UTR'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !storefront || !plan}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-4 text-sm font-extrabold text-white shadow-lg hover:bg-indigo-700 disabled:opacity-50"
            >
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}
              {busy
                ? 'Processing...'
                : paymentChoice === 'RAZORPAY'
                  ? `Pay ₹${totals.totalAmount.toLocaleString('en-IN')} Securely`
                  : paymentChoice === 'MANUAL'
                    ? 'Generate UPI Payment & Reference'
                    : 'Continue with Sales on WhatsApp'}
            </button>
          </form>
        </section>

        {/* Right Sticky Order & GST Summary */}
        <aside className="h-fit space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-6">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600">
            Order Summary
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">{plan?.title || 'Loading...'}</h2>
            <p className="text-xs text-slate-500">
              {cycleLabel[cycle]} Billing &bull; {plan?.maxUsers ?? 0} Users &bull; {plan?.maxDevices ?? 0} PCs
            </p>
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Tag className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="Coupon code"
                className="w-full rounded-xl border border-slate-300 py-2 pl-8 pr-2 text-xs uppercase"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleApplyCoupon()}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold hover:bg-slate-50"
            >
              Apply
            </button>
          </div>
          {couponError && <div className="text-[11px] font-semibold text-rose-600">{couponError}</div>}
          {appliedCoupon && (
            <div className="text-[11px] font-semibold text-emerald-700">
              Coupon <strong>{appliedCoupon.code}</strong> applied ({appliedCoupon.discountPercent}% off)
            </div>
          )}

          <div className="space-y-2 border-y border-slate-100 py-4 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600">Plan + Modules Base</span>
              <span className="font-semibold">₹{totals.baseAmount.toLocaleString('en-IN')}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Coupon Discount</span>
                <span>-₹{totals.discountAmount.toLocaleString('en-IN')}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>GST ({totals.gstPercent}% SAC 998314)</span>
              <span>₹{totals.gstAmount.toLocaleString('en-IN')}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-extrabold text-slate-950">
              <span>Total Payable</span>
              <span>₹{totals.totalAmount.toLocaleString('en-IN')}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>Ed25519 Signed License + B2B Tax Invoice</span>
          </div>
        </aside>
      </div>
    </main>
  );
}
