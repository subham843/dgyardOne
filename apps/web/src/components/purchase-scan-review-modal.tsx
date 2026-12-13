'use client';

import React, { useMemo, useState } from 'react';
import { calculateLineTotals } from '@dgyard/shared';
import type { BillScanResult } from '@/lib/image-scan';

export interface ReviewVerifiedItem {
  included: boolean;
  mode: 'existing' | 'create';
  productId: string;
  newProductName: string;
  newProductSku: string;
  newProductBarcode: string;
  newProductHsn: string;
  newProductMrp: string;
  batchNumber: string;
  manufacturingDate: string;
  expiryDate: string;
  quantity: string;
  purchaseRate: string;
  discountPercent: string;
  taxPercent: string;
}

export interface VerifiedPurchaseReviewPayload {
  supplierMode: 'existing' | 'create';
  existingSupplierId: string;
  newSupplierName: string;
  newSupplierGstin: string;
  newSupplierMobile: string;
  supplierInvoiceNumber: string;
  purchaseDate: string;
  items: ReviewVerifiedItem[];
}

interface PurchaseScanReviewModalProps {
  scanResult: BillScanResult;
  suppliers: Array<{ id: string; name: string; gstin?: string | null }>;
  products: Array<{
    id: string;
    name: string;
    sku: string;
    purchasePrice: number;
    taxPercent: number;
  }>;
  submitting: boolean;
  onCancel: () => void;
  onConfirmFillForm: (payload: VerifiedPurchaseReviewPayload) => Promise<void>;
  onConfirmPostNow: (payload: VerifiedPurchaseReviewPayload) => Promise<void>;
}

