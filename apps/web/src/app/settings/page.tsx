'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BILLING_CYCLE_LABELS,
  INDUSTRY_PRESETS,
  INDUSTRY_PROFILES,
  PERMISSIONS,
  PLAN_TIER_LABELS,
  type IndustryProfileCode,
} from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { LicenseActivationPanel, type LicenseStatusResponse } from '@/components/license-gate';
import { SignaturePadModal } from '@/components/signature-pad-modal';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { resetLocalBrowserCacheAndRehydrate } from '@/lib/local-db';
import { createDesktopOfflineCompany } from '@/lib/offline-company';
import type { DesktopDataCenterInfo } from '@/types/desktop';
import {
  INVOICE_PAGE_SIZE_OPTIONS,
  PRINT_FORMAT_OPTIONS,
  parseStoredPageSize,
  serializePageSizeSetting,
  type InvoicePagePreset,
  type PrintFormatTemplate,
} from '@/lib/invoice-print';
import { setCachedApiGet } from '@/lib/offline-sync';

interface BusinessSettings {
  id: string;
  name: string;
  legalName: string | null;
  tagline: string | null;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pinCode: string | null;
  logoDataUrl: string | null;
  invoicePageSize: string;
  invoiceFooterNote: string | null;
  industryType: IndustryProfileCode;
  allowNegativeStock: boolean;
  enableBatchNumber: boolean;
  enableMfgDate: boolean;
  enableExpiryDate: boolean;
  enableVariantMatrix: boolean;
  enableSerialTracking: boolean;
  enableMultiUom: boolean;
  enableBomProduction: boolean;
  upiId: string | null;
  upiPayeeName: string | null;
  defaultTdsPercent: number;
  defaultTcsPercent: number;
  gstScheme?: 'REGULAR' | 'COMPOSITION' | 'UNREGISTERED';
  compositionRatePercent?: number;
  creditLimitMode?: 'WARN' | 'BLOCK';
  defaultDueDays?: number;
  overdueInterestPercent?: number;
  autoRemindEnabled?: boolean;
  einvoiceEnabled?: boolean;
  gstPortalGspProvider?: string | null;
  gstPortalUsername?: string | null;
  baseCurrency?: string;
  loyaltyPointsPer100?: number;
  loyaltyRedeemValue?: number;
  signatureDataUrl?: string | null;
  stampDataUrl?: string | null;
  paymentQrDataUrl?: string | null;
  digitalSignatureEnabled?: boolean;
  signatoryName?: string | null;
  signatoryDesignation?: string | null;
  defaultPrintFormat?: PrintFormatTemplate;
  workingHoursStart: string;
  workingHoursEnd: string;
  photoRetentionDays: number;
  branches: Array<{ id: string; code: string; name: string; isDefault: boolean }>;
  godowns: Array<{
    id: string;
    code: string;
    name: string;
    isDefault: boolean;
    branch: { name: string };
  }>;
}

interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  oldValues: unknown;
  newValues: unknown;
  ipAddress: string | null;
  createdAt: string;
  actorName: string;
  actorRole: string | null;
}

interface RestorePreview {
  mode: string;
  summary: {
    exportedAt: string | null;
    companies: number;
    units: number;
    chartOfAccounts: number;
    products: number;
    suppliers: number;
    dealers: number;
    salesInvoices: number;
    purchaseBills: number;
    journalEntries: number;
  };
  restored?: Record<string, number>;
}

type SettingsTab = 'general' | 'license' | 'backup' | 'audit';

