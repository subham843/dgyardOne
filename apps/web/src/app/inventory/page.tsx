'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ErpShell } from '@/components/erp-shell';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch } from '@/lib/api-client';
import { handleTallyEnter } from '@/lib/tally-keyboard';

interface Godown {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
}

interface BatchBalance {
  id: string;
  godown: { id: string; code: string; name: string };
  productId: string;
  productName: string;
  sku: string;
  brandName: string | null;
  unitShortCode: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string | null;
  quantity: number;
  unitCost: number;
  stockValue: number;
  expiryStatus: 'EXPIRED' | 'NEAR_EXPIRY' | 'OK' | 'NO_EXPIRY';
  daysToExpiry: number | null;
}

interface ProductSummaryRow {
  productId: string;
  name: string;
  sku: string;
  brandName: string | null;
  unitShortCode: string;
  currentStock: number;
  minStockLevel: number;
  isLowStock: boolean;
  stockValue: number;
  receivedQty: number;
  soldQty: number;
  returnedQty: number;
  damagedQty: number;
  expiredQty: number;
}

interface SummaryResponse {
  totals: {
    totalProducts: number;
    totalUnits: number;
    totalStockValue: number;
    lowStockCount: number;
  };
  items: ProductSummaryRow[];
}

interface AlertsResponse {
  lowStockProducts: ProductSummaryRow[];
  expiryAlerts: BatchBalance[];
  nearExpiryDays: number;
}

interface StockMovementRow {
  id: string;
  movementType: string;
  quantityDelta: number;
  referenceType: string | null;
  remarks: string | null;
  createdAt: string;
  godown: { name: string; code: string };
  product: { name: string; sku: string };
  batch: { batchNumber: string } | null;
}

type InvTab = 'batches' | 'summary' | 'alerts' | 'adjust' | 'transfers';
const todayStr = () => new Date().toISOString().slice(0, 10);

