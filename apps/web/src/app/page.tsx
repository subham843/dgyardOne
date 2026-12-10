'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  KeyRound,
  Layers,
  Menu,
  Monitor,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  WEB_SIDEBAR_GROUPS,
  WEB_SIDEBAR_ITEMS,
  type LicensePlanTier,
} from '@dgyard/shared';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { StorefrontResponse } from '@/lib/storefront';

type PriceCycle = 'MONTHLY' | 'YEARLY' | 'PERPETUAL';

const cycleLabels: Record<PriceCycle, string> = {
  MONTHLY: 'Monthly',
  YEARLY: 'Yearly',
  PERPETUAL: 'Lifetime',
};

const planBadges: Record<LicensePlanTier, string> = {
  OFFLINE: 'Desktop Offline Edition',
  CLOUD: 'Cloud Web + Mobile Edition',
  HYBRID: 'Most Popular • Complete Suite',
};

const INDUSTRY_SHOWCASES = [
  {
    id: 'pharma',
    label: 'Pharmacy & Cosmetics',
    headline: 'Batch, Mfg/Expiry, FEFO & Salt Composition built in.',
    bullets: [
      'Automatic earliest-expiry (FEFO) batch deduction on every invoice',
      'Medicine Strip/Box multi-unit conversion & MRP tracking',
      'Clean screen — garment sizes & IMEI serial boxes stay completely hidden',
    ],
  },
  {
    id: 'apparel',
    label: 'Apparel & Footwear',
    headline: 'Size, Color, Style variants & thermal barcode stickers.',
    bullets: [
      'Print custom thermal/laser barcode labels offline for every garment/shoe',
      'Track Size / Shade / Style variants cleanly on bills & challans',
      'Fast counter POS billing with cash, UPI QR & card checkout',
    ],
  },
  {
    id: 'electronics',
    label: 'Mobiles & Electronics',
    headline: 'IMEI / Serial number tracking & warranty months per item.',
    bullets: [
      'Capture serial / IMEI numbers on Purchase Bills, Sales Invoices & Challans',
      'Warranty period printed directly on GST tax invoices',
      'High-value B2B E-Way Bill & GSTR-1 portal JSON exports',
    ],
  },
  {
    id: 'manufacturing',
    label: 'Manufacturing & Assembly',
    headline: 'Bill of Materials (BOM) formulas & batch production runs.',
    bullets: [
      'Define raw material formulas & standard yield per production batch',
      '1-click production run deducts raw stock and adds finished batch automatically',
      'Full Double-Entry Accounting: Trial Balance, P&L, Balance Sheet & Bank Recon',
    ],
  },
] as const;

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

function formatPrice(price: number) {
  return price > 0 ? `₹${price.toLocaleString('en-IN')}` : 'Contact Sales';
}

