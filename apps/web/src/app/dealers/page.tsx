'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { BulkImportModal } from '@/components/bulk-import-modal';
import { TallyLedgerView } from '@/components/TallyLedgerView';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { withBasePath } from '@/lib/base-path';
import {
  runBulkDeleteRequest,
  toggleSelectAllIds,
  toggleSelectedId,
} from '@/lib/bulk-delete';
import { downloadCsv } from '@/lib/export-utils';
import { deriveTallyParticulars, formatTallyVoucherType } from '@/lib/ledger-print';

interface DealerRow {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  alternateMobile: string | null;
  gstin: string | null;
  category: string | null;
  creditLimit: number;
  openingBalance: number;
  outstanding: number;
  loyaltyPoints?: number;
  isActive: boolean;
  primaryAddress: {
    address?: string;
    city: string | null;
    state: string | null;
    pinCode?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    isLocationLocked?: boolean;
    locationLockedAt?: string | null;
  } | null;
  assignedSalesperson: { id: string; fullName: string } | null;
}

interface Salesperson {
  id: string;
  profile: { fullName: string; mobile: string };
  role: { name: string };
}

interface DealerProfile {
  dealer: {
    id: string;
    name: string;
    shopName: string;
    mobile: string;
    gstin: string | null;
    creditLimit: number;
    assignedSalesperson: { fullName: string } | null;
  };
  summary: {
    outstanding: number;
    totalPurchases: number;
    totalPaid: number;
    pendingOrdersCount: number;
    lastOrderDate: string | null;
  };
  frequentlyOrderedProducts: Array<{
    productId: string;
    name: string;
    sku: string;
    totalQty: number;
  }>;
  orderHistory: Array<{
    id: string;
    orderNumber: string;
    orderSource: string;
    orderDate: string;
    status: string;
    totalAmount: number;
    bookedBy: string;
  }>;
}

