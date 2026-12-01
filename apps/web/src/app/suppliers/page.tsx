'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import {
  runBulkDeleteRequest,
  toggleSelectAllIds,
  toggleSelectedId,
} from '@/lib/bulk-delete';

interface SupplierRow {
  id: string;
  name: string;
  contactPerson: string | null;
  mobile: string;
  email: string | null;
  gstin: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pinCode: string | null;
  openingBalance: number;
  totalBilled: number;
  totalPaid: number;
  outstanding: number;
  isActive: boolean;
}

interface SupplierLedgerResponse {
  supplier: { id: string; name: string; mobile: string; gstin: string | null };
  openingBalance: number;
  closingBalance: number;
  entries: Array<{
    id: string;
    date: string;
    docType: string;
    docNumber: string;
    reference: string | null;
    debit: number;
    credit: number;
    runningBalance: number;
  }>;
}

export default function SuppliersPage() {
  const { user } = useAuth();
  const canManage = user?.permissions.includes(PERMISSIONS.SUPPLIERS_MANAGE) ?? false;

  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyAction, setBusyAction] = useState(false);
  const [ledger, setLedger] = useState<SupplierLedgerResponse | null>(null);

  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [isActive, setIsActive] = useState(true);

  const resetForm = useCallback(() => {
    setEditingSupplierId(null);
    setName('');
    setContactPerson('');
    setMobile('');
    setEmail('');
    setGstin('');
    setAddress('');
    setCity('');
    setState('');
    setPinCode('');
    setOpeningBalance('0');
    setIsActive(true);
  }, []);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const data = await apiFetch<SupplierRow[]>(`/suppliers${qs}`);
      setSuppliers(data);
      const validIds = new Set(data.map((s) => s.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void loadSuppliers();
  }, [loadSuppliers]);

  function startEditSupplier(s: SupplierRow) {
    setError(null);
    setNotice(null);
    setEditingSupplierId(s.id);
    setName(s.name);
    setContactPerson(s.contactPerson ?? '');
    setMobile(s.mobile);
    setEmail(s.email ?? '');
    setGstin(s.gstin ?? '');
    setAddress(s.address ?? '');
    setCity(s.city ?? '');
    setState(s.state ?? '');
    setPinCode(s.pinCode ?? '');
    setOpeningBalance(String(s.openingBalance ?? 0));
    setIsActive(s.isActive);
    setShowForm(true);
  }

  async function handleSaveSupplier(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      if (editingSupplierId) {
        await apiFetch(`/suppliers/${editingSupplierId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            contactPerson: contactPerson.trim() || null,
            mobile,
            email: email.trim() || null,
            gstin: gstin.trim() || null,
            address: address.trim() || null,
            city: city.trim() || null,
            state: state.trim() || null,
            pinCode: pinCode.trim() || null,
            isActive,
          }),
        });
        setNotice(`Supplier "${name}" updated.`);
      } else {
        await apiFetch('/suppliers', {
          method: 'POST',
          body: JSON.stringify({
            name,
            contactPerson: contactPerson || undefined,
            mobile,
            email: email || undefined,
            gstin: gstin || undefined,
            address: address || undefined,
            city: city || undefined,
            state: state || undefined,
            pinCode: pinCode || undefined,
            openingBalance: Number(openingBalance) || 0,
          }),
        });
        setNotice(`Supplier "${name}" created.`);
      }
      resetForm();
      setShowForm(false);
      await loadSuppliers();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editingSupplierId
            ? 'Failed to update supplier'
            : 'Failed to create supplier',
      );
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteSupplier(s: SupplierRow) {
    if (!window.confirm(`Delete supplier "${s.name}"? This cannot be undone.`)) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      await apiFetch(`/suppliers/${s.id}`, { method: 'DELETE' });
      if (ledger?.supplier.id === s.id) setLedger(null);
      if (editingSupplierId === s.id) {
        resetForm();
        setShowForm(false);
      }
      setNotice(`Supplier "${s.name}" deleted.`);
      await loadSuppliers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete supplier');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleBulkDeleteSuppliers() {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Delete ${selectedIds.length} selected supplier(s)?`)) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      const result = await runBulkDeleteRequest('/suppliers/bulk-delete', selectedIds, 'supplier');
      if (result.notice) setNotice(result.notice);
      if (result.warning) setError(result.warning);
      setSelectedIds([]);
      await loadSuppliers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk delete failed');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleSupplierActive(s: SupplierRow) {
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      await apiFetch(`/suppliers/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !s.isActive }),
      });
      setNotice(`Supplier "${s.name}" marked ${s.isActive ? 'Inactive' : 'Active'}.`);
      await loadSuppliers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setBusyAction(false);
    }
  }

  async function openLedger(supplierId: string) {
    setError(null);
    try {
      const data = await apiFetch<SupplierLedgerResponse>(`/suppliers/${supplierId}/ledger`);
      setLedger(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load supplier ledger');
    }
  }

  return (
    <ErpShell
      title="Suppliers & Ledgers"
      subtitle="Manage cosmetic companies/suppliers and view chronological payable ledgers"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search supplier name, mobile, GSTIN..."
          className="w-72 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        />
        {canManage && (
          <button
            type="button"
            onClick={() => {
              if (showForm) {
                resetForm();
                setShowForm(false);
              } else {
                resetForm();
                setShowForm(true);
              }
            }}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            {showForm ? 'Cancel' : '+ Add Supplier'}
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {notice && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      {canManage && selectedIds.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
          <span>
            Selected <strong>{selectedIds.length}</strong> supplier(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleBulkDeleteSuppliers()}
              className="rounded-md bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              Delete Selected ({selectedIds.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSaveSupplier}
          className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3"
        >
          <div className="sm:col-span-3 flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">
              {editingSupplierId ? 'Edit Supplier' : 'Add New Supplier'}
            </h2>
            {editingSupplierId && (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Active
              </label>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Supplier Name *</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Contact Person</label>
            <input
              value={contactPerson}
              onChange={(e) => setContactPerson(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Mobile *</label>
            <input
              required
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">GSTIN</label>
            <input
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Address</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">City</label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">State / PIN</label>
            <div className="mt-1 flex gap-2">
              <input
                value={state}
                onChange={(e) => setState(e.target.value)}
                placeholder="State"
                className="w-1/2 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              />
              <input
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value)}
                placeholder="PIN"
                className="w-1/2 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              />
            </div>
          </div>
          {!editingSupplierId && (
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Opening Payable Balance ₹
              </label>
              <input
                type="number"
                step="0.01"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          )}
          <div className="sm:col-span-3 flex justify-end gap-2">
            {editingSupplierId && (
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel Edit
              </button>
            )}
            <button
              type="submit"
              disabled={busyAction}
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {editingSupplierId ? 'Update Supplier' : 'Save Supplier'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
            <tr>
              {canManage && (
                <th className="w-10 px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    aria-label="Select all suppliers"
                    checked={
                      suppliers.length > 0 &&
                      suppliers.every((s) => selectedIds.includes(s.id))
                    }
                    onChange={() =>
                      setSelectedIds((prev) =>
                        toggleSelectAllIds(
                          prev,
                          suppliers.map((s) => s.id),
                        ),
                      )
                    }
                  />
                </th>
              )}
              <th className="px-4 py-3">Supplier</th>
              <th className="px-4 py-3">Mobile / GSTIN</th>
              <th className="px-4 py-3 text-right">Billed</th>
              <th className="px-4 py-3 text-right">Paid</th>
              <th className="px-4 py-3 text-right">Outstanding</th>
              <th className="px-4 py-3 text-center">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={canManage ? 8 : 7} className="px-4 py-6 text-center text-slate-500">
                  Loading suppliers...
                </td>
              </tr>
            ) : suppliers.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 8 : 7} className="px-4 py-6 text-center text-slate-500">
                  No suppliers added yet.
                </td>
              </tr>
            ) : (
              suppliers.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  {canManage && (
                    <td className="px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${s.name}`}
                        checked={selectedIds.includes(s.id)}
                        onChange={() =>
                          setSelectedIds((prev) => toggleSelectedId(prev, s.id))
                        }
                      />
                    </td>
                  )}
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {s.name}
                    {(s.city || s.contactPerson) && (
                      <div className="text-xs font-normal text-slate-500">
                        {[s.contactPerson, s.city].filter(Boolean).join(' • ')}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <div>{s.mobile}</div>
                    <div className="text-xs text-slate-500">{s.gstin ?? 'Unregistered'}</div>
                  </td>
                  <td className="px-4 py-3 text-right">₹{s.totalBilled.toFixed(2)}</td>
                  <td className="px-4 py-3 text-right text-emerald-700">
                    ₹{s.totalPaid.toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-rose-700">
                    ₹{s.outstanding.toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {canManage ? (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleToggleSupplierActive(s)}
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          s.isActive
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                        }`}
                      >
                        {s.isActive ? 'Active' : 'Inactive'}
                      </button>
                    ) : (
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          s.isActive
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {s.isActive ? 'Active' : 'Inactive'}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void openLedger(s.id)}
                        className="text-xs font-medium text-blue-600 hover:underline"
                      >
                        Ledger
                      </button>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditSupplier(s)}
                            className="text-xs font-medium text-amber-700 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleDeleteSupplier(s)}
                            className="text-xs font-medium text-rose-600 hover:underline disabled:opacity-50"
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {ledger && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Supplier Ledger: {ledger.supplier.name}
              </h2>
              <p className="text-xs text-slate-500">
                Opening: ₹{ledger.openingBalance.toFixed(2)} • Closing Payable: ₹
                {ledger.closingBalance.toFixed(2)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLedger(null)}
              className="rounded-md border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Document</th>
                  <th className="px-3 py-2">Reference</th>
                  <th className="px-3 py-2 text-right">Debit (-)</th>
                  <th className="px-3 py-2 text-right">Credit (+)</th>
                  <th className="px-3 py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.entries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-slate-500">
                      No transactions recorded for this supplier.
                    </td>
                  </tr>
                ) : (
                  ledger.entries.map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2">{new Date(row.date).toLocaleDateString('en-IN')}</td>
                      <td className="px-3 py-2 font-medium">
                        {row.docNumber} ({row.docType})
                      </td>
                      <td className="px-3 py-2 text-slate-600">{row.reference ?? '—'}</td>
                      <td className="px-3 py-2 text-right text-emerald-700">
                        {row.debit > 0 ? `₹${row.debit.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right text-rose-700">
                        {row.credit > 0 ? `₹${row.credit.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        ₹{row.runningBalance.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
