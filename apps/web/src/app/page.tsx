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
  Menu,
  Monitor,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
  Zap,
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
  OFFLINE: 'Desktop Offline Vault',
  CLOUD: 'Cloud Web + Mobile',
  HYBRID: 'Most Popular • Complete Suite',
};

const INDUSTRY_SHOWCASES = [
  {
    id: 'pharma',
    label: 'Pharmacy & Cosmetics',
    headline: 'Batch, Mfg/Expiry, FEFO & Salt Composition built in.',
    activeFields: ['Batch Number', 'Mfg & Expiry Date', 'FEFO Auto-Pick', 'MRP & Strip/Box UOM'],
    hiddenFields: ['Garment Size/Color', 'IMEI / Serial No.'],
    bullets: [
      'Automatic earliest-expiry (FEFO) batch deduction on every sales invoice',
      'Strip / Box / Piece multi-unit conversion with MRP & GST compliance',
      'Adaptive screens keep irrelevant garment sizes and IMEI boxes completely hidden',
    ],
  },
  {
    id: 'apparel',
    label: 'Apparel & Footwear',
    headline: 'Size, Color, Style variants & thermal barcode stickers.',
    activeFields: ['Size & Color Matrix', 'Style / Brand Catalog', 'Thermal Barcode Labels', 'POS Express Billing'],
    hiddenFields: ['Medicine Batch No.', 'IMEI / Serial No.'],
    bullets: [
      'Print custom thermal or laser barcode labels offline for every garment or shoe',
      'Track Size / Shade / Style variants cleanly across bills, returns & challans',
      'Fast counter POS billing with Cash, UPI QR & split payment support',
    ],
  },
  {
    id: 'electronics',
    label: 'Mobiles & Electronics',
    headline: 'IMEI / Serial number tracking & warranty months per item.',
    activeFields: ['IMEI / Serial Numbers', 'Warranty Months', 'High-Value B2B GST', 'Customer Tier Rates'],
    hiddenFields: ['Expiry Dates', 'Garment Size Matrix'],
    bullets: [
      'Capture serial / IMEI numbers on Purchase Bills, Sales Invoices & Challans',
      'Warranty validity printed automatically on customer GST tax invoices',
      'E-Way Bill JSON & GSTR-1 portal-ready accounting exports',
    ],
  },
  {
    id: 'manufacturing',
    label: 'Manufacturing & Assembly',
    headline: 'Bill of Materials (BOM) formulas & batch production runs.',
    activeFields: ['BOM Formulas', 'Raw-to-Finished Runs', 'Multi-Godown Transfers', 'Double-Entry P&L'],
    hiddenFields: ['Retail Counter Add-ons'],
    bullets: [
      'Define raw material formulas & standard yield per production batch',
      '1-click production run deducts raw stock and adds finished goods automatically',
      'Complete Financial Year closing, Trial Balance, P&L & Balance Sheet',
    ],
  },
] as const;

