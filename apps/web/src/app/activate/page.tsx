'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { StorefrontFooter, StorefrontHeader } from '@/components/storefront-chrome';
import { apiFetch } from '@/lib/api-client';

export default function CustomerActivationPage() {
  const [form, setForm] = useState({
    licenseKey: '',
    email: '',
    fullName: '',
    mobile: '',
    password: '',
    companyName: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setForm((current) => ({
      ...current,
      licenseKey: query.get('licenseKey') || current.licenseKey,
      email: query.get('email') || current.email,
    }));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(false);
    try {
      let machineFingerprint: string | null = null;
      const desktopLicense =
        typeof window !== 'undefined' ? window.dgyardDesktop?.license : undefined;
      if (desktopLicense) {
        machineFingerprint = await desktopLicense.getHardwareCode();
      }
      await apiFetch('/licensing/activate-customer', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          machineFingerprint,
          deviceName: desktopLicense ? 'D.G.Yard One Desktop' : 'Web Browser',
          platform: desktopLicense ? 'desktop' : 'web',
        }),
      });
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation failed');
    } finally {
      setBusy(false);
    }
  }

  const fieldClass =
    'w-full rounded-2xl border border-slate-200 bg-[#F5F5F7]/70 py-3 pl-10 pr-3.5 text-sm font-medium text-[#1D1D1F] placeholder:text-slate-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10';

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F5F7] text-[#1D1D1F]">
      <StorefrontHeader />

      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-lg rounded-[28px] border border-slate-200/80 bg-white p-7 shadow-[0_24px_60px_-24px_rgba(15,23,42,0.12)] sm:p-9">
          <div className="mb-7 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1D1D1F] text-white shadow-sm">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-2xl font-bold tracking-tight text-[#1D1D1F]">
              Activate Your Product Key
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              Enter your product key and business details to set up your account.
            </p>
          </div>

          {error && (
            <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-center text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {success ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#1D1D1F]">Account Ready</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Your product key is activated. Sign in with your mobile or email to start billing.
                </p>
              </div>
              <Link
                href="/login"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1D1D1F] py-3.5 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                Sign In Now <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="grid gap-3.5 sm:grid-cols-2">
              <label className="relative block sm:col-span-2">
                <KeyRound className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  required
                  value={form.licenseKey}
                  onChange={(e) => setForm({ ...form, licenseKey: e.target.value.toUpperCase() })}
                  placeholder="Product Key (e.g. DGY1-...)"
                  className={fieldClass}
                />
              </label>

              <label className="relative block sm:col-span-2">
                <Mail className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  required
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="Registered Email Address"
                  className={fieldClass}
                />
              </label>

              <label className="relative block">
                <User className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Your Name"
                  className={fieldClass}
                />
              </label>

              <label className="relative block">
                <Phone className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  required
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  placeholder="Mobile Number"
                  className={fieldClass}
                />
              </label>

              <label className="relative block sm:col-span-2">
                <Building2 className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  required
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  placeholder="Business / Shop Name"
                  className={fieldClass}
                />
              </label>

              <label className="relative block sm:col-span-2">
                <Lock className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  required
                  type="password"
                  minLength={6}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="Create Password (min 6 characters)"
                  className={fieldClass}
                />
              </label>

              <button
                type="submit"
                disabled={busy}
                className="sm:col-span-2 mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1D1D1F] py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
              >
                {busy ? 'Activating...' : 'Activate & Create Account'}
                {!busy && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>
          )}
        </div>
      </main>

      <StorefrontFooter />
    </div>
  );
}
