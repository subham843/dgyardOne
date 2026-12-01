'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface BusinessSettings {
  id: string;
  name: string;
  tagline: string | null;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  allowNegativeStock: boolean;
  enableBatchNumber: boolean;
  enableMfgDate: boolean;
  enableExpiryDate: boolean;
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

type SettingsTab = 'general' | 'backup' | 'audit';

export default function SettingsPage() {
  const { user } = useAuth();
  const canViewAudit = user?.permissions.includes(PERMISSIONS.AUDIT_LOGS_VIEW) ?? false;
  const canManage = user?.permissions.includes(PERMISSIONS.SETTINGS_MANAGE) ?? false;

  const [tab, setTab] = useState<SettingsTab>('general');
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditFilter, setAuditFilter] = useState('');

  const [backupBusy, setBackupBusy] = useState(false);
  const [pendingBackupJson, setPendingBackupJson] = useState<Record<string, unknown> | null>(null);
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);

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

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (tab === 'audit') {
      void loadAuditLogs();
    }
  }, [tab, loadAuditLogs]);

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
          gstin: settings.gstin || undefined,
          phone: settings.phone || undefined,
          email: settings.email || undefined,
          allowNegativeStock: settings.allowNegativeStock,
          enableBatchNumber: settings.enableBatchNumber,
          enableMfgDate: settings.enableMfgDate,
          enableExpiryDate: settings.enableExpiryDate,
          workingHoursStart: settings.workingHoursStart,
          workingHoursEnd: settings.workingHoursEnd,
          photoRetentionDays: settings.photoRetentionDays,
        }),
      });
      setSettings((prev) => (prev ? { ...prev, ...updated } : prev));
      setMessage('Business settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  }

  async function handleExportBackup() {
    setBackupBusy(true);
    setError(null);
    setMessage(null);
    try {
      const snapshot = await apiFetch<Record<string, unknown>>('/business/backup');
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

  async function handlePickBackupFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMessage(null);
    setRestorePreview(null);
    setBackupBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      setPendingBackupJson(parsed);
      const preview = await apiFetch<RestorePreview>('/business/restore', {
        method: 'POST',
        body: JSON.stringify({ mode: 'PREVIEW', backup: parsed }),
      });
      setRestorePreview(preview);
    } catch (err) {
      setPendingBackupJson(null);
      setError(err instanceof Error ? err.message : 'Invalid backup JSON file');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleConfirmRestore() {
    if (!pendingBackupJson) return;
    setBackupBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<RestorePreview>('/business/restore', {
        method: 'POST',
        body: JSON.stringify({ mode: 'MERGE', backup: pendingBackupJson }),
      });
      setRestorePreview(res);
      setMessage('Backup masters & ledger accounts restored cleanly (Safe Merge).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup restore failed');
    } finally {
      setBackupBusy(false);
    }
  }

  return (
    <ErpShell
      title="Business Settings, Backup & Security"
      subtitle="Working hours, Batch/Mfg/Expiry preferences, Tally-style Data Backup & Restore, and Audit Trail"
    >
      <div className="mb-4 flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-white p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab('general')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'general' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          General &amp; Inventory
        </button>
        {canManage && (
          <button
            type="button"
            onClick={() => setTab('backup')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'backup' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Data Backup &amp; Restore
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
            Security Audit Logs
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
                <label className="block text-xs font-medium text-slate-700">GSTIN</label>
                <input
                  value={settings.gstin ?? ''}
                  onChange={(e) => setSettings({ ...settings, gstin: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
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
              <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Inventory Batch, Mfg Date &amp; Expiry Options (Turn ON to show in Purchase/Sales)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={settings.enableBatchNumber}
                      onChange={(e) =>
                        setSettings({ ...settings, enableBatchNumber: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Enable Batch Number</span>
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
                    <span>Enable Manufacturing (Mfg) Date</span>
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
                    <span>Enable Expiry Date (FEFO)</span>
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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <h2 className="text-base font-bold text-slate-900">Download Full Business Backup</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Exports complete company data (Products, Batches, Inventory, Suppliers, Dealers,
              Purchase Bills, Orders, Sales Invoices, Returns, Collections, Chart of Accounts,
              Journals, Expenses) into a portable JSON backup file.
            </p>
            <button
              type="button"
              disabled={backupBusy}
              onClick={() => void handleExportBackup()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {backupBusy ? 'Preparing Backup...' : 'Download Full Backup (.json)'}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Restore from Backup File</h2>
            <p className="text-xs text-slate-600">
              Select a `.json` backup file to preview record counts and safely merge master data,
              suppliers, dealers, and ledger accounts without wiping active sessions.
            </p>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handlePickBackupFile(e)}
              className="block w-full text-xs text-slate-600"
            />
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
                    {restorePreview.restored.suppliers}, Ledgers{' '}
                    {restorePreview.restored.chartOfAccounts}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => void handleConfirmRestore()}
                    className="mt-2 rounded-lg bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    Confirm &amp; Restore Masters (Safe Merge)
                  </button>
                )}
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
