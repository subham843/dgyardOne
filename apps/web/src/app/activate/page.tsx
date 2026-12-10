'use client';

import React, { useEffect, useState } from 'react';
import { Building2, KeyRound, Lock, Mail, Phone, ShieldCheck, User } from 'lucide-react';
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
  const [success, setSuccess] = useState<string | null>(null);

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
    setSuccess(null);
    try {
      let machineFingerprint: string | null = null;
      const desktopLicense = typeof window !== 'undefined'
        ? window.dgyardDesktop?.license
        : undefined;
      if (desktopLicense) {
        machineFingerprint = await desktopLicense.getHardwareCode();
      }
      await apiFetch('/licensing/activate-customer', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          machineFingerprint,
          deviceName: desktopLicense ? 'D.G.Yard One Desktop' : 'Web Portal',
          platform: desktopLicense ? 'desktop' : 'web',
        }),
      });
      setSuccess('License activated. You can now sign in to D.G.Yard One.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'License activation failed');
    } finally {
      setBusy(false);
    }
  }

  const fieldClass =
    'w-full rounded-xl border border-slate-700 bg-slate-950 py-3 pl-10 pr-3 text-sm text-white outline-none focus:border-indigo-500';

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10 text-slate-100">
      <div className="w-full max-w-lg rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-black">Activate D.G.Yard One</h1>
          <p className="mt-1 text-xs text-slate-400">
            Enter the license received on your email to create your account and company workspace.
          </p>
        </div>
        {error && (
          <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-300">
            {error}
          </div>
        )}
        {success && (
          <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
            {success}{' '}
            <a className="underline" href="/login">
              Sign in
            </a>
          </div>
        )}
        <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
          <label className="relative block sm:col-span-2">
            <KeyRound className="absolute left-3 top-3.5 h-4 w-4 text-slate-500" />
            <input required value={form.licenseKey} onChange={(e) => setForm({ ...form, licenseKey: e.target.value })}
              placeholder="License Key" className={fieldClass} />
          </label>
          <label className="relative block sm:col-span-2">
            <Mail className="absolute left-3 top-3.5 h-4 w-4 text-slate-500" />
            <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="Licensed Email" className={fieldClass} />
          </label>
          <label className="relative block">
            <User className="absolute left-3 top-3.5 h-4 w-4 text-slate-500" />
            <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder="Your Full Name" className={fieldClass} />
          </label>
          <label className="relative block">
            <Phone className="absolute left-3 top-3.5 h-4 w-4 text-slate-500" />
            <input required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })}
              placeholder="Mobile / Login ID" className={fieldClass} />
          </label>
          <label className="relative block sm:col-span-2">
            <Building2 className="absolute left-3 top-3.5 h-4 w-4 text-slate-500" />
            <input required value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              placeholder="Company Name" className={fieldClass} />
          </label>
          <label className="relative block sm:col-span-2">
            <Lock className="absolute left-3 top-3.5 h-4 w-4 text-slate-500" />
            <input required type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Create Password (min 6 characters)" className={fieldClass} />
          </label>
          <button type="submit" disabled={busy}
            className="sm:col-span-2 mt-2 rounded-xl bg-indigo-600 py-3 text-sm font-black text-white hover:bg-indigo-500 disabled:opacity-50">
            {busy ? 'Activating...' : 'Activate & Create Workspace'}
          </button>
        </form>
      </div>
    </main>
  );
}
