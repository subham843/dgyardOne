'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileSpreadsheet,
  HardDrive,
  KeyRound,
  Layers,
  Monitor,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  WEB_SIDEBAR_GROUPS,
  WEB_SIDEBAR_ITEMS,
  type LicensePlanTier,
} from '@dgyard/shared';
import { StorefrontFooter, StorefrontHeader } from '@/components/storefront-chrome';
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
  OFFLINE: 'Works Offline on PC',
  CLOUD: 'Web + Android App',
  HYBRID: 'Most Popular • Complete Suite',
};

const INDUSTRY_SHOWCASES = [
  {
    id: 'pharma',
    label: 'Pharmacy & Cosmetics',
    headline: 'Batch numbers, expiry dates & unit conversion built in.',
    activeFields: ['Batch Number', 'Mfg & Expiry Date', 'Earliest-Expiry Pick', 'MRP & Strip/Box Unit'],
    hiddenFields: ['Garment Size/Color', 'IMEI / Serial No.'],
    bullets: [
      'Automatic earliest-expiry batch selection on every sales bill',
      'Strip, box, and piece multi-unit conversion with MRP and GST',
      'Keeps irrelevant garment sizes and IMEI fields hidden automatically',
    ],
  },
  {
    id: 'apparel',
    label: 'Apparel & Footwear',
    headline: 'Size, color, style options & barcode stickers.',
    activeFields: ['Size & Color Matrix', 'Brand & Style Catalog', 'Barcode Stickers', 'Counter POS Billing'],
    hiddenFields: ['Medicine Batch No.', 'IMEI / Serial No.'],
    bullets: [
      'Print thermal or A4 barcode labels offline for every garment or shoe',
      'Track sizes and colors clearly across bills, returns, and challans',
      'Fast counter POS billing with Cash, UPI QR, and card support',
    ],
  },
  {
    id: 'electronics',
    label: 'Mobiles & Electronics',
    headline: 'IMEI / serial number tracking & warranty months per item.',
    activeFields: ['IMEI / Serial Numbers', 'Warranty Months', 'B2B GST Invoices', 'Customer Tier Rates'],
    hiddenFields: ['Expiry Dates', 'Garment Size Matrix'],
    bullets: [
      'Record serial or IMEI numbers on purchase bills, sales, and challans',
      'Print warranty duration automatically on customer invoices',
      'Ready-to-upload GST and E-Way bill reports in one click',
    ],
  },
  {
    id: 'manufacturing',
    label: 'Manufacturing & Assembly',
    headline: 'Product recipes & raw-to-finished batch production.',
    activeFields: ['Product Recipes', 'Finished Batch Runs', 'Godown Transfers', 'Profit & Loss'],
    hiddenFields: ['Retail Counter Add-ons'],
    bullets: [
      'Save raw material quantities needed for each finished product',
      '1-click production entry updates raw and finished stock automatically',
      'Complete financial year closing, balance sheet, and ledgers',
    ],
  },
] as const;

const CAPABILITY_PILLARS = [
  {
    icon: HardDrive,
    title: 'Works Offline on Windows',
    desc: 'Run separate company folders right on your PC with encrypted backups and custom storage locations.',
    tone: 'from-indigo-500/15 to-violet-500/10 text-indigo-700 border-indigo-200/80',
  },
  {
    icon: Layers,
    title: 'Simple Screens for Your Trade',
    desc: 'Pick your business type once — medicine batches never clutter a garment store, and vice versa.',
    tone: 'from-sky-500/15 to-cyan-500/10 text-sky-700 border-sky-200/80',
  },
  {
    icon: FileSpreadsheet,
    title: 'Easy Accounts & Import',
    desc: 'Customer-wise rates, Excel/CSV bulk upload, bank match, and clean year-end closing.',
    tone: 'from-emerald-500/15 to-teal-500/10 text-emerald-700 border-emerald-200/80',
  },
  {
    icon: ShieldCheck,
    title: 'Protected Product Keys',
    desc: 'Verified offline and online keys locked safely to your authorized computers and mobile devices.',
    tone: 'from-amber-500/15 to-orange-500/10 text-amber-700 border-amber-200/80',
  },
];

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

const DEFAULT_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.dgyard.erp';

function GooglePlayBadgeIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="#34A853" d="M3.6 2.3a1.6 1.6 0 0 0-.6 1.3v16.8c0 .5.2 1 .6 1.3l.1.1 9.4-9.4v-.2L3.7 2.2l-.1.1Z" />
      <path fill="#FBBC04" d="m16.2 15.5-3.1-3.1v-.2l3.1-3.1.1.1 3.7 2.1c1 .6 1 1.6 0 2.2l-3.7 2.1-.1-.1Z" />
      <path fill="#EA4335" d="m16.3 15.4-3.2-3.2-9.5 9.5c.4.4 1 .4 1.7 0l11-6.3Z" />
      <path fill="#4285F4" d="M16.3 8.6 5.3 2.3c-.7-.4-1.3-.4-1.7 0l9.5 9.5 3.2-3.2Z" />
    </svg>
  );
}

export default function HomePage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [isDesktopShell, setIsDesktopShell] = useState(false);

  const [storefront, setStorefront] = useState<StorefrontResponse | null>(null);
  const [storefrontError, setStorefrontError] = useState<string | null>(null);
  const [cycle, setCycle] = useState<PriceCycle>('YEARLY');
  const [activeIndustry, setActiveIndustry] = useState<string>('pharma');
  const [showMobileModal, setShowMobileModal] = useState(false);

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
  const [copiedTrialKey, setCopiedTrialKey] = useState(false);
  const [trialResult, setTrialResult] = useState<{
    businessName: string;
    licenseKey: string;
    signedToken: string;
    expiresAt: string | null;
    email: string;
  } | null>(null);

  // Desktop .exe opens directly into workspace/login, never sales storefront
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
  const whatsappPhoneRaw = (storefront?.config.whatsappPhone || supportPhone).replace(/\D/g, '');
  const whatsappIntl = whatsappPhoneRaw.length === 10 ? `91${whatsappPhoneRaw}` : whatsappPhoneRaw;
  const androidDownloadUrl = storefront?.config.androidDownloadUrl?.trim() || null;
  const playStoreUrl = storefront?.config.playStoreUrl?.trim() || DEFAULT_PLAY_STORE_URL;
  const whatsappApkUrl = `https://wa.me/${whatsappIntl}?text=${encodeURIComponent(
    'Hi, please share the latest D.G.Yard One Android Mobile App (.apk) download link.',
  )}`;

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

  function openTrialWithTier(tier: LicensePlanTier) {
    setTrialForm((prev) => ({ ...prev, planTier: tier }));
    setTrialError(null);
    setTrialResult(null);
    setShowTrialModal(true);
  }

  if (isDesktopShell) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-semibold text-slate-600">
        Opening D.G.Yard One Desktop Workspace...
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#FBFBFD] text-[#1D1D1F]">
      <StorefrontHeader onStartTrial={() => openTrialWithTier('HYBRID')} />

      {/* Hero Section */}
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-12 sm:px-6 lg:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1 text-[12px] font-medium text-slate-600 shadow-sm">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Windows PC &bull; Web Browser &bull; Android App
            </div>

            <h1 className="mt-5 text-4xl font-bold tracking-tight text-[#1D1D1F] sm:text-5xl lg:text-[52px] lg:leading-[1.08]">
              Simple Billing, Stock &amp; Accounts for{' '}
              <span className="text-indigo-600">Every Business.</span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Work offline on your Windows computer, sync branches online, and take orders from
              your phone — all in one clean, easy-to-use app.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => openTrialWithTier('HYBRID')}
                className="inline-flex items-center gap-2 rounded-full bg-[#1D1D1F] px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
              >
                Start 7-Day Free Trial <ArrowRight className="h-4 w-4" />
              </button>
              <a
                href="#pricing"
                className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-[#1D1D1F] transition hover:bg-slate-50"
              >
                See Plans &amp; Pricing
              </a>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5 text-xs">
              {androidDownloadUrl ? (
                <a
                  href={androidDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 font-semibold text-indigo-700 transition hover:bg-indigo-100"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  Download Mobile App (.apk)
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowMobileModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 font-semibold text-indigo-700 transition hover:bg-indigo-100"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  Download Mobile App (.apk)
                </button>
              )}
              <a
                href={playStoreUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50"
              >
                <GooglePlayBadgeIcon className="h-3.5 w-3.5" />
                Google Play Store
              </a>
              <a
                href="#downloads"
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 font-semibold text-slate-600 transition hover:text-[#1D1D1F]"
              >
                <Monitor className="h-3.5 w-3.5" />
                Windows (.exe)
              </a>
            </div>

            <div className="mt-9 grid grid-cols-3 gap-4 border-t border-slate-200/80 pt-6 text-xs">
              <div>
                <div className="text-lg font-bold text-[#1D1D1F]">100% Private</div>
                <div className="text-slate-500">Separate data per company</div>
              </div>
              <div>
                <div className="text-lg font-bold text-[#1D1D1F]">Works Offline</div>
                <div className="text-slate-500">Bill even without internet</div>
              </div>
              <div>
                <div className="text-lg font-bold text-[#1D1D1F]">All-in-One</div>
                <div className="text-slate-500">GST, Stock, Ledger &amp; Staff</div>
              </div>
            </div>
          </div>

          {/* Clean Apple-style Showcase Card */}
          <div className="relative lg:col-span-6">
            <div className="overflow-hidden rounded-[28px] border border-slate-200/80 bg-white p-6 shadow-[0_24px_60px_-24px_rgba(15,23,42,0.12)]">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  </div>
                  <span className="text-xs font-semibold text-slate-500">
                    D.G.Yard One &bull; Business Workspace
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Offline + Cloud Ready
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-[#F5F5F7] p-3.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Fast Billing
                  </div>
                  <div className="mt-1 text-xl font-bold text-[#1D1D1F]">1.4s</div>
                  <div className="text-[11px] text-slate-500">Barcode + GST Bill</div>
                </div>
                <div className="rounded-2xl bg-[#F5F5F7] p-3.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Party Rates
                  </div>
                  <div className="mt-1 text-xl font-bold text-[#1D1D1F]">Auto</div>
                  <div className="text-[11px] text-slate-500">Last rate &amp; price list</div>
                </div>
                <div className="rounded-2xl bg-[#F5F5F7] p-3.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Safe Backup
                  </div>
                  <div className="mt-1 text-xl font-bold text-[#1D1D1F]">Locked</div>
                  <div className="text-[11px] text-slate-500">Encrypted Backups</div>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-slate-100 bg-[#F5F5F7]/70 p-4">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span className="inline-flex items-center gap-1.5">
                    <BarChart3 className="h-4 w-4 text-indigo-600" />
                    Included Tools
                  </span>
                  <span className="text-[11px] text-slate-500">Keyboard Shortcuts Ready</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] font-medium text-slate-700 sm:grid-cols-3">
                  {[
                    'Sales & POS Bills',
                    'Purchase Bills',
                    'Estimates & Challans',
                    'GST Reports',
                    'Barcode Stickers',
                    'Day Book & Ledger',
                  ].map((tag) => (
                    <div
                      key={tag}
                      className="flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-2.5 py-1.5"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span className="truncate">{tag}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capability Pillars */}
      <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITY_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-[24px] border border-slate-200/80 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
              >
                <div
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-2xl border bg-gradient-to-br ${item.tone}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-sm font-bold text-[#1D1D1F]">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Industry Switcher */}
      <section id="industries" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="rounded-[30px] border border-slate-200/80 bg-white p-6 shadow-sm sm:p-10">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] px-3 py-1 text-[11px] font-semibold text-slate-700">
              <Cpu className="h-3.5 w-3.5 text-indigo-600" /> Built for Every Business
            </span>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-[#1D1D1F] sm:text-3xl">
              Shows Only What Your Shop Needs
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              Pick your business type once — extra fields stay neatly hidden.
            </p>
          </div>

          <div className="mt-7 flex flex-wrap justify-center gap-2">
            {INDUSTRY_SHOWCASES.map((item) => {
              const selected = item.id === activeIndustry;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveIndustry(item.id)}
                  className={`relative rounded-2xl px-4 py-2.5 text-xs font-bold transition-colors ${
                    selected ? 'text-white' : 'bg-slate-100/80 text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="industryTab"
                      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                      className="absolute inset-0 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 shadow-md"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={selectedIndustry.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25 }}
              className="mt-8 grid items-center gap-6 rounded-3xl border border-slate-200/80 bg-gradient-to-br from-slate-50/80 to-indigo-50/40 p-6 lg:grid-cols-12"
            >
              <div className="lg:col-span-7">
                <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-600">
                  {selectedIndustry.label} Mode
                </div>
                <h3 className="mt-1.5 text-xl font-extrabold text-slate-900">
                  {selectedIndustry.headline}
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm text-slate-700">
                  {selectedIndustry.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-sm lg:col-span-5">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                    Enabled Fields
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedIndustry.activeFields.map((f) => (
                      <span
                        key={f}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800"
                      >
                        ✓ {f}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="border-t border-slate-100 pt-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Automatically Hidden
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedIndustry.hiddenFields.map((f) => (
                      <span
                        key={f}
                        className="rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 font-medium text-slate-500 line-through"
                      >
                        {f}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      {/* Pricing Section */}
      <section id="pricing" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] px-3 py-1 text-[11px] font-semibold text-slate-700">
            Simple Pricing
          </span>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-[#1D1D1F] sm:text-4xl">
            Pick Offline PC, Cloud Sync, or Both
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            Choose Monthly, Yearly, or One-Time payment anytime.
          </p>

          <div className="mt-7 inline-flex rounded-full border border-slate-200 bg-white p-1 shadow-sm">
            {(['MONTHLY', 'YEARLY', 'PERPETUAL'] as const).map((item) => {
              const active = cycle === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => setCycle(item)}
                  className={`relative rounded-full px-5 py-2 text-xs font-semibold transition-colors ${
                    active ? 'text-white' : 'text-slate-600 hover:text-[#1D1D1F]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="billingCyclePill"
                      transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-[#1D1D1F] shadow-sm"
                    />
                  )}
                  <span className="relative z-10">{cycleLabels[item]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {storefrontError && (
          <div className="mx-auto mt-6 max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-center text-xs font-semibold text-amber-800">
            {storefrontError}
          </div>
        )}

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {plans.map((plan) => {
            const p = priceFor(plan, cycle);
            const hasDiscount = p.regular > p.current && p.current > 0;
            const isHybrid = plan.planTier === 'HYBRID';
            return (
              <div
                key={plan.id}
                className={`relative flex flex-col justify-between rounded-[28px] border p-7 transition-shadow ${
                  isHybrid
                    ? 'border-indigo-400 bg-white shadow-[0_20px_50px_-20px_rgba(79,70,229,0.22)] ring-1 ring-indigo-500/20'
                    : 'border-slate-200/80 bg-white shadow-sm hover:shadow-md'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex rounded-full px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider ${
                        isHybrid
                          ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {planBadges[plan.planTier]}
                    </span>
                    <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                      {plan.maxUsers} Users &bull; {plan.maxDevices} PCs
                    </span>
                  </div>

                  <h3 className="mt-4 text-xl font-black text-slate-950">{plan.title}</h3>
                  {plan.description && (
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{plan.description}</p>
                  )}

                  <div className="mt-5 flex items-baseline gap-2.5">
                    <AnimatePresence mode="wait">
                      <motion.span
                        key={`${plan.id}-${cycle}`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18 }}
                        className="text-4xl font-black tracking-tight text-slate-950"
                      >
                        {formatPrice(p.current)}
                      </motion.span>
                    </AnimatePresence>
                    {hasDiscount && (
                      <span className="text-sm font-bold text-slate-400 line-through">
                        {formatPrice(p.regular)}
                      </span>
                    )}
                    <span className="text-xs font-semibold text-slate-500">
                      / {cycleLabels[cycle].toLowerCase()}
                    </span>
                  </div>

                  <div className="mt-6 space-y-2.5 border-t border-slate-100 pt-5 text-xs text-slate-700">
                    {plan.features.map((feat) => (
                      <div key={feat} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        <span>{feat}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-7 space-y-2.5">
                  <Link
                    href={`/purchase?plan=${plan.planTier}&cycle=${cycle}`}
                    className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-xs font-extrabold transition ${
                      isHybrid
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-lg hover:from-indigo-500 hover:to-violet-500'
                        : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    Buy {plan.title} <ArrowRight className="h-4 w-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => openTrialWithTier(plan.planTier)}
                    className="w-full rounded-full border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Try Free for 7 Days
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Module Rate Catalog */}
      <section id="modules" className="border-y border-slate-200/80 bg-[#F5F5F7] py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                <Layers className="h-3.5 w-3.5" /> Add Only What You Use
              </span>
              <h2 className="mt-1 text-2xl font-bold text-[#1D1D1F] sm:text-3xl">
                Extra Add-On Rates ({cycleLabels[cycle]})
              </h2>
            </div>
            <Link
              href={`/purchase?cycle=${cycle}`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline"
            >
              Build Your Plan <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {WEB_SIDEBAR_GROUPS.map((group) => {
              const items = WEB_SIDEBAR_ITEMS.filter((i) => i.group === group.key);
              return (
                <div
                  key={group.key}
                  className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm"
                >
                  <div className="mb-3 border-b border-slate-100 pb-2.5 text-xs font-extrabold uppercase tracking-wide text-slate-800">
                    {group.label}
                  </div>
                  <div className="space-y-2.5 text-xs">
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
                        <div key={item.key} className="flex items-center justify-between gap-2">
                          <span className="text-slate-600">{item.label}</span>
                          <span
                            className={`font-bold ${
                              amt > 0 ? 'text-slate-900' : 'text-emerald-700'
                            }`}
                          >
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
      <section id="downloads" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="relative overflow-hidden rounded-[32px] bg-[#1D1D1F] p-8 text-white shadow-xl sm:p-12">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold text-slate-200">
                <Download className="h-3.5 w-3.5" /> Windows PC &amp; Android Ready
              </div>
              <h2 className="mt-3 text-2xl font-bold tracking-tight sm:text-4xl">
                Download D.G.Yard One
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                Install the Windows desktop app for offline billing and safe backups, or connect
                your field team using the Android app.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                {storefront?.config.windowsDownloadUrl ? (
                  <a
                    href={storefront.config.windowsDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-xs font-semibold text-[#1D1D1F] transition hover:bg-slate-100"
                  >
                    <Monitor className="h-4 w-4 text-indigo-600" />
                    Download for Windows (.exe)
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => openTrialWithTier('OFFLINE')}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-xs font-semibold text-[#1D1D1F] transition hover:bg-slate-100"
                  >
                    <Monitor className="h-4 w-4 text-indigo-600" />
                    Get Windows App (.exe)
                  </button>
                )}
                {androidDownloadUrl ? (
                  <a
                    href={androidDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-indigo-500 px-5 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-400"
                  >
                    <Smartphone className="h-4 w-4" />
                    Download Mobile App (.apk)
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowMobileModal(true)}
                    className="inline-flex items-center gap-2 rounded-full bg-indigo-500 px-5 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-400"
                  >
                    <Smartphone className="h-4 w-4" />
                    Download Mobile App (.apk)
                  </button>
                )}
                <a
                  href={playStoreUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2.5 rounded-full border border-white/25 bg-black/50 px-5 py-2.5 text-left text-white transition hover:bg-white/15"
                >
                  <GooglePlayBadgeIcon className="h-5 w-5 shrink-0" />
                  <span className="leading-tight">
                    <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-300">
                      Get it on
                    </span>
                    <span className="block text-xs font-bold text-white">Google Play</span>
                  </span>
                </a>
                <Link
                  href="/activate"
                  className="inline-flex items-center gap-2 rounded-full border border-white/25 px-5 py-3 text-xs font-semibold text-white transition hover:bg-white/10"
                >
                  <KeyRound className="h-4 w-4" />
                  Activate Key
                </Link>
              </div>
            </div>
            <div className="space-y-3 rounded-3xl border border-white/15 bg-white/5 p-6 text-xs lg:col-span-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldCheck className="h-5 w-5 text-emerald-400" /> Safe &amp; Private Data
              </div>
              <p className="leading-relaxed text-slate-300">
                Every business account keeps its own private records, whether stored on your PC or
                in the cloud.
              </p>
              <div className="border-t border-white/10 pt-3 text-[11px] text-slate-300">
                Setup &amp; support helpline:{' '}
                <a href={`tel:${supportPhone}`} className="font-semibold text-white underline">
                  {supportPhone}
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <StorefrontFooter />

      {/* Mobile App Download Modal (when direct APK URL is not configured yet) */}
      <AnimatePresence>
        {showMobileModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">
                    D.G.Yard One Android App
                  </h3>
                  <p className="text-xs text-slate-500">
                    Install via Google Play Store or request the direct APK installer.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMobileModal(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3">
                <a
                  href={playStoreUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-between rounded-2xl bg-[#1D1D1F] px-4 py-3.5 text-white transition hover:bg-slate-800"
                >
                  <div className="flex items-center gap-3">
                    <GooglePlayBadgeIcon className="h-6 w-6 shrink-0" />
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                        Get it on
                      </div>
                      <div className="text-sm font-bold">Google Play Store</div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-300" />
                </a>

                <a
                  href={whatsappApkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-emerald-900 transition hover:bg-emerald-100"
                >
                  <div className="flex items-center gap-3">
                    <Download className="h-5 w-5 text-emerald-600" />
                    <div>
                      <div className="text-xs font-bold">Get Latest Direct APK via WhatsApp</div>
                      <div className="text-[11px] text-emerald-700">
                        Instant installer link on WhatsApp ({supportPhone})
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-emerald-700" />
                </a>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 7-Day Free Trial Modal */}
      <AnimatePresence>
        {showTrialModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              className="w-full max-w-md rounded-3xl border border-white/80 bg-white p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Start 7-Day Free Trial
                  </h3>
                  <p className="text-xs text-slate-500">
                    Instant isolated workspace + signed 7-day license key
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowTrialModal(false);
                    setTrialResult(null);
                    setTrialError(null);
                    setCopiedTrialKey(false);
                  }}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {trialResult ? (
                <div className="mt-4 space-y-3 text-xs">
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-800">
                    <strong>{trialResult.businessName}</strong> workspace is live! Valid for 7 days.
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase text-slate-500">
                        Your Trial License Key
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(trialResult.licenseKey);
                          setCopiedTrialKey(true);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedTrialKey ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div className="mt-1 font-mono text-sm font-extrabold text-indigo-700">
                      {trialResult.licenseKey}
                    </div>
                  </div>
                  <Link
                    href="/login"
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3.5 text-xs font-extrabold text-white shadow-lg"
                  >
                    Sign In to Workspace <ArrowRight className="h-4 w-4" />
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
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                  <input
                    required
                    value={trialForm.companyName}
                    onChange={(e) => setTrialForm((p) => ({ ...p, companyName: e.target.value }))}
                    placeholder="Company / Shop Name *"
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      required
                      value={trialForm.customerMobile}
                      onChange={(e) => setTrialForm((p) => ({ ...p, customerMobile: e.target.value }))}
                      placeholder="Mobile Number *"
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                    <input
                      required
                      type="email"
                      value={trialForm.customerEmail}
                      onChange={(e) => setTrialForm((p) => ({ ...p, customerEmail: e.target.value }))}
                      placeholder="Email Address *"
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <input
                    required
                    type="password"
                    minLength={6}
                    value={trialForm.password}
                    onChange={(e) => setTrialForm((p) => ({ ...p, password: e.target.value }))}
                    placeholder="Create Password (min 6 chars) *"
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                  <select
                    value={trialForm.planTier}
                    onChange={(e) =>
                      setTrialForm((p) => ({ ...p, planTier: e.target.value as LicensePlanTier }))
                    }
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 font-semibold focus:border-indigo-500 focus:bg-white focus:outline-none"
                  >
                    <option value="CLOUD">Cloud SaaS Edition (Web + Mobile + PC)</option>
                    <option value="HYBRID">Hybrid Pro Edition (Offline + Cloud Sync)</option>
                    <option value="OFFLINE">Offline Desktop Edition</option>
                  </select>
                  <button
                    type="submit"
                    disabled={trialBusy}
                    className="w-full rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3.5 font-extrabold text-white shadow-lg transition hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50"
                  >
                    {trialBusy ? 'Creating Trial Workspace...' : 'Create Free 7-Day Trial'}
                  </button>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
