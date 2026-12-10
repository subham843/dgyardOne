'use client';

import React, { useEffect, useState } from 'react';
import {
  BILLING_CYCLE_LABELS,
  PLAN_TIER_LABELS,
  type SubscriptionHealth,
} from '@dgyard/shared';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  LogOut,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import type { DesktopLicenseStatus } from '@/types/desktop';

export interface LicenseStatusResponse {
  businessId: string;
  businessName: string;
  subscription: SubscriptionHealth;
  limits: {
    maxUsers: number;
    activeUsers: number;
    maxDevices: number;
    activeDevices: number;
    cloudBackupEnabled: boolean;
  };
  activeLicense: {
    id: string;
    licenseKey: string;
    signedToken: string;
    planTier: string;
    billingCycle: string;
    status: string;
    activatedAt: string | null;
    expiresAt: string | null;
    boundFingerprint: string | null;
  } | null;
  devices: Array<{
    id: string;
    machineFingerprint: string;
    deviceName: string | null;
    platform: string | null;
    lastVerifiedAt: string;
  }>;
  publicKeyPem: string;
  serverUtc: string;
}

export function LicenseActivationPanel({
  businessName,
  onActivated,
}: {
  businessName: string;
  onActivated?: (status: LicenseStatusResponse | null, desktop?: DesktopLicenseStatus) => void;
}) {
  const [licenseInput, setLicenseInput] = useState('');
  const [hardwareCode, setHardwareCode] = useState<string | null>(null);
  const [desktopStatus, setDesktopStatus] = useState<DesktopLicenseStatus | null>(null);
  const [copiedHw, setCopiedHw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const lic = typeof window !== 'undefined' ? window.dgyardDesktop?.license : undefined;
    if (!lic) return;
    void lic.getHardwareCode().then(setHardwareCode).catch(() => {});
    void lic.getStatus().then(setDesktopStatus).catch(() => {});
  }, []);

  async function handleCopyHardware() {
    if (!hardwareCode) return;
    await navigator.clipboard.writeText(hardwareCode).catch(() => {});
    setCopiedHw(true);
    setTimeout(() => setCopiedHw(false), 1800);
  }

  async function handlePickLicenseFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = (await file.text()).trim();
    setLicenseInput(text);
  }

  async function handleActivate(e: React.FormEvent) {
    e.preventDefault();
    const clean = licenseInput.trim();
    if (!clean) {
      setError('Enter a license key (CTRK-...) or paste an offline .cosmolicense token.');
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);

    const desktopLic = typeof window !== 'undefined' ? window.dgyardDesktop?.license : undefined;

    try {
      // Try online activation first so cloud DB + hardware seats stay synchronized
      const res = await apiFetch<LicenseStatusResponse>('/licensing/activate', {
        method: 'POST',
        body: JSON.stringify({
          licenseKey: clean,
          machineFingerprint: hardwareCode,
          deviceName: desktopLic ? `D.G.Yard One Desktop (${window.dgyardDesktop?.platform})` : 'Web Portal',
          platform: desktopLic ? 'desktop' : 'web',
        }),
      });

      let latestDesktop: DesktopLicenseStatus | undefined;
      if (desktopLic && res.activeLicense?.signedToken) {
        await desktopLic.syncPublicKey(res.publicKeyPem);
        const offlineRes = await desktopLic.activateOffline(
          res.activeLicense.signedToken,
          res.publicKeyPem,
        );
        if (!offlineRes.ok) {
          throw new Error(offlineRes.error || 'Failed to save offline desktop license');
        }
        latestDesktop = offlineRes.status;
        setDesktopStatus(offlineRes.status ?? null);
      }

      setLicenseInput('');
      setSuccess(
        `License activated for ${res.businessName} (${PLAN_TIER_LABELS[res.subscription.planTier]} • ${BILLING_CYCLE_LABELS[res.subscription.billingCycle]}).`,
      );
      onActivated?.(res, latestDesktop);
    } catch (err) {
      // If offline on Desktop and user supplied a CTK1. signed offline token, activate locally
      if (desktopLic && clean.startsWith('CTK1.')) {
        try {
          const offlineRes = await desktopLic.activateOffline(clean);
          if (offlineRes.ok) {
            setDesktopStatus(offlineRes.status ?? null);
            setLicenseInput('');
            setSuccess('Offline hardware-locked license activated on this PC.');
            onActivated?.(null, offlineRes.status);
            setBusy(false);
            return;
          }
          setError(offlineRes.error || 'Offline license verification failed');
          setBusy(false);
          return;
        } catch (localErr) {
          setError(localErr instanceof Error ? localErr.message : 'Offline activation failed');
          setBusy(false);
          return;
        }
      }
      setError(err instanceof Error ? err.message : 'Failed to activate license');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {hardwareCode && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-indigo-950">This PC Hardware Request Code</div>
              <div className="mt-0.5 text-[11px] text-indigo-700">
                Send this code to D.G.Yard support to issue a hardware-locked license key for{' '}
                <span className="font-semibold">{businessName}</span>.
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyHardware()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 font-mono text-[11px] font-bold text-indigo-900 shadow-sm hover:bg-indigo-100"
            >
              <span>{hardwareCode}</span>
              <Copy className="h-3.5 w-3.5 text-indigo-600" />
              <span className="font-sans text-[10px] text-indigo-600">
                {copiedHw ? 'Copied' : 'Copy'}
              </span>
            </button>
          </div>
          {desktopStatus && (
            <div className="mt-2 flex items-center gap-2 text-[11px] text-indigo-800">
              <span className="font-semibold">Desktop Gate:</span>
              <span className="rounded bg-white px-1.5 py-0.5 font-mono font-bold">
                {desktopStatus.status}
              </span>
              {desktopStatus.reason && <span>• {desktopStatus.reason}</span>}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <form onSubmit={(e) => void handleActivate(e)} className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            License Key (CTRK-XXXX-...) or Signed Offline Token (.cosmolicense)
          </label>
          <textarea
            rows={3}
            value={licenseInput}
            onChange={(e) => setLicenseInput(e.target.value)}
            placeholder="Paste CTRK-XXXX-XXXX-XXXX-XXXX or CTK1.eyJ... offline license token"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Upload className="h-3.5 w-3.5 text-indigo-600" />
            <span>Load `.cosmolicense` File</span>
            <input
              type="file"
              accept=".cosmolicense,.lic,.txt"
              onChange={(e) => void handlePickLicenseFile(e)}
              className="hidden"
            />
          </label>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>{busy ? 'Verifying & Activating...' : 'Activate / Renew License'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export function LicenseGateOverlay({
  businessName,
  reasonTitle,
  reasonBody,
  onActivated,
  onSignOut,
}: {
  businessName: string;
  reasonTitle: string;
  reasonBody: string;
  onActivated: (status: LicenseStatusResponse | null, desktop?: DesktopLicenseStatus) => void;
  onSignOut: () => void;
}) {
  const [downloadingBackup, setDownloadingBackup] = useState(false);

  async function handleEmergencyBackup() {
    setDownloadingBackup(true);
    try {
      const data = await apiFetch<Record<string, unknown>>('/business/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dgyard-one-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore if user does not have backup permission or offline
    } finally {
      setDownloadingBackup(false);
    }
  }

  return (
    <div className="mx-auto my-8 max-w-2xl rounded-3xl border border-amber-200 bg-white/95 p-6 shadow-2xl shadow-slate-900/10 backdrop-blur-xl sm:p-8">
      <div className="flex items-start gap-3.5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <div>
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
            <AlertTriangle className="h-3 w-3" />
            License Verification Required
          </span>
          <h2 className="mt-2 text-xl font-extrabold tracking-tight text-slate-900">
            {reasonTitle}
          </h2>
          <p className="mt-1 text-sm text-slate-600">{reasonBody}</p>
        </div>
      </div>

      <div className="mt-6">
        <LicenseActivationPanel businessName={businessName} onActivated={onActivated} />
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs">
        <button
          type="button"
          disabled={downloadingBackup}
          onClick={() => void handleEmergencyBackup()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{downloadingBackup ? 'Exporting Backup...' : 'Download Data Backup (.json)'}</span>
        </button>

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );
}
