'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ORDER_SOURCES,
  calculateLineTotals,
  type OrderSource,
} from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import {
  QuickDealerModal,
  QuickProductModal,
  type QuickDealerInitial,
  type QuickProductInitial,
} from '@/components/quick-master-modals';
import { ShortcutsHelpButton } from '@/components/shortcuts-popover';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch, apiFetchWithOfflineQueue, readInstantCache } from '@/lib/api-client';
import { handleTallyEnter } from '@/lib/tally-keyboard';

interface DealerOption {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  gstin?: string | null;
  outstanding: number;
  creditLimit: number;
}

interface ProductOption {
  id: string;
  name: string;
  sku: string;
  hsnCode?: string | null;
  barcode: string | null;
  purchasePrice: number;
  dealerPrice: number;
  sellingPrice: number;
  taxPercent: number;
  currentStock: number;
  brand: { name: string } | null;
  company: { name: string } | null;
}

interface CartLine {
  productId: string;
  quantity: number;
  freeQuantity: number;
  discountPercent: number;
  unitPrice?: number;
  customRate?: boolean;
}

export default function OrderBookingPage() {
  const [orderSource, setOrderSource] = useState<OrderSource>('PHONE');
  const [dealers, setDealers] = useState<DealerOption[]>([]);
  const [dealerId, setDealerId] = useState('');
  const [lastDealerRates, setLastDealerRates] = useState<
    Record<string, { unitPrice: number; discountPercent: number; invoiceNumber: string; invoiceDate: string }>
  >({});
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [cart, setCart] = useState<CartLine[]>([
    { productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 },
  ]);
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [dealerModal, setDealerModal] = useState<QuickDealerInitial | null>(null);
  const [productModal, setProductModal] = useState<{
    rowIdx: number;
    initial: QuickProductInitial;
  } | null>(null);

  const loadMasters = useCallback(async () => {
    const cDealers = readInstantCache<DealerOption[]>('/dealers');
    const cProds = readInstantCache<ProductOption[]>('/masters/products?activeOnly=true');
    if (cDealers) setDealers(cDealers);
    if (cProds) setProducts(cProds);
    try {
      const [dlrs, prods] = await Promise.all([
        apiFetch<DealerOption[]>('/dealers'),
        apiFetch<ProductOption[]>('/masters/products?activeOnly=true'),
      ]);
      setDealers(dlrs);
      setProducts(prods);
    } catch (err) {
      if (!cDealers && !cProds) {
        setError(err instanceof Error ? err.message : 'Failed to load dealers/products');
      }
    }
  }, []);

  useEffect(() => {
    void loadMasters();
  }, [loadMasters]);

  const dealerOptions: TallyOption[] = useMemo(
    () =>
      dealers.map((d) => ({
        value: d.id,
        label: d.shopName || d.name || 'Dealer',
        sublabel: `${d.mobile || ''} • Due ₹${Number(d.outstanding ?? 0).toFixed(0)}`,
        keywords: `${d.name || ''} ${d.gstin ?? ''}`,
      })),
    [dealers],
  );

  const productOptions: TallyOption[] = useMemo(
    () =>
      products.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: `Stk: ${Number(p.currentStock ?? 0)} • ₹${Number(
          Number(p.dealerPrice ?? 0) > 0 ? p.dealerPrice : p.sellingPrice ?? 0,
        ).toFixed(0)}`,
        keywords: `${p.sku || ''} ${p.barcode ?? ''} ${p.brand?.name ?? ''} ${p.company?.name ?? ''}`,
      })),
    [products],
  );

  const selectedDealer = dealers.find((d) => d.id === dealerId) ?? null;

  useEffect(() => {
    if (!dealerId) {
      setLastDealerRates({});
      return;
    }
    let active = true;
    void apiFetch<{
      rates: Record<
        string,
        { unitPrice: number; discountPercent: number; invoiceNumber: string; invoiceDate: string }
      >;
    }>(`/sales/last-rates?dealerId=${encodeURIComponent(dealerId)}`)
      .then((res) => {
        if (!active) return;
        const nextRates = res?.rates ?? {};
        setLastDealerRates(nextRates);
        setCart((prev) =>
          prev.map((c) => {
            if (!c.productId || c.customRate) return c;
            const hit = nextRates[c.productId];
            if (!hit) return c;
            return {
              ...c,
              unitPrice: hit.unitPrice,
              ...(hit.discountPercent > 0 && c.discountPercent === 0
                ? { discountPercent: hit.discountPercent }
                : {}),
            };
          }),
        );
      })
      .catch(() => {
        if (active) setLastDealerRates({});
      });
    return () => {
      active = false;
    };
  }, [dealerId]);

  function resolveOrderDefaultRate(productId: string) {
    const hit = lastDealerRates[productId];
    if (hit) return { unitPrice: hit.unitPrice, discountPercent: hit.discountPercent };
    const prod = products.find((p) => p.id === productId);
    const base = prod ? (prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice) : 0;
    return { unitPrice: base, discountPercent: 0 };
  }

  function updateLine(idx: number, patch: Partial<CartLine>) {
    setCart((prev) => {
      const copy = [...prev];
      const nextPatch = { ...patch };
      if (patch.productId !== undefined && patch.unitPrice === undefined) {
        if (patch.productId) {
          const resolved = resolveOrderDefaultRate(patch.productId);
          nextPatch.unitPrice = resolved.unitPrice;
          nextPatch.discountPercent = resolved.discountPercent;
          nextPatch.customRate = false;
        } else {
          nextPatch.unitPrice = undefined;
          nextPatch.customRate = false;
        }
      }
      copy[idx] = { ...copy[idx], ...nextPatch };
      if (patch.productId && idx === copy.length - 1) {
        copy.push({ productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 });
      }
      return copy;
    });
  }

  function quickAddOrderProduct(productId: string) {
    if (!productId) return;
    const resolved = resolveOrderDefaultRate(productId);
    setCart((prev) => {
      const existingIdx = prev.findIndex((c) => c.productId === productId);
      if (existingIdx >= 0) {
        return prev.map((c, i) =>
          i === existingIdx ? { ...c, quantity: c.quantity + 1 } : c,
        );
      }
      const emptyIdx = prev.findIndex((c) => !c.productId);
      if (emptyIdx >= 0) {
        const next = prev.map((c, i) =>
          i === emptyIdx
            ? {
                productId,
                quantity: 1,
                freeQuantity: 0,
                discountPercent: resolved.discountPercent,
                unitPrice: resolved.unitPrice,
              }
            : c,
        );
        if (!next.some((c) => !c.productId)) {
          next.push({ productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 });
        }
        return next;
      }
      return [
        ...prev,
        {
          productId,
          quantity: 1,
          freeQuantity: 0,
          discountPercent: resolved.discountPercent,
          unitPrice: resolved.unitPrice,
        },
        { productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 },
      ];
    });
  }

  const totals = cart.reduce(
    (acc, line) => {
      const prod = products.find((p) => p.id === line.productId);
      if (!prod) return acc;
      const defaultPrice = prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice;
      const unitPrice =
        typeof line.unitPrice === 'number' && Number.isFinite(line.unitPrice)
          ? line.unitPrice
          : (lastDealerRates[line.productId]?.unitPrice ?? defaultPrice);
      const calc = calculateLineTotals({
        quantity: line.quantity,
        unitPrice,
        discountPercent: line.discountPercent,
        taxPercent: prod.taxPercent,
        isGstApplicable: true,
      });
      return {
        gross: acc.gross + calc.grossAmount,
        discount: acc.discount + calc.discountAmount,
        tax: acc.tax + calc.taxAmount,
        net: acc.net + calc.netAmount,
      };
    },
    { gross: 0, discount: 0, tax: 0, net: 0 },
  );

  const submitOrder = useCallback(
    async (status: 'DRAFT' | 'SUBMITTED') => {
      const validLines = cart
        .filter((c) => c.productId && c.quantity > 0)
        .map((c) => {
          const prod = products.find((p) => p.id === c.productId);
          const defaultPrice = prod ? (prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice) : 0;
          const unitPrice =
            typeof c.unitPrice === 'number' && Number.isFinite(c.unitPrice)
              ? c.unitPrice
              : (lastDealerRates[c.productId]?.unitPrice ?? defaultPrice);
          return {
            productId: c.productId,
            quantity: c.quantity,
            freeQuantity: c.freeQuantity,
            discountPercent: c.discountPercent,
            unitPrice,
          };
        });
      if (!selectedDealer) {
        setError('Select a dealer first.');
        return;
      }
      if (validLines.length === 0) {
        setError('Add at least one product to the order.');
        return;
      }

      setSubmitting(true);
      setError(null);
      setSuccess(null);
      try {
        const res = await apiFetchWithOfflineQueue<{ orderNumber: string; totalAmount: number }>(
          '/orders',
          'POST',
          {
            dealerId: selectedDealer.id,
            orderSource,
            status,
            remarks: remarks || undefined,
            items: validLines,
          },
          `Order (${selectedDealer.shopName})`,
        );
        setCart([{ productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 }]);
        setRemarks('');
        setSuccess(
          res.queuedOffline
            ? `Saved locally in Offline Queue for ${selectedDealer.shopName} — will auto-sync when online.`
            : `Order ${res.data.orderNumber} (${status}) saved for ${selectedDealer.shopName} — ₹${Number(
                res.data.totalAmount,
              ).toFixed(2)}.`,
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to submit order');
      } finally {
        setSubmitting(false);
      }
    },
    [cart, selectedDealer, orderSource, remarks, products, lastDealerRates],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void submitOrder('SUBMITTED');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submitOrder]);

  return (
    <ErpShell
      title="Order Booking"
      subtitle="Book customer orders quickly online or offline"
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {success}
        </div>
      )}

      <form
        onKeyDown={handleTallyEnter}
        onSubmit={(e) => {
          e.preventDefault();
          void submitOrder('SUBMITTED');
        }}
        className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-visible"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-slate-200 bg-slate-50/90 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white">
              New Order
            </span>
            <div className="flex gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
              {ORDER_SOURCES.map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setOrderSource(src)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                    orderSource === src
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {src.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ShortcutsHelpButton />
            <Link
              href="/orders"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              View Orders →
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-white p-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Customer / Dealer *
            </label>
            <div className="mt-1">
              <TallyCombobox
                required
                options={dealerOptions}
                value={dealerId}
                onChange={setDealerId}
                placeholder="Search dealer or mobile..."
                createLabel="New Dealer"
                onQuickCreate={(q) => setDealerModal({ shopName: q, name: q })}
                onQuickEdit={(id) => {
                  const d = dealers.find((x) => x.id === id);
                  if (d) {
                    setDealerModal({
                      id: d.id,
                      shopName: d.shopName,
                      name: d.name,
                      mobile: d.mobile,
                      gstin: d.gstin,
                    });
                  }
                }}
              />
            </div>
            {selectedDealer && (
              <div className="mt-1 flex gap-4 text-xs font-semibold">
                <span className="text-amber-700">
                  Due Balance: ₹{Number(selectedDealer.outstanding ?? 0).toFixed(2)}
                </span>
                <span className="text-slate-500">
                  Credit Limit: ₹{Number(selectedDealer.creditLimit ?? 0).toFixed(2)}
                </span>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Delivery Notes (Optional)
            </label>
            <input
              data-tally-field="true"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Send by evening tempo"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/50 px-4 py-2.5 text-xs">
          <span className="font-semibold text-slate-700">Add Items</span>
          <div className="w-full sm:w-96">
            <TallyCombobox
              options={productOptions}
              value=""
              resetOnSelect
              onChange={(val) => quickAddOrderProduct(val)}
              placeholder="Search item, SKU or barcode..."
            />
          </div>
        </div>

        <div className="overflow-x-visible">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-2 py-2 w-8">#</th>
                <th className="px-2 py-2 min-w-[260px]">Product Item</th>
                <th className="px-2 py-2 w-20 text-right">Qty</th>
                <th className="px-2 py-2 w-16 text-right">Free</th>
                <th className="px-2 py-2 w-24 text-right">Rate ₹</th>
                <th className="px-2 py-2 w-20 text-right">Disc %</th>
                <th className="px-2 py-2 w-28 text-right">Net ₹</th>
                <th className="px-2 py-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cart.map((line, idx) => {
                const prod = products.find((p) => p.id === line.productId);
                const defaultPrice = prod
                  ? prod.dealerPrice > 0
                    ? prod.dealerPrice
                    : prod.sellingPrice
                  : 0;
                const lastPartyRate = line.productId ? lastDealerRates[line.productId] : undefined;
                const rate =
                  typeof line.unitPrice === 'number' && Number.isFinite(line.unitPrice)
                    ? line.unitPrice
                    : (lastPartyRate?.unitPrice ?? defaultPrice);
                const calc = prod
                  ? calculateLineTotals({
                      quantity: line.quantity,
                      unitPrice: rate,
                      discountPercent: line.discountPercent,
                      taxPercent: prod.taxPercent,
                      isGstApplicable: true,
                    })
                  : null;
                return (
                  <tr key={idx} className="hover:bg-blue-50/30">
                    <td className="px-2 py-1.5 text-slate-500">{idx + 1}</td>
                    <td className="px-2 py-1.5">
                      <TallyCombobox
                        required={!cart.some((c) => c.productId) && idx === 0}
                        options={productOptions}
                        value={line.productId}
                        onChange={(val) => updateLine(idx, { productId: val })}
                        placeholder="Type product, brand, SKU or barcode..."
                        createLabel="New Item"
                        onQuickCreate={(q) =>
                          setProductModal({ rowIdx: idx, initial: { name: q } })
                        }
                        onQuickEdit={(id) => {
                          const p = products.find((x) => x.id === id);
                          if (p) {
                            setProductModal({
                              rowIdx: idx,
                              initial: {
                                id: p.id,
                                name: p.name,
                                sku: p.sku,
                                hsnCode: p.hsnCode,
                                purchasePrice: p.purchasePrice,
                                dealerPrice: p.dealerPrice,
                                sellingPrice: p.sellingPrice,
                                taxPercent: p.taxPercent,
                              },
                            });
                          }
                        }}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={1}
                        data-tally-field="true"
                        value={line.quantity}
                        onChange={(e) =>
                          updateLine(idx, { quantity: Math.max(1, Number(e.target.value) || 1) })
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        data-tally-field="true"
                        value={line.freeQuantity}
                        onChange={(e) =>
                          updateLine(idx, {
                            freeQuantity: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={!prod}
                        data-tally-field="true"
                        value={prod ? rate : ''}
                        onChange={(e) =>
                          updateLine(idx, {
                            unitPrice: Math.max(0, Number(e.target.value) || 0),
                            customRate: true,
                          })
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 text-right disabled:bg-slate-50"
                      />
                      {lastPartyRate && (
                        <div className="mt-0.5 text-right text-[10px] font-semibold text-indigo-600">
                          Last: ₹{lastPartyRate.unitPrice.toFixed(2)}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.5"
                        data-tally-field="true"
                        value={line.discountPercent}
                        onChange={(e) =>
                          updateLine(idx, {
                            discountPercent: Math.min(
                              100,
                              Math.max(0, Number(e.target.value) || 0),
                            ),
                          })
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold">
                      {calc ? `₹${calc.netAmount.toFixed(2)}` : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {cart.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-rose-600 hover:underline"
                        >
                          ×
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-b-lg border-t border-slate-200 bg-slate-50 px-4 py-3">
          <button
            type="button"
            onClick={() =>
              setCart((prev) => [
                ...prev,
                { productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 },
              ])
            }
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            + Add Item Row
          </button>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span>Subtotal: ₹{totals.gross.toFixed(2)}</span>
            <span>Disc: -₹{totals.discount.toFixed(2)}</span>
            <span>GST: ₹{totals.tax.toFixed(2)}</span>
            <span className="text-base font-bold text-slate-900">
              Total: ₹{totals.net.toFixed(2)}
            </span>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitOrder('DRAFT')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-100"
            >
              Save Draft
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-600 px-5 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit Order (Ctrl+S)'}
            </button>
          </div>
        </div>
      </form>

      {dealerModal && (
        <QuickDealerModal
          initial={dealerModal}
          onClose={() => setDealerModal(null)}
          onSaved={(saved) => {
            setDealerModal(null);
            setDealerId(saved.id);
            void loadMasters();
          }}
        />
      )}

      {productModal && (
        <QuickProductModal
          initial={productModal.initial}
          onClose={() => setProductModal(null)}
          onSaved={(saved) => {
            const idx = productModal.rowIdx;
            setProductModal(null);
            updateLine(idx, { productId: saved.id });
            void loadMasters();
          }}
        />
      )}
    </ErpShell>
  );
}
