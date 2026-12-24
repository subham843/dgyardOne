'use client';

import React, { useEffect, useState } from 'react';
import { getBestHsnForItem, suggestHsnForItem } from '@dgyard/shared';
import { ProductScanControls } from '@/components/camera-capture-modal';
import { apiFetch } from '@/lib/api-client';
import { lookupBarcodeLocally, scanProductFile } from '@/lib/image-scan';
import { handleTallyEnter } from '@/lib/tally-keyboard';

interface QuickModalShellProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

function QuickModalShell({ title, onClose, children }: QuickModalShellProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-md">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/70 bg-white/95 shadow-2xl animate-ios-scale-in">
        <div className="flex items-center justify-between bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-5 py-3 text-xs text-white">
          <span className="font-bold uppercase tracking-wide">{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] text-slate-200 hover:bg-white/20"
          >
            Esc
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

// ============================================================================
// QUICK DEALER CREATE / EDIT
// ============================================================================
export interface QuickDealerInitial {
  id?: string;
  shopName?: string;
  name?: string;
  mobile?: string;
  gstin?: string | null;
  openingBalance?: number;
}

export function QuickDealerModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: QuickDealerInitial;
  onClose: () => void;
  onSaved: (dealer: {
    id: string;
    shopName: string;
    name: string;
    mobile: string;
    gstin: string | null;
  }) => void;
}) {
  const isEdit = Boolean(initial.id);
  const [shopName, setShopName] = useState(initial.shopName ?? '');
  const [name, setName] = useState(initial.name ?? '');
  const [mobile, setMobile] = useState(initial.mobile ?? '');
  const [gstin, setGstin] = useState(initial.gstin ?? '');
  const [city, setCity] = useState('');
  const [openingBalance, setOpeningBalance] = useState(
    String(initial.openingBalance ?? 0),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = isEdit
        ? await apiFetch<{
            id: string;
            shopName: string;
            name: string;
            mobile: string;
            gstin: string | null;
          }>(`/dealers/${initial.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              shopName,
              name: name.trim() || shopName.trim(),
              mobile: mobile.trim() || undefined,
              gstin: gstin || null,
            }),
          })
        : await apiFetch<{
            id: string;
            shopName: string;
            name: string;
            mobile: string;
            gstin: string | null;
          }>('/dealers', {
            method: 'POST',
            body: JSON.stringify({
              shopName,
              name: name.trim() || undefined,
              mobile: mobile.trim() || undefined,
              gstin: gstin || undefined,
              city: city || undefined,
              openingBalance: Number(openingBalance) || 0,
            }),
          });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save dealer');
    } finally {
      setSaving(false);
    }
  }

  return (
    <QuickModalShell
      title={isEdit ? 'Edit Dealer (Quick Alter)' : 'Create Dealer (Alt+C)'}
      onClose={onClose}
    >
      {error && (
        <div className="mb-3 rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
      )}
      <form onSubmit={handleSubmit} onKeyDown={handleTallyEnter} className="space-y-3 text-xs">
        <div>
          <label className="block font-medium text-slate-700">Customer / Company Name *</label>
          <input
            autoFocus
            required
            data-tally-field="true"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-slate-700">Contact Person (optional)</label>
            <input
              data-tally-field="true"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Contact Mobile (optional)</label>
            <input
              type="tel"
              data-tally-field="true"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>
        {!isEdit && (
          <p className="text-[11px] text-slate-500">
            For companies, enter the legal customer name here. Add the changing buyer/contact on each quotation.
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-slate-700">GSTIN</label>
            <input
              data-tally-field="true"
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          {!isEdit && (
            <div>
              <label className="block font-medium text-slate-700">City</label>
              <input
                data-tally-field="true"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          )}
        </div>
        {!isEdit && (
          <div>
            <label className="block font-medium text-slate-700">Opening Balance ₹</label>
            <input
              type="number"
              step="0.01"
              data-tally-field="true"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-700"
          >
            {saving ? 'Saving...' : isEdit ? 'Update Dealer' : 'Save Dealer'}
          </button>
        </div>
      </form>
    </QuickModalShell>
  );
}

// ============================================================================
// QUICK SUPPLIER CREATE / EDIT
// ============================================================================
export interface QuickSupplierInitial {
  id?: string;
  name?: string;
  mobile?: string;
  gstin?: string | null;
  openingBalance?: number;
}

export function QuickSupplierModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: QuickSupplierInitial;
  onClose: () => void;
  onSaved: (supplier: { id: string; name: string }) => void;
}) {
  const isEdit = Boolean(initial.id);
  const [name, setName] = useState(initial.name ?? '');
  const [mobile, setMobile] = useState(initial.mobile ?? '');
  const [gstin, setGstin] = useState(initial.gstin ?? '');
  const [openingBalance, setOpeningBalance] = useState(
    String(initial.openingBalance ?? 0),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = isEdit
        ? await apiFetch<{ id: string; name: string }>(`/suppliers/${initial.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ name, mobile, gstin: gstin || null }),
          })
        : await apiFetch<{ id: string; name: string }>('/suppliers', {
            method: 'POST',
            body: JSON.stringify({
              name,
              mobile,
              gstin: gstin || undefined,
              openingBalance: Number(openingBalance) || 0,
            }),
          });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save supplier');
    } finally {
      setSaving(false);
    }
  }

  return (
    <QuickModalShell
      title={isEdit ? 'Edit Supplier (Quick Alter)' : 'Create Supplier (Alt+C)'}
      onClose={onClose}
    >
      {error && (
        <div className="mb-3 rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
      )}
      <form onSubmit={handleSubmit} onKeyDown={handleTallyEnter} className="space-y-3 text-xs">
        <div>
          <label className="block font-medium text-slate-700">Supplier Name *</label>
          <input
            autoFocus
            required
            data-tally-field="true"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-slate-700">Mobile (10+ digits) *</label>
            <input
              required
              data-tally-field="true"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">GSTIN</label>
            <input
              data-tally-field="true"
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>
        {!isEdit && (
          <div>
            <label className="block font-medium text-slate-700">Opening Balance ₹</label>
            <input
              type="number"
              step="0.01"
              data-tally-field="true"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-700"
          >
            {saving ? 'Saving...' : isEdit ? 'Update Supplier' : 'Save Supplier'}
          </button>
        </div>
      </form>
    </QuickModalShell>
  );
}

// ============================================================================
// QUICK PRODUCT CREATE / EDIT
// ============================================================================
function suggestProductSku(name: string): string {
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return slug.length >= 2 ? slug : `PRD-${slug || 'ITEM'}`;
}

export interface QuickProductInitial {
  id?: string;
  name?: string;
  sku?: string;
  barcode?: string | null;
  hsnCode?: string | null;
  sacCode?: string | null;
  isService?: boolean;
  purchasePrice?: number;
  dealerPrice?: number;
  sellingPrice?: number;
  mrp?: number;
  taxPercent?: number;
}

export function QuickProductModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: QuickProductInitial;
  onClose: () => void;
  onSaved: (product: {
    id: string;
    name: string;
    sku: string;
    hsnCode: string | null;
    sacCode: string | null;
    isService: boolean;
    purchasePrice: number;
    dealerPrice: number;
    sellingPrice: number;
    taxPercent: number;
  }) => void;
}) {
  const isEdit = Boolean(initial.id);
  const initialBestHsn =
    !isEdit && !initial.hsnCode && !initial.sacCode && initial.name
      ? getBestHsnForItem(initial.name, { isService: initial.isService })
      : null;
  const [name, setName] = useState(initial.name ?? '');
  const [sku, setSku] = useState(initial.sku ?? suggestProductSku(initial.name ?? ''));
  const [skuEdited, setSkuEdited] = useState(Boolean(initial.sku));
  const [barcode, setBarcode] = useState(initial.barcode ?? '');
  const [hsnCode, setHsnCode] = useState(
    initial.hsnCode ?? (initial.isService ? '' : initialBestHsn?.code ?? ''),
  );
  const [sacCode, setSacCode] = useState(
    initial.sacCode ?? (initial.isService ? initialBestHsn?.code ?? '' : ''),
  );
  const [hsnEdited, setHsnEdited] = useState(Boolean(isEdit || initial.hsnCode || initial.sacCode));
  const [isService, setIsService] = useState(initial.isService ?? false);
  const [purchasePrice, setPurchasePrice] = useState(String(initial.purchasePrice ?? 0));
  const [dealerPrice, setDealerPrice] = useState(String(initial.dealerPrice ?? 0));
  const [sellingPrice, setSellingPrice] = useState(String(initial.sellingPrice ?? 0));
  const [mrp, setMrp] = useState(String(initial.mrp ?? initial.sellingPrice ?? 0));
  const [taxPercent, setTaxPercent] = useState(
    String(initial.taxPercent ?? initialBestHsn?.gstPercent ?? 18),
  );
  const [taxEdited, setTaxEdited] = useState(Boolean(isEdit || initial.taxPercent !== undefined));
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [scanProgress, setScanProgress] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function applyScanResult(res: Awaited<ReturnType<typeof scanProductFile>>) {
    const ext = res.extracted;
    if (ext.name) {
      setName(ext.name);
      if (!isEdit && !skuEdited && !ext.skuSuggestion) setSku(suggestProductSku(ext.name));
    }
    if (!isEdit && ext.skuSuggestion) {
      setSku(ext.skuSuggestion);
      setSkuEdited(true);
    }
    if (ext.barcode) setBarcode(ext.barcode);
    if (ext.hsnCode) {
      setHsnCode(ext.hsnCode);
      setHsnEdited(true);
    } else if (ext.name && !hsnEdited) {
      const auto = getBestHsnForItem(ext.name, { isService });
      if (auto) {
        if (auto.isService) setSacCode(auto.code);
        else setHsnCode(auto.code);
        if (!taxEdited) setTaxPercent(String(auto.gstPercent));
      }
    }
    if (ext.mrp && ext.mrp > 0) {
      setMrp(String(ext.mrp));
      setSellingPrice(String(ext.mrp));
    }
    if (ext.taxPercent !== null && ext.taxPercent !== undefined) {
      setTaxPercent(String(ext.taxPercent));
      setTaxEdited(true);
    }
    if (res.existingProduct) {
      setScanNotice(
        `Existing Product Match: "${res.existingProduct.name}" (${res.existingProduct.sku}) — select existing instead of creating duplicate.`,
      );
    } else {
      setScanNotice(
        `Local OCR/Barcode scanned (${ext.name || ext.barcode || 'Item'}) — review fields & Save.`,
      );
    }
  }

  async function handleScanQuickProductPhoto(file: File) {
    setScanningPhoto(true);
    setError(null);
    setScanNotice(null);
    try {
      const res = await scanProductFile(file, undefined, setScanProgress);
      await applyScanResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract item locally');
    } finally {
      setScanningPhoto(false);
      setScanProgress(null);
    }
  }

  async function handleBarcodeDetected(code: string) {
    setScanningPhoto(true);
    setError(null);
    setScanNotice(null);
    try {
      const res = await lookupBarcodeLocally(code);
      await applyScanResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode lookup failed');
    } finally {
      setScanningPhoto(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = isEdit
        ? await apiFetch<{ id: string; name: string; sku: string }>(`/masters/products/${initial.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              name,
              sku,
              barcode: barcode || null,
              hsnCode: hsnCode || null,
              sacCode: sacCode || null,
              isService,
              purchasePrice: Number(purchasePrice) || 0,
              dealerPrice: Number(dealerPrice) || 0,
              sellingPrice: Number(sellingPrice) || 0,
              mrp: Number(mrp) || Number(sellingPrice) || 0,
              taxPercent: Number(taxPercent) || 0,
            }),
          })
        : await apiFetch<{ id: string; name: string; sku: string }>('/masters/products', {
            method: 'POST',
            body: JSON.stringify({
              name,
              sku: skuEdited ? sku : undefined,
              barcode: barcode || undefined,
              hsnCode: hsnCode || undefined,
              sacCode: sacCode || undefined,
              isService,
              purchasePrice: Number(purchasePrice) || 0,
              dealerPrice: Number(dealerPrice) || 0,
              sellingPrice: Number(sellingPrice) || 0,
              mrp: Number(mrp) || Number(sellingPrice) || 0,
              taxPercent: Number(taxPercent) || 0,
            }),
          });
      onSaved({
        id: saved.id,
        name: saved.name,
        sku: saved.sku,
        hsnCode: hsnCode || null,
        sacCode: sacCode || null,
        isService,
        purchasePrice: Number(purchasePrice) || 0,
        dealerPrice: Number(dealerPrice) || 0,
        sellingPrice: Number(sellingPrice) || 0,
        taxPercent: Number(taxPercent) || 0,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product');
    } finally {
      setSaving(false);
    }
  }

  return (
    <QuickModalShell
      title={isEdit ? 'Edit Item (Quick Alter)' : 'Create Item (Alt+C)'}
      onClose={onClose}
    >
      {scanNotice && (
        <div className="mb-3 rounded bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {scanNotice}
        </div>
      )}
      {error && (
        <div className="mb-3 rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
      )}
      <form onSubmit={handleSubmit} onKeyDown={handleTallyEnter} className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2">
          <span className="text-[11px] font-medium text-blue-900">
            Local OCR + Barcode scan (Zero AI key • No photo saved)
          </span>
          <ProductScanControls
            compact
            scanning={scanningPhoto}
            statusText={scanProgress}
            onBarcodeDetected={(code) => void handleBarcodeDetected(code)}
            onFileSelected={(file) => void handleScanQuickProductPhoto(file)}
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700">Item / Product Name *</label>
          <input
            autoFocus
            required
            data-tally-field="true"
            value={name}
            onChange={(e) => {
              const nextName = e.target.value;
              setName(nextName);
              if (!isEdit && !skuEdited) setSku(suggestProductSku(nextName));
              if (!isEdit) {
                const best = getBestHsnForItem(nextName, { isService });
                if (!hsnEdited) {
                  if (isService) setSacCode(best ? best.code : '');
                  else setHsnCode(best ? best.code : '');
                }
                if (!taxEdited && best) {
                  setTaxPercent(String(best.gstPercent));
                }
              }
            }}
            className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div>
            <label className="block font-medium text-slate-700">SKU *</label>
            <input
              required
              data-tally-field="true"
              value={sku}
              onChange={(e) => {
                setSkuEdited(true);
                setSku(e.target.value);
              }}
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Barcode</label>
            <input
              data-tally-field="true"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">HSN Code</label>
            <input
              data-tally-field="true"
              value={hsnCode}
              onChange={(e) => {
                const v = e.target.value;
                setHsnCode(v);
                setHsnEdited(v.trim().length > 0 || sacCode.trim().length > 0);
              }}
              placeholder="Auto from name"
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">SAC Code</label>
            <input
              data-tally-field="true"
              value={sacCode}
              onChange={(e) => {
                const v = e.target.value;
                setSacCode(v);
                setHsnEdited(v.trim().length > 0 || hsnCode.trim().length > 0);
              }}
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
              placeholder="For services"
            />
          </div>
          <label className="flex items-center gap-2 self-end rounded border border-slate-200 px-2.5 py-2 font-medium text-slate-700 sm:col-span-2">
            <input
              type="checkbox"
              checked={isService}
              onChange={(e) => {
                const checked = e.target.checked;
                setIsService(checked);
                if (!isEdit && !hsnEdited) {
                  const best = getBestHsnForItem(name, { isService: checked });
                  setHsnCode(!checked && best ? best.code : '');
                  setSacCode(checked && best ? best.code : '');
                  if (!taxEdited && best) setTaxPercent(String(best.gstPercent));
                }
              }}
            />
            Service (no stock)
          </label>
          <div>
            <label className="block font-medium text-slate-700">GST %</label>
            <input
              type="number"
              min={0}
              max={100}
              step="any"
              data-tally-field="true"
              value={taxPercent}
              onChange={(e) => {
                setTaxPercent(e.target.value);
                setTaxEdited(true);
              }}
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
        </div>
        {(() => {
          const hsnMatches = suggestHsnForItem(name, {
            isService,
            hsnQuery: isService ? sacCode : hsnCode,
            includePopularFallback: true,
            limit: 4,
          });
          if (hsnMatches.length === 0) return null;
          return (
            <div className="flex flex-wrap items-center gap-1.5 rounded bg-slate-50 px-2.5 py-1.5 text-[11px]">
              <span className="font-semibold text-slate-500">
                {hsnMatches[0].score >= 68
                  ? `Auto ${isService ? 'SAC' : 'HSN'}:`
                  : `Quick ${isService ? 'SAC' : 'HSN'}:`}
              </span>
              {hsnMatches.map((m) => {
                const active = (isService ? sacCode : hsnCode).trim() === m.code;
                return (
                  <button
                    key={m.code}
                    type="button"
                    onClick={() => {
                      if (isService) setSacCode(m.code);
                      else setHsnCode(m.code);
                      setHsnEdited(true);
                      setTaxPercent(String(m.gstPercent));
                      setTaxEdited(true);
                    }}
                    className={`rounded border px-2 py-0.5 font-medium ${
                      active
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <span className="font-mono font-bold">{m.code}</span> ({m.gstPercent}%) • {m.description}
                  </button>
                );
              })}
            </div>
          );
        })()}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div>
            <label className="block font-medium text-slate-700">Purchase Price ₹</label>
            <input
              type="number"
              step="0.01"
              data-tally-field="true"
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Dealer Price ₹</label>
            <input
              type="number"
              step="0.01"
              data-tally-field="true"
              value={dealerPrice}
              onChange={(e) => setDealerPrice(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Selling Price ₹</label>
            <input
              type="number"
              step="0.01"
              data-tally-field="true"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">MRP ₹</label>
            <input
              type="number"
              step="0.01"
              data-tally-field="true"
              value={mrp}
              onChange={(e) => setMrp(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-700"
          >
            {saving ? 'Saving...' : isEdit ? 'Update Item' : 'Save Item'}
          </button>
        </div>
      </form>
    </QuickModalShell>
  );
}