interface DealerLedgerRes {
  dealer: { id: string; name: string; shopName: string; mobile: string };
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

export default function DealersPage() {
  const { user } = useAuth();
  const canManage = user?.permissions.includes(PERMISSIONS.DEALERS_MANAGE) ?? false;
  const canCreditLimit = user?.permissions.includes(PERMISSIONS.CREDIT_LIMIT_APPROVE) ?? false;

  const [dealers, setDealers] = useState<DealerRow[]>([]);
  const [salespeople, setSalespeople] = useState<Salesperson[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingDealerId, setEditingDealerId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyAction, setBusyAction] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [profile, setProfile] = useState<DealerProfile | null>(null);
  const [ledger, setLedger] = useState<DealerLedgerRes | null>(null);

  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [mobile, setMobile] = useState('');
  const [altMobile, setAltMobile] = useState('');
  const [gstin, setGstin] = useState('');
  const [category, setCategory] = useState('Retailer');
  const [creditLimit, setCreditLimit] = useState('0');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [salespersonId, setSalespersonId] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [isLocationLocked, setIsLocationLocked] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const resetForm = useCallback(() => {
    setEditingDealerId(null);
    setName('');
    setShopName('');
    setMobile('');
    setAltMobile('');
    setGstin('');
    setCategory('Retailer');
    setCreditLimit('0');
    setOpeningBalance('0');
    setSalespersonId('');
    setAddress('');
    setCity('');
    setState('');
    setPinCode('');
    setLatitude('');
    setLongitude('');
    setIsLocationLocked(false);
    setIsActive(true);
  }, []);

  const loadDealers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const data = await apiFetch<DealerRow[]>(`/dealers${qs}`);
      setDealers(data);
      const validIds = new Set(data.map((d) => d.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
      if (canManage) {
        const sp = await apiFetch<Salesperson[]>('/dealers/salespeople');
        setSalespeople(sp);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dealers');
    } finally {
      setLoading(false);
    }
  }, [search, canManage]);

  useEffect(() => {
    void loadDealers();
  }, [loadDealers]);

  function startEditDealer(d: DealerRow) {
    setError(null);
    setNotice(null);
    setEditingDealerId(d.id);
    setName(d.name);
    setShopName(d.shopName);
    setMobile(d.mobile);
    setAltMobile(d.alternateMobile ?? '');
    setGstin(d.gstin ?? '');
    setCategory(d.category ?? 'Retailer');
    setCreditLimit(String(d.creditLimit ?? 0));
    setOpeningBalance(String(d.openingBalance ?? 0));
    setSalespersonId(d.assignedSalesperson?.id ?? '');
    setAddress(d.primaryAddress?.address ?? '');
    setCity(d.primaryAddress?.city ?? '');
    setState(d.primaryAddress?.state ?? '');
    setPinCode(d.primaryAddress?.pinCode ?? '');
    setLatitude(
      d.primaryAddress?.latitude != null ? String(d.primaryAddress.latitude) : '',
    );
    setLongitude(
      d.primaryAddress?.longitude != null ? String(d.primaryAddress.longitude) : '',
    );
    setIsLocationLocked(Boolean(d.primaryAddress?.isLocationLocked));
    setIsActive(d.isActive);
    setShowForm(true);
  }

  function captureFormGps() {
    if (!navigator.geolocation) {
      setError('Location access is not supported by this browser.');
      return;
    }
    setError(null);
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setNotice('Current GPS coordinates captured.');
        setGpsBusy(false);
      },
      (err) => {
        setError(err.message || 'Unable to capture current GPS location.');
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function handleLockDealerGps(d: DealerRow) {
    if (!navigator.geolocation) {
      setError('Location access is not supported by this browser. Use Edit to enter coordinates.');
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await apiFetch(`/dealers/${d.id}/lock-location`, {
            method: 'POST',
            body: JSON.stringify({
              latitude: Number(pos.coords.latitude.toFixed(6)),
              longitude: Number(pos.coords.longitude.toFixed(6)),
            }),
          });
          setNotice(`Shop GPS location locked for "${d.shopName}".`);
          await loadDealers();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to lock dealer location');
        } finally {
          setBusyAction(false);
        }
      },
      (err) => {
        setError(err.message || 'Unable to capture GPS location.');
        setBusyAction(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function handleSaveDealer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      if (editingDealerId) {
        await apiFetch(`/dealers/${editingDealerId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim() || shopName.trim(),
            shopName,
            mobile: mobile.trim() || undefined,
            alternateMobile: altMobile.trim() || null,
            gstin: gstin.trim() || null,
            category: category || null,
            ...(canCreditLimit ? { creditLimit: Number(creditLimit) || 0 } : {}),
            assignedSalespersonId: salespersonId || null,
            address: address.trim() || null,
            city: city.trim() || null,
            state: state.trim() || null,
            pinCode: pinCode.trim() || null,
            latitude: latitude.trim() ? Number(latitude) : null,
            longitude: longitude.trim() ? Number(longitude) : null,
            isLocationLocked,
            isActive,
          }),
        });
        setNotice(`Dealer "${shopName}" updated.`);
      } else {
        await apiFetch('/dealers', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim() || undefined,
            shopName,
            mobile: mobile.trim() || undefined,
            alternateMobile: altMobile || undefined,
            gstin: gstin || undefined,
            category: category || undefined,
            creditLimit: canCreditLimit ? Number(creditLimit) || 0 : 0,
            openingBalance: Number(openingBalance) || 0,
            assignedSalespersonId: salespersonId || undefined,
            address: address || undefined,
            city: city || undefined,
            state: state || undefined,
            pinCode: pinCode || undefined,
            latitude: latitude.trim() ? Number(latitude) : undefined,
            longitude: longitude.trim() ? Number(longitude) : undefined,
            isLocationLocked,
          }),
        });
        setNotice(`Dealer "${shopName}" created.`);
      }
      resetForm();
      setShowForm(false);
      await loadDealers();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editingDealerId
            ? 'Failed to update dealer'
            : 'Failed to create dealer',
      );
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteDealer(d: DealerRow) {
    if (!window.confirm(`Delete dealer "${d.shopName}" (${d.name})? This cannot be undone.`)) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      await apiFetch(`/dealers/${d.id}`, { method: 'DELETE' });
      if (profile?.dealer.id === d.id) setProfile(null);
      if (editingDealerId === d.id) {
        resetForm();
        setShowForm(false);
      }
      setNotice(`Dealer "${d.shopName}" deleted.`);
      await loadDealers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete dealer');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleBulkDeleteDealers() {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Delete ${selectedIds.length} selected dealer(s)?`)) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      const result = await runBulkDeleteRequest('/dealers/bulk-delete', selectedIds, 'dealer');
      if (result.notice) setNotice(result.notice);
      if (result.warning) setError(result.warning);
      setSelectedIds([]);
      await loadDealers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk delete failed');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleDealerActive(d: DealerRow) {
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      await apiFetch(`/dealers/${d.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !d.isActive }),
      });
      setNotice(`Dealer "${d.shopName}" marked ${d.isActive ? 'Inactive' : 'Active'}.`);
      await loadDealers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setBusyAction(false);
    }
  }

  async function openProfile(dealerId: string) {
    setError(null);
    try {
      const data = await apiFetch<DealerProfile>(`/dealers/${dealerId}/profile`);
      setProfile(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dealer profile');
    }
  }

  async function openLedger(dealerId: string) {
    setError(null);
    try {
      const data = await apiFetch<DealerLedgerRes>(`/dealers/${dealerId}/ledger`);
      setLedger(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dealer ledger');
    }
  }

  return (
    <ErpShell
      title="Customers"
      subtitle="Customer directory, credit limits & order history"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search shop name, dealer name, mobile, city..."
          className="w-80 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        />
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowBulkImport(true)}
              className="rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              Bulk Import CSV
            </button>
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
              {showForm ? 'Cancel' : '+ Add Dealer'}
            </button>
          </div>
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
            Selected <strong>{selectedIds.length}</strong> dealer(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleBulkDeleteDealers()}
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
          onSubmit={handleSaveDealer}
          className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4"
        >
          <div className="sm:col-span-4 flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">
              {editingDealerId ? 'Edit Dealer / Customer' : 'Add New Dealer / Customer'}
            </h2>
            {editingDealerId && (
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
            <label className="block text-xs font-medium text-slate-700">Customer / Company Name *</label>
            <input
              required
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Contact Person (optional)</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Contact Mobile (optional)</label>
            <input
              type="tel"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Alternate Mobile</label>
            <input
              value={altMobile}
              onChange={(e) => setAltMobile(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="Retailer">Retailer</option>
              <option value="Distributor">Distributor</option>
              <option value="Supermarket / Mart">Supermarket / Mart</option>
              <option value="Wholesale Sub-Dealer">Wholesale Sub-Dealer</option>
              <option value="Enterprise / B2B">Enterprise / B2B</option>
            </select>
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
            <label className="block text-xs font-medium text-slate-700">Assigned Salesperson</label>
            <select
              value={salespersonId}
              onChange={(e) => setSalespersonId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="">-- Unassigned --</option>
              {salespeople.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.profile.fullName} ({sp.role.name})
                </option>
              ))}
            </select>
          </div>
          {!editingDealerId && (
            <div>
              <label className="block text-xs font-medium text-slate-700">Opening Balance ₹</label>
              <input
                type="number"
                step="0.01"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          )}
          {canCreditLimit && (
            <div>
              <label className="block text-xs font-medium text-slate-700">Credit Limit ₹</label>
              <input
                type="number"
                step="0.01"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          )}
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
          <div className="sm:col-span-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="text-xs font-semibold text-slate-800">
                Shop GPS Location &amp; Lock
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={gpsBusy || isLocationLocked}
                  onClick={captureFormGps}
                  className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                >
                  {gpsBusy ? 'Capturing GPS...' : 'Use Current GPS'}
                </button>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={isLocationLocked}
                    onChange={(e) => setIsLocationLocked(e.target.checked)}
                  />
                  Lock Location
                </label>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="number"
                step="any"
                disabled={Boolean(editingDealerId && isLocationLocked)}
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                placeholder="Latitude (e.g. 25.5941)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:bg-slate-100"
              />
              <input
                type="number"
                step="any"
                disabled={Boolean(editingDealerId && isLocationLocked)}
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                placeholder="Longitude (e.g. 85.1376)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:bg-slate-100"
              />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              {isLocationLocked
                ? 'Location is locked. Uncheck "Lock Location" to unlock or change coordinates.'
                : 'Add shop coordinates or let salespeople lock it directly from their mobile visit.'}
            </p>
          </div>
          <div className="sm:col-span-4 flex justify-end gap-2">
            {editingDealerId && (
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
              {editingDealerId ? 'Update Dealer' : 'Save Dealer'}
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
                    aria-label="Select all dealers"
                    checked={
                      dealers.length > 0 &&
                      dealers.every((d) => selectedIds.includes(d.id))
                    }
                    onChange={() =>
                      setSelectedIds((prev) =>
                        toggleSelectAllIds(
                          prev,
                          dealers.map((d) => d.id),
                        ),
                      )
                    }
                  />
                </th>
              )}
              <th className="px-4 py-3">Shop / Dealer</th>
              <th className="px-4 py-3">Mobile / City</th>
              <th className="px-4 py-3">Salesperson</th>
              <th className="px-4 py-3 text-right">Credit Limit</th>
              <th className="px-4 py-3 text-right">Outstanding</th>
              <th className="px-4 py-3 text-center">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={canManage ? 8 : 7} className="px-4 py-6 text-center text-slate-500">
                  Loading dealers...
                </td>
              </tr>
            ) : dealers.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 8 : 7} className="px-4 py-6 text-center text-slate-500">
                  No dealers found.
                </td>
              </tr>
            ) : (
              dealers.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  {canManage && (
                    <td className="px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${d.shopName}`}
                        checked={selectedIds.includes(d.id)}
                        onChange={() =>
                          setSelectedIds((prev) => toggleSelectedId(prev, d.id))
                        }
                      />
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{d.shopName}</div>
                    <div className="text-xs text-slate-500">
                      {d.name} {d.category ? `• ${d.category}` : ''}
                      {(d.loyaltyPoints ?? 0) > 0 ? ` • ${d.loyaltyPoints} pts` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <div>{d.mobile}</div>
                    <div className="text-xs text-slate-500">{d.primaryAddress?.city ?? '—'}</div>
                    {d.primaryAddress?.latitude != null && d.primaryAddress?.longitude != null && (
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                        <span
                          className={`rounded px-1.5 py-0.5 font-semibold ${
                            d.primaryAddress.isLocationLocked
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {d.primaryAddress.isLocationLocked ? 'GPS Locked' : 'GPS Set'}
                        </span>
                        <a
                          href={`https://maps.google.com/?q=${d.primaryAddress.latitude},${d.primaryAddress.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-indigo-600 hover:underline"
                        >
                          Map
                        </a>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {d.assignedSalesperson?.fullName ?? 'Unassigned'}
                  </td>
                  <td className="px-4 py-3 text-right">₹{d.creditLimit.toFixed(2)}</td>
                  <td className="px-4 py-3 text-right font-semibold text-amber-700">
                    ₹{d.outstanding.toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {canManage ? (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleToggleDealerActive(d)}
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          d.isActive
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                        }`}
                      >
                        {d.isActive ? 'Active' : 'Inactive'}
                      </button>
                    ) : (
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          d.isActive
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {d.isActive ? 'Active' : 'Inactive'}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void openLedger(d.id)}
                        className="text-xs font-semibold text-indigo-600 hover:underline"
                      >
                        Ledger
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await apiFetch<{ path: string }>(`/khata/portal-link/${d.id}`, {
                              method: 'POST',
                            });
                            const url = `${window.location.origin}${withBasePath(res.path)}`;
                            await navigator.clipboard.writeText(url);
                            setNotice(`Customer Portal link copied for ${d.shopName}`);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Failed to create portal link');
                          }
                        }}
                        className="text-xs font-medium text-emerald-700 hover:underline"
                      >
                        Portal Link
                      </button>
                      <button
                        type="button"
                        onClick={() => void openProfile(d.id)}
                        className="text-xs font-medium text-blue-600 hover:underline"
                      >
                        Profile
                      </button>
                      {!d.primaryAddress?.isLocationLocked && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleLockDealerGps(d)}
                          className="text-xs font-medium text-teal-700 hover:underline disabled:opacity-50"
                        >
                          Lock GPS
                        </button>
                      )}
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditDealer(d)}
                            className="text-xs font-medium text-amber-700 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleDeleteDealer(d)}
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

      {profile && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {profile.dealer.shopName} ({profile.dealer.name})
              </h2>
              <p className="text-xs text-slate-500">
                Mobile: {profile.dealer.mobile} • Salesperson:{' '}
                {profile.dealer.assignedSalesperson?.fullName ?? 'Unassigned'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setProfile(null)}
              className="rounded-md border border-slate-200 px-3 py-1 text-xs text-slate-600"
            >
              Close
            </button>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Outstanding</div>
              <div className="text-base font-bold text-amber-700">
                ₹{profile.summary.outstanding.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Credit Limit</div>
              <div className="text-base font-bold text-slate-900">
                ₹{profile.dealer.creditLimit.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Total Purchases</div>
              <div className="text-base font-bold text-slate-900">
                ₹{profile.summary.totalPurchases.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Pending Orders</div>
              <div className="text-base font-bold text-blue-700">
                {profile.summary.pendingOrdersCount}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Last Order</div>
              <div className="text-xs font-semibold text-slate-800 mt-1">
                {profile.summary.lastOrderDate
                  ? new Date(profile.summary.lastOrderDate).toLocaleDateString('en-IN')
                  : 'None'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                Frequently Ordered Products
              </h3>
              <ul className="divide-y divide-slate-100 text-xs">
                {profile.frequentlyOrderedProducts.length === 0 ? (
                  <li className="py-2 text-slate-500">No order history yet.</li>
                ) : (
                  profile.frequentlyOrderedProducts.map((fp) => (
                    <li key={fp.productId} className="flex justify-between py-1.5">
                      <span>{fp.name}</span>
                      <span className="font-semibold">{fp.totalQty}</span>
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div className="lg:col-span-2">
              <h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                Recent Orders
              </h3>
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5">Order #</th>
                    <th className="px-2 py-1.5">Source</th>
                    <th className="px-2 py-1.5">Date</th>
                    <th className="px-2 py-1.5">Status</th>
                    <th className="px-2 py-1.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {profile.orderHistory.map((o) => (
                    <tr key={o.id}>
                      <td className="px-2 py-1.5 font-medium">{o.orderNumber}</td>
                      <td className="px-2 py-1.5">{o.orderSource}</td>
                      <td className="px-2 py-1.5">
                        {new Date(o.orderDate).toLocaleDateString('en-IN')}
                      </td>
                      <td className="px-2 py-1.5">{o.status}</td>
                      <td className="px-2 py-1.5 text-right font-semibold">
                        ₹{o.totalAmount.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {ledger && (
        <div className="mt-6">
          <TallyLedgerView
            ledger={{
              title: 'CUSTOMER / DEALER LEDGER',
              accountName: `${ledger.dealer.shopName} (${ledger.dealer.name})`,
              accountMeta: `Mobile: ${ledger.dealer.mobile}`,
              accountPhone: ledger.dealer.mobile,
              normalSide: 'DR',
              openingBalance: ledger.openingBalance,
              closingBalance: ledger.closingBalance,
              entries: ledger.entries.map((row) => {
                const part = deriveTallyParticulars(row.docType, row.debit, row.credit, row.reference);
                return {
                  id: row.id,
                  date: row.date,
                  particulars: part.label,
                  vchType: formatTallyVoucherType(row.docType),
                  vchNo: row.docNumber,
                  narration: part.sub,
                  debit: row.debit,
                  credit: row.credit,
                  runningBalance: row.runningBalance,
                };
              }),
            }}
            onClose={() => setLedger(null)}
            onExportCsv={() =>
              downloadCsv(
                `customer-ledger-${ledger.dealer.shopName.replace(/\s+/g, '-').toLowerCase()}`,
                ['Date', 'Vch Type', 'Vch No', 'Particulars', 'Debit', 'Credit', 'Balance'],
                ledger.entries.map((row) => [
                  new Date(row.date).toLocaleDateString('en-IN'),
                  formatTallyVoucherType(row.docType),
                  row.docNumber,
                  row.reference ?? '',
                  row.debit,
                  row.credit,
                  row.runningBalance,
                ]),
              )
            }
          />
        </div>
      )}

      <BulkImportModal
        open={showBulkImport}
        onClose={() => setShowBulkImport(false)}
        title="Bulk Import Customers / Dealers"
        subtitle="Upload or paste customer rows from Excel / CSV"
        endpoint="/dealers/bulk-import"
        sampleFilename="dgyard-customers-template.csv"
        columns={[
          { key: 'name', label: 'Contact Name', sample: 'Ramesh Sharma' },
          { key: 'shopName', label: 'Shop / Firm Name', required: true, sample: 'Sharma Medical Store' },
          { key: 'mobile', label: 'Mobile', sample: '9876543210' },
          { key: 'gstin', label: 'GSTIN', sample: '27AAAAA0000A1Z5' },
          { key: 'category', label: 'Category', sample: 'Retailer' },
          { key: 'creditLimit', label: 'Credit Limit', type: 'number', sample: '50000' },
          { key: 'openingBalance', label: 'Opening Balance', type: 'number', sample: '0' },
          { key: 'city', label: 'City', sample: 'Pune' },
          { key: 'state', label: 'State', sample: 'Maharashtra' },
        ]}
        onImported={() => loadDealers()}
      />
    </ErpShell>
  );
}