export default function InventoryPage() {
  const [tab, setTab] = useState<InvTab>('batches');
  const [enableBatchNumber, setEnableBatchNumber] = useState(false);
  const [godowns, setGodowns] = useState<Godown[]>([]);
  const [selectedGodown, setSelectedGodown] = useState('');
  const [search, setSearch] = useState('');
  const [batches, setBatches] = useState<BatchBalance[]>([]);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [alerts, setAlerts] = useState<AlertsResponse | null>(null);
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Adjustment form
  const [adjGodownId, setAdjGodownId] = useState('');
  const [adjProductId, setAdjProductId] = useState('');
  const [adjBatch, setAdjBatch] = useState('');
  const [adjType, setAdjType] = useState<
    'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT' | 'DAMAGED_OUT' | 'EXPIRED_OUT'
  >('DAMAGED_OUT');
  const [adjQty, setAdjQty] = useState('1');
  const [adjDate, setAdjDate] = useState(todayStr());
  const [adjReason, setAdjReason] = useState('');

  // Transfer form
  const [trfFromGodown, setTrfFromGodown] = useState('');
  const [trfToGodown, setTrfToGodown] = useState('');
  const [trfBalanceId, setTrfBalanceId] = useState('');
  const [trfQty, setTrfQty] = useState('1');
  const [trfDate, setTrfDate] = useState(todayStr());
  const [trfRemarks, setTrfRemarks] = useState('');

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams();
      if (selectedGodown) params.set('godownId', selectedGodown);
      if (search.trim()) params.set('search', search.trim());
      const qStr = params.toString() ? `?${params.toString()}` : '';
      const gStr = selectedGodown ? `?godownId=${selectedGodown}` : '';

      const [prefs, gdns, balRows, sumData, alertData, movRows] = await Promise.all([
        apiFetch<{ enableBatchNumber: boolean }>('/business/preferences'),
        apiFetch<Godown[]>('/inventory/godowns'),
        apiFetch<BatchBalance[]>(`/inventory/balances${qStr}`),
        apiFetch<SummaryResponse>(`/inventory/summary${gStr}`),
        apiFetch<AlertsResponse>('/inventory/alerts?days=60'),
        apiFetch<StockMovementRow[]>(`/inventory/movements${gStr}`),
      ]);

      setEnableBatchNumber(prefs.enableBatchNumber);
      setGodowns(gdns);
      if (!adjGodownId && gdns[0]) setAdjGodownId(gdns[0].id);
      if (!trfFromGodown && gdns[0]) setTrfFromGodown(gdns[0].id);
      if (!trfToGodown && gdns[1]) setTrfToGodown(gdns[1].id);

      setBatches(balRows);
      setSummary(sumData);
      setAlerts(alertData);
      setMovements(movRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load inventory');
    }
  }, [selectedGodown, search, adjGodownId, trfFromGodown, trfToGodown]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const godownOptions: TallyOption[] = useMemo(
    () => godowns.map((g) => ({ value: g.id, label: g.name, sublabel: g.code })),
    [godowns],
  );

  const summaryProductOptions: TallyOption[] = useMemo(
    () =>
      (summary?.items ?? []).map((p) => ({
        value: p.productId,
        label: p.name,
        sublabel: `Stk: ${p.currentStock} • ${p.sku}`,
        keywords: p.sku,
      })),
    [summary],
  );

  const batchTransferOptions: TallyOption[] = useMemo(
    () =>
      batches.map((b) => ({
        value: b.id,
        label: `${b.productName} (${b.batchNumber})`,
        sublabel: `${b.godown.name} • Qty: ${b.quantity}`,
        keywords: `${b.sku} ${b.batchNumber}`,
      })),
    [batches],
  );

  async function handleAdjustment(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/inventory/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          godownId: adjGodownId,
          productId: adjProductId,
          batchNumber: enableBatchNumber ? adjBatch || undefined : undefined,
          movementType: adjType,
          quantity: Number(adjQty),
          adjustmentDate: adjDate,
          reason: adjReason,
        }),
      });
      setAdjBatch('');
      setAdjReason('');
      setSuccess('Stock adjustment recorded and inventory balance updated.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record stock adjustment');
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const chosen = batches.find((b) => b.id === trfBalanceId);
    if (!chosen) {
      setError('Select a source batch to transfer');
      return;
    }
    try {
      await apiFetch('/inventory/transfers', {
        method: 'POST',
        body: JSON.stringify({
          fromGodownId: chosen.godown.id,
          toGodownId: trfToGodown,
          productId: chosen.productId,
          batchId: chosen.batchId,
          quantity: Number(trfQty),
          transferDate: trfDate,
          remarks: trfRemarks || undefined,
        }),
      });
      setTrfRemarks('');
      setSuccess('Stock transferred between godowns successfully.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to transfer stock');
    }
  }

  return (
    <ErpShell
      title="Inventory / Stock (FEFO)"
      subtitle="Batch-wise First-Expiry-First-Out stock, valuation, alerts, adjustments & godown transfers"
    >
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Stock Value</div>
          <div className="mt-1 text-xl font-bold text-slate-900">
            ₹{(summary?.totals.totalStockValue ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Units in Stock</div>
          <div className="mt-1 text-xl font-bold text-slate-900">
            {summary?.totals.totalUnits ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Low Stock Products</div>
          <div className="mt-1 text-xl font-bold text-amber-700">
            {alerts?.lowStockProducts.length ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Expired / Near-Expiry Batches</div>
          <div className="mt-1 text-xl font-bold text-rose-700">
            {alerts?.expiryAlerts.length ?? 0}
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
          {[
            { key: 'batches' as const, label: `Batch Stock FEFO (${batches.length})` },
            { key: 'summary' as const, label: 'Product Valuation' },
            { key: 'alerts' as const, label: 'Low Stock & Expiry Alerts' },
            { key: 'adjust' as const, label: 'Adjust / Damage / Expired' },
            { key: 'transfers' as const, label: 'Transfers & Movements' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === t.key ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedGodown}
            onChange={(e) => setSelectedGodown(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
          >
            <option value="">All Godowns</option>
            {godowns.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.code})
              </option>
            ))}
          </select>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product, SKU, batch..."
            className="w-56 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
          />
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {success}
        </div>
      )}

      {tab === 'batches' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Godown</th>
                <th className="px-4 py-3">Batch #</th>
                <th className="px-4 py-3">Expiry (FEFO Order)</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Cost</th>
                <th className="px-4 py-3 text-right">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    No batch stock available. Receive stock via Purchase Management.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{b.productName}</div>
                      <div className="text-xs text-slate-500">
                        {b.sku} {b.brandName ? `• ${b.brandName}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{b.godown.name}</td>
                    <td className="px-4 py-3 font-mono text-xs">{b.batchNumber}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-700">
                          {b.expiryDate
                            ? new Date(b.expiryDate).toLocaleDateString('en-IN')
                            : 'No Expiry'}
                        </span>
                        {b.expiryStatus === 'EXPIRED' && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            EXPIRED
                          </span>
                        )}
                        {b.expiryStatus === 'NEAR_EXPIRY' && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                            {b.daysToExpiry}d left
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {b.quantity} {b.unitShortCode}
                    </td>
                    <td className="px-4 py-3 text-right">₹{b.unitCost.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right font-semibold">
                      ₹{b.stockValue.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'summary' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3 text-right">Received</th>
                <th className="px-4 py-3 text-right">Sold</th>
                <th className="px-4 py-3 text-right">Damaged</th>
                <th className="px-4 py-3 text-right">Expired</th>
                <th className="px-4 py-3 text-right">Current</th>
                <th className="px-4 py-3 text-right">Min Level</th>
                <th className="px-4 py-3 text-right">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(summary?.items ?? []).map((item) => (
                <tr key={item.productId} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{item.name}</div>
                    <div className="text-xs text-slate-500">{item.sku}</div>
                  </td>
                  <td className="px-4 py-3 text-right">{item.receivedQty}</td>
                  <td className="px-4 py-3 text-right">{item.soldQty}</td>
                  <td className="px-4 py-3 text-right text-amber-700">{item.damagedQty}</td>
                  <td className="px-4 py-3 text-right text-rose-700">{item.expiredQty}</td>
                  <td className="px-4 py-3 text-right font-semibold">
                    {item.currentStock} {item.unitShortCode}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-500">{item.minStockLevel}</td>
                  <td className="px-4 py-3 text-right font-semibold">
                    ₹{item.stockValue.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'alerts' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-amber-800">
              Low Stock Products ({alerts?.lowStockProducts.length ?? 0})
            </h2>
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {(alerts?.lowStockProducts ?? []).length === 0 ? (
                <li className="py-4 text-slate-500">All active products are above min level.</li>
              ) : (
                alerts?.lowStockProducts.map((p) => (
                  <li key={p.productId} className="flex justify-between py-2.5">
                    <div>
                      <div className="font-medium text-slate-900">{p.name}</div>
                      <div className="text-xs text-slate-500">{p.sku}</div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="font-bold text-amber-700">
                        Stock: {p.currentStock} {p.unitShortCode}
                      </div>
                      <div className="text-slate-500">Min: {p.minStockLevel}</div>
                    </div>
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-rose-800">
              Expiry Alerts (Within {alerts?.nearExpiryDays ?? 60} Days)
            </h2>
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {(alerts?.expiryAlerts ?? []).length === 0 ? (
                <li className="py-4 text-slate-500">No expired or near-expiry batches.</li>
              ) : (
                alerts?.expiryAlerts.map((b) => (
                  <li key={b.id} className="flex justify-between py-2.5">
                    <div>
                      <div className="font-medium text-slate-900">{b.productName}</div>
                      <div className="text-xs text-slate-500">
                        Batch: {b.batchNumber} • {b.godown.name}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="font-bold text-rose-700">
                        {b.expiryDate ? new Date(b.expiryDate).toLocaleDateString('en-IN') : ''}
                      </div>
                      <div className="text-slate-600">Qty: {b.quantity}</div>
                    </div>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      )}

      {tab === 'adjust' && (
        <form
          onKeyDown={handleTallyEnter}
          onSubmit={handleAdjustment}
          className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700">Godown *</label>
            <div className="mt-1">
              <TallyCombobox
                required
                options={godownOptions}
                value={adjGodownId}
                onChange={setAdjGodownId}
                placeholder="Type godown..."
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Product *</label>
            <div className="mt-1">
              <TallyCombobox
                required
                options={summaryProductOptions}
                value={adjProductId}
                onChange={setAdjProductId}
                placeholder="Type product or SKU..."
              />
            </div>
          </div>
          {enableBatchNumber && (
            <div>
              <label className="block text-xs font-medium text-slate-700">Batch Number</label>
              <input
                value={adjBatch}
                onChange={(e) => setAdjBatch(e.target.value)}
                placeholder="Optional (defaults to DEFAULT)"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700">Adjustment Type *</label>
            <select
              value={adjType}
              onChange={(e) => setAdjType(e.target.value as typeof adjType)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="DAMAGED_OUT">Damaged Stock (-)</option>
              <option value="EXPIRED_OUT">Expired Stock (-)</option>
              <option value="ADJUSTMENT_OUT">Manual Deduction (-)</option>
              <option value="ADJUSTMENT_IN">Manual Addition (+)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Quantity *</label>
            <input
              type="number"
              min={1}
              required
              value={adjQty}
              onChange={(e) => setAdjQty(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Date *</label>
            <input
              type="date"
              required
              value={adjDate}
              onChange={(e) => setAdjDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div className="sm:col-span-2 flex items-end gap-2">
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-700">Reason *</label>
              <input
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="e.g. Bottle leaked in transit"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Post Adjustment
            </button>
          </div>
        </form>
      )}

      {tab === 'transfers' && (
        <div className="space-y-6">
          <form
            onKeyDown={handleTallyEnter}
            onSubmit={handleTransfer}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-5"
          >
            <div className="sm:col-span-2">
              <TallyCombobox
                required
                options={batchTransferOptions}
                value={trfBalanceId}
                onChange={setTrfBalanceId}
                placeholder="Type source product or batch..."
              />
            </div>
            <TallyCombobox
              required
              options={godownOptions}
              value={trfToGodown}
              onChange={setTrfToGodown}
              placeholder="To Godown..."
            />
            <input
              type="number"
              min={1}
              required
              data-tally-field="true"
              value={trfQty}
              onChange={(e) => setTrfQty(e.target.value)}
              placeholder="Qty"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white"
            >
              Transfer Stock
            </button>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Movement</th>
                  <th className="px-4 py-3">Product / Batch</th>
                  <th className="px-4 py-3">Godown</th>
                  <th className="px-4 py-3 text-right">Qty Delta</th>
                  <th className="px-4 py-3">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5">
                      {new Date(m.createdAt).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-2.5 font-medium">{m.movementType}</td>
                    <td className="px-4 py-2.5">
                      {m.product.name} ({m.batch?.batchNumber ?? '—'})
                    </td>
                    <td className="px-4 py-2.5">{m.godown.name}</td>
                    <td
                      className={`px-4 py-2.5 text-right font-bold ${
                        m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{m.remarks ?? '—'}</td>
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
