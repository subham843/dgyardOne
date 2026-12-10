'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownRight,
  ArrowRight,
  BarChart3,
  Boxes,
  Check,
  ChevronRight,
  Cloud,
  Command,
  CreditCard,
  Headphones,
  Menu,
  Package,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import type { LicensePlanTier } from '@dgyard/shared';
import type { StorefrontResponse } from '@/lib/storefront';

type PriceCycle = 'MONTHLY' | 'YEARLY' | 'PERPETUAL';

const cycleLabels: Record<PriceCycle, string> = {
  MONTHLY: 'Monthly',
  YEARLY: 'Yearly',
  PERPETUAL: 'Lifetime',
};

const planIcons = { OFFLINE: Package, CLOUD: Cloud, HYBRID: Zap };

function priceFor(plan: StorefrontResponse['plans'][number], cycle: PriceCycle) {
  const regular =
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
  return { regular, current: offer ?? regular };
}

export default function HomePage() {
  const [storefront, setStorefront] = useState<StorefrontResponse | null>(null);
  const [cycle, setCycle] = useState<PriceCycle>('YEARLY');
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void apiFetch<StorefrontResponse>('/storefront')
      .then((data) => {
        if (active) setStorefront(data);
      })
      .catch(() => {
        if (active) setStorefront(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const plans = useMemo(
    () => storefront?.plans.filter((plan) => plan.isActive) ?? [],
    [storefront],
  );
  const supportPhone = storefront?.config.supportPhone || '8298955009';

  return (
    <main className="min-h-screen overflow-hidden bg-[#f7f8fc] text-[#11152c]">
      <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-[#0b1021]/90 text-white backdrop-blur-xl">
        <div className="mx-auto flex h-[76px] max-w-[1320px] items-center justify-between px-5 lg:px-8">
          <Link href="/" className="flex items-center gap-3">
            <img src="/cosmotrack-logo.png" alt="" className="h-10 w-10 rounded-xl" />
            <span>
              <span className="block text-[15px] font-extrabold tracking-tight">D.G.Yard One</span>
              <span className="block text-[9px] font-bold uppercase tracking-[0.2em] text-indigo-300">
                Business, in command
              </span>
            </span>
          </Link>
          <nav className="hidden items-center gap-8 text-[13px] font-medium text-slate-300 md:flex">
            <a href="#platform" className="transition hover:text-white">Platform</a>
            <a href="#features" className="transition hover:text-white">Features</a>
            <a href="#pricing" className="transition hover:text-white">Pricing</a>
            <a href="#support" className="transition hover:text-white">Support</a>
          </nav>
          <div className="hidden items-center gap-3 md:flex">
            <Link href="/login" className="rounded-full px-4 py-2 text-sm font-semibold text-slate-200 transition hover:text-white">
              Login
            </Link>
            <a href="#pricing" className="group inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[13px] font-bold text-[#10152e] transition hover:bg-indigo-100">
              Explore plans <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
            </a>
          </div>
          <button type="button" className="rounded-lg p-2 text-white md:hidden" onClick={() => setMenuOpen((v) => !v)} aria-label="Toggle navigation">
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {menuOpen && (
          <div className="border-t border-white/10 bg-[#0b1021] px-5 py-4 md:hidden">
            <nav className="flex flex-col gap-4 text-sm text-slate-200">
              <a href="#platform" onClick={() => setMenuOpen(false)}>Platform</a>
              <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
              <a href="#pricing" onClick={() => setMenuOpen(false)}>Pricing</a>
              <Link href="/login">Customer login</Link>
            </nav>
          </div>
        )}
      </header>

      <section id="platform" className="relative isolate overflow-hidden bg-[#0b1021] pb-20 pt-32 text-white lg:pb-28 lg:pt-40">
        <div className="absolute -right-36 -top-32 -z-10 h-[560px] w-[560px] rounded-full bg-indigo-600/25 blur-[100px]" />
        <div className="absolute -bottom-48 left-1/4 -z-10 h-[460px] w-[460px] rounded-full bg-cyan-500/10 blur-[100px]" />
        <div className="mx-auto grid max-w-[1320px] items-center gap-14 px-5 lg:grid-cols-[0.92fr_1.08fr] lg:px-8">
          <div className="max-w-[590px]">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-indigo-300/20 bg-white/[0.06] px-3.5 py-2 text-[11px] font-semibold text-indigo-100">
              <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
              One connected workspace for your business
            </div>
            <h1 className="text-[clamp(2.8rem,6vw,5.25rem)] font-semibold leading-[0.99] tracking-[-0.065em]">
              Run your business.
              <span className="mt-2 block bg-gradient-to-r from-[#9eaaff] via-[#d4c6ff] to-[#71e5e0] bg-clip-text text-transparent">
                Not the chaos.
              </span>
            </h1>
            <p className="mt-7 max-w-[490px] text-[16px] leading-7 text-slate-300">
              Sales, stock, billing, accounts and your team—working together in one clear view.
              Built for the way growing Indian businesses actually operate.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <a href="#pricing" className="group inline-flex items-center gap-2 rounded-full bg-[#a9b5ff] px-6 py-3.5 text-sm font-extrabold text-[#11152c] shadow-[0_12px_42px_-14px_rgba(169,181,255,0.8)] transition hover:-translate-y-0.5 hover:bg-[#c1caff]">
                Find your plan <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </a>
              <Link href="/login" className="inline-flex items-center gap-2 rounded-full border border-white/15 px-6 py-3.5 text-sm font-bold text-white transition hover:bg-white/10">
                Customer login <ChevronRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-[11px] font-semibold text-slate-400">
              <span className="inline-flex items-center gap-2"><Check className="h-3.5 w-3.5 text-emerald-300" />GST-ready workflows</span>
              <span className="inline-flex items-center gap-2"><Check className="h-3.5 w-3.5 text-emerald-300" />Offline + cloud choices</span>
              <span className="inline-flex items-center gap-2"><Check className="h-3.5 w-3.5 text-emerald-300" />Guided onboarding</span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-[650px] lg:ml-auto">
            <div className="absolute -inset-5 rounded-[32px] bg-gradient-to-br from-indigo-500/20 to-cyan-300/10 blur-2xl" />
            <div className="relative overflow-hidden rounded-[24px] border border-white/10 bg-[#11182d] shadow-[0_40px_100px_-40px_rgba(0,0,0,.8)]">
              <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <span className="text-[11px] font-semibold text-slate-300">Business overview</span>
                </div>
                <div className="flex gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-slate-600" /><i className="h-1.5 w-1.5 rounded-full bg-slate-600" /><i className="h-1.5 w-1.5 rounded-full bg-slate-600" /></div>
              </div>
              <div className="grid gap-4 p-5 sm:grid-cols-[1fr_0.8fr] sm:p-7">
                <div className="space-y-4">
                  <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Today at a glance</div>
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4">
                    <div className="flex items-start justify-between">
                      <div><p className="text-[11px] text-slate-400">Net sales</p><p className="mt-1 text-[27px] font-semibold tracking-tight">₹2,48,650</p></div>
                      <span className="rounded-lg bg-emerald-400/10 p-2 text-emerald-300"><TrendingUp className="h-4 w-4" /></span>
                    </div>
                    <div className="mt-4 flex items-end gap-1.5">
                      {[24, 38, 30, 55, 42, 68, 51, 82, 61, 93, 72, 100].map((h, i) => <span key={i} style={{ height: `${h}px` }} className={`flex-1 rounded-t-sm ${i > 8 ? 'bg-indigo-300' : 'bg-indigo-300/25'}`} />)}
                    </div>
                    <div className="mt-2 flex justify-between text-[9px] text-slate-500"><span>9 AM</span><span>12 PM</span><span>3 PM</span><span>Now</span></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.035] p-3.5"><span className="text-[10px] text-slate-400">Invoices</span><p className="mt-1 text-xl font-semibold">148</p><span className="text-[9px] text-emerald-300">+12.8% this week</span></div>
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.035] p-3.5"><span className="text-[10px] text-slate-400">Collections</span><p className="mt-1 text-xl font-semibold">₹1.82L</p><span className="text-[9px] text-cyan-300">73% of sales</span></div>
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Stock watch</div>
                  {[
                    { icon: Boxes, name: 'Inventory value', value: '₹18.4L', tone: 'text-cyan-300' },
                    { icon: Wallet, name: 'To collect', value: '₹3.26L', tone: 'text-amber-300' },
                    { icon: CreditCard, name: 'Bills due', value: '₹1.18L', tone: 'text-violet-300' },
                  ].map((item) => {
                    const Icon = item.icon;
                    return <div key={item.name} className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.035] p-3.5"><span className={`rounded-lg bg-white/[0.06] p-2 ${item.tone}`}><Icon className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-[10px] text-slate-400">{item.name}</span><b className="mt-0.5 block text-sm">{item.value}</b></span><ArrowDownRight className="h-3.5 w-3.5 text-slate-600" /></div>;
                  })}
                  <div className="rounded-xl border border-indigo-300/15 bg-indigo-400/[0.08] p-4">
                    <div className="flex items-center gap-2 text-[10px] font-bold text-indigo-200"><Command className="h-3.5 w-3.5" /> DGYARD ONE INSIGHT</div>
                    <p className="mt-2 text-xs leading-5 text-slate-300">Three products are moving faster this week. Reorder before your next dispatch.</p>
                    <span className="mt-3 inline-flex items-center gap-1 text-[10px] font-bold text-indigo-200">View stock <ArrowRight className="h-3 w-3" /></span>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-white/[0.08] px-5 py-3 text-[9px] text-slate-500">
                <span>Live business snapshot</span><span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Synced</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="relative z-10 -mt-7 mx-auto grid max-w-[1120px] grid-cols-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_16px_50px_-28px_rgba(17,21,44,.3)] sm:grid-cols-4">
        {[
          ['01', 'Sell smarter', 'Billing + orders'],
          ['02', 'Know your stock', 'Inventory + purchases'],
          ['03', 'Stay in control', 'Accounts + collections'],
          ['04', 'Keep moving', 'Cloud + offline'],
        ].map(([number, title, caption]) => <div key={number} className="border-b border-r border-slate-100 px-5 py-5 last:border-r-0 sm:border-b-0"><span className="text-[10px] font-bold tracking-widest text-indigo-500">{number}</span><p className="mt-2 text-sm font-extrabold">{title}</p><p className="mt-1 text-[10px] text-slate-500">{caption}</p></div>)}
      </section>

      <section id="features" className="mx-auto max-w-[1320px] px-5 py-24 lg:px-8 lg:py-32">
        <div className="mx-auto max-w-[700px] text-center">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-indigo-600">One platform. Every moving part.</span>
          <h2 className="mt-4 text-3xl font-semibold tracking-[-0.05em] text-[#11152c] sm:text-5xl">Less switching. More running.</h2>
          <p className="mx-auto mt-5 max-w-[560px] text-sm leading-6 text-slate-600">A practical command center that connects day-to-day operations—from the first order to the final account entry.</p>
        </div>
        <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: CreditCard, title: 'Billing that keeps pace', text: 'Create GST-ready invoices, quotations and receipts without slowing the counter.' },
            { icon: Package, title: 'Inventory with context', text: 'Track purchases, stock movement, batches and low-stock items in one place.' },
            { icon: BarChart3, title: 'Numbers you can act on', text: 'See sales, collections, margins and outstanding balances as your business moves.' },
            { icon: Wallet, title: 'Accounts that connect', text: 'Keep customer dues, supplier bills and business expenses in view.' },
            { icon: ShieldCheck, title: 'Access on your terms', text: 'Set up your team with role-based access and business-specific permissions.' },
            { icon: Cloud, title: 'Work with your reality', text: 'Choose cloud, offline or hybrid workflows to match your connectivity and team.' },
          ].map((item) => {
            const Icon = item.icon;
            return <article key={item.title} className="group rounded-2xl border border-slate-200/80 bg-white p-6 transition duration-300 hover:-translate-y-1 hover:border-indigo-200 hover:shadow-[0_18px_50px_-32px_rgba(55,65,150,.35)]"><span className="inline-flex rounded-xl bg-indigo-50 p-3 text-indigo-600 transition group-hover:bg-indigo-600 group-hover:text-white"><Icon className="h-5 w-5" /></span><h3 className="mt-5 text-[15px] font-extrabold">{item.title}</h3><p className="mt-2 text-[13px] leading-6 text-slate-600">{item.text}</p></article>;
          })}
        </div>
      </section>

      <section id="pricing" className="bg-white py-24 lg:py-28">
        <div className="mx-auto max-w-[1320px] px-5 lg:px-8">
          <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
            <div><span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-indigo-600">Plans built around how you work</span><h2 className="mt-4 text-3xl font-semibold tracking-[-0.05em] sm:text-5xl">Pick your kind of freedom.</h2><p className="mt-4 max-w-xl text-sm leading-6 text-slate-600">Start with the setup that suits your business. Change as you grow.</p></div>
            <div className="inline-flex w-fit rounded-full border border-slate-200 bg-slate-50 p-1">
              {(['MONTHLY', 'YEARLY', 'PERPETUAL'] as PriceCycle[]).map((value) => <button key={value} type="button" onClick={() => setCycle(value)} className={`rounded-full px-4 py-2 text-[11px] font-bold transition ${cycle === value ? 'bg-[#11152c] text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}>{cycleLabels[value]}</button>)}
            </div>
          </div>
          {plans.length ? (
            <div className="mt-12 grid gap-5 lg:grid-cols-3">
              {plans.map((plan) => {
                const Icon = planIcons[plan.planTier as LicensePlanTier];
                const price = priceFor(plan, cycle);
                const featured = plan.planTier === 'HYBRID';
                return <article key={plan.planTier} className={`relative flex flex-col rounded-[24px] border p-6 sm:p-7 ${featured ? 'border-[#20284b] bg-[#11152c] text-white shadow-[0_24px_70px_-35px_rgba(17,21,44,.6)]' : 'border-slate-200 bg-white text-[#11152c]'}`}>
                  {featured && <span className="absolute right-6 top-0 -translate-y-1/2 rounded-full bg-[#a9b5ff] px-3 py-1 text-[9px] font-extrabold uppercase tracking-widest text-[#11152c]">Flexible favourite</span>}
                  <div className="flex items-center justify-between"><span className={`rounded-xl p-3 ${featured ? 'bg-white/10 text-[#a9b5ff]' : 'bg-indigo-50 text-indigo-600'}`}><Icon className="h-5 w-5" /></span>{plan.offerLabel && <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[9px] font-extrabold text-emerald-800">{plan.offerLabel}</span>}</div>
                  <h3 className="mt-5 text-xl font-extrabold">{plan.title}</h3><p className={`mt-2 min-h-[44px] text-xs leading-5 ${featured ? 'text-slate-300' : 'text-slate-500'}`}>{plan.description}</p>
                  <div className="mt-6 min-h-[68px]">
                    {price.current > 0 ? <><div className="flex items-end gap-2"><span className="text-4xl font-semibold tracking-[-0.06em]">₹{price.current.toLocaleString('en-IN')}</span><span className={`pb-1 text-xs ${featured ? 'text-slate-400' : 'text-slate-500'}`}>/ {cycleLabels[cycle].toLowerCase()}</span></div>{price.regular > price.current && <p className={`mt-1 text-[11px] ${featured ? 'text-slate-400' : 'text-slate-500'}`}><s>₹{price.regular.toLocaleString('en-IN')}</s> <span className="font-bold text-emerald-600">Offer price</span></p>}</> : <span className="text-xl font-extrabold">Talk to our team</span>}
                  </div>
                  <Link href={`/purchase?plan=${plan.planTier}&cycle=${cycle}`} className={`mt-5 inline-flex items-center justify-center gap-2 rounded-full px-4 py-3 text-xs font-extrabold transition ${featured ? 'bg-[#a9b5ff] text-[#11152c] hover:bg-[#c1caff]' : 'bg-[#11152c] text-white hover:bg-indigo-700'}`}>{price.current > 0 ? 'Choose this plan' : 'Ask about this plan'} <ArrowRight className="h-3.5 w-3.5" /></Link>
                  <div className={`my-6 h-px ${featured ? 'bg-white/10' : 'bg-slate-100'}`} />
                  <div className="space-y-3">
                    <p className={`text-[9px] font-extrabold uppercase tracking-[0.16em] ${featured ? 'text-slate-400' : 'text-slate-500'}`}>A good fit for</p>
                    {plan.features.map((feature) => <div key={feature} className={`flex gap-2.5 text-[11px] leading-5 ${featured ? 'text-slate-200' : 'text-slate-700'}`}><Check className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${featured ? 'text-[#a9b5ff]' : 'text-emerald-600'}`} />{feature}</div>)}
                    <div className={`border-t pt-3 text-[10px] ${featured ? 'border-white/10 text-slate-400' : 'border-slate-100 text-slate-500'}`}>{plan.maxUsers} users · {plan.maxDevices} devices included</div>
                  </div>
                </article>;
              })}
            </div>
          ) : (
            <div className="mt-12 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
              <p className="text-sm font-bold">Plans are being refreshed.</p>
              <p className="mt-2 text-xs text-slate-500">Contact our team for current plan details.</p>
              <a href={`https://wa.me/${supportPhone.replace(/\D/g, '')}`} className="mt-4 inline-flex rounded-full bg-[#11152c] px-5 py-2.5 text-xs font-bold text-white">Talk to sales</a>
            </div>
          )}
        </div>
      </section>

      <section className="mx-auto max-w-[1320px] px-5 py-20 lg:px-8">
        <div className="grid items-center gap-10 overflow-hidden rounded-[28px] bg-[#e7eaff] p-7 sm:p-12 lg:grid-cols-[1fr_auto]">
          <div><span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-indigo-700">A better first day</span><h2 className="mt-3 max-w-2xl text-3xl font-semibold tracking-[-0.05em] sm:text-4xl">Get set up with a real person in your corner.</h2><p className="mt-4 max-w-2xl text-sm leading-6 text-slate-600">We’ll help you choose a plan, set up your workspace and get your team moving—with support that speaks your business.</p></div>
          <a href={`https://wa.me/${supportPhone.replace(/\D/g, '')}?text=${encodeURIComponent('Hello, I would like to know more about D.G.Yard One ERP.')}`} className="inline-flex items-center justify-center gap-2 rounded-full bg-[#11152c] px-6 py-3.5 text-sm font-bold text-white transition hover:bg-indigo-700">Talk to a specialist <Headphones className="h-4 w-4" /></a>
        </div>
      </section>

      <footer id="support" className="bg-[#0b1021] text-white">
        <div className="mx-auto grid max-w-[1320px] gap-10 px-5 py-12 md:grid-cols-[1fr_auto] md:items-end lg:px-8">
          <div><Link href="/" className="inline-flex items-center gap-3"><img src="/cosmotrack-logo.png" alt="" className="h-9 w-9 rounded-xl" /><span className="text-sm font-extrabold">D.G.Yard One</span></Link><p className="mt-4 max-w-md text-xs leading-5 text-slate-400">A clearer way to run billing, inventory and business operations.</p><div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-slate-400"><a href={`tel:${supportPhone}`} className="hover:text-white">{supportPhone}</a><a href={`mailto:${storefront?.config.supportEmail || 'info@dgyard.com'}`} className="hover:text-white">{storefront?.config.supportEmail || 'info@dgyard.com'}</a></div></div>
          <div className="flex items-center gap-4 text-xs"><Link href="/login" className="text-slate-300 hover:text-white">Customer login</Link><Link href="/purchase" className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 font-bold text-[#11152c]">Get started <ArrowRight className="h-3 w-3" /></Link></div>
        </div>
        <div className="border-t border-white/10"><div className="mx-auto flex max-w-[1320px] flex-wrap justify-between gap-2 px-5 py-4 text-[9px] text-slate-500 lg:px-8"><span>© {new Date().getFullYear()} D.G.Yard One. All rights reserved.</span><span>Secure workspace · Built for business</span></div></div>
      </footer>
    </main>
  );
}