const CAPABILITY_PILLARS = [
  {
    icon: HardDrive,
    title: 'Multi-Company PC Vaults',
    desc: 'Create unlimited isolated local company folders on Windows with AES-256 encrypted backups and custom data paths.',
    tone: 'from-indigo-500/15 to-violet-500/10 text-indigo-700 border-indigo-200/80',
  },
  {
    icon: Layers,
    title: 'Adaptive Business Screens',
    desc: 'Switch business profile once — medical batch/expiry stays away from garment stores, and vice-versa.',
    tone: 'from-sky-500/15 to-cyan-500/10 text-sky-700 border-sky-200/80',
  },
  {
    icon: FileSpreadsheet,
    title: 'Pro Accounting & Bulk Import',
    desc: 'Customer tier price lists, CSV bulk import wizards, bank reconciliation, and automated Fiscal Year closing.',
    tone: 'from-emerald-500/15 to-teal-500/10 text-emerald-700 border-emerald-200/80',
  },
  {
    icon: ShieldCheck,
    title: 'Tamper-Proof Licensing',
    desc: 'Ed25519 cryptographically signed offline & cloud license keys bound cleanly to authorized devices.',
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
    <main className="relative min-h-screen overflow-x-clip bg-gradient-to-br from-[#F7F9FF] via-white to-[#FDF2F8]/50 text-slate-900">
      {/* Ambient Background Glow */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <motion.div
          animate={{ x: [0, 30, 0], y: [0, 20, 0], scale: [1, 1.07, 1] }}
          transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -top-40 -left-32 h-[540px] w-[540px] rounded-full bg-indigo-200/40 blur-[130px]"
        />
        <motion.div
          animate={{ x: [0, -35, 0], y: [0, -20, 0], scale: [1, 1.09, 1] }}
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut', delay: 2 }}
          className="absolute top-1/3 -right-40 h-[520px] w-[520px] rounded-full bg-fuchsia-200/35 blur-[130px]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:28px_28px] opacity-30"
        />
      </div>

      {/* Top Announcement Strip */}
      <div className="relative z-40 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-950 px-4 py-2.5 text-center text-xs font-medium text-slate-200">
        <span>
          Universal GST Billing, Offline Desktop Vault, Cloud Sync &amp; Field Mobile App — Built for Every Business
        </span>
        <button
          type="button"
          onClick={() => openTrialWithTier('HYBRID')}
          className="ml-3 inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 px-3 py-0.5 text-[11px] font-bold text-white shadow-sm transition-transform hover:scale-105"
        >
          <Sparkles className="h-3 w-3" />
          Start 7-Day Free Trial
        </button>
      </div>

      {/* Frosted Glass Navbar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/80 backdrop-blur-2xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="group flex items-center gap-2.5">
            <motion.img
              whileHover={{ rotate: -4, scale: 1.05 }}
              transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              src="/cosmotrack-logo.png"
              alt="D.G.Yard One"
              className="h-9 w-9 rounded-xl shadow-sm ring-1 ring-indigo-100"
            />
            <div>
              <div className="text-base font-extrabold tracking-tight text-slate-900">
                D.G.Yard One
              </div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                Universal Business ERP
              </div>
            </div>
          </Link>

          <nav className="hidden items-center gap-7 text-xs font-semibold text-slate-600 md:flex">
            <a href="#industries" className="transition-colors hover:text-indigo-600">Industries</a>
            <a href="#pricing" className="transition-colors hover:text-indigo-600">Editions &amp; Pricing</a>
            <a href="#modules" className="transition-colors hover:text-indigo-600">Add-on Modules</a>
            <a href="#downloads" className="transition-colors hover:text-indigo-600">Downloads</a>
            <Link href="/orders/track" className="transition-colors hover:text-indigo-600">Track Order &amp; Invoice</Link>
            <Link href="/activate" className="transition-colors hover:text-indigo-600">Activate Key</Link>
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            <Link
              href={user ? '/dashboard' : '/login'}
              className="rounded-xl border border-slate-200 bg-white/80 px-4 py-2 text-xs font-bold text-slate-700 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50/50"
            >
              {user ? 'Open Workspace' : 'Customer Login'}
            </Link>
            <Link
              href="/purchase"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-[0_8px_20px_-6px_rgba(79,70,229,0.5)] transition hover:from-indigo-500 hover:to-violet-500"
            >
              Buy License <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((p) => !p)}
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 md:hidden"
            aria-label="Toggle Menu"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        <AnimatePresence>
          {menuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden border-t border-slate-200 bg-white/95 px-4 py-4 text-sm font-semibold md:hidden"
            >
              <div className="space-y-3">
                <a href="#industries" onClick={() => setMenuOpen(false)} className="block text-slate-700">Industries</a>
                <a href="#pricing" onClick={() => setMenuOpen(false)} className="block text-slate-700">Editions &amp; Pricing</a>
                <a href="#modules" onClick={() => setMenuOpen(false)} className="block text-slate-700">Add-on Modules</a>
                <a href="#downloads" onClick={() => setMenuOpen(false)} className="block text-slate-700">Downloads</a>
                <Link href="/orders/track" className="block text-slate-700">Track Order &amp; Invoice</Link>
                <Link href="/activate" className="block text-slate-700">Activate Key</Link>
                <div className="flex gap-2 pt-2">
                  <Link href={user ? '/dashboard' : '/login'} className="flex-1 rounded-xl border border-slate-300 py-2.5 text-center text-xs font-bold">
                    {user ? 'Workspace' : 'Login'}
                  </Link>
                  <Link href="/purchase" className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-center text-xs font-bold text-white">
                    Buy License
                  </Link>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Hero Section */}
      <section className="mx-auto max-w-7xl px-4 pb-16 pt-12 sm:px-6 lg:px-8 lg:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="inline-flex items-center gap-2 rounded-full border border-indigo-200/80 bg-white/90 px-3.5 py-1.5 text-[11px] font-bold text-indigo-700 shadow-sm backdrop-blur-md"
            >
              <Zap className="h-3.5 w-3.5 fill-indigo-600 text-indigo-600" />
              One Platform &bull; Offline PC Vault + Cloud Sync + Android App
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.08 }}
              className="mt-5 text-4xl font-black tracking-tight text-slate-950 sm:text-5xl lg:text-[54px] lg:leading-[1.08]"
            >
              Billing, Inventory &amp; Accounting Built to{' '}
              <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 bg-clip-text text-transparent">
                Scale Every Trade.
              </span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.16 }}
              className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg"
            >
              Run 100% locally inside isolated multi-company folders on Windows, or connect your
              branches and field staff with real-time cloud sync — complete with GST invoices,
              customer tier price lists, payroll, and Financial Year closing.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.24 }}
              className="mt-8 flex flex-wrap items-center gap-3.5"
            >
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.98 }}
                type="button"
                onClick={() => openTrialWithTier('HYBRID')}
                className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-[0_14px_30px_-8px_rgba(79,70,229,0.55)]"
              >
                Start 7-Day Free Trial <ArrowRight className="h-4 w-4" />
              </motion.button>
              <a
                href="#pricing"
                className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/90 px-6 py-3.5 text-sm font-bold text-slate-800 shadow-sm backdrop-blur-md transition hover:border-indigo-200 hover:bg-indigo-50/50"
              >
                Compare Editions
              </a>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.32 }}
              className="mt-8 grid grid-cols-3 gap-4 border-t border-slate-200/80 pt-6 text-xs"
            >
              <div>
                <div className="text-lg font-black text-slate-900">100% Isolated</div>
                <div className="text-slate-500">Multi-tenant &amp; local vaults</div>
              </div>
              <div>
                <div className="text-lg font-black text-slate-900">Ed25519 Signed</div>
                <div className="text-slate-500">Tamper-proof licensing</div>
              </div>
              <div>
                <div className="text-lg font-black text-slate-900">All-in-One</div>
                <div className="text-slate-500">POS, GST, BOM &amp; Ledger</div>
              </div>
            </motion.div>
          </div>

          {/* Interactive Glass Command Card Showcase */}
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.6, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="relative lg:col-span-6"
          >
            <div className="absolute -inset-4 rounded-[36px] bg-gradient-to-tr from-indigo-400/25 via-violet-400/20 to-pink-300/25 blur-2xl" />
            <motion.div
              whileHover={{ y: -4 }}
              transition={{ type: 'spring', stiffness: 250, damping: 24 }}
              className="relative overflow-hidden rounded-[30px] border border-white/90 bg-white/85 p-5 shadow-[0_30px_80px_-20px_rgba(79,70,229,0.28)] backdrop-blur-2xl sm:p-6"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  </div>
                  <span className="text-xs font-bold text-slate-500">
                    D.G.Yard One Command Suite &bull; FY 2026-27
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  Offline + Cloud Synced
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/80 to-white p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                    Fast Billing
                  </div>
                  <div className="mt-1 text-xl font-black text-slate-900">1.4s</div>
                  <div className="text-[11px] text-slate-500">Barcode + GST Invoice</div>
                </div>
                <div className="rounded-2xl border border-violet-100 bg-gradient-to-br from-violet-50/80 to-white p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-violet-600">
                    Price Tiers
                  </div>
                  <div className="mt-1 text-xl font-black text-slate-900">Auto</div>
                  <div className="text-[11px] text-slate-500">Party-Wise Rate Sync</div>
                </div>
                <div className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50/80 to-white p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">
                    Vault Backup
                  </div>
                  <div className="mt-1 text-xl font-black text-slate-900">AES-256</div>
                  <div className="text-[11px] text-slate-500">Encrypted `.cosmobak`</div>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50/90 p-4">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <span className="inline-flex items-center gap-1.5">
                    <BarChart3 className="h-4 w-4 text-indigo-600" />
                    Unified Modules Inside One License
                  </span>
                  <span className="text-[11px] text-indigo-600">Keyboard-First UX</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] font-semibold text-slate-600 sm:grid-cols-3">
                  {[
                    'F8 Sales Voucher',
                    'F9 Purchase Bill',
                    'Tier Price Lists',
                    'GST GSTR-1 JSON',
                    'Thermal Barcodes',
                    'FY Closing Engine',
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
            </motion.div>
          </motion.div>
        </div>
      </section>

      {/* Capability Pillars */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITY_PILLARS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.title}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.4, delay: idx * 0.07 }}
                whileHover={{ y: -4 }}
                className="rounded-3xl border border-slate-200/80 bg-white/85 p-5 shadow-sm backdrop-blur-xl transition-shadow hover:shadow-lg"
              >
                <div
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-2xl border bg-gradient-to-br ${item.tone}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-sm font-extrabold text-slate-900">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Adaptive Industry Switcher */}
      <section id="industries" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="rounded-[34px] border border-slate-200/80 bg-white/80 p-6 shadow-[0_20px_60px_-24px_rgba(15,23,42,0.12)] backdrop-blur-2xl sm:p-10">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-indigo-700">
              <Cpu className="h-3.5 w-3.5" /> Industry-Adaptive Engine
            </span>
            <h2 className="mt-3 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
              Tailors Every Screen to Your Exact Trade
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Select your business category once — only the fields your team actually uses stay visible.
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

      {/* Editions & Pricing Matrix */}
      <section id="pricing" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-violet-700">
            Transparent Licensing
          </span>
          <h2 className="mt-3 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
            Choose Offline Desktop, Cloud Sync, or Hybrid Pro
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Switch between Monthly, Yearly, or One-Time Lifetime ownership any time.
          </p>

          <div className="mt-7 inline-flex rounded-2xl border border-slate-200/90 bg-white/90 p-1.5 shadow-sm backdrop-blur-md">
            {(['MONTHLY', 'YEARLY', 'PERPETUAL'] as const).map((item) => {
              const active = cycle === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => setCycle(item)}
                  className={`relative rounded-xl px-5 py-2 text-xs font-extrabold transition-colors ${
                    active ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="billingCyclePill"
                      transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 shadow-sm"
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
          {plans.map((plan, idx) => {
            const p = priceFor(plan, cycle);
            const hasDiscount = p.regular > p.current && p.current > 0;
            const isHybrid = plan.planTier === 'HYBRID';
            return (
              <motion.div
                key={plan.id}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.45, delay: idx * 0.08 }}
                whileHover={{ y: -6 }}
                className={`relative flex flex-col justify-between rounded-[30px] border p-7 transition-shadow ${
                  isHybrid
                    ? 'border-indigo-400/90 bg-gradient-to-b from-indigo-50/70 via-white to-white shadow-[0_24px_70px_-18px_rgba(79,70,229,0.28)]'
                    : 'border-slate-200/90 bg-white/90 shadow-sm hover:shadow-xl'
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
                    className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                  >
                    Try Free for 7 Days
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Module Rate Catalog */}
      <section id="modules" className="border-y border-slate-200/80 bg-white/70 py-16 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-600">
                <Layers className="h-3.5 w-3.5" /> Pay Only For What You Activate
              </span>
              <h2 className="mt-1 text-2xl font-black text-slate-950 sm:text-3xl">
                Module-Wise Add-On Rates ({cycleLabels[cycle]})
              </h2>
            </div>
            <Link
              href={`/purchase?cycle=${cycle}`}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-600 hover:underline"
            >
              Configure Custom License <ArrowRight className="h-3.5 w-3.5" />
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
      <section id="downloads" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-[34px] border border-indigo-200/50 bg-gradient-to-br from-slate-950 via-indigo-950 to-violet-950 p-8 text-white shadow-2xl sm:p-12">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-bold text-indigo-200">
                <Download className="h-3.5 w-3.5" /> Windows PC &amp; Android Ready
              </div>
              <h2 className="mt-3 text-2xl font-black sm:text-4xl">
                Download D.G.Yard One for Desktop &amp; Mobile
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                Install the Windows Desktop Vault for offline multi-company billing &amp; encrypted
                `.cosmobak` backups, or connect field staff via the Android APK.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                {storefront?.config.windowsDownloadUrl ? (
                  <a
                    href={storefront.config.windowsDownloadUrl}
                    className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3.5 text-xs font-extrabold text-slate-950 shadow-lg transition hover:bg-slate-100"
                  >
                    <Monitor className="h-4 w-4 text-indigo-600" />
                    Download Windows Setup (.exe)
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => openTrialWithTier('OFFLINE')}
                    className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3.5 text-xs font-extrabold text-slate-950 shadow-lg"
                  >
                    <Monitor className="h-4 w-4 text-indigo-600" />
                    Request Windows Setup (.exe)
                  </button>
                )}
                {storefront?.config.androidDownloadUrl && (
                  <a
                    href={storefront.config.androidDownloadUrl}
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-5 py-3.5 text-xs font-bold text-white transition hover:bg-white/20"
                  >
                    <Smartphone className="h-4 w-4" />
                    Download Android APK
                  </a>
                )}
                <Link
                  href="/activate"
                  className="inline-flex items-center gap-2 rounded-2xl border border-indigo-400/40 bg-indigo-500/25 px-5 py-3.5 text-xs font-bold text-indigo-100 transition hover:bg-indigo-500/35"
                >
                  <KeyRound className="h-4 w-4" />
                  Activate License Key
                </Link>
              </div>
            </div>
            <div className="space-y-3 rounded-3xl border border-white/15 bg-white/5 p-6 text-xs backdrop-blur-md lg:col-span-5">
              <div className="flex items-center gap-2 text-sm font-extrabold text-indigo-200">
                <ShieldCheck className="h-5 w-5" /> Commercial Security Guarantee
              </div>
              <p className="leading-relaxed text-slate-300">
                Every license is cryptographically signed with Ed25519 keys. Your business records
                stay isolated in your dedicated workspace or encrypted local PC vault.
              </p>
              <div className="border-t border-white/10 pt-3 text-[11px] text-slate-300">
                Onboarding &amp; CSV data migration support:{' '}
                <a href={`tel:${supportPhone}`} className="font-extrabold text-white underline">
                  {supportPhone}
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white/90 px-4 py-8 text-xs text-slate-600 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <img src="/cosmotrack-logo.png" alt="D.G.Yard One" className="h-7 w-7 rounded-lg" />
            <span className="font-extrabold text-slate-900">D.G.Yard One</span>
            <span>&bull; Universal Business ERP Suite</span>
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
    </main>
  );
}
