'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyBillDiscount, calculateLineTotals } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { UpiQrBadge } from '@/components/upi-qr';
import { apiFetch, apiFetchWithOfflineQueue, readInstantCache } from '@/lib/api-client';
import { useBusinessPreferences } from '@/lib/industry-prefs';
import { triggerCleanPrint } from '@/lib/invoice-print';

interface Dealer {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  gstin: string | null;
  loyaltyPoints?: number;
}

interface Godown {
  id: string;
  name: string;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  hsnCode: string | null;
  sacCode?: string | null;
  isService?: boolean;
  sellingPrice: number;
  dealerPrice: number;
  mrp: number;
  taxPercent: number;
  currentStock: number;
  secondaryUnitName?: string | null;
  unitConversionRate?: number | null;
  variantSize?: string | null;
  variantColor?: string | null;
}

interface CartLine {
  product: Product;
  qty: number;
  usePack: boolean;
  discountPercent: number;
  serialNumbers: string;
  variantLabel: string;
}

interface CompletedReceipt {
  invoiceNumber: string;
  date: string;
  customerName: string;
  paymentMode: string;
  subtotal: number;
  discount: number;
  couponDiscount?: number;
  tax: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  total: number;
  paid: number;
  stockWarning?: string;
  items: Array<{ name: string; qty: number; rate: number; amount: number; variant?: string }>;
}

