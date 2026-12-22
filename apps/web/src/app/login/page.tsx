'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  Check,
  Eye,
  EyeOff,
  FolderOpen,
  HardDrive,
  Lock,
  Plus,
  ShieldCheck,
  User,
} from 'lucide-react';
import { DesktopWindowButtons, useIsDesktopMode } from '@/components/desktop-chrome';
import {
  INDUSTRY_PRESETS,
  INDUSTRY_PROFILES,
  type IndustryProfileCode,
} from '@dgyard/shared';
import { useAuth } from '@/lib/auth-context';
import { withBasePath } from '@/lib/base-path';
import { resetLocalBrowserCacheAndRehydrate } from '@/lib/local-db';
import { createDesktopOfflineCompany } from '@/lib/offline-company';
import type { DesktopCompanyEntry } from '@/types/desktop';

export default function LoginPage() {
  const { login, activateOfflineSession } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isDesktopMode = useIsDesktopMode();
  const [isDesktop, setIsDesktop] = useState(false);
  const [companies, setCompanies] = useState<DesktopCompanyEntry[]>([]);
  const [activeCompanyId, setActiveCompanyId] = useState('default');
  const [hardwareCode, setHardwareCode] = useState('');
  const [showCreateOffline, setShowCreateOffline] = useState(false);

  const [offlineForm, setOfflineForm] = useState({
    companyName: '',
    gstin: '',
    city: '',
    industryType: 'GENERAL_TRADING' as IndustryProfileCode,
    adminName: '',
    adminMobile: '',
    adminPassword: '',
  });

  useEffect(() => {
    const dc = typeof window !== 'undefined' ? window.dgyardDesktop?.dataCenter : undefined;
    if (!window.dgyardDesktop?.isDesktop || !dc) return;
    setIsDesktop(true);
    void dc
      .listCompanies()
      .then((state) => {
        setCompanies(state.companies || []);
        setActiveCompanyId(state.activeCompanyId || 'default');
      })
      .catch(() => {});
    void window.dgyardDesktop.license
      ?.getHardwareCode()
      .then((code) => setHardwareCode(code))
      .catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(identifier, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSwitchCompany(nextId: string) {
    const dc = window.dgyardDesktop?.dataCenter;
    if (!dc || nextId === activeCompanyId) return;
    setError(null);
    try {
      const res = await dc.switchCompany(nextId);
      setCompanies(res.companies || []);
      setActiveCompanyId(res.activeCompanyId || nextId);
      await resetLocalBrowserCacheAndRehydrate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch local company');
    }
  }

  async function handleCreateOfflineWorkspace(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { sessionUser } = await createDesktopOfflineCompany(offlineForm);
      await activateOfflineSession(sessionUser, '/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize offline company');
      setSubmitting(false);
    }
  }

  const activeCompany = companies.find((c) => c.id === activeCompanyId) || companies[0];

  if (isDesktopMode || isDesktop) {
    return (
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#E9EDF4] text-slate-900 select-none">
        {/* Frameless Apple-Style Launcher Titlebar */}
        <header className="desktop-drag-region flex h-10 shrink-0 items-center justify-between border-b border-slate-300/80 bg-[#F2F4F8]/95 pl-4 pr-0 backdrop-blur-2xl">
          <div className="flex items-center gap-2">
            <img
              src={withBasePath('/dgyard-one-logo.png')}
              alt="D.G.Yard One"
              className="h-5 w-5 rounded-md object-cover shadow-sm"
            />
            <span className="text-[12px] font-bold tracking-tight text-slate-900">
              D.G.Yard One
            </span>
            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
              Desktop Workstation
            </span>
          </div>
          <DesktopWindowButtons />
        </header>

        {/* Split-Pane Apple Pro Workstation Launch Studio */}
        <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
          <div className="grid w-full max-w-[860px] grid-cols-1 overflow-hidden rounded-[22px] border border-slate-300/85 bg-white shadow-[0_24px_70px_-18px_rgba(15,23,42,0.22)] md:grid-cols-12">
            {/* Left Pane: Local Company Vault Switcher */}
            <div className="flex flex-col justify-between border-b border-slate-200 bg-[#E8ECF3] p-6 md:col-span-5 md:border-b-0 md:border-r">
              <div>
                <div className="flex items-center gap-3">
                  <img
                    src={withBasePath('/dgyard-one-logo.png')}
                    alt="D.G.Yard One"
                    className="h-12 w-12 rounded-[14px] object-cover shadow-md ring-1 ring-black/10"
                  />
                  <div>
                    <h1 className="text-lg font-extrabold tracking-tight text-slate-950">
                      D.G.Yard One
                    </h1>
                    <p className="text-[11px] font-semibold text-[#0071E3]">
                      Universal ERP Software
                    </p>
                  </div>
                </div>

                <div className="mt-6">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                      Select Company Vault
                    </span>
                    <button
                      type="button"
                      onClick={() => void window.dgyardDesktop?.dataCenter?.openDataFolder()}
                      className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#0071E3] hover:underline"
                    >
                      <FolderOpen className="h-3 w-3" />
                      <span>Data Folder</span>
                    </button>
                  </div>

                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                    {companies.length > 0 ? (
                      companies.map((c) => {
                        const selected = c.id === activeCompanyId;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => void handleSwitchCompany(c.id)}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all ${
                              selected
                                ? 'border-[#0071E3] bg-[#0071E3] text-white shadow-sm'
                                : 'border-slate-300/75 bg-white/85 text-slate-800 hover:border-slate-400 hover:bg-white'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-bold">{c.name}</div>
                              <div
                                className={`truncate text-[10px] ${
                                  selected ? 'text-blue-100' : 'text-slate-500'
                                }`}
                              >
                                {c.city ? `${c.city} • ` : ''}
                                {c.mode === 'OFFLINE_LOCAL' ? 'Offline Vault' : 'Cloud + Local'}
                              </div>
                            </div>
                            {selected && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
                          </button>
                        );
                      })
                    ) : (
                      <div className="rounded-xl border border-slate-300/75 bg-white/80 px-3 py-2.5 text-xs font-medium text-slate-600">
                        Default Workstation Vault Ready
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setShowCreateOffline((prev) => !prev);
                    }}
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-sm hover:border-[#0071E3]/50 hover:text-[#0071E3]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>
                      {showCreateOffline ? 'Back to Operator Sign In' : 'New Offline Company'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="mt-6 space-y-1.5 border-t border-slate-300/80 pt-4 text-[10.5px] text-slate-600">
                <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0071E3]" />
                  <span>Encrypted Offline &amp; Cloud Sync</span>
                </div>
                {hardwareCode && (
                  <div className="font-mono text-[10px] text-slate-500">
                    Device ID: {hardwareCode}
                  </div>
                )}
              </div>
            </div>

            {/* Right Pane: Snow-White Sign-In Studio */}
            <div className="flex flex-col justify-center bg-white p-7 sm:p-8 md:col-span-7 select-text">
              <div className="mb-5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#0071E3]">
                  {showCreateOffline
                    ? 'Offline PC Setup'
                    : activeCompany?.name || 'Operator Authentication'}
                </div>
                <h2 className="mt-1 text-xl font-extrabold tracking-tight text-slate-950">
                  {showCreateOffline ? 'Create Local Company Vault' : 'Unlock Your Workstation'}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {showCreateOffline
                    ? 'Creates an isolated database folder directly on this computer with zero internet required.'
                    : 'Sign in with your Mobile, Email, or local Admin credentials.'}
                </p>
              </div>

              {error && (
                <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                  {error}
                </div>
              )}

              {showCreateOffline ? (
                <form onSubmit={handleCreateOfflineWorkspace} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={offlineForm.companyName}
                    onChange={(e) =>
                      setOfflineForm({ ...offlineForm, companyName: e.target.value })
                    }
                    placeholder="Company / Shop Name *"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={offlineForm.city}
                      onChange={(e) => setOfflineForm({ ...offlineForm, city: e.target.value })}
                      placeholder="City"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={offlineForm.gstin}
                      onChange={(e) => setOfflineForm({ ...offlineForm, gstin: e.target.value })}
                      placeholder="GSTIN (Optional)"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium uppercase text-slate-900 focus:outline-none"
                    />
                  </div>
                  <select
                    value={offlineForm.industryType}
                    onChange={(e) =>
                      setOfflineForm({
                        ...offlineForm,
                        industryType: e.target.value as IndustryProfileCode,
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none"
                  >
                    {INDUSTRY_PROFILES.map((code) => (
                      <option key={code} value={code}>
                        {INDUSTRY_PRESETS[code].label}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={offlineForm.adminName}
                      onChange={(e) =>
                        setOfflineForm({ ...offlineForm, adminName: e.target.value })
                      }
                      placeholder="Owner Name *"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:outline-none"
                    />
                    <input
                      type="text"
                      required
                      value={offlineForm.adminMobile}
                      onChange={(e) =>
                        setOfflineForm({ ...offlineForm, adminMobile: e.target.value })
                      }
                      placeholder="Login Mobile *"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:outline-none"
                    />
                  </div>
                  <input
                    type="password"
                    required
                    value={offlineForm.adminPassword}
                    onChange={(e) =>
                      setOfflineForm({ ...offlineForm, adminPassword: e.target.value })
                    }
                    placeholder="Local Password (min 4 chars) *"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0071E3] px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-[#0062C4] disabled:opacity-50"
                  >
                    <HardDrive className="h-4 w-4" />
                    <span>
                      {submitting ? 'Creating Vault...' : 'Create Offline Company & Open'}
                    </span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Operator Mobile / Email
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                        <User className="h-4 w-4" />
                      </span>
                      <input
                        type="text"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="Enter mobile number or email"
                        className="w-full rounded-xl border border-slate-300 bg-slate-50/60 py-3 pl-10 pr-4 text-sm font-medium text-slate-900 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Password
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                        <Lock className="h-4 w-4" />
                      </span>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full rounded-xl border border-slate-300 bg-slate-50/60 py-3 pl-10 pr-11 text-sm font-medium text-slate-900 focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-400 hover:text-[#0071E3]"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0071E3] px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-[#0062C4] disabled:opacity-50"
                  >
                    <span>{submitting ? 'Unlocking Workstation...' : 'Unlock Workstation'}</span>
                    {!submitting && <ArrowRight className="h-4 w-4" />}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10 text-slate-900"
      style={{
        backgroundColor: '#F4F7FF',
        backgroundImage:
          'radial-gradient(circle at 12% 14%, rgba(165, 180, 252, 0.42) 0%, transparent 46%), radial-gradient(circle at 88% 84%, rgba(249, 168, 212, 0.36) 0%, transparent 46%), radial-gradient(circle at 52% 38%, rgba(186, 230, 253, 0.44) 0%, transparent 48%), linear-gradient(135deg, #F4F7FF 0%, #EEF2FF 52%, #FFF1F7 100%)',
      }}
    >
      <div className="relative z-10 w-full max-w-[430px]">
        {/* Minimal Centered Light Brand Hero */}
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="relative mb-3.5">
            <div
              aria-hidden="true"
              className="absolute -inset-2 rounded-[26px] border border-indigo-200/70 bg-indigo-200/40"
            />
            <div className="relative rounded-[22px] border border-white bg-white p-1 shadow-[0_14px_30px_-8px_rgba(79,70,229,0.22)]">
              <img
                src={withBasePath('/dgyard-one-logo.png')}
                alt="D.G.Yard One"
                className="h-16 w-16 rounded-[18px] object-cover"
              />
            </div>
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            D.G.Yard One
          </h1>
          <span className="mt-1.5 inline-flex items-center rounded-full border border-indigo-200/80 bg-white px-3 py-0.5 text-[11px] font-semibold tracking-wide text-indigo-700 shadow-sm">
            Universal Business ERP Suite
          </span>
        </div>

        {/* Bright Frosted Light Card (Compositor-safe across all Windows Chrome GPUs) */}
        <div className="relative overflow-hidden rounded-[28px] border border-white bg-white/95 p-6 shadow-[0_24px_70px_-16px_rgba(79,70,229,0.22)] sm:p-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent"
          />

          {isDesktop && companies.length > 0 && (
            <div className="mb-4 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                  <Building2 className="h-3.5 w-3.5" />
                  Active PC Vault
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setShowCreateOffline((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 shadow-sm border border-indigo-200/70 hover:bg-indigo-50"
                >
                  <Plus className="h-3 w-3" />
                  {showCreateOffline ? 'Back to Sign In' : 'New Offline Company'}
                </button>
              </div>
              {companies.length > 1 ? (
                <select
                  value={activeCompanyId}
                  onChange={(e) => void handleSwitchCompany(e.target.value)}
                  className="w-full rounded-xl border border-indigo-200/80 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.city ? `(${c.city})` : ''} • {c.mode === 'OFFLINE_LOCAL' ? 'Offline' : 'Vault'}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="text-xs font-semibold text-slate-700 truncate">
                  {companies[0]?.name || 'Default Company Vault'}
                </div>
              )}
            </div>
          )}

          {error && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-4 rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-2.5 text-center text-xs font-semibold text-rose-700"
            >
              {error}
            </motion.div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {showCreateOffline ? (
              <motion.form
                key="offline-setup"
                initial={false}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                onSubmit={handleCreateOfflineWorkspace}
                className="space-y-3"
              >
                <div className="rounded-xl bg-emerald-50/90 border border-emerald-200 px-3 py-2 text-[11px] font-medium text-emerald-800">
                  Zero-internet setup: creates an isolated company database folder right on this PC.
                </div>
                <input
                  type="text"
                  required
                  value={offlineForm.companyName}
                  onChange={(e) => setOfflineForm({ ...offlineForm, companyName: e.target.value })}
                  placeholder="Company / Shop Name *"
                  className="w-full rounded-2xl border border-slate-200/90 bg-white/90 px-4 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={offlineForm.city}
                    onChange={(e) => setOfflineForm({ ...offlineForm, city: e.target.value })}
                    placeholder="City"
                    className="w-full rounded-2xl border border-slate-200/90 bg-white/90 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={offlineForm.gstin}
                    onChange={(e) => setOfflineForm({ ...offlineForm, gstin: e.target.value })}
                    placeholder="GSTIN (Optional)"
                    className="w-full rounded-2xl border border-slate-200/90 bg-white/90 px-3.5 py-2.5 text-sm font-medium uppercase text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <select
                  value={offlineForm.industryType}
                  onChange={(e) =>
                    setOfflineForm({
                      ...offlineForm,
                      industryType: e.target.value as IndustryProfileCode,
                    })
                  }
                  className="w-full rounded-2xl border border-slate-200/90 bg-white/90 px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                >
                  {INDUSTRY_PROFILES.map((code) => (
                    <option key={code} value={code}>
                      {INDUSTRY_PRESETS[code].label}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={offlineForm.adminName}
                    onChange={(e) => setOfflineForm({ ...offlineForm, adminName: e.target.value })}
                    placeholder="Owner Name *"
                    className="w-full rounded-2xl border border-slate-200/90 bg-white/90 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={offlineForm.adminMobile}
                    onChange={(e) => setOfflineForm({ ...offlineForm, adminMobile: e.target.value })}
                    placeholder="Login Mobile *"
                    className="w-full rounded-2xl border border-slate-200/90 bg-white/90 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <input
                  type="password"
                  required
                  value={offlineForm.adminPassword}
                  onChange={(e) => setOfflineForm({ ...offlineForm, adminPassword: e.target.value })}
                  placeholder="Local Password (min 4 chars) *"
                  className="w-full rounded-2xl border border-slate-200/90 bg-white/90 px-4 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
                <motion.button
                  type="submit"
                  disabled={submitting}
                  whileTap={{ scale: 0.985 }}
                  className="mt-1 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-3 text-sm font-bold text-white shadow-lg disabled:opacity-50"
                >
                  <HardDrive className="h-4 w-4" />
                  <span>{submitting ? 'Creating Vault...' : 'Create Offline Company & Launch'}</span>
                </motion.button>
              </motion.form>
            ) : (
              <motion.form
                key="standard-login"
                initial={false}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                transition={{ duration: 0.2 }}
                onSubmit={handleSubmit}
                className="space-y-4"
              >
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-slate-400">
                    <User className="h-4 w-4" />
                  </span>
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Mobile or Email"
                    className="w-full rounded-2xl border border-slate-200/90 bg-white/85 py-3.5 pl-11 pr-4 text-sm font-medium text-slate-900 placeholder:text-slate-400 transition-all focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/12"
                  />
                </div>

                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-slate-400">
                    <Lock className="h-4 w-4" />
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full rounded-2xl border border-slate-200/90 bg-white/85 py-3.5 pl-11 pr-12 text-sm font-medium text-slate-900 placeholder:text-slate-400 transition-all focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-400 hover:text-indigo-600"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                <motion.button
                  type="submit"
                  disabled={submitting}
                  whileTap={{ scale: 0.985 }}
                  whileHover={{ scale: 1.01 }}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 px-4 py-3.5 text-sm font-bold text-white shadow-[0_12px_28px_-6px_rgba(79,70,229,0.45)] transition-all hover:from-indigo-500 hover:via-violet-500 hover:to-purple-500 disabled:opacity-50"
                >
                  <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </motion.button>
              </motion.form>
            )}
          </AnimatePresence>
        </div>

        <div className="mt-5 flex items-center justify-center gap-2 text-[11px] font-medium text-slate-500">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          <span>{isDesktop ? 'Desktop Multi-Company & Cloud Ready' : 'Secure Cloud Workspace'}</span>
        </div>
      </div>
    </div>
  );
}