export function PurchaseScanReviewModal({
  scanResult,
  suppliers,
  products,
  submitting,
  onCancel,
  onConfirmFillForm,
  onConfirmPostNow,
}: PurchaseScanReviewModalProps) {
  const [supplierMode, setSupplierMode] = useState<'existing' | 'create'>(
    scanResult.matchedSupplierId ? 'existing' : scanResult.suggestedNewSupplier ? 'create' : 'existing',
  );
  const [existingSupplierId, setExistingSupplierId] = useState(
    scanResult.matchedSupplierId ?? '',
  );
  const [newSupplierName, setNewSupplierName] = useState(scanResult.supplierName ?? '');
  const [newSupplierGstin, setNewSupplierGstin] = useState(scanResult.supplierGstin ?? '');
  const [newSupplierMobile, setNewSupplierMobile] = useState(scanResult.supplierMobile ?? '');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState(
    scanResult.supplierInvoiceNumber ?? '',
  );
  const [purchaseDate, setPurchaseDate] = useState(
    scanResult.purchaseDate || new Date().toISOString().slice(0, 10),
  );
  const [showRawText, setShowRawText] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [items, setItems] = useState<ReviewVerifiedItem[]>(() => {
    if (scanResult.items.length === 0) {
      return [
        {
          included: true,
          mode: 'existing',
          productId: '',
          newProductName: '',
          newProductSku: '',
          newProductBarcode: '',
          newProductHsn: '',
          newProductMrp: '0',
          batchNumber: '',
          manufacturingDate: '',
          expiryDate: '',
          quantity: '1',
          purchaseRate: '0',
          discountPercent: '0',
          taxPercent: '18',
        },
      ];
    }
    return scanResult.items.map((it) => {
      const code = it.skuOrBarcode?.trim() || '';
      const isBarcode = /^\d{8,14}$/.test(code);
      return {
        included: true,
        mode: it.matchedProductId ? 'existing' : 'create',
        productId: it.matchedProductId ?? '',
        newProductName: it.productName ?? '',
        newProductSku: it.suggestedSku || (!isBarcode && code ? code : ''),
        newProductBarcode: isBarcode ? code : '',
        newProductHsn: it.hsnCode ?? '',
        newProductMrp: String(it.mrp && it.mrp > 0 ? it.mrp : it.purchaseRate || 0),
        batchNumber: it.batchNumber ?? '',
        manufacturingDate: it.manufacturingDate ?? '',
        expiryDate: it.expiryDate ?? '',
        quantity: String(Math.max(1, Math.round(it.quantity || 1))),
        purchaseRate: String(Math.max(0, it.purchaseRate || 0)),
        discountPercent: String(Math.max(0, it.discountPercent || 0)),
        taxPercent: String(it.taxPercent ?? 18),
      };
    });
  });

  function updateItem(idx: number, patch: Partial<ReviewVerifiedItem>) {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  const summary = useMemo(() => {
    const active = items.filter((it) => it.included);
    const newProductsCount = active.filter((it) => it.mode === 'create').length;
    const total = active.reduce((sum, it) => {
      const calc = calculateLineTotals({
        quantity: Math.max(0, Number(it.quantity) || 0),
        unitPrice: Math.max(0, Number(it.purchaseRate) || 0),
        discountPercent: Math.min(100, Math.max(0, Number(it.discountPercent) || 0)),
        taxPercent: Math.min(100, Math.max(0, Number(it.taxPercent) || 0)),
        isGstApplicable: true,
      });
      return sum + calc.netAmount;
    }, 0);
    return { activeCount: active.length, newProductsCount, total };
  }, [items]);

  function validateAndBuild(requireFullBill: boolean): VerifiedPurchaseReviewPayload | null {
    setLocalError(null);
    if (supplierMode === 'existing' && !existingSupplierId) {
      if (requireFullBill) {
        setLocalError('Select an existing Supplier or switch to "Create New Supplier".');
        return null;
      }
    }
    if (supplierMode === 'create' && newSupplierName.trim().length < 2) {
      setLocalError('Enter a valid New Supplier Name (min 2 chars).');
      return null;
    }
    if (requireFullBill && !supplierInvoiceNumber.trim()) {
      setLocalError('Supplier Invoice Number is required before posting Purchase Bill.');
      return null;
    }

    const active = items.filter((it) => it.included);
    if (active.length === 0) {
      setLocalError('Select at least one line item.');
      return null;
    }
    for (let i = 0; i < active.length; i += 1) {
      const row = active[i];
      if (row.mode === 'existing' && !row.productId && requireFullBill) {
        setLocalError(`Row #${i + 1}: Choose an existing Product or mark "Create New Product".`);
        return null;
      }
      if (row.mode === 'create' && row.newProductName.trim().length < 2) {
        setLocalError(`Row #${i + 1}: Enter a valid New Product Name.`);
        return null;
      }
    }

    return {
      supplierMode,
      existingSupplierId,
      newSupplierName: newSupplierName.trim(),
      newSupplierGstin: newSupplierGstin.trim().toUpperCase(),
      newSupplierMobile: newSupplierMobile.trim(),
      supplierInvoiceNumber: supplierInvoiceNumber.trim(),
      purchaseDate,
      items: active,
    };
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 backdrop-blur-md sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/70 bg-white/95 shadow-2xl animate-ios-scale-in">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-5 py-3.5 text-white">
          <div>
            <h3 className="text-sm font-bold tracking-tight">
              Verify Scanned Purchase Bill — Review Before Saving
            </h3>
            <p className="text-[11px] text-indigo-200/80">
              Engine: {scanResult.usedOcr ? 'On-Device Tesseract OCR' : 'Local PDF.js Parser'} • Zero external AI API • Inventory &amp; Accounts update only after confirmation
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRawText((s) => !s)}
              className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-medium text-slate-100 hover:bg-white/20"
            >
              {showRawText ? 'Hide OCR Text' : 'View Extracted Text'}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-white/20"
            >
              Esc
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {localError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {localError}
            </div>
          )}

          {scanResult.duplicateBillWarning && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              Duplicate Alert: {scanResult.duplicateBillWarning}
            </div>
          )}

          {showRawText && (
            <pre className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700 whitespace-pre-wrap">
              {scanResult.rawText}
            </pre>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 lg:col-span-2">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">1. Supplier / Party Review</span>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSupplierMode('existing')}
                    className={`rounded px-2 py-0.5 font-semibold ${
                      supplierMode === 'existing'
                        ? 'bg-emerald-600 text-white'
                        : 'border border-slate-300 bg-white text-slate-600'
                    }`}
                  >
                    Use Existing Party
                  </button>
                  <button
                    type="button"
                    onClick={() => setSupplierMode('create')}
                    className={`rounded px-2 py-0.5 font-semibold ${
                      supplierMode === 'create'
                        ? 'bg-amber-600 text-white'
                        : 'border border-slate-300 bg-white text-slate-600'
                    }`}
                  >
                    + Create New Supplier
                  </button>
                </div>
              </div>

              {supplierMode === 'existing' ? (
                <div>
                  <select
                    value={existingSupplierId}
                    onChange={(e) => setExistingSupplierId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="">-- Select Existing Supplier --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} {s.gstin ? `(${s.gstin})` : ''}
                      </option>
                    ))}
                  </select>
                  {scanResult.supplierName && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Detected from bill: <strong>{scanResult.supplierName}</strong>
                      {scanResult.supplierGstin ? ` • GSTIN ${scanResult.supplierGstin}` : ''}
                    </p>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">New Supplier Name *</label>
                    <input
                      value={newSupplierName}
                      onChange={(e) => setNewSupplierName(e.target.value)}
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">GSTIN</label>
                    <input
                      value={newSupplierGstin}
                      onChange={(e) => setNewSupplierGstin(e.target.value)}
                      placeholder="15-char GSTIN"
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Mobile (10 digits)</label>
                    <input
                      value={newSupplierMobile}
                      onChange={(e) => setNewSupplierMobile(e.target.value)}
                      placeholder="Optional"
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2 text-xs">
              <p className="font-bold text-slate-800">2. Invoice Header</p>
              <div>
                <label className="block text-[11px] font-medium text-slate-700">Supplier Invoice No</label>
                <input
                  value={supplierInvoiceNumber}
                  onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700">Billing Date</label>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1"
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between bg-slate-100 px-3 py-2 text-xs">
              <span className="font-bold text-slate-800">
                3. Extracted Products & Line Items ({items.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    {
                      included: true,
                      mode: 'create',
                      productId: '',
                      newProductName: '',
                      newProductSku: '',
                      newProductBarcode: '',
                      newProductHsn: '',
                      newProductMrp: '0',
                      batchNumber: '',
                      manufacturingDate: '',
                      expiryDate: '',
                      quantity: '1',
                      purchaseRate: '0',
                      discountPercent: '0',
                      taxPercent: '18',
                    },
                  ])
                }
                className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
              >
                + Add Line
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left text-[11px] font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="px-2 py-2">Use</th>
                    <th className="px-2 py-2 min-w-[260px]">Product Match / New Suggestion</th>
                    <th className="px-2 py-2 w-24">Batch / Exp</th>
                    <th className="px-2 py-2 w-16 text-right">Qty</th>
                    <th className="px-2 py-2 w-20 text-right">Rate ₹</th>
                    <th className="px-2 py-2 w-16 text-right">Disc%</th>
                    <th className="px-2 py-2 w-16 text-right">GST%</th>
                    <th className="px-2 py-2 w-24 text-right">Amount ₹</th>
                    <th className="px-2 py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((row, idx) => {
                    const calc = calculateLineTotals({
                      quantity: Math.max(0, Number(row.quantity) || 0),
                      unitPrice: Math.max(0, Number(row.purchaseRate) || 0),
                      discountPercent: Math.min(100, Math.max(0, Number(row.discountPercent) || 0)),
                      taxPercent: Math.min(100, Math.max(0, Number(row.taxPercent) || 0)),
                      isGstApplicable: true,
                    });
                    return (
                      <tr key={idx} className={!row.included ? 'opacity-45 bg-slate-50' : ''}>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="checkbox"
                            checked={row.included}
                            onChange={(e) => updateItem(idx, { included: e.target.checked })}
                          />
                        </td>
                        <td className="px-2 py-2 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <button
                              type="button"
                              onClick={() => updateItem(idx, { mode: 'existing' })}
                              className={`rounded px-1.5 py-0.5 font-semibold ${
                                row.mode === 'existing'
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              Existing Product
                            </button>
                            <button
                              type="button"
                              onClick={() => updateItem(idx, { mode: 'create' })}
                              className={`rounded px-1.5 py-0.5 font-semibold ${
                                row.mode === 'create'
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              + Suggest New Product
                            </button>
                          </div>

                          {row.mode === 'existing' ? (
                            <select
                              value={row.productId}
                              onChange={(e) => updateItem(idx, { productId: e.target.value })}
                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            >
                              <option value="">-- Select Product --</option>
                              {products.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.sku})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                value={row.newProductName}
                                onChange={(e) => updateItem(idx, { newProductName: e.target.value })}
                                placeholder="New Product Name *"
                                className="col-span-2 rounded border border-amber-300 bg-amber-50/40 px-2 py-1 text-xs"
                              />
                              <input
                                value={row.newProductSku}
                                onChange={(e) => updateItem(idx, { newProductSku: e.target.value })}
                                placeholder="SKU"
                                className="rounded border border-slate-300 px-2 py-1 text-[11px]"
                              />
                              <input
                                value={row.newProductHsn}
                                onChange={(e) => updateItem(idx, { newProductHsn: e.target.value })}
                                placeholder="HSN (e.g. 3304)"
                                className="rounded border border-slate-300 px-2 py-1 text-[11px]"
                              />
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2 space-y-1 align-top">
                          <input
                            value={row.batchNumber}
                            onChange={(e) => updateItem(idx, { batchNumber: e.target.value })}
                            placeholder="Batch"
                            className="w-full rounded border border-slate-300 px-1.5 py-1 text-[11px]"
                          />
                          <input
                            type="date"
                            value={row.expiryDate}
                            onChange={(e) => updateItem(idx, { expiryDate: e.target.value })}
                            className="w-full rounded border border-slate-300 px-1 py-1 text-[11px]"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="number"
                            min="1"
                            value={row.quantity}
                            onChange={(e) => updateItem(idx, { quantity: e.target.value })}
                            className="w-full rounded border border-slate-300 px-1.5 py-1 text-right"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="number"
                            step="0.01"
                            value={row.purchaseRate}
                            onChange={(e) => updateItem(idx, { purchaseRate: e.target.value })}
                            className="w-full rounded border border-slate-300 px-1.5 py-1 text-right"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="any"
                            value={row.discountPercent}
                            onChange={(e) => updateItem(idx, { discountPercent: e.target.value })}
                            className="w-full rounded border border-slate-300 px-1.5 py-1 text-right"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="any"
                            value={row.taxPercent}
                            onChange={(e) => updateItem(idx, { taxPercent: e.target.value })}
                            className="w-full rounded border border-slate-300 px-1.5 py-1 text-right"
                          />
                        </td>
                        <td className="px-2 py-2 text-right font-semibold text-slate-900 align-top">
                          ₹{calc.netAmount.toFixed(2)}
                        </td>
                        <td className="px-2 py-2 align-top">
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-red-500 hover:text-red-700"
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs">
          <div className="text-slate-600">
            Selected Items: <strong>{summary.activeCount}</strong> • New Products to Create:{' '}
            <strong>{summary.newProductsCount}</strong> • Est. Bill Total:{' '}
            <strong className="text-slate-900">₹{summary.total.toFixed(2)}</strong>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-100"
            >
              Cancel (No Changes)
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                const payload = validateAndBuild(false);
                if (payload) void onConfirmFillForm(payload);
              }}
              className="rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
            >
              Confirm & Fill Voucher Form
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                const payload = validateAndBuild(true);
                if (payload) void onConfirmPostNow(payload);
              }}
              className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Confirm & Save Bill (Update Inventory & Accounts)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