export default function PosCounterPage() {
  const { prefs } = useBusinessPreferences();
  const scanInputRef = useRef<HTMLInputElement>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [godowns, setGodowns] = useState<Godown[]>([]);

  const [scanQuery, setScanQuery] = useState('');
  const [dealerId, setDealerId] = useState('');
  const [godownId, setGodownId] = useState('');
  const [isGstInvoice, setIsGstInvoice] = useState(true);
  const [isTaxInclusive, setIsTaxInclusive] = useState(false);
  const [billDiscountType, setBillDiscountType] = useState<'PERCENT' | 'FLAT'>('PERCENT');
  const [billDiscountValue, setBillDiscountValue] = useState('');
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'NEFT_RTGS'>('CASH');
  const [cashTendered, setCashTendered] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [receipt, setReceipt] = useState<CompletedReceipt | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [redeemPoints, setRedeemPoints] = useState('');

  const loadPosData = useCallback(async () => {
    const cProds = readInstantCache<Product[]>('/masters/products?activeOnly=true');
    const cDlrs = readInstantCache<Dealer[]>('/dealers');
    if (cProds) setProducts(cProds);
    if (cDlrs) setDealers(cDlrs);
    try {
      const [pRows, dRows, gRows] = await Promise.all([
        apiFetch<Product[]>('/masters/products?activeOnly=true'),
        apiFetch<Dealer[]>('/dealers'),
        apiFetch<Godown[]>('/inventory/godowns'),
      ]);
      setProducts(pRows);
      setDealers(dRows);
      setGodowns(gRows);
      if (!dealerId && dRows[0]) setDealerId(dRows[0].id);
      if (!godownId && gRows[0]) setGodownId(gRows[0].id);
    } catch (err) {
      if (!cProds) setError(err instanceof Error ? err.message : 'Failed to load POS items');
    }
  }, [dealerId, godownId]);

  useEffect(() => {
    void loadPosData();
  }, [loadPosData]);

  useEffect(() => {
    scanInputRef.current?.focus();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = scanQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 24);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode ?? '').toLowerCase().includes(q),
      )
      .slice(0, 24);
  }, [products, scanQuery]);

  function addToCart(prod: Product) {
    setError(null);
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === prod.id);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c));
      }
      return [
        ...prev,
        {
          product: prod,
          qty: 1,
          usePack: false,
          discountPercent: 0,
          serialNumbers: '',
          variantLabel: [prod.variantSize, prod.variantColor].filter(Boolean).join(' / '),
        },
      ];
    });
  }

  function handleScanKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = scanQuery.trim().toLowerCase();
    if (!q) return;
    const exact =
      products.find((p) => (p.barcode ?? '').toLowerCase() === q) ??
      products.find((p) => p.sku.toLowerCase() === q) ??
      filteredProducts[0];
    if (exact) {
      addToCart(exact);
      setScanQuery('');
    }
  }

  const cartSummary = useMemo(() => {
    const pricedLines = cart.map((line) => {
        const packFactor =
          prefs.enableMultiUom &&
          line.usePack &&
          line.product.unitConversionRate &&
          line.product.unitConversionRate > 1
            ? line.product.unitConversionRate
            : 1;
        const effectiveQty = line.qty * packFactor;
        const unitRate =
          line.product.sellingPrice > 0 ? line.product.sellingPrice : line.product.dealerPrice;
        const calc = calculateLineTotals({
          quantity: effectiveQty,
          unitPrice: unitRate,
          discountPercent: line.discountPercent,
          taxPercent: line.product.taxPercent,
          isGstApplicable: isGstInvoice,
          isTaxInclusive,
        });
        return {
          effectiveQty,
          totals: calc,
          taxPercent: isGstInvoice ? line.product.taxPercent : 0,
        };
      });
    const discountBasis = pricedLines.reduce(
      (sum, line) =>
        sum + (isTaxInclusive ? line.totals.netAmount : line.totals.taxableAmount),
      0,
    );
    const discountValue = Math.max(0, Number(billDiscountValue) || 0);
    const billDiscountAmount = Number(
      Math.min(
        discountBasis,
        billDiscountType === 'PERCENT'
          ? (discountBasis * Math.min(100, discountValue)) / 100
          : discountValue,
      ).toFixed(2),
    );
    const adjustedLines = applyBillDiscount(
      pricedLines.map(({ totals, taxPercent }) => ({ totals, taxPercent })),
      billDiscountAmount,
      isTaxInclusive,
    );
    return adjustedLines.reduce(
      (acc, totals, index) => ({
        itemsCount: acc.itemsCount + pricedLines[index].effectiveQty,
        subtotal: acc.subtotal + totals.grossAmount,
        discount: acc.discount + totals.discountAmount,
        taxable: acc.taxable + totals.taxableAmount,
        tax: acc.tax + totals.taxAmount,
        total: acc.total + totals.netAmount,
        billDiscountAmount,
        lines: [...acc.lines, totals],
      }),
      {
        itemsCount: 0,
        subtotal: 0,
        discount: 0,
        taxable: 0,
        tax: 0,
        total: 0,
        billDiscountAmount: 0,
        lines: [] as ReturnType<typeof calculateLineTotals>[],
      },
    );
  }, [cart, isGstInvoice, isTaxInclusive, prefs.enableMultiUom, billDiscountType, billDiscountValue]);

  async function handleCheckout() {
    setError(null);
    if (cart.length === 0) {
      setError('Add at least one item to bill.');
      return;
    }
    const targetDealerId = dealerId || dealers[0]?.id;
    if (!targetDealerId) {
      setError('Create at least one Walk-in / Customer party in Customers/Dealers first.');
      return;
    }
    setSaving(true);
    try {
      const party = dealers.find((d) => d.id === targetDealerId);
      const itemsPayload = cart.map((line) => {
        const packFactor =
          prefs.enableMultiUom &&
          line.usePack &&
          line.product.unitConversionRate &&
          line.product.unitConversionRate > 1
            ? line.product.unitConversionRate
            : 1;
        const unitRate =
          line.product.sellingPrice > 0 ? line.product.sellingPrice : line.product.dealerPrice;
        return {
          productId: line.product.id,
          quantity: Math.max(1, Math.round(line.qty * packFactor)),
          unitPrice: unitRate,
          discountPercent: line.discountPercent,
          variantLabel: prefs.enableVariantMatrix
            ? line.variantLabel.trim() || undefined
            : undefined,
          serialNumbers: prefs.enableSerialTracking
            ? line.serialNumbers.trim() || undefined
            : undefined,
        };
      });

      const res = await apiFetchWithOfflineQueue<{
        id: string;
        invoiceNumber: string;
        totalAmount: number;
        stockWarning?: string;
        couponDiscount?: number;
        cgstAmount?: number;
        sgstAmount?: number;
        igstAmount?: number;
      }>(
        '/sales/invoices',
        'POST',
        {
          dealerId: targetDealerId,
          godownId: godownId || undefined,
          isGstInvoice,
          isTaxInclusive,
          billDiscountAmount: cartSummary.billDiscountAmount,
          invoiceDate: new Date().toISOString().slice(0, 10),
          couponCode: appliedCoupon?.code || undefined,
          redeemLoyaltyPoints: Number(redeemPoints) > 0 ? Math.floor(Number(redeemPoints)) : undefined,
          items: itemsPayload,
        },
        `POS Bill (${party?.shopName || party?.name || 'Walk-in'})`,
      );

      const finalTotal = !res.queuedOffline
        ? Number(res.data?.totalAmount ?? cartSummary.total)
        : cartSummary.total;
      if (!res.queuedOffline && res.data?.id && finalTotal > 0) {
        try {
          await apiFetch('/collections', {
            method: 'POST',
            body: JSON.stringify({
              dealerId: targetDealerId,
              amount: finalTotal,
              paymentMode,
              paymentDate: new Date().toISOString().slice(0, 10),
              allocations: [{ salesInvoiceId: res.data.id, allocatedAmount: finalTotal }],
              remarks: `POS Counter (${paymentMode})`,
            }),
          });
        } catch {
          // Receipt recorded on invoice even if collection retry is needed
        }
      }

      setReceipt({
        invoiceNumber: res.queuedOffline ? 'OFFLINE-QUEUED' : res.data.invoiceNumber,
        date: new Date().toLocaleString('en-IN'),
        customerName: party?.shopName || party?.name || 'Walk-in Customer',
        paymentMode,
        subtotal: cartSummary.subtotal,
        discount: cartSummary.discount,
        couponDiscount: res.queuedOffline ? undefined : res.data?.couponDiscount,
        tax: cartSummary.tax,
        cgstAmount: res.queuedOffline ? undefined : res.data?.cgstAmount,
        sgstAmount: res.queuedOffline ? undefined : res.data?.sgstAmount,
        igstAmount: res.queuedOffline ? undefined : res.data?.igstAmount,
        total: finalTotal,
        paid: finalTotal,
        stockWarning: res.queuedOffline ? undefined : res.data?.stockWarning,
        items: cart.map((l, index) => {
          const packFactor =
            prefs.enableMultiUom && l.usePack && (l.product.unitConversionRate ?? 1) > 1
              ? l.product.unitConversionRate ?? 1
              : 1;
          const q = l.qty * packFactor;
          const rate = l.product.sellingPrice > 0 ? l.product.sellingPrice : l.product.dealerPrice;
          return {
            name: l.product.name,
            qty: q,
            rate,
            amount: cartSummary.lines[index]?.netAmount ?? q * rate,
            variant: l.variantLabel || undefined,
          };
        }),
      });
      setCart([]);
      setCashTendered('');
      setCouponInput('');
      setAppliedCoupon(null);
      setRedeemPoints('');
      setBillDiscountValue('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'POS checkout failed');
    } finally {
      setSaving(false);
    }
  }

  const changeDue = Math.max(
    0,
    (Number(cashTendered) || 0) -
      cartSummary.total +
      (appliedCoupon?.discountAmount ?? 0),
  );

  return (
    <ErpShell
      title="POS Retail Counter"
      subtitle="Scan barcode or tap products for rapid counter billing & thermal receipt printing"
    >
      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 print:hidden">
          {error}
        </div>
      )}

      {receipt && (
        <div className="mb-6 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 print:hidden">
            <div className="text-sm font-bold text-emerald-700">
              Bill Completed — {receipt.invoiceNumber}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => triggerCleanPrint()}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Print 80mm Receipt
              </button>
              <button
                type="button"
                onClick={() => {
                  setReceipt(null);
                  scanInputRef.current?.focus();
                }}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Next Customer
              </button>
            </div>
          </div>

          <div className="mx-auto w-[300px] border border-slate-300 bg-white p-3 font-mono text-[11px] text-slate-900 print:border-0">
            <div className="border-b border-dashed border-slate-400 pb-2 text-center">
              <div className="text-sm font-bold uppercase">{prefs.name || 'D.G.Yard One'}</div>
              {prefs.gstin && <div className="text-[10px]">GSTIN: {prefs.gstin}</div>}
              {prefs.phone && <div className="text-[10px]">Ph: {prefs.phone}</div>}
              <div className="mt-1 font-bold">RETAIL RECEIPT • {receipt.invoiceNumber}</div>
              <div className="text-[10px]">{receipt.date}</div>
            </div>
            <div className="border-b border-dashed border-slate-400 py-1.5 text-[10px]">
              Customer: {receipt.customerName} • Paid via {receipt.paymentMode}
            </div>
            {receipt.stockWarning && (
              <div className="border-b border-dashed border-amber-500 py-1.5 text-[10px] font-bold text-amber-800">
                ⚠ {receipt.stockWarning}
              </div>
            )}
            <div className="space-y-1 border-b border-dashed border-slate-400 py-1.5">
              {receipt.items.map((it, idx) => (
                <div key={idx}>
                  <div className="font-semibold">
                    {it.name} {it.variant ? `(${it.variant})` : ''}
                  </div>
                  <div className="flex justify-between">
                    <span>
                      {it.qty} × ₹{it.rate.toFixed(2)}
                    </span>
                    <span className="font-bold">₹{it.amount.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-0.5 py-1.5">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>₹{receipt.subtotal.toFixed(2)}</span>
              </div>
              {receipt.tax > 0 && (
                receipt.igstAmount ? (
                  <div className="flex justify-between">
                    <span>IGST</span>
                    <span>₹{receipt.igstAmount.toFixed(2)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span>CGST</span>
                      <span>₹{(receipt.cgstAmount ?? receipt.tax / 2).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST</span>
                      <span>
                        {(receipt.sgstAmount ?? receipt.tax - receipt.tax / 2).toFixed(2)}
                      </span>
                    </div>
                  </>
                )
              )}
              {receipt.discount > 0 && (
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span>-₹{receipt.discount.toFixed(2)}</span>
                </div>
              )}
              {receipt.couponDiscount && receipt.couponDiscount > 0 && (
                <div className="flex justify-between">
                  <span>Coupon</span>
                  <span>-₹{receipt.couponDiscount.toFixed(2)}</span>
                </div>
              )}
              {(receipt.couponDiscount ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span>Coupon</span>
                  <span>-₹{(receipt.couponDiscount ?? 0).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-300 pt-1 text-xs font-bold">
                <span>TOTAL PAID</span>
                <span>₹{receipt.total.toFixed(2)}</span>
              </div>
            </div>
            {prefs.upiId && (
              <div className="mt-2 flex justify-center">
                <UpiQrBadge
                  upiId={prefs.upiId}
                  payeeName={prefs.upiPayeeName || prefs.name || 'D.G.Yard One'}
                  amount={receipt.total}
                  reference={receipt.invoiceNumber}
                  size={76}
                />
              </div>
            )}
            <div className="mt-2 text-center text-[10px]">Thank You! Visit Again</div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 print:hidden">
        {/* Left: Barcode Scan & Product Quick Grid */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap gap-2">
              <input
                ref={scanInputRef}
                value={scanQuery}
                onChange={(e) => setScanQuery(e.target.value)}
                onKeyDown={handleScanKeyDown}
                placeholder="Scan Barcode or type Product / SKU and press Enter..."
                className="flex-1 rounded-xl border-2 border-indigo-200 px-3.5 py-2.5 text-sm font-medium focus:border-indigo-500 focus:outline-none"
              />
              <select
                value={godownId}
                onChange={(e) => setGodownId(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                {godowns.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {filteredProducts.map((p) => {
              const rate = p.sellingPrice > 0 ? p.sellingPrice : p.dealerPrice;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addToCart(p)}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-indigo-400 hover:shadow-sm"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900 line-clamp-2">{p.name}</div>
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      {p.sku} • {p.isService ? 'Service' : `Stock: ${p.currentStock}`}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-sm font-extrabold text-indigo-700">
                      ₹{rate.toFixed(0)}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      + Add
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Active Cart & Payment */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <select
                value={dealerId}
                onChange={(e) => setDealerId(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
              >
                {dealers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.shopName || d.name} ({d.mobile})
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={isGstInvoice}
                  onChange={(e) => setIsGstInvoice(e.target.checked)}
                />
                GST
              </label>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={isTaxInclusive}
                  onChange={(e) => setIsTaxInclusive(e.target.checked)}
                />
                Prices include GST
              </label>
            </div>

            {cart.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Cart empty. Scan a barcode or tap an item to begin billing.
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {cart.map((line, idx) => {
                  const rate =
                    line.product.sellingPrice > 0
                      ? line.product.sellingPrice
                      : line.product.dealerPrice;
                  const packOk =
                    prefs.enableMultiUom &&
                    Boolean(line.product.secondaryUnitName) &&
                    (line.product.unitConversionRate ?? 1) > 1;
                  return (
                    <div
                      key={line.product.id}
                      className="rounded-xl border border-slate-200 p-2.5 text-xs space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-slate-900">{line.product.name}</div>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-rose-600 font-bold"
                        >
                          ×
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, qty: Math.max(1, c.qty - 1) } : c,
                                ),
                              )
                            }
                            className="h-6 w-6 rounded border border-slate-300 font-bold"
                          >
                            -
                          </button>
                          <span className="w-7 text-center font-bold">{line.qty}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c)),
                              )
                            }
                            className="h-6 w-6 rounded border border-slate-300 font-bold"
                          >
                            +
                          </button>
                          {packOk && (
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((c, i) =>
                                    i === idx ? { ...c, usePack: !c.usePack } : c,
                                  ),
                                )
                              }
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                line.usePack
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {line.usePack
                                ? `${line.product.secondaryUnitName} (×${line.product.unitConversionRate})`
                                : 'Base Unit'}
                            </button>
                          )}
                        </div>
                        <div className="font-bold text-slate-900">
                          ₹
                          {(
                            line.qty *
                            (line.usePack ? line.product.unitConversionRate ?? 1 : 1) *
                            rate
                          ).toFixed(2)}
                        </div>
                      </div>
                      {(prefs.enableVariantMatrix || prefs.enableSerialTracking) && (
                        <div className="flex gap-1.5 pt-1">
                          {prefs.enableVariantMatrix && (
                            <input
                              value={line.variantLabel}
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((c, i) =>
                                    i === idx ? { ...c, variantLabel: e.target.value } : c,
                                  ),
                                )
                              }
                              placeholder="Size / Color"
                              className="w-1/2 rounded border border-slate-300 px-1.5 py-0.5 text-[11px]"
                            />
                          )}
                          {prefs.enableSerialTracking && (
                            <input
                              value={line.serialNumbers}
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((c, i) =>
                                    i === idx ? { ...c, serialNumbers: e.target.value } : c,
                                  ),
                                )
                              }
                              placeholder="IMEI / Serial #"
                              className="w-1/2 rounded border border-slate-300 px-1.5 py-0.5 text-[11px]"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-4 space-y-3 border-t border-slate-200 pt-3">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Items ({cartSummary.itemsCount})</span>
                <span>₹{cartSummary.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST Tax</span>
                <span>₹{cartSummary.tax.toFixed(2)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-slate-600">
                <label htmlFor="pos-bill-discount">Bill Discount</label>
                <div className="flex gap-1">
                  <input
                    id="pos-bill-discount"
                    type="number"
                    min={0}
                    max={billDiscountType === 'PERCENT' ? 100 : undefined}
                    step="0.01"
                    value={billDiscountValue}
                    onChange={(e) => setBillDiscountValue(e.target.value)}
                    className="w-20 rounded border border-slate-300 px-2 py-1 text-right"
                  />
                  <select
                    value={billDiscountType}
                    onChange={(e) => setBillDiscountType(e.target.value as 'PERCENT' | 'FLAT')}
                    aria-label="Bill discount type"
                    className="rounded border border-slate-300 bg-white px-1.5"
                  >
                    <option value="PERCENT">%</option>
                    <option value="FLAT">₹</option>
                  </select>
                </div>
              </div>
              {appliedCoupon && (
                <div className="flex justify-between font-semibold text-emerald-700">
                  <span>Coupon ({appliedCoupon.code})</span>
                  <span>-₹{appliedCoupon.discountAmount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold text-slate-900">
                <span>Payable Total</span>
                <span>
                  ₹{Math.max(0, cartSummary.total - (appliedCoupon?.discountAmount ?? 0)).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <input
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="Coupon code"
                className="flex-1 min-w-[100px] rounded-lg border border-slate-300 px-2.5 py-1.5 uppercase"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!couponInput.trim()) return;
                  setError(null);
                  try {
                    const v = await apiFetch<{ code: string; discountAmount: number }>(
                      '/sales/coupons/validate',
                      {
                        method: 'POST',
                        body: JSON.stringify({ code: couponInput, billSubtotal: cartSummary.subtotal }),
                      },
                    );
                    setAppliedCoupon(v);
                  } catch (err) {
                    setAppliedCoupon(null);
                    setError(err instanceof Error ? err.message : 'Invalid coupon');
                  }
                }}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                Apply
              </button>
              {(() => {
                const activeParty = dealers.find((d) => d.id === (dealerId || dealers[0]?.id));
                if (!activeParty || !(activeParty.loyaltyPoints && activeParty.loyaltyPoints > 0)) {
                  return null;
                }
                return (
                  <input
                    type="number"
                    min={0}
                    max={activeParty.loyaltyPoints}
                    value={redeemPoints}
                    onChange={(e) => setRedeemPoints(e.target.value)}
                    placeholder={`Redeem (${activeParty.loyaltyPoints} pts)`}
                    className="w-32 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5"
                  />
                );
              })()}
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-xs">
              {(
                [
                  { id: 'CASH', label: 'Cash' },
                  { id: 'UPI', label: 'UPI QR' },
                  { id: 'NEFT_RTGS', label: 'Card / Bank' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaymentMode(m.id)}
                  className={`rounded-lg py-2 font-semibold ${
                    paymentMode === m.id
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {paymentMode === 'CASH' && cartSummary.total > 0 && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <input
                  type="number"
                  step="1"
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  placeholder="Cash Received ₹"
                  className="w-36 rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
                <span className="font-semibold text-emerald-700">
                  Change: ₹{changeDue.toFixed(2)}
                </span>
              </div>
            )}

            {paymentMode === 'UPI' && prefs.upiId && cartSummary.total > 0 && (
              <div className="flex justify-center rounded-xl border border-slate-200 bg-slate-50 p-2">
                <UpiQrBadge
                  upiId={prefs.upiId}
                  payeeName={prefs.upiPayeeName || prefs.name || 'D.G.Yard One'}
                  amount={cartSummary.total}
                  reference="POS-COUNTER"
                  size={96}
                />
              </div>
            )}

            <button
              type="button"
              disabled={saving || cart.length === 0}
              onClick={() => void handleCheckout()}
              className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving
                ? 'Completing Bill...'
                : `Complete & Print Bill (₹${cartSummary.total.toFixed(2)})`}
            </button>
          </div>
        </div>
      </div>
    </ErpShell>
  );
}