export default function SettingsPage() {
  const { user, updateSessionSubscription, logout, activateOfflineSession } = useAuth();
  const canViewAudit = user?.permissions.includes(PERMISSIONS.AUDIT_LOGS_VIEW) ?? false;
  const canManage = user?.permissions.includes(PERMISSIONS.SETTINGS_MANAGE) ?? false;

  const [tab, setTab] = useState<SettingsTab>('general');
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatusResponse | null>(null);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [sigPadOpen, setSigPadOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditFilter, setAuditFilter] = useState('');

  const [backupBusy, setBackupBusy] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const [pendingBackupJson, setPendingBackupJson] = useState<Record<string, unknown> | null>(null);
  const [pendingEncryptedText, setPendingEncryptedText] = useState<string | null>(null);
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [desktopDataInfo, setDesktopDataInfo] = useState<DesktopDataCenterInfo | null>(null);
  const [showNewVaultForm, setShowNewVaultForm] = useState(false);
  const [newVaultBusy, setNewVaultBusy] = useState(false);
  const [newVaultForm, setNewVaultForm] = useState({
    companyName: '',
    gstin: '',
    city: '',
    industryType: 'GENERAL_TRADING' as IndustryProfileCode,
    adminName: '',
    adminMobile: '',
    adminPassword: '',
  });
  const [cloudBackups, setCloudBackups] = useState<
    Array<{
      id: string;
      label: string;
      note: string | null;
      sizeBytes: number;
      recordSummary: Record<string, unknown>;
      createdAt: string;
    }>
  >([]);
  const [cloudLabel, setCloudLabel] = useState('');
  const [cloudNote, setCloudNote] = useState('');

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const data = await apiFetch<BusinessSettings>('/business/settings');
      setSettings(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings');
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    if (!canViewAudit) return;
    try {
      const qs = auditFilter.trim()
        ? `?action=${encodeURIComponent(auditFilter.trim())}&limit=100`
        : '?limit=100';
      const rows = await apiFetch<AuditLogRow[]>(`/audit-logs${qs}`);
      setAuditLogs(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit logs');
    }
  }, [canViewAudit, auditFilter]);

  const loadLicenseStatus = useCallback(async () => {
    try {
      const lic = await apiFetch<LicenseStatusResponse>('/licensing/status');
      setLicenseStatus(lic);
      updateSessionSubscription(lic.subscription);
    } catch {
      // ignore if offline
    }
  }, [updateSessionSubscription]);

  const loadBackupCenter = useCallback(async () => {
    const dc = typeof window !== 'undefined' ? window.dgyardDesktop?.dataCenter : undefined;
    if (dc) {
      void dc.getInfo().then(setDesktopDataInfo).catch(() => {});
    }
    try {
      const list = await apiFetch<typeof cloudBackups>('/business/backup/cloud');
      setCloudBackups(Array.isArray(list) ? list : []);
    } catch {
      // Ignore if offline or plan does not include cloud listing
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (tab === 'audit') {
      void loadAuditLogs();
    } else if (tab === 'license') {
      void loadLicenseStatus();
    } else if (tab === 'backup') {
      void loadBackupCenter();
    }
  }, [tab, loadAuditLogs, loadLicenseStatus, loadBackupCenter]);

  async function resizeImageToPng(file: File, maxW: number, maxH: number): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Unable to read image file'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image format'));
        img.onload = () => {
          const scale = Math.min(1, maxW / img.width, maxH / img.height);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/png'));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function handleBrandingAssetChange(
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoDataUrl' | 'signatureDataUrl' | 'stampDataUrl' | 'paymentQrDataUrl',
    maxW: number,
    maxH: number,
  ) {
    const file = e.target.files?.[0];
    if (!file || !settings) return;
    setError(null);
    try {
      const dataUrl = await resizeImageToPng(file, maxW, maxH);
      setSettings({ ...settings, [field]: dataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load image');
    } finally {
      e.target.value = '';
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const updated = await apiFetch<BusinessSettings>('/business/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          name: settings.name,
          legalName: settings.legalName || null,
          tagline: settings.tagline || null,
          gstin: settings.gstin || null,
          phone: settings.phone || null,
          email: settings.email || null,
          address: settings.address || null,
          city: settings.city || null,
          state: settings.state || null,
          pinCode: settings.pinCode || null,
          logoDataUrl: settings.logoDataUrl ?? null,
          invoicePageSize: settings.invoicePageSize || 'A4',
          invoiceFooterNote: settings.invoiceFooterNote || null,
          industryType: settings.industryType || 'GENERAL_TRADING',
          allowNegativeStock: settings.allowNegativeStock,
          enableBatchNumber: settings.enableBatchNumber,
          enableMfgDate: settings.enableMfgDate,
          enableExpiryDate: settings.enableExpiryDate,
          enableVariantMatrix: Boolean(settings.enableVariantMatrix),
          enableSerialTracking: Boolean(settings.enableSerialTracking),
          enableMultiUom: Boolean(settings.enableMultiUom),
          enableBomProduction: Boolean(settings.enableBomProduction),
          upiId: settings.upiId?.trim() || null,
          upiPayeeName: settings.upiPayeeName?.trim() || null,
          defaultTdsPercent: Number(settings.defaultTdsPercent || 0),
          defaultTcsPercent: Number(settings.defaultTcsPercent || 0),
          gstScheme: settings.gstScheme || 'REGULAR',
          compositionRatePercent: Number(settings.compositionRatePercent ?? 1),
          creditLimitMode: settings.creditLimitMode || 'WARN',
          defaultDueDays: Number(settings.defaultDueDays ?? 30),
          overdueInterestPercent: Number(settings.overdueInterestPercent ?? 0),
          autoRemindEnabled: Boolean(settings.autoRemindEnabled),
          einvoiceEnabled: Boolean(settings.einvoiceEnabled),
          gstPortalGspProvider: settings.gstPortalGspProvider?.trim() || null,
          gstPortalUsername: settings.gstPortalUsername?.trim() || null,
          baseCurrency: (settings.baseCurrency || 'INR').toUpperCase(),
          loyaltyPointsPer100: Number(settings.loyaltyPointsPer100 ?? 1),
          loyaltyRedeemValue: Number(settings.loyaltyRedeemValue ?? 1),
          signatureDataUrl: settings.signatureDataUrl ?? null,
          stampDataUrl: settings.stampDataUrl ?? null,
          paymentQrDataUrl: settings.paymentQrDataUrl ?? null,
          digitalSignatureEnabled: Boolean(settings.digitalSignatureEnabled),
          signatoryName: settings.signatoryName?.trim() || null,
          signatoryDesignation: settings.signatoryDesignation?.trim() || null,
          defaultPrintFormat: settings.defaultPrintFormat || 'CLASSIC',
          workingHoursStart: settings.workingHoursStart,
          workingHoursEnd: settings.workingHoursEnd,
          photoRetentionDays: settings.photoRetentionDays,
        }),
      });
      const next = { ...settings, ...updated };
      setSettings(next);
      setCachedApiGet('/business/preferences', next);
      if (typeof window !== 'undefined') {
        const syncedPage = parseStoredPageSize(next.invoicePageSize);
        const nextTemplate = next.defaultPrintFormat || 'CLASSIC';
        for (const storageKey of ['dgyard_invoice_page_setup_v1', 'dgyard_voucher_page_setup_v1']) {
          try {
            const raw = localStorage.getItem(storageKey);
            const existing = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
            localStorage.setItem(
              storageKey,
              JSON.stringify({
                ...existing,
                template: nextTemplate,
                preset: syncedPage.preset,
                customWidthMm: syncedPage.customWidthMm,
                customHeightMm: syncedPage.customHeightMm,
              }),
            );
          } catch {
            // ignore local storage sync errors
          }
        }
      }
      setMessage('Business settings, industry profile & invoice setup saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  }

  async function fetchFullBackupPayloadForExport(): Promise<Record<string, unknown>> {
    try {
      return await apiFetch<Record<string, unknown>>('/business/backup');
    } catch (apiErr) {
      const db = typeof window !== 'undefined' ? window.dgyardDesktop?.db : undefined;
      if (db) {
        const localState = await db.getState();
        if (localState.snapshot) {
          return {
            version: '1.0',
            exportedAt: new Date().toISOString(),
            business: settings ?? user?.business ?? { name: 'D.G.Yard One' },
            ...(localState.snapshot as Record<string, unknown>),
          };
        }
      }
      throw apiErr;
    }
  }

  async function handleExportBackup() {
    setBackupBusy(true);
    setError(null);
    setMessage(null);
    try {
      const snapshot = await fetchFullBackupPayloadForExport();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dgyard-erp-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMessage('Full business JSON backup downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleExportEncryptedCosmobak(quickToDataFolder = false) {
    setBackupBusy(true);
    setError(null);
    setMessage(null);
    try {
      const dc = typeof window !== 'undefined' ? window.dgyardDesktop?.dataCenter : undefined;
      if (dc) {
        const payload = await fetchFullBackupPayloadForExport();
        const bizName = settings?.name || user?.business.name || 'D.G.Yard One';
        const res = quickToDataFolder
          ? await dc.saveQuickBackup(payload, backupPassword || undefined, bizName)
          : await dc.saveEncryptedBackup(payload, backupPassword || undefined, bizName);
        if (!res.ok) {
          setBackupBusy(false);
          return;
        }
        if (res.backups) {
          setDesktopDataInfo((prev) => (prev ? { ...prev, backups: res.backups! } : prev));
        }
        setMessage(`Encrypted .cosmobak saved cleanly: ${res.filePath}`);
      } else {
        const qs = backupPassword.trim()
          ? `?password=${encodeURIComponent(backupPassword.trim())}`
          : '';
        const res = await apiFetch<{ filename: string; content: string }>(
          `/business/backup/encrypted${qs}`,
        );
        const blob = new Blob([res.content], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setMessage(`Encrypted backup (${res.filename}) downloaded cleanly.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Encrypted backup failed');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleBrowseDataPath() {
    const dc = typeof window !== 'undefined' ? window.dgyardDesktop?.dataCenter : undefined;
    if (!dc) return;
    setError(null);
    setMessage(null);
    const res = await dc.browseDataPath();
    if (res.ok) {
      setDesktopDataInfo(res);
      setMessage(`Desktop Data Path switched to: ${res.dataDir}`);
    }
  }

  async function handleSwitchDesktopCompany(companyId: string) {
    const dc = typeof window !== 'undefined' ? window.dgyardDesktop?.dataCenter : undefined;
    if (!dc || !desktopDataInfo || companyId === desktopDataInfo.activeCompanyId) return;
    setError(null);
    setMessage(null);
    try {
      const res = await dc.switchCompany(companyId);
      setDesktopDataInfo(res);
      await resetLocalBrowserCacheAndRehydrate();
      await logout('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch desktop company vault');
    }
  }

  async function handleCreateDesktopVault(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setNewVaultBusy(true);
    try {
      const { sessionUser } = await createDesktopOfflineCompany(newVaultForm);
      setShowNewVaultForm(false);
      await activateOfflineSession(sessionUser, '/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create local company vault');
    } finally {
      setNewVaultBusy(false);
    }
  }

  async function handlePickBackupFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMessage(null);
    setRestorePreview(null);
    setPendingBackupJson(null);
    setPendingEncryptedText(null);
    setBackupBusy(true);
    try {
      const text = (await file.text()).trim();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed && parsed.format === 'COSMOTRACK_BAK_V1') {
        setPendingEncryptedText(text);
        const preview = await apiFetch<RestorePreview>('/business/restore', {
          method: 'POST',
          body: JSON.stringify({
            mode: 'PREVIEW',
            encryptedText: text,
            password: backupPassword || undefined,
          }),
        });
        setRestorePreview(preview);
      } else {
        setPendingBackupJson(parsed);
        const preview = await apiFetch<RestorePreview>('/business/restore', {
          method: 'POST',
          body: JSON.stringify({ mode: 'PREVIEW', backup: parsed }),
        });
        setRestorePreview(preview);
      }
    } catch (err) {
      setPendingBackupJson(null);
      setPendingEncryptedText(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Invalid or password-protected backup file. Enter backup password above if encrypted.',
      );
    } finally {
      setBackupBusy(false);
      e.target.value = '';
    }
  }

  async function handlePickDesktopBackup(filePath?: string) {
    const dc = typeof window !== 'undefined' ? window.dgyardDesktop?.dataCenter : undefined;
    if (!dc) return;
    setError(null);
    setMessage(null);
    setRestorePreview(null);
    setBackupBusy(true);
    try {
      const res = filePath
        ? await dc.readBackupFile(filePath, backupPassword || undefined)
        : await dc.pickAndDecryptBackup(backupPassword || undefined);
      if ('canceled' in res && res.canceled) {
        setBackupBusy(false);
        return;
      }
      if (!res.ok || !res.backup) {
        setError(
          res.needPassword
            ? 'This .cosmobak file is password-protected. Enter the backup password above and try again.'
            : res.error || 'Failed to decrypt backup file',
        );
        setBackupBusy(false);
        return;
      }
      setPendingBackupJson(res.backup);
      setPendingEncryptedText(null);
      try {
        const preview = await apiFetch<RestorePreview>('/business/restore', {
          method: 'POST',
          body: JSON.stringify({ mode: 'PREVIEW', backup: res.backup }),
        });
        setRestorePreview(preview);
      } catch {
        // Offline Desktop local preview fallback
        const b = res.backup;
        const len = (k: string) => (Array.isArray(b[k]) ? b[k].length : 0);
        setRestorePreview({
          mode: 'PREVIEW',
          summary: {
            exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : null,
            companies: len('companies'),
            units: len('units'),
            chartOfAccounts: len('chartOfAccounts'),
            products: len('products'),
            suppliers: len('suppliers'),
            dealers: len('dealers'),
            salesInvoices: len('salesInvoices'),
            purchaseBills: len('purchaseBills'),
            journalEntries: len('journalEntries'),
          },
        });
      }
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleConfirmRestore(mode: 'MERGE' | 'FULL_RESTORE') {
    if (!pendingBackupJson && !pendingEncryptedText) return;
    setBackupBusy(true);
    setError(null);
    setMessage(null);
    try {
      try {
        const res = await apiFetch<RestorePreview>('/business/restore', {
          method: 'POST',
          body: JSON.stringify({
            mode,
            ...(pendingBackupJson ? { backup: pendingBackupJson } : {}),
            ...(pendingEncryptedText ? { encryptedText: pendingEncryptedText } : {}),
            ...(backupPassword.trim() ? { password: backupPassword.trim() } : {}),
          }),
        });
        setRestorePreview(res);
        setMessage(
          mode === 'FULL_RESTORE'
            ? 'Complete company backup (Masters, Stock, Bills, Invoices & Payments) restored cleanly!'
            : 'Backup masters & ledger accounts restored cleanly (Safe Merge).',
        );
      } catch (apiErr) {
        // Offline local Desktop restore into DesktopLocalStore
        const db = typeof window !== 'undefined' ? window.dgyardDesktop?.db : undefined;
        if (db && pendingBackupJson) {
          await db.saveSnapshot(pendingBackupJson);
          setMessage('Offline Desktop local database restored from .cosmobak snapshot!');
        } else {
          throw apiErr;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup restore failed');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleCreateCloudBackup() {
    setBackupBusy(true);
    setError(null);
    setMessage(null);
    try {
      await apiFetch('/business/backup/cloud', {
        method: 'POST',
        body: JSON.stringify({
          label: cloudLabel.trim() || undefined,
          note: cloudNote.trim() || undefined,
        }),
      });
      setCloudLabel('');
      setCloudNote('');
      await loadBackupCenter();
      setMessage('Cloud Backup Snapshot saved securely in your company cloud vault.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create cloud backup');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleCloudRestore(snapshotId: string, mode: 'MERGE' | 'FULL_RESTORE') {
    setBackupBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<RestorePreview>(`/business/backup/cloud/${snapshotId}/restore`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      setRestorePreview(res);
      setMessage(
        mode === 'FULL_RESTORE'
          ? 'Cloud Snapshot full restore completed cleanly!'
          : 'Cloud Snapshot masters & ledgers merged cleanly!',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cloud restore failed');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleCloudDownload(snapshotId: string, label: string) {
    try {
      const data = await apiFetch<Record<string, unknown>>(`/business/backup/cloud/${snapshotId}`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${label.replace(/[^a-z0-9-_]+/gi, '_')}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download cloud snapshot');
    }
  }

  async function handleCloudDelete(snapshotId: string) {
    try {
      await apiFetch(`/business/backup/cloud/${snapshotId}`, { method: 'DELETE' });
      await loadBackupCenter();
      setMessage('Cloud backup snapshot removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete cloud snapshot');
    }
  }

  return (
    <ErpShell
      title="Settings"
      subtitle="Company details, bill format, plan & data backup"
    >
      <div className="mb-4 flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-white p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab('general')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'general' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          Shop &amp; Print
        </button>
        <button
          type="button"
          onClick={() => setTab('license')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'license' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          Plan &amp; License
        </button>
        {canManage && (
          <button
            type="button"
            onClick={() => setTab('backup')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'backup' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Backup &amp; Restore
          </button>
        )}
        {canViewAudit && (
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'audit' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Activity Log
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {message}
        </div>
      )}

      {tab === 'general' &&
        (settings ? (
          <div className="space-y-6">
            <form
              onSubmit={handleSave}
              className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:grid-cols-2"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700">Business Name</label>
                <input
                  value={settings.name}
                  onChange={(e) => setSettings({ ...settings, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Legal Name (for GST Invoice)</label>
                <input
                  value={settings.legalName ?? ''}
                  onChange={(e) => setSettings({ ...settings, legalName: e.target.value })}
                  placeholder="Registered entity name"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Tagline</label>
                <input
                  value={settings.tagline ?? ''}
                  onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
                  placeholder="e.g. Wholesale & Retail Distribution"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">GSTIN</label>
                <input
                  value={settings.gstin ?? ''}
                  onChange={(e) => setSettings({ ...settings, gstin: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Business Phone</label>
                <input
                  value={settings.phone ?? ''}
                  onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Business Email</label>
                <input
                  type="email"
                  value={settings.email ?? ''}
                  onChange={(e) => setSettings({ ...settings, email: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Registered Address</label>
                <input
                  value={settings.address ?? ''}
                  onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                  placeholder="Shop / Godown Street Address"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-3 sm:col-span-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">City</label>
                  <input
                    value={settings.city ?? ''}
                    onChange={(e) => setSettings({ ...settings, city: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">State</label>
                  <input
                    value={settings.state ?? ''}
                    onChange={(e) => setSettings({ ...settings, state: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">PIN Code</label>
                  <input
                    value={settings.pinCode ?? ''}
                    onChange={(e) => setSettings({ ...settings, pinCode: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Company Logo Upload & Invoice Page Setup Defaults */}
              <div className="sm:col-span-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-4">
                <div className="text-xs font-bold uppercase tracking-wide text-indigo-800">
                  Company Logo &amp; Invoice Print / Page Setup Defaults
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex h-20 w-36 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-2 text-center text-[11px] text-slate-400">
                    {settings.logoDataUrl ? (
                      <img
                        src={settings.logoDataUrl}
                        alt="Company Logo Preview"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span>No Logo Added</span>
                    )}
                  </div>
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="cursor-pointer rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800">
                        {settings.logoDataUrl ? 'Change Company Logo' : 'Upload Company Logo'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          onChange={(e) => void handleBrandingAssetChange(e, 'logoDataUrl', 420, 180)}
                          className="hidden"
                        />
                      </label>
                      {settings.logoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setSettings({ ...settings, logoDataUrl: null })}
                          className="rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          Remove Logo
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Recommended PNG/JPG (auto-resized cleanly for A4, A5 &amp; Thermal receipts). Click &quot;Save Settings&quot; after uploading.
                    </p>
                  </div>
                </div>

                {(() => {
                  const parsedPage = parseStoredPageSize(settings.invoicePageSize);
                  return (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Default Invoice Page Size
                        </label>
                        <select
                          value={parsedPage.preset}
                          onChange={(e) => {
                            const nextPreset = e.target.value as InvoicePagePreset;
                            setSettings({
                              ...settings,
                              invoicePageSize: serializePageSizeSetting(
                                nextPreset,
                                parsedPage.customWidthMm,
                                parsedPage.customHeightMm,
                              ),
                            });
                          }}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          {INVOICE_PAGE_SIZE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label} ({opt.dimensions})
                            </option>
                          ))}
                        </select>
                      </div>

                      {parsedPage.preset === 'CUSTOM' && (
                        <>
                          <div>
                            <label className="block text-xs font-medium text-slate-700">
                              Custom Width (mm)
                            </label>
                            <input
                              type="number"
                              min={48}
                              max={450}
                              value={parsedPage.customWidthMm}
                              onChange={(e) =>
                                setSettings({
                                  ...settings,
                                  invoicePageSize: serializePageSizeSetting(
                                    'CUSTOM',
                                    Number(e.target.value) || 210,
                                    parsedPage.customHeightMm,
                                  ),
                                })
                              }
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700">
                              Custom Height (mm)
                            </label>
                            <input
                              type="number"
                              min={80}
                              max={600}
                              value={parsedPage.customHeightMm}
                              onChange={(e) =>
                                setSettings({
                                  ...settings,
                                  invoicePageSize: serializePageSizeSetting(
                                    'CUSTOM',
                                    parsedPage.customWidthMm,
                                    Number(e.target.value) || 297,
                                  ),
                                })
                              }
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                            />
                          </div>
                        </>
                      )}

                      <div className="sm:col-span-3">
                        <label className="block text-xs font-medium text-slate-700">
                          Invoice Footer Terms / Bank Details (Shown on Print &amp; Share)
                        </label>
                        <textarea
                          rows={2}
                          value={settings.invoiceFooterNote ?? ''}
                          onChange={(e) =>
                            setSettings({ ...settings, invoiceFooterNote: e.target.value })
                          }
                          placeholder="e.g. Bank: HDFC Bank • A/C: XXXXXXXX • IFSC: HDFC0000123 | Subject to local jurisdiction."
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        />
                      </div>

                      <div className="sm:col-span-3 border-t border-indigo-200/70 pt-3 grid grid-cols-1 gap-4 lg:grid-cols-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-800">
                            Default Document Print Format (Bills, Quotations, Challans, Returns)
                          </label>
                          <select
                            value={settings.defaultPrintFormat || 'CLASSIC'}
                            onChange={(e) =>
                              setSettings({
                                ...settings,
                                defaultPrintFormat: e.target.value as PrintFormatTemplate,
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                          >
                            {PRINT_FORMAT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-800">
                            Authorised Signature (Upload or Draw)
                          </label>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            {settings.signatureDataUrl ? (
                              <img
                                src={settings.signatureDataUrl}
                                alt="Signature"
                                className="h-10 max-w-[110px] rounded border border-slate-300 bg-white p-1 object-contain"
                              />
                            ) : (
                              <span className="text-[11px] text-slate-400">No signature</span>
                            )}
                            <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                              Upload
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={(e) =>
                                  void handleBrandingAssetChange(e, 'signatureDataUrl', 360, 140)
                                }
                                className="hidden"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => setSigPadOpen(true)}
                              className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                            >
                              Draw Pad
                            </button>
                            {settings.signatureDataUrl && (
                              <button
                                type="button"
                                onClick={() => setSettings({ ...settings, signatureDataUrl: null })}
                                className="text-[11px] font-semibold text-rose-600 hover:underline"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-800">
                            Company Stamp / Seal (PNG/JPG)
                          </label>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            {settings.stampDataUrl ? (
                              <img
                                src={settings.stampDataUrl}
                                alt="Stamp"
                                className="h-10 w-10 rounded border border-slate-300 bg-white p-1 object-contain"
                              />
                            ) : (
                              <span className="text-[11px] text-slate-400">No stamp</span>
                            )}
                            <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                              Upload Stamp
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={(e) =>
                                  void handleBrandingAssetChange(e, 'stampDataUrl', 240, 240)
                                }
                                className="hidden"
                              />
                            </label>
                            {settings.stampDataUrl && (
                              <button
                                type="button"
                                onClick={() => setSettings({ ...settings, stampDataUrl: null })}
                                className="text-[11px] font-semibold text-rose-600 hover:underline"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="sm:col-span-3 grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-lg border border-emerald-200/80 bg-emerald-50/50 p-3">
                        <div className="text-[11px] font-semibold text-emerald-900 flex items-center">
                          USB DSC Token Signatory (Printed ONLY when signed using USB DSC Token)
                        </div>
                        <input
                          value={settings.signatoryName ?? ''}
                          onChange={(e) =>
                            setSettings({ ...settings, signatoryName: e.target.value })
                          }
                          placeholder="Default Signatory Name (Optional)"
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        />
                        <input
                          value={settings.signatoryDesignation ?? ''}
                          onChange={(e) =>
                            setSettings({ ...settings, signatoryDesignation: e.target.value })
                          }
                          placeholder="Designation (e.g. Managing Director)"
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        />
                      </div>

                      <SignaturePadModal
                        open={sigPadOpen}
                        onClose={() => setSigPadOpen(false)}
                        onSave={(dataUrl) => setSettings({ ...settings, signatureDataUrl: dataUrl })}
                      />
                    </div>
                  );
                })()}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Working Hours Start
                </label>
                <input
                  type="time"
                  value={settings.workingHoursStart}
                  onChange={(e) =>
                    setSettings({ ...settings, workingHoursStart: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Working Hours End
                </label>
                <input
                  type="time"
                  value={settings.workingHoursEnd}
                  onChange={(e) => setSettings({ ...settings, workingHoursEnd: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Attendance Photo Auto-Delete (Days)
                </label>
                <input
                  type="number"
                  min={7}
                  max={365}
                  value={settings.photoRetentionDays}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      photoRetentionDays: Number(e.target.value) || 45,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-indigo-900">
                    Industry Profile &amp; Dynamic Fields (Tailored for Your Business Type)
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Select your business category so Products, Purchases, Sales &amp; Inventory show
                    only relevant fields (e.g., Medicine shows Batch/Expiry &amp; hides Size/Color;
                    Apparel shows Size/Color &amp; hides Batch/Expiry).
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Business Category / Industry Profile
                    </label>
                    <select
                      value={settings.industryType || 'GENERAL_TRADING'}
                      onChange={(e) => {
                        const nextCode = e.target.value as IndustryProfileCode;
                        const preset = INDUSTRY_PRESETS[nextCode].flags;
                        setSettings({
                          ...settings,
                          industryType: nextCode,
                          ...preset,
                        });
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                    >
                      {INDUSTRY_PROFILES.map((code) => (
                        <option key={code} value={code}>
                          {INDUSTRY_PRESETS[code].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="rounded-lg border border-indigo-100 bg-white px-3 py-2 text-xs text-slate-600 flex items-center">
                    {INDUSTRY_PRESETS[settings.industryType || 'GENERAL_TRADING'].description}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={settings.enableBatchNumber}
                      onChange={(e) =>
                        setSettings({ ...settings, enableBatchNumber: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Batch / Lot Number (Pharma, FMCG, Cosmetics)</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={settings.enableMfgDate}
                      onChange={(e) =>
                        setSettings({ ...settings, enableMfgDate: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Manufacturing (Mfg) Date</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={settings.enableExpiryDate}
                      onChange={(e) =>
                        setSettings({ ...settings, enableExpiryDate: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Expiry Date &amp; Earliest-Expiry Dispatch</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.enableVariantMatrix)}
                      onChange={(e) =>
                        setSettings({ ...settings, enableVariantMatrix: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Size / Color / Style Variants (Apparel, Shoes)</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.enableSerialTracking)}
                      onChange={(e) =>
                        setSettings({ ...settings, enableSerialTracking: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>IMEI / Serial No. &amp; Warranty (Electronics)</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.enableMultiUom)}
                      onChange={(e) =>
                        setSettings({ ...settings, enableMultiUom: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Multi-Unit Conversion (e.g., 1 Box = 12 Pcs)</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.enableBomProduction)}
                      onChange={(e) =>
                        setSettings({ ...settings, enableBomProduction: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Manufacturing &amp; Bill of Materials (BOM)</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      id="negStock"
                      type="checkbox"
                      checked={settings.allowNegativeStock}
                      onChange={(e) =>
                        setSettings({ ...settings, allowNegativeStock: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Allow Negative Stock Dispatch</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 border-t border-indigo-200/70 pt-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Merchant UPI ID (for Invoice QR)
                    </label>
                    <input
                      value={settings.upiId ?? ''}
                      onChange={(e) => setSettings({ ...settings, upiId: e.target.value })}
                      placeholder="merchant@okicici"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      UPI Payee Display Name
                    </label>
                    <input
                      value={settings.upiPayeeName ?? ''}
                      onChange={(e) => setSettings({ ...settings, upiPayeeName: e.target.value })}
                      placeholder={settings.name}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Default TDS %
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      max={30}
                      value={settings.defaultTdsPercent ?? 0}
                      onChange={(e) =>
                        setSettings({ ...settings, defaultTdsPercent: Number(e.target.value) || 0 })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Default TCS %
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      max={30}
                      value={settings.defaultTcsPercent ?? 0}
                      onChange={(e) =>
                        setSettings({ ...settings, defaultTcsPercent: Number(e.target.value) || 0 })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200/80 bg-white/80 p-3">
                  <div className="flex items-center gap-3">
                    {settings.paymentQrDataUrl ? (
                      <img
                        src={settings.paymentQrDataUrl}
                        alt="Bank Payment QR"
                        className="h-16 w-16 rounded-lg border border-slate-300 bg-white p-1 object-contain"
                      />
                    ) : (
                      <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-[10px] font-medium text-slate-400">
                        No QR
                      </div>
                    )}
                    <div>
                      <div className="text-xs font-semibold text-slate-800">
                        Company Bank / UPI Payment QR Code
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Upload your bank account QR image (PNG, JPG, WebP). Automatically prints on Tax Invoices when a balance is due.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
                      {settings.paymentQrDataUrl ? 'Change Bank QR' : 'Upload Bank QR'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) =>
                          void handleBrandingAssetChange(e, 'paymentQrDataUrl', 400, 400)
                        }
                        className="hidden"
                      />
                    </label>
                    {settings.paymentQrDataUrl && (
                      <button
                        type="button"
                        onClick={() => setSettings({ ...settings, paymentQrDataUrl: null })}
                        className="text-xs font-semibold text-rose-600 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="sm:col-span-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-indigo-900">
                  GST Compliance, Credit Control, Loyalty &amp; Multi-Currency
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700">GST Scheme</label>
                    <select
                      value={settings.gstScheme ?? 'REGULAR'}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          gstScheme: e.target.value as 'REGULAR' | 'COMPOSITION' | 'UNREGISTERED',
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      <option value="REGULAR">Regular GST</option>
                      <option value="COMPOSITION">Composition (CMP-08)</option>
                      <option value="UNREGISTERED">Unregistered</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700">Composition Rate %</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      max={20}
                      value={settings.compositionRatePercent ?? 1}
                      onChange={(e) =>
                        setSettings({ ...settings, compositionRatePercent: Number(e.target.value) || 1 })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700">Credit Limit Mode</label>
                    <select
                      value={settings.creditLimitMode ?? 'WARN'}
                      onChange={(e) =>
                        setSettings({ ...settings, creditLimitMode: e.target.value as 'WARN' | 'BLOCK' })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      <option value="WARN">Warn Only</option>
                      <option value="BLOCK">Strict Block (Admin Override)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700">Default Due Days</label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={settings.defaultDueDays ?? 30}
                      onChange={(e) =>
                        setSettings({ ...settings, defaultDueDays: Number(e.target.value) || 0 })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700">Overdue Interest % (p.a.)</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      max={60}
                      value={settings.overdueInterestPercent ?? 0}
                      onChange={(e) =>
                        setSettings({ ...settings, overdueInterestPercent: Number(e.target.value) || 0 })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700">Base Currency</label>
                    <select
                      value={settings.baseCurrency ?? 'INR'}
                      onChange={(e) => setSettings({ ...settings, baseCurrency: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      {['INR', 'USD', 'AED', 'EUR', 'GBP', 'SGD'].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700">Loyalty Pts / ₹100</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={settings.loyaltyPointsPer100 ?? 1}
                      onChange={(e) =>
                        setSettings({ ...settings, loyaltyPointsPer100: Number(e.target.value) || 0 })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700">1 Point Value (₹)</label>
                    <input
                      type="number"
                      step="any"
                      min={0.1}
                      max={100}
                      value={settings.loyaltyRedeemValue ?? 1}
                      onChange={(e) =>
                        setSettings({ ...settings, loyaltyRedeemValue: Number(e.target.value) || 1 })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium text-slate-700">E-Invoice GSP Provider (Optional)</label>
                    <input
                      value={settings.gstPortalGspProvider ?? ''}
                      onChange={(e) =>
                        setSettings({ ...settings, gstPortalGspProvider: e.target.value })
                      }
                      placeholder="e.g. ClearTax / MastersIndia / NIC Direct"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-end gap-4 pb-1">
                    <label className="flex items-center gap-1.5 font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(settings.einvoiceEnabled)}
                        onChange={(e) => setSettings({ ...settings, einvoiceEnabled: e.target.checked })}
                      />
                      Enable E-Invoice (IRN)
                    </label>
                    <label className="flex items-center gap-1.5 font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(settings.autoRemindEnabled)}
                        onChange={(e) => setSettings({ ...settings, autoRemindEnabled: e.target.checked })}
                      />
                      Auto Overdue Reminders
                    </label>
                  </div>
                </div>
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  {saving ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-semibold text-slate-900">Branches</h2>
                <ul className="mt-3 space-y-2 text-sm">
                  {settings.branches.map((b) => (
                    <li key={b.id} className="flex justify-between border-b border-slate-100 pb-2">
                      <span>
                        {b.name} ({b.code})
                      </span>
                      {b.isDefault && (
                        <span className="text-xs font-medium text-blue-600">Default</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-semibold text-slate-900">Godowns / Warehouses</h2>
                <ul className="mt-3 space-y-2 text-sm">
                  {settings.godowns.map((g) => (
                    <li key={g.id} className="flex justify-between border-b border-slate-100 pb-2">
                      <span>
                        {g.name} ({g.code}) • {g.branch.name}
                      </span>
                      {g.isDefault && (
                        <span className="text-xs font-medium text-blue-600">Default</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-sm text-slate-500">Loading business configuration...</div>
        ))}

      {tab === 'backup' && canManage && (
        <div className="space-y-6">
          {desktopDataInfo && (
            <div className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Desktop Data Path &amp; Local Vault
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Choose the exact folder where your Desktop company data, offline license, and
                    `.cosmobak` backups are saved.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleBrowseDataPath()}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    Change Data Path
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.dgyardDesktop?.dataCenter?.openDataFolder()}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Open Folder
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-mono text-slate-800 space-y-1">
                <div>
                  <span className="font-sans font-semibold text-slate-500">Data Folder:</span>{' '}
                  {desktopDataInfo.dataDir}
                </div>
                <div>
                  <span className="font-sans font-semibold text-slate-500">Backups Folder:</span>{' '}
                  {desktopDataInfo.backupsDir}
                </div>
              </div>

              <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Multi-Company Local Vaults ({desktopDataInfo.companies?.length ?? 1})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Each company gets its own isolated PC folder, local ledger database &amp; offline license.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewVaultForm((prev) => !prev)}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    {showNewVaultForm ? 'Cancel' : '+ Add New Offline Company'}
                  </button>
                </div>

                {desktopDataInfo.companies && desktopDataInfo.companies.length > 0 && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {desktopDataInfo.companies.map((co) => {
                      const isActive = co.id === desktopDataInfo.activeCompanyId;
                      return (
                        <div
                          key={co.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                            isActive
                              ? 'border-indigo-400 bg-white shadow-sm'
                              : 'border-slate-200 bg-white/80'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-bold text-slate-900">{co.name}</div>
                            <div className="truncate text-[10px] text-slate-500">
                              {co.city || 'Local PC'} {co.gstin ? `• ${co.gstin}` : ''}
                            </div>
                          </div>
                          {isActive ? (
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                              Active
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleSwitchDesktopCompany(co.id)}
                              className="shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              Switch
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {showNewVaultForm && (
                  <form
                    onSubmit={handleCreateDesktopVault}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <input
                        type="text"
                        required
                        value={newVaultForm.companyName}
                        onChange={(e) =>
                          setNewVaultForm({ ...newVaultForm, companyName: e.target.value })
                        }
                        placeholder="Company Name *"
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={newVaultForm.city}
                        onChange={(e) => setNewVaultForm({ ...newVaultForm, city: e.target.value })}
                        placeholder="City"
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={newVaultForm.gstin}
                        onChange={(e) =>
                          setNewVaultForm({ ...newVaultForm, gstin: e.target.value })
                        }
                        placeholder="GSTIN (Optional)"
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs uppercase"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                      <select
                        value={newVaultForm.industryType}
                        onChange={(e) =>
                          setNewVaultForm({
                            ...newVaultForm,
                            industryType: e.target.value as IndustryProfileCode,
                          })
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        {INDUSTRY_PROFILES.map((code) => (
                          <option key={code} value={code}>
                            {INDUSTRY_PRESETS[code].shortLabel}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        required
                        value={newVaultForm.adminName}
                        onChange={(e) =>
                          setNewVaultForm({ ...newVaultForm, adminName: e.target.value })
                        }
                        placeholder="Admin Name *"
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        required
                        value={newVaultForm.adminMobile}
                        onChange={(e) =>
                          setNewVaultForm({ ...newVaultForm, adminMobile: e.target.value })
                        }
                        placeholder="Login Mobile *"
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                      <input
                        type="password"
                        required
                        value={newVaultForm.adminPassword}
                        onChange={(e) =>
                          setNewVaultForm({ ...newVaultForm, adminPassword: e.target.value })
                        }
                        placeholder="Password *"
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={newVaultBusy}
                        className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {newVaultBusy ? 'Creating Vault...' : 'Create & Switch to New Company'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {desktopDataInfo.backups.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700">
                    Recent Local Backups in Data Folder
                  </div>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {desktopDataInfo.backups.slice(0, 6).map((b) => (
                      <div
                        key={b.filePath}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-mono font-semibold text-slate-800">{b.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {Math.max(1, Math.round(b.sizeBytes / 1024))} KB •{' '}
                            {new Date(b.modifiedAt).toLocaleString('en-IN')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handlePickDesktopBackup(b.filePath)}
                          className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          Load &amp; Preview
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3 shadow-sm">
              <h2 className="text-base font-bold text-slate-900">
                Offline Backup (Encrypted File)
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Save complete company data (Products, Batches, Stock, Suppliers, Customers, Bills,
                Invoices, Payments, and Ledgers) to any PC folder or USB drive.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Backup Password (Optional — Recommended)
                </label>
                <input
                  type="password"
                  value={backupPassword}
                  onChange={(e) => setBackupPassword(e.target.value)}
                  placeholder="Optional password to lock/unlock backup file"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => void handleExportEncryptedCosmobak(false)}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {backupBusy ? 'Encrypting...' : 'Save Encrypted Backup'}
                </button>
                {desktopDataInfo && (
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => void handleExportEncryptedCosmobak(true)}
                    className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Quick Save to Data Folder
                  </button>
                )}
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => void handleExportBackup()}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Standard JSON (.json)
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-sm">
              <h2 className="text-base font-bold text-slate-900">
                Restore from Backup File
              </h2>
              <p className="text-xs text-slate-600">
                Choose an encrypted backup or JSON file to preview counts and restore your company
                data safely.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {desktopDataInfo && (
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => void handlePickDesktopBackup()}
                    className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Browse PC Backups
                  </button>
                )}
                <input
                  type="file"
                  accept=".cosmobak,.json,application/json"
                  onChange={(e) => void handlePickBackupFile(e)}
                  className="block text-xs text-slate-600"
                />
              </div>
              {restorePreview && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs space-y-2">
                  <div className="font-bold text-slate-800">
                    Backup Preview{' '}
                    {restorePreview.summary.exportedAt
                      ? `(${new Date(restorePreview.summary.exportedAt).toLocaleString('en-IN')})`
                      : ''}
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-slate-700">
                    <span>Products: {restorePreview.summary.products}</span>
                    <span>Dealers: {restorePreview.summary.dealers}</span>
                    <span>Suppliers: {restorePreview.summary.suppliers}</span>
                    <span>Ledgers: {restorePreview.summary.chartOfAccounts}</span>
                    <span>Sales Invoices: {restorePreview.summary.salesInvoices}</span>
                    <span>Purchase Bills: {restorePreview.summary.purchaseBills}</span>
                  </div>
                  {restorePreview.restored ? (
                    <div className="font-semibold text-emerald-700">
                      Restored: Products {restorePreview.restored.products}, Dealers{' '}
                      {restorePreview.restored.dealers}, Suppliers{' '}
                      {restorePreview.restored.suppliers}, Invoices{' '}
                      {restorePreview.restored.salesInvoices ?? 0}, Bills{' '}
                      {restorePreview.restored.purchaseBills ?? 0}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={() => void handleConfirmRestore('MERGE')}
                        className="rounded-lg bg-emerald-600 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                      >
                        Safe Merge Masters
                      </button>
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={() => void handleConfirmRestore('FULL_RESTORE')}
                        className="rounded-lg bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-700"
                      >
                        Full Restore (All Bills &amp; Stock)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Online Cloud Backup &amp; Restore Vault
                </h2>
                <p className="text-xs text-slate-500">
                  Store compressed cloud snapshots inside D.G.Yard Cloud and restore onto any new PC
                  in 1 click (Cloud &amp; Hybrid plans).
                </p>
              </div>
              {user?.subscription && !user.subscription.cloudAllowed && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-800">
                  Cloud Plan Required
                </span>
              )}
            </div>

            {user?.subscription && !user.subscription.cloudAllowed ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                Your company is currently on the <strong>Offline Desktop Plan</strong>. Use Offline
                Encrypted Backups above, or activate a <strong>Cloud / Hybrid License Key</strong>{' '}
                in the <strong>Plan &amp; License</strong> tab to unlock Cloud Backups &amp;
                Multi-Device Sync.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={cloudLabel}
                    onChange={(e) => setCloudLabel(e.target.value)}
                    placeholder="Snapshot Label (e.g. Before GST Return Mar)"
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    value={cloudNote}
                    onChange={(e) => setCloudNote(e.target.value)}
                    placeholder="Optional Note"
                    className="flex-1 min-w-[160px] rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => void handleCreateCloudBackup()}
                    className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {backupBusy ? 'Saving Snapshot...' : 'Backup to Cloud Now'}
                  </button>
                </div>

                {cloudBackups.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                    No cloud snapshots yet. Click &ldquo;Backup to Cloud Now&rdquo; to create your
                    first encrypted cloud restore point.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-xs">
                      <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Snapshot</th>
                          <th className="px-4 py-2.5">Records</th>
                          <th className="px-4 py-2.5">Size &amp; Date</th>
                          <th className="px-4 py-2.5">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {cloudBackups.map((snap) => (
                          <tr key={snap.id}>
                            <td className="px-4 py-2.5">
                              <div className="font-bold text-slate-900">{snap.label}</div>
                              {snap.note && (
                                <div className="text-[11px] text-slate-500">{snap.note}</div>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-[11px] text-slate-600">
                              Products: {String(snap.recordSummary?.products ?? 0)} • Invoices:{' '}
                              {String(snap.recordSummary?.salesInvoices ?? 0)} • Bills:{' '}
                              {String(snap.recordSummary?.purchaseBills ?? 0)}
                            </td>
                            <td className="px-4 py-2.5 text-[11px] text-slate-600">
                              <div>{Math.max(1, Math.round(snap.sizeBytes / 1024))} KB</div>
                              <div>{new Date(snap.createdAt).toLocaleString('en-IN')}</div>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  disabled={backupBusy}
                                  onClick={() => void handleCloudRestore(snap.id, 'FULL_RESTORE')}
                                  className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                                >
                                  Full Restore
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCloudDownload(snap.id, snap.label)}
                                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"
                                >
                                  Download
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCloudDelete(snap.id)}
                                  className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'license' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Subscription &amp; Software License
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {licenseStatus?.businessName || user?.business.name}
                </p>
              </div>
              {(() => {
                const sub = licenseStatus?.subscription ?? user?.subscription;
                if (!sub) return null;
                return (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      sub.isBlocked
                        ? 'bg-rose-100 text-rose-700'
                        : sub.isExpiringSoon
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {sub.status}
                  </span>
                );
              })()}
            </div>

            {(() => {
              const sub = licenseStatus?.subscription ?? user?.subscription;
              if (!sub) {
                return <div className="text-xs text-slate-500">Loading subscription details...</div>;
              }
              return (
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div>
                    <div className="text-slate-500">Plan Edition</div>
                    <div className="mt-0.5 font-bold text-slate-900">
                      {PLAN_TIER_LABELS[sub.planTier]}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Billing Cycle</div>
                    <div className="mt-0.5 font-bold text-slate-900">
                      {BILLING_CYCLE_LABELS[sub.billingCycle]}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Validity / Expiry</div>
                    <div className="mt-0.5 font-bold text-slate-900">
                      {sub.expiresAt
                        ? `${new Date(sub.expiresAt).toLocaleDateString('en-IN')} (${Math.max(0, sub.daysRemaining ?? 0)}d left)`
                        : 'Lifetime / Perpetual'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Cloud Sync &amp; Mobile</div>
                    <div className="mt-0.5 font-bold text-slate-900">
                      {sub.cloudAllowed ? 'Enabled' : 'Disabled (Offline Plan)'}
                    </div>
                  </div>
                  {licenseStatus && (
                    <>
                      <div>
                        <div className="text-slate-500">Staff Seats</div>
                        <div className="mt-0.5 font-bold text-slate-900">
                          {licenseStatus.limits.activeUsers} / {licenseStatus.limits.maxUsers} Users
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Hardware Activations</div>
                        <div className="mt-0.5 font-bold text-slate-900">
                          {licenseStatus.limits.activeDevices} / {licenseStatus.limits.maxDevices}{' '}
                          Devices
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })()}

            {licenseStatus?.activeLicense && (
              <div className="rounded-xl border border-slate-200 p-3 text-xs">
                <div className="text-slate-500">Active License Key</div>
                <div className="mt-1 font-mono font-bold text-slate-900">
                  {licenseStatus.activeLicense.licenseKey}
                </div>
              </div>
            )}

            {licenseStatus && licenseStatus.devices.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-700">Activated Devices</div>
                {licenseStatus.devices.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-[11px]"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {d.deviceName || d.platform || 'Workstation'}
                      </div>
                      <div className="font-mono text-slate-500">{d.machineFingerprint}</div>
                    </div>
                    <div className="text-slate-400">
                      Verified {new Date(d.lastVerifiedAt).toLocaleDateString('en-IN')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-slate-900">Activate or Renew License</h2>
            <p className="text-xs text-slate-600">
              Enter your D.G.Yard License Key (`CTRK-...`) or load an offline `.cosmolicense`
              file to activate or extend validity without affecting existing data.
            </p>
            {canManage ? (
              <LicenseActivationPanel
                businessName={settings?.name || user?.business.name || 'Company'}
                onActivated={(live) => {
                  if (live) {
                    setLicenseStatus(live);
                    updateSessionSubscription(live.subscription);
                  }
                }}
              />
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                Only company Owner/Admin with Settings permission can activate or change licenses.
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'audit' && canViewAudit && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <input
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Filter by action (e.g. SALES, AUTH, ORDER, BACKUP)..."
              className="w-80 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
            <button
              type="button"
              onClick={() => void loadAuditLogs()}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              Refresh
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-2.5 font-medium">
                      {log.actorName}
                      {log.actorRole ? (
                        <div className="text-[10px] text-slate-500">{log.actorRole}</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-blue-700">{log.action}</td>
                    <td className="px-4 py-2.5 text-slate-700">{log.entityType}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 max-w-md truncate">
                      {log.newValues ? JSON.stringify(log.newValues) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
