'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Landmark,
  Layers,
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

function getPrice(plan: StorefrontResponse['plans'][number], cycle: PriceCycle) {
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
  const [copiedPaidKey, setCopiedPaidKey] = useState(false);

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

  const activePlans = useMemo(
    () => storefront?.plans.filter((p) => p.isActive) ?? [],
    [storefront],
  );

  const plan = useMemo(
    () => activePlans.find((item) => item.planTier === planTier) ?? null,
    [activePlans, planTier],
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

  function toggleModule(key: string) {
    setSelectedModules((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }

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
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-[#F4F7FF] via-white to-[#EEF2FF] px-4 py-10 text-slate-900">
        <motion.section
          initial={{ opacity: 0, scale: 0.94, y: 18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 320, damping: 24 }}
          className="w-full max-w-lg rounded-[32px] border border-white bg-white/90 p-8 text-center shadow-[0_30px_90px_-20px_rgba(79,70,229,0.28)] backdrop-blur-2xl"
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <h1 className="mt-5 text-2xl font-black text-slate-950">License Purchased &amp; Ready</h1>
          <p className="mt-2 text-xs font-medium text-slate-600">
            Order Reference: <strong>{paidLicense.reference}</strong>
            {paidLicense.invoiceNumber ? ` · GST Invoice: ${paidLicense.invoiceNumber}` : ''}
          </p>
          <div className="mt-5 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
            <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-indigo-600">
              <span>Signed Product Key</span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(paidLicense.licenseKey);
                  setCopiedPaidKey(true);
                }}
                className="inline-flex items-center gap-1 hover:underline"
              >
                <Copy className="h-3 w-3" />
                {copiedPaidKey ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="mt-1.5 font-mono text-lg font-black text-indigo-900">
              {paidLicense.licenseKey}
            </div>
          </div>
          <Link
            href={`/activate?licenseKey=${encodeURIComponent(paidLicense.licenseKey)}&email=${encodeURIComponent(paidLicense.email)}`}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-3.5 text-sm font-extrabold text-white shadow-lg"
          >
            Activate Your Workspace <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href={`/orders/track?reference=${encodeURIComponent(paidLicense.reference)}&email=${encodeURIComponent(paidLicense.email)}`}
            className="mt-3 inline-flex w-full items-center justify-center rounded-2xl border border-slate-200 bg-white px-5 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            View &amp; Print GST Tax Invoice
          </Link>
        </motion.section>
      </main>
    );
  }

  return (
    <main className="relative min-h-screen overflow-x-clip bg-gradient-to-br from-[#F4F7FF] via-white to-[#FDF2F8]/50 text-slate-900">
      {/* Subtle Light Aurora */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-32 -left-24 h-[440px] w-[440px] rounded-full bg-indigo-200/40 blur-[120px]" />
        <div className="absolute bottom-0 right-0 h-[420px] w-[420px] rounded-full bg-violet-200/35 blur-[120px]" />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/dgyard-one-logo.png" alt="D.G.Yard One" className="h-8 w-8 rounded-xl shadow-sm" />
            <div>
              <span className="font-extrabold tracking-tight text-slate-900">D.G.Yard One</span>
              <span className="ml-2 hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 sm:inline">
                License Checkout
              </span>
            </div>
          </Link>
          <div className="flex items-center gap-4 text-xs font-bold">
            <Link href="/orders/track" className="text-slate-600 hover:text-indigo-600">
              Track Order
            </Link>
            <Link href="/login" className="rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-1.5 text-indigo-700 hover:bg-indigo-100">
              Customer Login
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12">
        {/* Left Interactive Configuration & Payment */}
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="space-y-6 lg:col-span-8"
        >
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Plans
            </Link>
            <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
              Configure Your D.G.Yard One License
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              Select edition, billing period, optional add-on modules, and generate your instant signed key + GST invoice.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Step 1: Edition & Cycle */}
            <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 shadow-sm backdrop-blur-xl sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-600">
                  1. Choose Edition &amp; Cycle
                </div>
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                  {(['MONTHLY', 'YEARLY', 'PERPETUAL'] as const).map((item) => {
                    const active = cycle === item;
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setCycle(item)}
                        className={`relative rounded-lg px-3.5 py-1.5 text-[11px] font-extrabold transition-colors ${
                          active ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="checkoutCycle"
                            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                            className="absolute inset-0 rounded-lg bg-indigo-600"
                          />
                        )}
                        <span className="relative z-10">{cycleLabel[item]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {activePlans.map((item) => {
                  const selected = item.planTier === planTier;
                  const amt = getPrice(item, cycle);
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      whileTap={{ scale: 0.985 }}
                      onClick={() => setPlanTier(item.planTier)}
                      className={`rounded-2xl border p-4 text-left transition ${
                        selected
                          ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 bg-white hover:border-indigo-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-900">{item.title}</span>
                        {selected && (
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                      <div className="mt-2 text-lg font-black text-slate-950">
                        {amt > 0 ? `₹${amt.toLocaleString('en-IN')}` : 'Custom'}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {item.maxUsers} Users &bull; {item.maxDevices} PCs
                      </div>
                    </motion.button>
                  );
                })}
              </div>

              {pricedModules.length > 0 && (
                <div className="mt-5 border-t border-slate-100 pt-4">
                  <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <Layers className="h-3.5 w-3.5 text-indigo-600" /> Optional Paid Add-on Modules
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {pricedModules.map((mod) => {
                      const checked = selectedModules.includes(mod.key);
                      return (
                        <button
                          key={mod.key}
                          type="button"
                          onClick={() => toggleModule(mod.key)}
                          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs transition ${
                            checked
                              ? 'border-indigo-400 bg-indigo-50/70 font-bold text-indigo-900'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded border ${
                                checked
                                  ? 'border-indigo-600 bg-indigo-600 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="h-3 w-3" />}
                            </span>
                            {mod.label}
                          </span>
                          <span className="font-extrabold">+₹{mod.price.toLocaleString('en-IN')}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Business & Billing Details */}
            <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 shadow-sm backdrop-blur-xl sm:p-6">
              <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-600">
                2. Business &amp; GST Billing Details
              </div>
              <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
                <div className="relative">
                  <UserRound className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    required
                    value={form.customerName}
                    onChange={(e) => setForm((p) => ({ ...p, customerName: e.target.value }))}
                    placeholder="Your Full Name *"
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-3 pl-10 pr-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="relative">
                  <Building2 className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    required
                    value={form.companyName}
                    onChange={(e) => setForm((p) => ({ ...p, companyName: e.target.value }))}
                    placeholder="Business / Firm Name *"
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-3 pl-10 pr-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    required
                    value={form.customerMobile}
                    onChange={(e) => setForm((p) => ({ ...p, customerMobile: e.target.value }))}
                    placeholder="Mobile Number *"
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-3 pl-10 pr-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    required
                    type="email"
                    value={form.customerEmail}
                    onChange={(e) => setForm((p) => ({ ...p, customerEmail: e.target.value }))}
                    placeholder="Billing Email *"
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-3 pl-10 pr-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
              <input
                value={form.customerGstin}
                onChange={(e) => setForm((p) => ({ ...p, customerGstin: e.target.value.toUpperCase() }))}
                placeholder="Customer GSTIN (Optional — required for B2B GST Input Tax Credit)"
                className="mt-3.5 w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm uppercase focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>

            {/* Step 3: Payment Mode */}
            <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 shadow-sm backdrop-blur-xl sm:p-6">
              <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-600">
                3. Payment Mode
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {storefront?.razorpayEnabled && (
                  <button
                    type="button"
                    onClick={() => setPaymentChoice('RAZORPAY')}
                    className={`rounded-2xl border p-4 text-left transition ${
                      paymentChoice === 'RAZORPAY'
                        ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20'
                        : 'border-slate-200 bg-white hover:border-indigo-200'
                    }`}
                  >
                    <CreditCard className="h-5 w-5 text-indigo-600" />
                    <div className="mt-2 text-xs font-extrabold text-slate-900">Instant Online</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">UPI / Card / Netbanking</div>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPaymentChoice('MANUAL')}
                  className={`rounded-2xl border p-4 text-left transition ${
                    paymentChoice === 'MANUAL'
                      ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20'
                      : 'border-slate-200 bg-white hover:border-indigo-200'
                  }`}
                >
                  <Landmark className="h-5 w-5 text-amber-600" />
                  <div className="mt-2 text-xs font-extrabold text-slate-900">Manual UPI / Bank</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">Scan QR &amp; Enter UTR</div>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentChoice('WHATSAPP')}
                  className={`rounded-2xl border p-4 text-left transition ${
                    paymentChoice === 'WHATSAPP'
                      ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20'
                      : 'border-slate-200 bg-white hover:border-indigo-200'
                  }`}
                >
                  <MessageCircle className="h-5 w-5 text-emerald-600" />
                  <div className="mt-2 text-xs font-extrabold text-slate-900">WhatsApp Sales</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">Assisted Setup</div>
                </button>
              </div>

              <AnimatePresence>
                {manualOrder && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="mt-4 space-y-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="font-extrabold text-amber-950">
                          Reference: <span className="font-mono">{manualOrder.reference}</span>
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
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 font-semibold text-emerald-800">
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
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {error && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
                {error}
              </div>
            )}

            <motion.button
              whileTap={{ scale: 0.99 }}
              type="submit"
              disabled={busy || !storefront || !plan}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 px-5 py-4 text-sm font-extrabold text-white shadow-[0_14px_30px_-8px_rgba(79,70,229,0.5)] transition hover:from-indigo-500 hover:to-purple-500 disabled:opacity-50"
            >
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}
              {busy
                ? 'Processing Order...'
                : paymentChoice === 'RAZORPAY'
                  ? `Pay ₹${totals.totalAmount.toLocaleString('en-IN')} Securely`
                  : paymentChoice === 'MANUAL'
                    ? 'Generate UPI Payment & Reference'
                    : 'Continue with Sales on WhatsApp'}
            </motion.button>
          </form>
        </motion.section>

        {/* Right Sticky Order & GST Summary */}
        <aside className="h-fit space-y-4 rounded-3xl border border-white bg-white/85 p-6 shadow-[0_20px_60px_-20px_rgba(79,70,229,0.2)] backdrop-blur-2xl lg:sticky lg:top-24 lg:col-span-4">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600">
            Order Summary
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-950">{plan?.title || 'Loading...'}</h2>
            <p className="text-xs text-slate-500">
              {cycleLabel[cycle]} Billing &bull; {plan?.maxUsers ?? 0} Users &bull; {plan?.maxDevices ?? 0} PCs
            </p>
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Tag className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="Coupon code"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-8 pr-2 text-xs uppercase focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleApplyCoupon()}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold hover:bg-slate-50"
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

          <div className="space-y-2.5 border-y border-slate-100 py-4 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600">Plan + Modules Base</span>
              <span className="font-bold">₹{totals.baseAmount.toLocaleString('en-IN')}</span>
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
            <div className="flex justify-between border-t border-slate-200 pt-2.5 text-base font-black text-slate-950">
              <span>Total Payable</span>
              <span>₹{totals.totalAmount.toLocaleString('en-IN')}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>Ed25519 Signed License + B2B Tax Invoice</span>
          </div>
        </aside>
      </div>
    </main>
  );
}
