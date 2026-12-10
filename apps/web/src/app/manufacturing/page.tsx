'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ErpShell } from '@/components/erp-shell';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch } from '@/lib/api-client';
import { useBusinessPreferences } from '@/lib/industry-prefs';

interface Product {
  id: string;
  name: string;
  sku: string;
  purchasePrice: number;
}

interface Godown {
  id: string;
  name: string;
}

interface BomRecipe {
  id: string;
  name: string;
  yieldQuantity: number;
  notes: string | null;
  finishedProduct: { id: string; name: string; sku: string };
  items: Array<{
    id: string;
    quantityReq: number;
    rawProduct: { id: string; name: string; sku: string; purchasePrice: number };
  }>;
}

interface ProductionOrder {
  id: string;
  productionNo: string;
  productionDate: string;
  batchCount: number;
  producedQty: number;
  batchNumber: string | null;
  remarks: string | null;
  godown: { id: string; name: string };
  bom: { name: string; finishedProduct: { id: string; name: string; sku: string } };
}

export default function ManufacturingPage() {
  const { prefs } = useBusinessPreferences();

  const [tab, setTab] = useState<'boms' | 'produce'>('boms');
  const [products, setProducts] = useState<Product[]>([]);
  const [godowns, setGodowns] = useState<Godown[]>([]);
  const [boms, setBoms] = useState<BomRecipe[]>([]);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Create BOM state
  const [bomName, setBomName] = useState('');
  const [finishedProductId, setFinishedProductId] = useState('');
  const [yieldQuantity, setYieldQuantity] = useState('1');
  const [rawLines, setRawLines] = useState<Array<{ rawProductId: string; quantityReq: string }>>([
    { rawProductId: '', quantityReq: '1' },
  ]);

  // Post production state
  const [prodBomId, setProdBomId] = useState('');
  const [prodGodownId, setProdGodownId] = useState('');
  const [batchCount, setBatchCount] = useState('1');
  const [batchNumber, setBatchNumber] = useState('');
  const [prodRemarks, setProdRemarks] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRows, gRows, bomRows, poRows] = await Promise.all([
        apiFetch<Product[]>('/masters/products?activeOnly=true'),
        apiFetch<Godown[]>('/inventory/godowns'),
        apiFetch<BomRecipe[]>('/manufacturing/boms'),
        apiFetch<ProductionOrder[]>('/manufacturing/productions'),
      ]);
      setProducts(pRows);
      setGodowns(gRows);
      setBoms(bomRows);
      setOrders(poRows);
      if (!prodGodownId && gRows[0]) setProdGodownId(gRows[0].id);
      if (!prodBomId && bomRows[0]) setProdBomId(bomRows[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load manufacturing data');
    } finally {
      setLoading(false);
    }
  }, [prodBomId, prodGodownId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const productOptions: TallyOption[] = useMemo(
    () =>
      products.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: `${p.sku} • Cost ₹${p.purchasePrice}`,
      })),
    [products],
  );

  async function handleCreateBom(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const validRaw = rawLines.filter((r) => r.rawProductId && Number(r.quantityReq) > 0);
    if (!finishedProductId || !bomName.trim() || validRaw.length === 0) {
      setError('Select finished product, recipe name, and at least one raw material.');
      return;
    }
    try {
      await apiFetch('/manufacturing/boms', {
        method: 'POST',
        body: JSON.stringify({
          finishedProductId,
          name: bomName.trim(),
          yieldQuantity: Math.max(1, Number(yieldQuantity) || 1),
          items: validRaw.map((r) => ({
            rawProductId: r.rawProductId,
            quantityReq: Number(r.quantityReq),
          })),
        }),
      });
      setBomName('');
      setFinishedProductId('');
      setYieldQuantity('1');
      setRawLines([{ rawProductId: '', quantityReq: '1' }]);
      setSuccess('BOM Recipe created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create BOM recipe');
    }
  }

  async function handleExecuteProduction(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!prodBomId || !(Number(batchCount) > 0)) {
      setError('Select a BOM recipe and batch count.');
      return;
    }
    try {
      const res = await apiFetch<{ productionNo: string; producedQty: number }>(
        '/manufacturing/productions',
        {
          method: 'POST',
          body: JSON.stringify({
            bomId: prodBomId,
            godownId: prodGodownId || undefined,
            batchCount: Math.max(1, Number(batchCount) || 1),
            batchNumber: prefs.enableBatchNumber ? batchNumber.trim() || undefined : undefined,
            remarks: prodRemarks.trim() || undefined,
          }),
        },
      );
      setBatchNumber('');
      setProdRemarks('');
      setSuccess(
        `Production ${res.productionNo} posted: raw stock consumed & ${res.producedQty} finished units added.`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post production batch');
    }
  }

  return (
    <ErpShell
      title="Manufacturing & Bill of Materials"
      subtitle="Define raw-to-finished BOM formulas and post production batches with automatic stock ledger updates"
    >
      {!prefs.enableBomProduction && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          BOM / Production module is hidden in the sidebar for your current industry preset. You can
          enable it permanently under{' '}
          <Link href="/settings" className="font-bold underline">
            Settings → Industry Profile
          </Link>
          .
        </div>
      )}

      <div className="mb-4 flex gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <button
          type="button"
          onClick={() => setTab('boms')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
            tab === 'boms' ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          BOM Recipes ({boms.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('produce')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
            tab === 'produce' ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          Production Runs ({orders.length})
        </button>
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

      {tab === 'boms' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateBom}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h3 className="text-sm font-bold text-slate-900">Create New BOM Formula</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Recipe Name *
                </label>
                <input
                  required
                  value={bomName}
                  onChange={(e) => setBomName(e.target.value)}
                  placeholder="e.g. Standard Batch 100"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Finished Good Product *
                </label>
                <TallyCombobox
                  options={productOptions}
                  value={finishedProductId}
                  onChange={setFinishedProductId}
                  placeholder="Choose finished product..."
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Output Yield Qty
                </label>
                <input
                  type="number"
                  min={1}
                  value={yieldQuantity}
                  onChange={(e) => setYieldQuantity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">Raw Materials Required</div>
              {rawLines.map((line, idx) => (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <div className="min-w-[260px] flex-1">
                    <TallyCombobox
                      options={productOptions}
                      value={line.rawProductId}
                      onChange={(val) => {
                        const copy = [...rawLines];
                        copy[idx] = { ...copy[idx], rawProductId: val };
                        if (val && idx === copy.length - 1) {
                          copy.push({ rawProductId: '', quantityReq: '1' });
                        }
                        setRawLines(copy);
                      }}
                      placeholder="Choose raw material..."
                    />
                  </div>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={line.quantityReq}
                    onChange={(e) => {
                      const copy = [...rawLines];
                      copy[idx] = { ...copy[idx], quantityReq: e.target.value };
                      setRawLines(copy);
                    }}
                    placeholder="Qty"
                    className="w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-right"
                  />
                  {rawLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRawLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-xs font-bold text-rose-600"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Save BOM Recipe
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {!loading && boms.length === 0 && (
              <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                No BOM recipes defined yet.
              </div>
            )}
            {boms.map((b) => (
              <div
                key={b.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{b.name}</div>
                    <div className="text-xs text-indigo-700">
                      Finished: {b.finishedProduct.name} (Yields {b.yieldQuantity})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProdBomId(b.id);
                      setTab('produce');
                    }}
                    className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white"
                  >
                    Run Batch
                  </button>
                </div>
                <ul className="divide-y divide-slate-100 text-xs text-slate-600">
                  {b.items.map((it) => (
                    <li key={it.id} className="flex justify-between py-1">
                      <span>{it.rawProduct.name}</span>
                      <span className="font-semibold text-slate-800">{it.quantityReq} units</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'produce' && (
        <div className="space-y-6">
          <form
            onSubmit={handleExecuteProduction}
            className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-5"
          >
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">BOM Recipe</label>
              <select
                value={prodBomId}
                onChange={(e) => setProdBomId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {boms.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} → {b.finishedProduct.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Godown</label>
              <select
                value={prodGodownId}
                onChange={(e) => setProdGodownId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {godowns.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Batches</label>
              <input
                type="number"
                min={1}
                value={batchCount}
                onChange={(e) => setBatchCount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            {prefs.enableBatchNumber && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Batch #</label>
                <input
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            )}
            <div className="sm:col-span-5 flex justify-between gap-3 pt-2">
              <input
                value={prodRemarks}
                onChange={(e) => setProdRemarks(e.target.value)}
                placeholder="Production notes / shift..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Post Production Batch
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Production #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">BOM / Product</th>
                  <th className="px-4 py-3">Godown</th>
                  <th className="px-4 py-3 text-right">Batches</th>
                  <th className="px-4 py-3 text-right">Produced Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                      No production runs posted yet.
                    </td>
                  </tr>
                )}
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3 font-semibold">{o.productionNo}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {new Date(o.productionDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">
                        {o.bom.finishedProduct.name}
                      </div>
                      <div className="text-[11px] text-slate-500">{o.bom.name}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">{o.godown.name}</td>
                    <td className="px-4 py-3 text-right">{o.batchCount}</td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-700">
                      +{o.producedQty}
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