export default function HomePage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [isDesktopShell, setIsDesktopShell] = useState(false);

  const [storefront, setStorefront] = useState<StorefrontResponse | null>(null);
  const [storefrontError, setStorefrontError] = useState<string | null>(null);
  const [cycle, setCycle] = useState<PriceCycle>('YEARLY');
  const [activeIndustry, setActiveIndustry] = useState<string>('pharma');
  const [menuOpen, setMenuOpen] = useState(false);

  // 7-Day Free Trial Modal
  const [showTrialModal, setShowTrialModal] = useState(false);
  const [trialForm, setTrialForm] = useState({
    customerName: '',
    companyName: '',
    customerMobile: '',
    customerEmail: '',
    password: '',
    planTier: 'CLOUD' as LicensePlanTier,
  });
  const [trialBusy, setTrialBusy] = useState(false);
  const [trialError, setTrialError] = useState<string | null>(null);
  const [trialResult, setTrialResult] = useState<{
    businessName: string;
    licenseKey: string;
    signedToken: string;
    expiresAt: string | null;
    email: string;
  } | null>(null);

  // Critical fix: Desktop app (.exe) opens directly into ERP workspace, never sales landing page
  useEffect(() => {
    if (typeof window !== 'undefined' && window.dgyardDesktop?.isDesktop) {
      setIsDesktopShell(true);
      if (!authLoading) {
        router.replace(user ? '/dashboard' : '/login');
      }
    }
  }, [authLoading, router, user]);

  useEffect(() => {
    let active = true;
    void apiFetch<StorefrontResponse>('/storefront')
      .then((data) => {
        if (active) {
          setStorefront(data);
          setStorefrontError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setStorefrontError(
            error instanceof Error ? error.message : 'Pricing could not be loaded right now.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const plans = useMemo(
    () => storefront?.plans.filter((plan) => plan.isActive) ?? [],
    [storefront],
  );
  const selectedIndustry =
    INDUSTRY_SHOWCASES.find((i) => i.id === activeIndustry) ?? INDUSTRY_SHOWCASES[0];
  const supportPhone = storefront?.config.supportPhone || '8298955009';

  async function handleStartTrial(e: React.FormEvent) {
    e.preventDefault();
    setTrialBusy(true);
    setTrialError(null);
    try {
      const res = await apiFetch<{
        trialStarted: boolean;
        businessName: string;
        licenseKey: string;
        signedToken: string;
        expiresAt: string | null;
        email: string;
      }>('/storefront/trial', {
        method: 'POST',
        body: JSON.stringify(trialForm),
      });
      setTrialResult(res);
    } catch (err) {
      setTrialError(err instanceof Error ? err.message : 'Unable to start trial');
    } finally {
      setTrialBusy(false);
    }
  }

  if (isDesktopShell) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-semibold text-slate-600">
        Opening D.G.Yard One Desktop Workspace...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-indigo-50/30 text-slate-900">
      {/* Top Promo Strip */}
      <div className="bg-slate-950 px-4 py-2 text-center text-[11px] font-medium text-slate-200">
        <span>
          Tally-grade offline desktop + Zoho-style cloud sync &bull; GST, POS, Inventory, Manufacturing &amp; Mobile App
        </span>
        <button
          type="button"
          onClick={() => setShowTrialModal(true)}
          className="ml-3 rounded-full bg-indigo-500 px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-indigo-400"
        >
          Start 7-Day Free Trial
        </button>
      </div>

      {/* Navbar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/cosmotrack-logo.png" alt="D.G.Yard One" className="h-9 w-9 rounded-xl shadow-sm" />
            <div>
              <div className="text-base font-extrabold tracking-tight text-slate-900">D.G.Yard One</div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">
                Universal Business ERP
              </div>
            </div>
          </Link>

          <nav className="hidden items-center gap-6 text-xs font-semibold text-slate-600 md:flex">
            <a href="#industries" className="hover:text-indigo-600">Industries</a>
            <a href="#pricing" className="hover:text-indigo-600">Pricing</a>
            <a href="#modules" className="hover:text-indigo-600">Module Rates</a>
            <a href="#downloads" className="hover:text-indigo-600">Downloads</a>
            <Link href="/orders/track" className="hover:text-indigo-600">Track Order &amp; Invoice</Link>
            <Link href="/activate" className="hover:text-indigo-600">Activate Key</Link>
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            <Link
              href={user ? '/dashboard' : '/login'}
              className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              {user ? 'Open Workspace' : 'Customer Login'}
            </Link>
            <button
              type="button"
              onClick={() => setShowTrialModal(true)}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              Start Free Trial
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((p) => !p)}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
            aria-label="Toggle Menu"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {menuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 space-y-2.5 text-xs font-semibold md:hidden">
            <a href="#industries" onClick={() => setMenuOpen(false)} className="block py-1">Industries</a>
            <a href="#pricing" onClick={() => setMenuOpen(false)} className="block py-1">Pricing</a>
            <a href="#modules" onClick={() => setMenuOpen(false)} className="block py-1">Module Rates</a>
            <a href="#downloads" onClick={() => setMenuOpen(false)} className="block py-1">Downloads</a>
            <Link href="/orders/track" className="block py-1">Track Order &amp; Invoice</Link>
            <Link href="/activate" className="block py-1">Activate License Key</Link>
            <div className="flex gap-2 pt-2">
              <Link href="/login" className="flex-1 rounded-xl border border-slate-300 py-2 text-center">
                Login
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setShowTrialModal(true);
                }}
                className="flex-1 rounded-xl bg-indigo-600 py-2 text-white"
              >
                Free Trial
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section className="mx-auto max-w-7xl px-4 pb-16 pt-12 sm:px-6 lg:px-8 lg:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-[11px] font-bold text-indigo-700">
              <Sparkles className="h-3.5 w-3.5" />
              Built for Indian Retailers, Wholesalers &amp; Manufacturers
            </span>
            <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-slate-950 sm:text-5xl lg:text-6xl">
              Run offline like{' '}
              <span className="text-indigo-600">desktop accounting</span>. Sync anywhere like{' '}
              <span className="text-violet-600">modern cloud ERP</span>.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600">
              One unified software for GST Billing, POS Counter, Quotations, Delivery Challans,
              Smart Industry Inventory, Double-Entry Accounting, Staff Attendance &amp; Field App —
              sold as Offline Desktop, Cloud SaaS, or Hybrid.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setShowTrialModal(true)}
                className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-700"
              >
                Start 7-Day Free Trial
                <ArrowRight className="h-4 w-4" />
              </button>
              <Link
                href="/purchase"
                className="inline-flex items-center gap-2 rounded-2xl border border-slate-300 bg-white px-6 py-3.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
              >
                Buy License Key
              </Link>
              <a
                href="#downloads"
                className="inline-flex items-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-bold text-indigo-700 hover:bg-indigo-50"
              >
                <Download className="h-4 w-4" />
                Windows Setup (.exe)
              </a>
            </div>

            <div className="mt-8 grid grid-cols-2 gap-3 border-t border-slate-200 pt-6 sm:grid-cols-4">
              {[
                ['Ed25519 Signed', 'Hardware-locked anti-crack licensing'],
                ['AES-256 Backups', 'Local .cosmobak + cloud vault'],
                ['GSTR-1 & E-Way', 'Direct JSON compliance export'],
                ['Zero Cloud Lock-in', 'Run offline desktop anytime'],
              ].map(([t, s]) => (
                <div key={t}>
                  <div className="text-xs font-extrabold text-slate-900">{t}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{s}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Product Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-2xl shadow-indigo-950/10">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <div className="text-xs font-bold text-indigo-600">LIVE WORKSPACE PREVIEW</div>
                  <div className="text-base font-extrabold text-slate-900">
                    Billing &bull; Inventory &bull; Accounts
                  </div>
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
                  100% GST Ready
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-slate-50 p-3.5">
                  <div className="text-[11px] text-slate-500">Today&apos;s POS + GST Sales</div>
                  <div className="mt-1 text-xl font-extrabold text-slate-900">₹1,48,920</div>
                  <div className="text-[10px] font-semibold text-emerald-600">UPI QR &amp; Cash synced</div>
                </div>
                <div className="rounded-2xl bg-slate-50 p-3.5">
                  <div className="text-[11px] text-slate-500">Outstanding Receivables</div>
                  <div className="mt-1 text-xl font-extrabold text-slate-900">₹3,24,500</div>
                  <div className="text-[10px] font-semibold text-indigo-600">1-click WhatsApp ledger</div>
                </div>
              </div>
              <div className="mt-4 space-y-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-4 text-xs">
                <div className="flex items-center justify-between font-bold text-slate-700">
                  <span>Included Core Tools</span>
                  <span className="text-indigo-600">All-in-One Suite</span>
                </div>
                {[
                  'Quotations → Sales Orders → Tax Invoice in 1 click',
                  'Delivery Challans with Vehicle, LR & E-Way Bill',
                  'Smart Industry Fields (Pharma / Garments / Electronics)',
                  'Bank Statement CSV Reconciliation & GST ITC Expenses',
                ].map((line) => (
                  <div key={line} className="flex items-center gap-2 text-[11px] text-slate-600">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>{line}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Industry Switcher */}
      <section id="industries" className="border-y border-slate-200 bg-white py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <span className="text-xs font-extrabold uppercase tracking-widest text-indigo-600">
              Smart Industry Presets
            </span>
            <h2 className="mt-2 text-3xl font-extrabold text-slate-900">
              Adapts to your trade — zero unnecessary clutter
            </h2>
            <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-600">
              Select your business category once. Garment sizes never appear in a medical store, and
              batch expiry never clutters a mobile showroom.
            </p>
          </div>

          <div className="mt-8 flex flex-wrap justify-center gap-2">
            {INDUSTRY_SHOWCASES.map((ind) => (
              <button
                key={ind.id}
                type="button"
                onClick={() => setActiveIndustry(ind.id)}
                className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                  activeIndustry === ind.id
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {ind.label}
              </button>
            ))}
          </div>

          <div className="mx-auto mt-6 max-w-4xl rounded-3xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 to-white p-7 shadow-sm">
            <h3 className="text-xl font-extrabold text-slate-900">{selectedIndustry.headline}</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {selectedIndustry.bullets.map((b) => (
                <div key={b} className="rounded-2xl border border-white bg-white/90 p-4 text-xs text-slate-700 shadow-sm">
                  <Check className="mb-2 h-4 w-4 text-indigo-600" />
                  {b}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Pricing Plans */}
      <section id="pricing" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="text-xs font-extrabold uppercase tracking-widest text-indigo-600">
              Transparent Licensing
            </span>
            <h2 className="mt-1 text-3xl font-extrabold text-slate-900">
              Choose Offline Desktop, Cloud SaaS, or Hybrid
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Add optional B2B GSTIN at checkout. 18% GST &amp; instant invoice included.
            </p>
          </div>

          <div className="inline-flex w-fit rounded-xl border border-slate-300 bg-white p-1">
            {(['MONTHLY', 'YEARLY', 'PERPETUAL'] as PriceCycle[]).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setCycle(value)}
                className={`rounded-lg px-4 py-2 text-xs font-bold transition ${
                  cycle === value ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cycleLabels[value]}
              </button>
            ))}
          </div>
        </div>

        {storefrontError ? (
          <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-700">
            {storefrontError}
          </div>
        ) : (
          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            {plans.map((plan) => {
              const price = priceFor(plan, cycle);
              const featured = plan.planTier === 'HYBRID';
              return (
                <article
                  key={plan.planTier}
                  className={`flex flex-col rounded-3xl border p-7 transition ${
                    featured
                      ? 'border-indigo-500 bg-slate-950 text-white shadow-2xl shadow-indigo-950/20'
                      : 'border-slate-200 bg-white text-slate-900 shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-bold uppercase ${featured ? 'text-indigo-300' : 'text-indigo-600'}`}>
                      {planBadges[plan.planTier]}
                    </span>
                    {plan.offerLabel && (
                      <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-950">
                        {plan.offerLabel}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-3 text-2xl font-extrabold">{plan.title}</h3>
                  <p className={`mt-1.5 min-h-[38px] text-xs ${featured ? 'text-slate-300' : 'text-slate-600'}`}>
                    {plan.description}
                  </p>

                  <div className="my-6 border-y border-current/15 py-5">
                    <div className="flex items-baseline gap-2">
                      <span className="text-4xl font-extrabold">{formatPrice(price.current)}</span>
                      {price.current > 0 && (
                        <span className={`text-xs ${featured ? 'text-slate-300' : 'text-slate-500'}`}>
                          / {cycleLabels[cycle].toLowerCase()} + GST
                        </span>
                      )}
                    </div>
                    {price.regular > price.current && (
                      <div className="mt-1 text-xs text-emerald-400">
                        <s>₹{price.regular.toLocaleString('en-IN')}</s> Limited Offer
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5 flex-1">
                    <div className="text-xs font-bold">
                      Up to {plan.maxUsers} Staff Users &bull; {plan.maxDevices} PCs/Devices
                    </div>
                    {plan.features.map((f) => (
                      <div key={f} className="flex items-start gap-2 text-xs opacity-90">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                        <span>{f}</span>
                      </div>
                    ))}
                  </div>

                  <Link
                    href={`/purchase?plan=${plan.planTier}&cycle=${cycle}`}
                    className={`mt-7 inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-bold transition ${
                      featured
                        ? 'bg-indigo-500 text-white hover:bg-indigo-400'
                        : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    Buy {plan.title} License
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Module Add-On Rates */}
      <section id="modules" className="border-t border-slate-200 bg-slate-50/70 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-widest text-indigo-600">
                <Layers className="h-3.5 w-3.5" /> Modular ERP Rates
              </span>
              <h2 className="mt-1 text-2xl font-extrabold text-slate-900">
                Individual Module Add-on Pricing ({cycleLabels[cycle]})
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Customize your workspace at checkout or unlock specific modules anytime.
              </p>
            </div>
            <Link href="/purchase" className="text-xs font-bold text-indigo-600 hover:underline">
              Configure &amp; Buy Modules →
            </Link>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {WEB_SIDEBAR_GROUPS.map((group) => {
              const items = WEB_SIDEBAR_ITEMS.filter((i) => i.group === group.key);
              return (
                <div key={group.key} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 border-b border-slate-100 pb-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    {group.label}
                  </div>
                  <div className="space-y-2 text-xs">
                    {items.map((item) => {
                      const rate = storefront?.moduleRates?.find((r) => r.moduleKey === item.key);
                      if (rate && !rate.isActive) return null;
                      const amt =
                        cycle === 'MONTHLY'
                          ? rate?.monthlyPrice ?? 0
                          : cycle === 'YEARLY'
                            ? rate?.yearlyPrice ?? 0
                            : rate?.perpetualPrice ?? 0;
                      return (
                        <div key={item.key} className="flex items-center justify-between">
                          <span className="text-slate-700">{item.label}</span>
                          <span className="font-bold text-slate-900">
                            {amt > 0 ? `₹${amt.toLocaleString('en-IN')}` : 'Included'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Downloads Section */}
      <section id="downloads" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-indigo-200 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-8 text-white shadow-xl sm:p-10">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <h2 className="text-2xl font-extrabold sm:text-3xl">
                Download D.G.Yard One for Desktop &amp; Mobile
              </h2>
              <p className="mt-2 text-sm text-slate-300">
                Run 100% locally on Windows 10/11 PCs with offline backups, or sync your field sales team
                on Android. Activate any time using your signed license key or `.cosmolicense` file.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                {storefront?.config.windowsDownloadUrl ? (
                  <a
                    href={storefront.config.windowsDownloadUrl}
                    className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-xs font-extrabold text-slate-900 hover:bg-slate-100"
                  >
                    <Monitor className="h-4 w-4 text-indigo-600" />
                    Download Windows Setup (.exe)
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowTrialModal(true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-xs font-extrabold text-slate-900"
                  >
                    <Monitor className="h-4 w-4 text-indigo-600" />
                    Request Windows Setup (.exe)
                  </button>
                )}
                {storefront?.config.androidDownloadUrl && (
                  <a
                    href={storefront.config.androidDownloadUrl}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-xs font-bold text-white hover:bg-white/20"
                  >
                    <Smartphone className="h-4 w-4" />
                    Download Android APK
                  </a>
                )}
                <Link
                  href="/activate"
                  className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/40 bg-indigo-500/20 px-5 py-3 text-xs font-bold text-indigo-100 hover:bg-indigo-500/30"
                >
                  <KeyRound className="h-4 w-4" />
                  Activate License Key
                </Link>
              </div>
            </div>
            <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-5 text-xs lg:col-span-5">
              <div className="flex items-center gap-2 font-bold text-indigo-200">
                <ShieldCheck className="h-4 w-4" /> Commercial Security Guarantee
              </div>
              <p className="text-slate-300">
                Every license is cryptographically signed with Ed25519 keys. Customer data stays
                strictly isolated in your own tenant workspace or encrypted local data directory.
              </p>
              <div className="pt-1 text-[11px] text-slate-400">
                Need help migrating from another software? Call{' '}
                <a href={`tel:${supportPhone}`} className="font-bold text-white underline">
                  {supportPhone}
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white px-4 py-8 text-xs text-slate-600 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <img src="/cosmotrack-logo.png" alt="D.G.Yard One" className="h-7 w-7 rounded-lg" />
            <span className="font-bold text-slate-900">D.G.Yard One</span>
            <span>&bull; Universal Business ERP</span>
          </div>
          <div className="flex flex-wrap gap-5 font-semibold">
            <Link href="/purchase" className="hover:text-indigo-600">Buy License</Link>
            <Link href="/orders/track" className="hover:text-indigo-600">Track Order / Invoice</Link>
            <Link href="/activate" className="hover:text-indigo-600">Activate Key</Link>
            <Link href="/login" className="hover:text-indigo-600">Customer Login</Link>
            <Link href="/portal" className="hover:text-indigo-600">License Portal</Link>
          </div>
        </div>
      </footer>

      {/* 7-Day Free Trial Modal */}
      {showTrialModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Start 7-Day Free Trial
                </h3>
                <p className="text-xs text-slate-500">
                  Instant isolated workspace + 7-day signed trial license key
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowTrialModal(false);
                  setTrialResult(null);
                  setTrialError(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {trialResult ? (
              <div className="mt-4 space-y-3 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
                  <strong>{trialResult.businessName}</strong> is ready! Valid for 7 days.
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Your Trial License Key
                  </div>
                  <div className="mt-1 font-mono text-sm font-extrabold text-indigo-700">
                    {trialResult.licenseKey}
                  </div>
                </div>
                <Link
                  href="/login"
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  Sign In Now <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ) : (
              <form onSubmit={handleStartTrial} className="mt-4 space-y-3 text-xs">
                {trialError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
                    {trialError}
                  </div>
                )}
                <input
                  required
                  value={trialForm.customerName}
                  onChange={(e) => setTrialForm((p) => ({ ...p, customerName: e.target.value }))}
                  placeholder="Your Full Name *"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5"
                />
                <input
                  required
                  value={trialForm.companyName}
                  onChange={(e) => setTrialForm((p) => ({ ...p, companyName: e.target.value }))}
                  placeholder="Company / Shop Name *"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    value={trialForm.customerMobile}
                    onChange={(e) => setTrialForm((p) => ({ ...p, customerMobile: e.target.value }))}
                    placeholder="Mobile Number *"
                    className="rounded-xl border border-slate-300 px-3 py-2.5"
                  />
                  <input
                    required
                    type="email"
                    value={trialForm.customerEmail}
                    onChange={(e) => setTrialForm((p) => ({ ...p, customerEmail: e.target.value }))}
                    placeholder="Email Address *"
                    className="rounded-xl border border-slate-300 px-3 py-2.5"
                  />
                </div>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={trialForm.password}
                  onChange={(e) => setTrialForm((p) => ({ ...p, password: e.target.value }))}
                  placeholder="Create Password (min 6 chars) *"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5"
                />
                <select
                  value={trialForm.planTier}
                  onChange={(e) =>
                    setTrialForm((p) => ({ ...p, planTier: e.target.value as LicensePlanTier }))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 font-semibold"
                >
                  <option value="CLOUD">Cloud SaaS Edition (Web + Mobile + PC)</option>
                  <option value="HYBRID">Hybrid Pro Edition (Offline + Cloud Sync)</option>
                  <option value="OFFLINE">Offline Desktop Edition</option>
                </select>
                <button
                  type="submit"
                  disabled={trialBusy}
                  className="w-full rounded-xl bg-indigo-600 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {trialBusy ? 'Creating Trial Workspace...' : 'Create Free 7-Day Trial'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
