'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
  UserRound,
} from 'lucide-react';
import { LICENSE_PLAN_TIERS, type LicensePlanTier } from '@dgyard/shared';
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
  const price = cycle === 'MONTHLY' ? plan.monthlyPrice : cycle === 'YEARLY' ? plan.yearlyPrice : plan.perpetualPrice;
  const offer = cycle === 'MONTHLY' ? plan.monthlyOfferPrice : cycle === 'YEARLY' ? plan.yearlyOfferPrice : plan.perpetualOfferPrice;
  return offer ?? price;
}

export default function PurchasePage() {
  const router = useRouter();
  const [storefront, setStorefront] = useState<StorefrontResponse | null>(null);
  const [planTier, setPlanTier] = useState<LicensePlanTier>('HYBRID');
  const [cycle, setCycle] = useState<PriceCycle>('YEARLY');
  const [paymentChoice, setPaymentChoice] = useState<PaymentChoice>('RAZORPAY');
  const [form, setForm] = useState({ customerName: '', customerEmail: '', customerMobile: '', companyName: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualOrder, setManualOrder] = useState<StorefrontOrderResponse | null>(null);
  const [paidLicense, setPaidLicense] = useState<{ licenseKey: string; email: string } | null>(null);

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
          if (!result.razorpayEnabled) setPaymentChoice('WHATSAPP');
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
  const amount = plan ? getPrice(plan, cycle) : 0;
  const upiLink = manualOrder?.upiId
    ? `upi://pay?pa=${encodeURIComponent(manualOrder.upiId)}&pn=${encodeURIComponent('D.G.Yard One')}&am=${manualOrder.amount}&cu=INR&tn=${encodeURIComponent(manualOrder.reference)}`
    : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setManualOrder(null);
    try {
      const order = await apiFetch<StorefrontOrderResponse>('/storefront/orders', {
        method: 'POST',
        body: JSON.stringify({ ...form, planTier, billingCycle: cycle, paymentMethod: paymentChoice }),
      });

      if (paymentChoice === 'WHATSAPP') {
        window.location.assign(order.whatsappUrl);
        return;
      }

      if (paymentChoice === 'MANUAL') {
        setManualOrder(order);
        return;
      }

      if (!order.razorpayEnabled || !order.razorpayKeyId || !order.razorpayOrderId) {
        throw new Error('Online checkout is not available. Choose WhatsApp or manual payment.');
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
        prefill: { name: form.customerName, email: form.customerEmail, contact: form.customerMobile },
        theme: { color: '#6558e8' },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (response) => {
          try {
            const result = await apiFetch<{ success: boolean; licenseKey?: string }>(
              '/storefront/payments/verify',
              { method: 'POST', body: JSON.stringify(response) },
            );
            if (!result.licenseKey) throw new Error('Payment confirmed, but license issue needs support');
            setPaidLicense({ licenseKey: result.licenseKey, email: form.customerEmail });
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

  if (paidLicense) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#0b1021] px-4 py-10 text-white">
        <section className="w-full max-w-lg rounded-3xl border border-white/10 bg-white/[0.06] p-8 text-center shadow-2xl backdrop-blur-xl">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-300" />
          <h1 className="mt-5 text-2xl font-bold">Purchase confirmed</h1>
          <p className="mt-2 text-sm text-slate-300">Your license is ready. Save this key and finish creating your workspace.</p>
          <div className="mt-6 rounded-xl border border-white/10 bg-black/20 p-4 font-mono text-sm">{paidLicense.licenseKey}</div>
          <Link href={`/activate?licenseKey=${encodeURIComponent(paidLicense.licenseKey)}&email=${encodeURIComponent(paidLicense.email)}`} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#a9b5ff] px-5 py-3 text-sm font-bold text-[#11152c]">Activate your account <ArrowRight className="h-4 w-4" /></Link>
          <p className="mt-3 text-[11px] text-slate-400">License is bound to {paidLicense.email}.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f7f8fc] text-[#11152c]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-[72px] max-w-[1160px] items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-3"><img src="/cosmotrack-logo.png" alt="" className="h-9 w-9 rounded-xl" /><span className="font-extrabold">D.G.Yard One</span></Link>
          <Link href="/login" className="text-sm font-bold text-indigo-700">Already a customer? Login</Link>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1160px] gap-8 px-5 py-10 lg:grid-cols-[1fr_390px] lg:py-16">
        <section>
          <Link href="/#pricing" className="inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-indigo-700"><ArrowLeft className="h-3.5 w-3.5" /> Back to plans</Link>
          <div className="mt-6">
            <span className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-indigo-600">Secure checkout</span>
            <h1 className="mt-2 text-3xl font-semibold tracking-[-0.05em]">Make it yours.</h1>
            <p className="mt-2 text-sm text-slate-600">Choose a workspace plan and how you’d like to complete your purchase.</p>
          </div>

          <form id="purchase-form" onSubmit={(e) => void handleSubmit(e)} className="mt-8 space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="text-sm font-extrabold">01 · Choose your plan</h2>
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                {(storefront?.plans.filter((item) => item.isActive) ?? []).map((item) => <button key={item.planTier} type="button" onClick={() => setPlanTier(item.planTier)} className={`rounded-xl border p-3 text-left transition ${planTier === item.planTier ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-slate-300'}`}><span className="block text-xs font-extrabold">{item.title}</span><span className="mt-1 block text-[10px] text-slate-500">{item.maxUsers} users · {item.maxDevices} devices</span></button>)}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {(['MONTHLY', 'YEARLY', 'PERPETUAL'] as PriceCycle[]).map((value) => <button key={value} type="button" onClick={() => setCycle(value)} className={`rounded-full border px-3 py-1.5 text-[10px] font-bold ${cycle === value ? 'border-[#11152c] bg-[#11152c] text-white' : 'border-slate-200 bg-white text-slate-600'}`}>{cycleLabel[value]}</button>)}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="text-sm font-extrabold">02 · Your workspace</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {[
                  { key: 'customerName', label: 'Your name', icon: UserRound, type: 'text' },
                  { key: 'companyName', label: 'Business / company name', icon: Building2, type: 'text' },
                  { key: 'customerEmail', label: 'Email address', icon: Mail, type: 'email' },
                  { key: 'customerMobile', label: 'Mobile number', icon: Phone, type: 'tel' },
                ].map((field) => {
                  const Icon = field.icon;
                  return <label key={field.key} className="relative block"><span className="mb-1.5 block text-[10px] font-bold text-slate-600">{field.label}</span><Icon className="absolute left-3 top-[34px] h-4 w-4 text-slate-400" /><input required type={field.type} value={form[field.key as keyof typeof form]} onChange={(e) => setForm((prev) => ({ ...prev, [field.key]: e.target.value }))} className="w-full rounded-xl border border-slate-200 py-3 pl-10 pr-3 text-xs outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100" /></label>;
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="text-sm font-extrabold">03 · How would you like to buy?</h2>
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                {([
                  { value: 'RAZORPAY', label: 'Online payment', icon: CreditCard, desc: 'UPI, card or netbanking' },
                  { value: 'MANUAL', label: 'Manual payment', icon: Landmark, desc: 'UPI / bank transfer' },
                  { value: 'WHATSAPP', label: 'Talk to sales', icon: MessageCircle, desc: 'Purchase with assistance' },
                ] as const).map((option) => {
                  const Icon = option.icon;
                  const unavailable = option.value === 'RAZORPAY' && !storefront?.razorpayEnabled;
                  return <button key={option.value} type="button" disabled={unavailable} onClick={() => setPaymentChoice(option.value)} className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${paymentChoice === option.value ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-slate-300'}`}><Icon className="h-4 w-4 text-indigo-600" /><span className="mt-2 block text-[11px] font-extrabold">{option.label}</span><span className="mt-1 block text-[9px] text-slate-500">{unavailable ? 'Not set up yet' : option.desc}</span></button>;
                })}
              </div>
              {manualOrder && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs">
                  <p className="font-extrabold text-amber-900">Payment instructions · Ref {manualOrder.reference}</p>
                  {manualOrder.upiId && <p className="mt-2 text-slate-700">UPI ID: <b>{manualOrder.upiId}</b></p>}
                  {manualOrder.manualPaymentInstructions && <p className="mt-2 whitespace-pre-wrap leading-5 text-slate-700">{manualOrder.manualPaymentInstructions}</p>}
                  {upiLink && <a href={upiLink} className="mt-3 inline-flex rounded-lg bg-amber-600 px-4 py-2 font-bold text-white">Pay with UPI app</a>}
                  <p className="mt-3 text-[10px] leading-4 text-slate-600">After paying, contact support with the reference above. Your license will be issued after payment verification.</p>
                  <a href={`https://wa.me/${manualOrder.supportPhone.replace(/\D/g, '')}?text=${encodeURIComponent(`I have completed payment. Reference: ${manualOrder.reference}`)}`} className="mt-3 inline-flex font-bold text-indigo-700">Send payment reference on WhatsApp</a>
                </div>
              )}
            </section>

            {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">{error}</div>}
            <button type="submit" disabled={busy || !storefront || !plan} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#11152c] px-5 py-4 text-sm font-extrabold text-white transition hover:bg-indigo-700 disabled:opacity-50">
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}
              {busy ? 'Preparing secure checkout…' : paymentChoice === 'RAZORPAY' ? 'Continue to secure payment' : paymentChoice === 'MANUAL' ? (manualOrder ? 'Payment request created' : 'Get payment instructions') : 'Continue with WhatsApp'}
            </button>
            <p className="text-center text-[10px] text-slate-500">Your license is issued to the email address above. <ShieldCheck className="mb-0.5 inline h-3 w-3" /> Secure checkout</p>
          </form>
        </section>

        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-8">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-indigo-600">Your selection</span>
          <h2 className="mt-2 text-xl font-extrabold">{plan?.title || 'Loading plan'}</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">{plan?.description}</p>
          <div className="my-5 h-px bg-slate-100" />
          <div className="flex items-end justify-between"><span className="text-xs font-semibold text-slate-500">{cycleLabel[cycle]}</span><span className="text-2xl font-extrabold">{amount > 0 ? `₹${amount.toLocaleString('en-IN')}` : 'Contact sales'}</span></div>
          {plan && <div className="mt-5 space-y-2.5">{plan.features.map((feature) => <p key={feature} className="flex gap-2 text-[11px] text-slate-600"><CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />{feature}</p>)}</div>}
          <div className="mt-5 rounded-xl bg-slate-50 p-3 text-[10px] leading-4 text-slate-500">Includes up to {plan?.maxUsers ?? 0} users and {plan?.maxDevices ?? 0} devices. Taxes, if applicable, are confirmed before payment.</div>
          <p className="mt-4 text-center text-[10px] text-slate-500">Need help? <a className="font-bold text-indigo-700" href={`mailto:${storefront?.config.supportEmail || 'info@dgyard.com'}`}>{storefront?.config.supportEmail || 'info@dgyard.com'}</a></p>
        </aside>
      </div>
    </main>
  );
}
