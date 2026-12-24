'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS, getBestHsnForItem, hasAnyPermission, suggestHsnForItem } from '@dgyard/shared';
import { BarcodeSvg } from '@/components/barcode-label';
import { BulkImportModal } from '@/components/bulk-import-modal';
import { ProductScanControls } from '@/components/camera-capture-modal';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch, readInstantCache } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useBusinessPreferences } from '@/lib/industry-prefs';
import { triggerCleanPrint } from '@/lib/invoice-print';
import {
  runBulkDeleteRequest,
  toggleSelectAllIds,
  toggleSelectedId,
} from '@/lib/bulk-delete';
import {
  lookupBarcodeLocally,
  scanProductFile,
  type ProductScanResult,
  type ScannedProductFields,
} from '@/lib/image-scan';

interface Company {
  id: string;
  name: string;
  isActive: boolean;
}

interface Brand {
  id: string;
  name: string;
  company: { id: string; name: string } | null;
}

interface Category {
  id: string;
  name: string;
  parentId: string | null;
  parent: { id: string; name: string } | null;
}

interface Unit {
  id: string;
  name: string;
  shortCode: string;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  hsnCode: string | null;
  sacCode: string | null;
  isService: boolean;
  taxPercent: number;
  purchasePrice: number;
  dealerPrice: number;
  sellingPrice: number;
  mrp: number;
  minStockLevel: number;
  currentStock: number;
  isActive: boolean;
  secondaryUnitName?: string | null;
  unitConversionRate?: number | null;
  variantSize?: string | null;
  variantColor?: string | null;
  variantStyle?: string | null;
  warrantyMonths?: number | null;
  saltComposition?: string | null;
  company: { id: string; name: string } | null;
  brand: { id: string; name: string } | null;
  category: { id: string; name: string } | null;
  subcategory: { id: string; name: string } | null;
  unit: { id: string; name: string; shortCode: string } | null;
  prices?: Array<{ id: string; tierName: string; price: number }>;
}

type TabKey = 'products' | 'brands' | 'categories';

export default function ProductsPage() {
  const { user } = useAuth();
  const canManage = user?.permissions.includes(PERMISSIONS.PRODUCTS_MANAGE) ?? false;
  const canSeeCost = hasAnyPermission(user?.permissions ?? [], [
    PERMISSIONS.PRODUCTS_MANAGE,
    PERMISSIONS.PURCHASE_VIEW,
    PERMISSIONS.ACCOUNTING_VIEW,
  ]);
  const [tab, setTab] = useState<TabKey>('products');
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [scanProgress, setScanProgress] = useState<string | null>(null);
  const [matchedExisting, setMatchedExisting] = useState<ProductScanResult['existingProduct']>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [tierProduct, setTierProduct] = useState<Product | null>(null);
  const [tierRows, setTierRows] = useState<Array<{ tierName: string; price: string }>>([]);
  const [tierSaving, setTierSaving] = useState(false);

  // Product form state
  const [pName, setPName] = useState('');
  const [pSku, setPSku] = useState('');
  const [skuEdited, setSkuEdited] = useState(false);
  const [pBarcode, setPBarcode] = useState('');
  const [pHsn, setPHsn] = useState('');
  const [hsnEdited, setHsnEdited] = useState(false);
  const [pSac, setPSac] = useState('');
  const [pIsService, setPIsService] = useState(false);
  const [pCompanyId, setPCompanyId] = useState('');
  const [pBrandId, setPBrandId] = useState('');
  const [pCategoryId, setPCategoryId] = useState('');
  const [pSubcategoryId, setPSubcategoryId] = useState('');
  const [pUnitId, setPUnitId] = useState('');
  const [pPurchasePrice, setPPurchasePrice] = useState('0');
  const [pDealerPrice, setPDealerPrice] = useState('0');
  const [pSellingPrice, setPSellingPrice] = useState('0');
  const [pMrp, setPMrp] = useState('0');
  const [pTax, setPTax] = useState('18');
  const [taxEdited, setTaxEdited] = useState(false);
  const [pMinStock, setPMinStock] = useState('10');
  const { prefs } = useBusinessPreferences();
  const [pSecondaryUnit, setPSecondaryUnit] = useState('');
  const [pConversionRate, setPConversionRate] = useState('1');
  const [pSize, setPSize] = useState('');
  const [pColor, setPColor] = useState('');
  const [pStyle, setPStyle] = useState('');
  const [pWarrantyMonths, setPWarrantyMonths] = useState('0');
  const [pSaltComposition, setPSaltComposition] = useState('');
  const [barcodePrintProduct, setBarcodePrintProduct] = useState<Product | null>(null);
  const [barcodePrintCount, setBarcodePrintCount] = useState('4');
  const [barcodeLayout, setBarcodeLayout] = useState<
    'A4_24' | 'A4_40' | 'A4_65' | 'THERMAL_50x25' | 'THERMAL_38x25'
  >('A4_24');
  const [barcodeShowCompany, setBarcodeShowCompany] = useState(true);
  const [barcodeShowMrp, setBarcodeShowMrp] = useState(true);

  // Masters quick-add & inline edit state
  const [companyName, setCompanyName] = useState('');
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [editCompanyName, setEditCompanyName] = useState('');

  const [brandName, setBrandName] = useState('');
  const [brandCompanyId, setBrandCompanyId] = useState('');
  const [editingBrandId, setEditingBrandId] = useState<string | null>(null);
  const [editBrandName, setEditBrandName] = useState('');
  const [editBrandCompanyId, setEditBrandCompanyId] = useState('');

  const [categoryName, setCategoryName] = useState('');
  const [categoryParentId, setCategoryParentId] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editCategoryName, setEditCategoryName] = useState('');
  const [editCategoryParentId, setEditCategoryParentId] = useState('');

  const [unitName, setUnitName] = useState('');
  const [unitShort, setUnitShort] = useState('');
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [editUnitName, setEditUnitName] = useState('');
  const [editUnitShort, setEditUnitShort] = useState('');

  // Multi-select bulk delete states
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);
  const [selectedBrandIds, setSelectedBrandIds] = useState<string[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);

  const loadAll = useCallback(async () => {
    setError(null);
    const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    const cProds = readInstantCache<Product[]>(`/masters/products${qs}`);
    if (cProds) {
      setProducts(cProds);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const [prods, comps, brs, cats, uns] = await Promise.all([
        apiFetch<Product[]>(`/masters/products${qs}`),
        apiFetch<Company[]>('/masters/companies'),
        apiFetch<Brand[]>('/masters/brands'),
        apiFetch<Category[]>('/masters/categories'),
        apiFetch<Unit[]>('/masters/units'),
      ]);
      setProducts(prods);
      setCompanies(comps);
      setBrands(brs);
      setCategories(cats);
      setUnits(uns);
    } catch (err) {
      if (!cProds) {
        setError(err instanceof Error ? err.message : 'Failed to load masters');
      }
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function fillFormFromScannedItem(
    ext: ScannedProductFields,
    matchedIds?: { companyId: string | null; brandId: string | null; categoryId: string | null },
  ) {
    setShowProductForm(true);
    if (ext.name) setPName(ext.name);
    if (ext.skuSuggestion) {
      setPSku(ext.skuSuggestion);
      setSkuEdited(true);
    }
    if (ext.barcode) setPBarcode(ext.barcode);
    if (ext.hsnCode) {
      setPHsn(ext.hsnCode);
      setHsnEdited(true);
    } else if (ext.name && !hsnEdited) {
      const auto = getBestHsnForItem(ext.name, { isService: pIsService, existingProducts: products });
      if (auto) {
        if (auto.isService) setPSac(auto.code);
        else setPHsn(auto.code);
        if (!taxEdited) setPTax(String(auto.gstPercent));
      }
    }
    if (ext.mrp && ext.mrp > 0) {
      setPMrp(String(ext.mrp));
      setPSellingPrice(String(ext.mrp));
    }
    if (ext.taxPercent !== null && ext.taxPercent !== undefined) {
      setPTax(String(ext.taxPercent));
      setTaxEdited(true);
    }
    if (matchedIds?.companyId) setPCompanyId(matchedIds.companyId);
    if (matchedIds?.brandId) setPBrandId(matchedIds.brandId);
    if (matchedIds?.categoryId) setPCategoryId(matchedIds.categoryId);
  }

  function applyScanResult(res: ProductScanResult) {
    const ext = res.extracted;
    fillFormFromScannedItem(ext, res.matchedIds);
    setMatchedExisting(res.existingProduct ?? null);

    if (res.existingProduct) {
      setScanNotice(
        `Existing Product Identified: "${res.existingProduct.name}" (${res.existingProduct.sku}) — avoid duplicate creation or review details below.`,
      );
    } else {
      setScanNotice(
        `On-device OCR/Barcode extracted (${ext.name || ext.barcode || 'New Item'}) — no external AI used, no photo saved. Verify details & click Save Product.`,
      );
    }
  }

  async function handleScanProductFile(file: File) {
    setScanningPhoto(true);
    setError(null);
    setScanNotice(null);
    setMatchedExisting(null);
    try {
      const res = await scanProductFile(
        file,
        { products, companies, brands, categories },
        setScanProgress,
      );
      applyScanResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract product locally');
    } finally {
      setScanningPhoto(false);
      setScanProgress(null);
    }
  }

  async function handleProductBarcodeDetected(code: string) {
    setScanningPhoto(true);
    setError(null);
    setScanNotice(null);
    setMatchedExisting(null);
    try {
      const res = await lookupBarcodeLocally(code, products);
      applyScanResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode lookup failed');
    } finally {
      setScanningPhoto(false);
    }
  }

  function resetProductForm() {
    setEditingProductId(null);
    setPName('');
    setPSku('');
    setSkuEdited(false);
    setPBarcode('');
    setPHsn('');
    setHsnEdited(false);
    setPSac('');
    setPIsService(false);
    setPCompanyId('');
    setPBrandId('');
    setPCategoryId('');
    setPSubcategoryId('');
    setPUnitId('');
    setPPurchasePrice('0');
    setPDealerPrice('0');
    setPSellingPrice('0');
    setPMrp('0');
    setPTax('18');
    setTaxEdited(false);
    setPMinStock('10');
    setPSecondaryUnit('');
    setPConversionRate('1');
    setPSize('');
    setPColor('');
    setPStyle('');
    setPWarrantyMonths('0');
    setPSaltComposition('');
  }

  function startEditProduct(p: Product) {
    setError(null);
    setScanNotice(null);
    setEditingProductId(p.id);
    setPName(p.name);
    setPSku(p.sku);
    setSkuEdited(true);
    setPBarcode(p.barcode ?? '');
    setPHsn(p.hsnCode ?? '');
    setHsnEdited(Boolean(p.hsnCode || p.sacCode));
    setPSac(p.sacCode ?? '');
    setPIsService(p.isService);
    setPCompanyId(p.company?.id ?? '');
    setPBrandId(p.brand?.id ?? '');
    setPCategoryId(p.category?.id ?? '');
    setPSubcategoryId(p.subcategory?.id ?? '');
    setPUnitId(p.unit?.id ?? '');
    setPPurchasePrice(String(p.purchasePrice));
    setPDealerPrice(String(p.dealerPrice));
    setPSellingPrice(String(p.sellingPrice));
    setPMrp(String(p.mrp));
    setPTax(String(p.taxPercent));
    setTaxEdited(true);
    setPMinStock(String(p.minStockLevel));
    setPSecondaryUnit(p.secondaryUnitName ?? '');
    setPConversionRate(String(p.unitConversionRate ?? 1));
    setPSize(p.variantSize ?? '');
    setPColor(p.variantColor ?? '');
    setPStyle(p.variantStyle ?? '');
    setPWarrantyMonths(String(p.warrantyMonths ?? 0));
    setPSaltComposition(p.saltComposition ?? '');
    setShowProductForm(true);
  }

  async function deleteMasterRecord(path: string, label: string) {
    if (typeof window !== 'undefined' && !window.confirm(`Delete ${label}?`)) {
      return;
    }
    setError(null);
    setScanNotice(null);
    try {
      await apiFetch(path, { method: 'DELETE' });
      setScanNotice(`${label} deleted.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to delete ${label}`);
    }
  }

  async function handleBulkDelete(
    path: string,
    ids: string[],
    clear: () => void,
    label: string,
  ) {
    setError(null);
    setScanNotice(null);
    try {
      const res = await runBulkDeleteRequest(path, ids, label);
      if (!res.ok) return;
      clear();
      if (res.notice) setScanNotice(res.notice);
      if (res.warning) setError(res.warning);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to delete ${label}`);
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (editingProductId) {
        await apiFetch(`/masters/products/${editingProductId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: pName,
            sku: pSku,
            barcode: pBarcode.trim() || null,
            hsnCode: pHsn.trim() || null,
            sacCode: pSac.trim() || null,
            isService: pIsService,
            companyId: pCompanyId || null,
            brandId: pBrandId || null,
            categoryId: pCategoryId || null,
            subcategoryId: pSubcategoryId || null,
            unitId: pUnitId || null,
            purchasePrice: Number(pPurchasePrice),
            dealerPrice: Number(pDealerPrice),
            sellingPrice: Number(pSellingPrice),
            mrp: Number(pMrp),
            taxPercent: Number(pTax),
            minStockLevel: pIsService ? 0 : Number(pMinStock),
            secondaryUnitName: pSecondaryUnit.trim() || null,
            unitConversionRate: pSecondaryUnit.trim() ? Number(pConversionRate) || 1 : null,
            variantSize: pSize.trim() || null,
            variantColor: pColor.trim() || null,
            variantStyle: pStyle.trim() || null,
            warrantyMonths: Number(pWarrantyMonths) > 0 ? Number(pWarrantyMonths) : null,
            saltComposition: pSaltComposition.trim() || null,
          }),
        });
        setScanNotice(`Product "${pName}" updated.`);
      } else {
        await apiFetch('/masters/products', {
          method: 'POST',
          body: JSON.stringify({
            name: pName,
            sku: skuEdited ? pSku : undefined,
            barcode: pBarcode || undefined,
            hsnCode: pHsn || undefined,
            sacCode: pSac || undefined,
            isService: pIsService,
            companyId: pCompanyId || undefined,
            brandId: pBrandId || undefined,
            categoryId: pCategoryId || undefined,
            subcategoryId: pSubcategoryId || undefined,
            unitId: pUnitId || undefined,
            purchasePrice: Number(pPurchasePrice),
            dealerPrice: Number(pDealerPrice),
            sellingPrice: Number(pSellingPrice),
            mrp: Number(pMrp),
            taxPercent: Number(pTax),
            minStockLevel: pIsService ? 0 : Number(pMinStock),
            trackBatches: prefs.enableBatchNumber,
            secondaryUnitName: pSecondaryUnit.trim() || undefined,
            unitConversionRate: pSecondaryUnit.trim() ? Number(pConversionRate) || 1 : undefined,
            variantSize: pSize.trim() || undefined,
            variantColor: pColor.trim() || undefined,
            variantStyle: pStyle.trim() || undefined,
            warrantyMonths: Number(pWarrantyMonths) > 0 ? Number(pWarrantyMonths) : undefined,
            saltComposition: pSaltComposition.trim() || undefined,
          }),
        });
        setScanNotice(`Product "${pName}" added.`);
      }
      resetProductForm();
      setShowProductForm(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product');
    }
  }

  async function handleToggleProduct(p: Product) {
    try {
      await apiFetch(`/masters/products/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update product');
    }
  }

  async function handleAddCompany(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/masters/companies', {
        method: 'POST',
        body: JSON.stringify({ name: companyName }),
      });
      setCompanyName('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create company');
    }
  }

  async function handleUpdateCompany(id: string) {
    if (!editCompanyName.trim()) return;
    setError(null);
    try {
      await apiFetch(`/masters/companies/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editCompanyName.trim() }),
      });
      setEditingCompanyId(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update company');
    }
  }

  async function handleAddBrand(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/masters/brands', {
        method: 'POST',
        body: JSON.stringify({
          name: brandName,
          companyId: brandCompanyId || undefined,
        }),
      });
      setBrandName('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create brand');
    }
  }

  async function handleUpdateBrand(id: string) {
    if (!editBrandName.trim()) return;
    setError(null);
    try {
      await apiFetch(`/masters/brands/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editBrandName.trim(),
          companyId: editBrandCompanyId || null,
        }),
      });
      setEditingBrandId(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update brand');
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/masters/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: categoryName,
          parentId: categoryParentId || undefined,
        }),
      });
      setCategoryName('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create category');
    }
  }

  async function handleUpdateCategory(id: string) {
    if (!editCategoryName.trim()) return;
    setError(null);
    try {
      await apiFetch(`/masters/categories/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editCategoryName.trim(),
          parentId: editCategoryParentId || null,
        }),
      });
      setEditingCategoryId(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update category');
    }
  }

  async function handleAddUnit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/masters/units', {
        method: 'POST',
        body: JSON.stringify({ name: unitName, shortCode: unitShort }),
      });
      setUnitName('');
      setUnitShort('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create unit');
    }
  }

  async function handleUpdateUnit(id: string) {
    if (!editUnitName.trim() || !editUnitShort.trim()) return;
    setError(null);
    try {
      await apiFetch(`/masters/units/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editUnitName.trim(),
          shortCode: editUnitShort.trim(),
        }),
      });
      setEditingUnitId(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update unit');
    }
  }

  const rootCategories = categories.filter((c) => !c.parentId);
  const subCategories = categories.filter((c) => c.parentId === pCategoryId);

  return (
    <ErpShell
      title="Products & Brands"
      subtitle="Product masters, manufacturers, brands, categories, HSN/GST & pricing"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {canManage ? (
          <div className="flex gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
            {[
              { key: 'products' as const, label: `Products (${products.length})` },
              { key: 'brands' as const, label: `Companies & Brands (${brands.length})` },
              { key: 'categories' as const, label: `Categories & Units (${categories.length})` },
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
        ) : (
          <div className="text-sm font-semibold text-slate-700">
            Product Catalog &amp; Price List ({products.length})
          </div>
        )}

        {tab === 'products' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, SKU, barcode, brand..."
              className="w-64 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
            {canManage && (
              <>
                <ProductScanControls
                  scanning={scanningPhoto}
                  statusText={scanProgress}
                  onBarcodeDetected={(code) => void handleProductBarcodeDetected(code)}
                  onFileSelected={(file) => void handleScanProductFile(file)}
                />
                <button
                  type="button"
                  onClick={() => setShowBulkImport(true)}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  Bulk Import CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (showProductForm) {
                      setShowProductForm(false);
                      resetProductForm();
                    } else {
                      resetProductForm();
                      setShowProductForm(true);
                    }
                  }}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  {showProductForm ? 'Cancel' : '+ Add Product'}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {scanNotice && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {scanNotice}
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {tab === 'products' && (
        <>
          {matchedExisting && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div>
                <p className="font-bold">
                  Existing Product Matched: {matchedExisting.name} ({matchedExisting.sku})
                </p>
                <p>
                  MRP ₹{matchedExisting.mrp} • Barcode: {matchedExisting.barcode || 'N/A'} — avoid creating a duplicate entry.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSearch(matchedExisting.sku);
                    setShowProductForm(false);
                  }}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                >
                  View Existing in List
                </button>
                <button
                  type="button"
                  onClick={() => setMatchedExisting(null)}
                  className="rounded-lg border border-amber-300 px-2.5 py-1.5 hover:bg-amber-100"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {canManage && showProductForm && (
            <form
              onSubmit={handleSaveProduct}
              className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4"
            >
              <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2.5">
                <div>
                  <p className="text-xs font-semibold text-blue-900">
                    {editingProductId
                      ? `Edit Product (${pSku})`
                      : 'Smart Product Scan — On-Device OCR + Barcode (No External AI Key)'}
                  </p>
                  <p className="text-[11px] text-blue-700">
                    Scan a barcode or label with your camera or upload a product photo/PDF. Review extracted details before saving.
                  </p>
                </div>
                <ProductScanControls
                  scanning={scanningPhoto}
                  statusText={scanProgress}
                  onBarcodeDetected={(code) => void handleProductBarcodeDetected(code)}
                  onFileSelected={(file) => void handleScanProductFile(file)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Product Name *</label>
                <input
                  required
                  value={pName}
                  onChange={(e) => {
                    const name = e.target.value;
                    setPName(name);
                    if (!editingProductId && !skuEdited) {
                      const suggestion = name
                        .toUpperCase()
                        .replace(/[^A-Z0-9]+/g, '-')
                        .replace(/^-|-$/g, '')
                        .slice(0, 60);
                      setPSku(suggestion.length >= 2 ? suggestion : `PRD-${suggestion || 'ITEM'}`);
                    }
                    if (!editingProductId) {
                      const catName = categories.find((c) => c.id === pCategoryId)?.name ?? null;
                      const best = getBestHsnForItem(name, {
                        categoryName: catName,
                        isService: pIsService,
                        existingProducts: products,
                      });
                      if (!hsnEdited) {
                        if (pIsService) {
                          setPSac(best ? best.code : '');
                        } else {
                          setPHsn(best ? best.code : '');
                        }
                      }
                      if (!taxEdited && best) {
                        setPTax(String(best.gstPercent));
                      }
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">SKU *</label>
                <input
                  required
                  value={pSku}
                  onChange={(e) => {
                    setSkuEdited(true);
                    setPSku(e.target.value);
                  }}
                  placeholder="Auto-generated from product name; editable"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Barcode</label>
                <input
                  value={pBarcode}
                  onChange={(e) => setPBarcode(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Company</label>
                <select
                  value={pCompanyId}
                  onChange={(e) => setPCompanyId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="">-- Select --</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Brand</label>
                <select
                  value={pBrandId}
                  onChange={(e) => setPBrandId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="">-- Select --</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Category</label>
                <select
                  value={pCategoryId}
                  onChange={(e) => {
                    setPCategoryId(e.target.value);
                    setPSubcategoryId('');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="">-- Select --</option>
                  {rootCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Subcategory</label>
                <select
                  value={pSubcategoryId}
                  onChange={(e) => setPSubcategoryId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="">-- None --</option>
                  {subCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Unit</label>
                <select
                  value={pUnitId}
                  onChange={(e) => setPUnitId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="">-- Select --</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.shortCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {pIsService ? 'HSN Code (optional)' : 'HSN Code'}
                </label>
                <input
                  value={pHsn}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPHsn(v);
                    setHsnEdited(v.trim().length > 0 || pSac.trim().length > 0);
                  }}
                  placeholder="Auto from item name"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">SAC Code</label>
                <input
                  value={pSac}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPSac(v);
                    setHsnEdited(v.trim().length > 0 || pHsn.trim().length > 0);
                  }}
                  placeholder="For services"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 self-end rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={pIsService}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPIsService(checked);
                    if (!editingProductId && !hsnEdited) {
                      const catName = categories.find((c) => c.id === pCategoryId)?.name ?? null;
                      const best = getBestHsnForItem(pName, {
                        categoryName: catName,
                        isService: checked,
                        existingProducts: products,
                      });
                      setPHsn(!checked && best ? best.code : '');
                      setPSac(checked && best ? best.code : '');
                      if (!taxEdited && best) setPTax(String(best.gstPercent));
                    }
                  }}
                />
                Service (no inventory tracking)
              </label>
              <div>
                <label className="block text-xs font-medium text-slate-700">GST %</label>
                <input
                  type="number"
                  step="0.01"
                  value={pTax}
                  onChange={(e) => {
                    setPTax(e.target.value);
                    setTaxEdited(true);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              {(() => {
                const catName = categories.find((c) => c.id === pCategoryId)?.name ?? null;
                const matches = suggestHsnForItem(pName, {
                  categoryName: catName,
                  isService: pIsService,
                  hsnQuery: pIsService ? pSac : pHsn,
                  includePopularFallback: true,
                  existingProducts: products,
                  limit: 4,
                });
                if (matches.length === 0) return null;
                return (
                  <div className="sm:col-span-3 flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]">
                    <span className="font-semibold text-slate-500">
                      {matches[0].score >= 68
                        ? `Auto ${pIsService ? 'SAC' : 'HSN'} suggestions:`
                        : `Quick ${pIsService ? 'SAC' : 'HSN'} codes:`}
                    </span>
                    {matches.map((m) => {
                      const active = (pIsService ? pSac : pHsn).trim() === m.code;
                      return (
                        <button
                          key={`${m.source}-${m.code}`}
                          type="button"
                          onClick={() => {
                            if (pIsService) setPSac(m.code);
                            else setPHsn(m.code);
                            setHsnEdited(true);
                            setPTax(String(m.gstPercent));
                            setTaxEdited(true);
                          }}
                          className={`rounded-md border px-2 py-0.5 font-medium transition ${
                            active
                              ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                          }`}
                        >
                          <span className="font-mono font-bold">{m.code}</span> ({m.gstPercent}%) •{' '}
                          {m.description}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
              {!pIsService && <div>
                <label className="block text-xs font-medium text-slate-700">Min Stock Level</label>
                <input
                  type="number"
                  value={pMinStock}
                  onChange={(e) => setPMinStock(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>}
              <div>
                <label className="block text-xs font-medium text-slate-700">Purchase Price ₹</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={pPurchasePrice}
                  onChange={(e) => setPPurchasePrice(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Dealer Price ₹</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={pDealerPrice}
                  onChange={(e) => setPDealerPrice(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Selling Price ₹</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={pSellingPrice}
                  onChange={(e) => setPSellingPrice(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">MRP ₹</label>
                <input
                  type="number"
                  step="0.01"
                  value={pMrp}
                  onChange={(e) => setPMrp(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              {prefs.enableVariantMatrix && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Size / Variant</label>
                    <input
                      value={pSize}
                      onChange={(e) => setPSize(e.target.value)}
                      placeholder="e.g. M, L, XL, 42"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Color / Shade</label>
                    <input
                      value={pColor}
                      onChange={(e) => setPColor(e.target.value)}
                      placeholder="e.g. Navy Blue"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Style / Fit</label>
                    <input
                      value={pStyle}
                      onChange={(e) => setPStyle(e.target.value)}
                      placeholder="e.g. Slim Fit"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                </>
              )}

              {prefs.enableSerialTracking && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">Warranty (Months)</label>
                  <input
                    type="number"
                    min="0"
                    value={pWarrantyMonths}
                    onChange={(e) => setPWarrantyMonths(e.target.value)}
                    placeholder="e.g. 12"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              )}

              {prefs.industryType === 'PHARMA_COSMETIC' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Composition / Active Formula
                  </label>
                  <input
                    value={pSaltComposition}
                    onChange={(e) => setPSaltComposition(e.target.value)}
                    placeholder="e.g. Paracetamol 500mg / Vitamin C Serum"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              )}

              {prefs.enableMultiUom && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Secondary Pack Unit
                    </label>
                    <input
                      value={pSecondaryUnit}
                      onChange={(e) => setPSecondaryUnit(e.target.value)}
                      placeholder="e.g. Box / Carton / Strip"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Base Units per Pack
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      value={pConversionRate}
                      onChange={(e) => setPConversionRate(e.target.value)}
                      placeholder="e.g. 10 or 24"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                </>
              )}

              <div className="sm:col-span-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowProductForm(false);
                    resetProductForm();
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  {editingProductId ? 'Update Product' : 'Save Product'}
                </button>
              </div>
            </form>
          )}

          {canManage && selectedProductIds.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-900">
              <span>
                <strong>{selectedProductIds.length}</strong> product(s) selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedProductIds([])}
                  className="rounded border border-red-200 bg-white px-2.5 py-1 text-red-700"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleBulkDelete(
                      '/masters/products/bulk-delete',
                      selectedProductIds,
                      () => setSelectedProductIds([]),
                      'product(s)',
                    )
                  }
                  className="rounded bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-700"
                >
                  Delete Selected ({selectedProductIds.length})
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  {canManage && (
                    <th className="px-3 py-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all products"
                        checked={
                          products.length > 0 &&
                          products.every((p) => selectedProductIds.includes(p.id))
                        }
                        onChange={() =>
                          setSelectedProductIds((prev) =>
                            toggleSelectAllIds(
                              prev,
                              products.map((p) => p.id),
                            ),
                          )
                        }
                      />
                    </th>
                  )}
                  <th className="px-4 py-3">Product / SKU</th>
                  <th className="px-4 py-3">Company / Brand</th>
                  <th className="px-4 py-3">HSN / GST</th>
                  {canSeeCost && <th className="px-4 py-3 text-right">Purchase</th>}
                  <th className="px-4 py-3 text-right">Dealer</th>
                  <th className="px-4 py-3 text-right">Selling</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3 text-right">Status</th>
                  {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7 + (canManage ? 2 : 0) + (canSeeCost ? 1 : 0)} className="px-4 py-6 text-center text-slate-500">
                      Loading products...
                    </td>
                  </tr>
                ) : products.length === 0 ? (
                  <tr>
                    <td colSpan={7 + (canManage ? 2 : 0) + (canSeeCost ? 1 : 0)} className="px-4 py-6 text-center text-slate-500">
                      No products added yet.
                    </td>
                  </tr>
                ) : (
                  products.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      {canManage && (
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={selectedProductIds.includes(p.id)}
                            onChange={() =>
                              setSelectedProductIds((prev) => toggleSelectedId(prev, p.id))
                            }
                          />
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {p.name}
                          {p.isService && (
                            <span className="ml-2 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                              Service
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {p.sku} {p.barcode ? `• ${p.barcode}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <div>{p.company?.name ?? '—'}</div>
                        <div className="text-xs text-slate-500">{p.brand?.name ?? '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {p.isService ? `SAC ${p.sacCode || '—'}` : `HSN ${p.hsnCode ?? '—'}`} ({Number(p.taxPercent ?? 0)}%)
                      </td>
                      {canSeeCost && (
                        <td className="px-4 py-3 text-right">₹{Number(p.purchasePrice ?? 0).toFixed(2)}</td>
                      )}
                      <td className="px-4 py-3 text-right">₹{Number(p.dealerPrice ?? 0).toFixed(2)}</td>
                      <td className="px-4 py-3 text-right font-medium">
                        ₹{Number(p.sellingPrice ?? 0).toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {p.isService ? (
                          <span className="text-xs text-slate-400">Not tracked</span>
                        ) : (
                        <span
                          className={`font-semibold ${
                            Number(p.currentStock ?? 0) <= Number(p.minStockLevel ?? 0)
                              ? 'text-amber-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {p.currentStock} {p.unit?.shortCode ?? ''}
                        </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => void handleToggleProduct(p)}
                            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              p.isActive
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {p.isActive ? 'Active' : 'Inactive'}
                          </button>
                        ) : (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              p.isActive
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {p.isActive ? 'Active' : 'Inactive'}
                          </span>
                        )}
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => {
                              const defaults = [
                                'Retailer',
                                'Distributor',
                                'Wholesale Sub-Dealer',
                                'VIP',
                              ];
                              const existing = p.prices ?? [];
                              const map = new Map(existing.map((r) => [r.tierName, String(r.price)]));
                              for (const d of defaults) {
                                if (!map.has(d)) map.set(d, '');
                              }
                              setTierRows(
                                [...map.entries()].map(([tierName, price]) => ({ tierName, price })),
                              );
                              setTierProduct(p);
                            }}
                            className="text-xs font-semibold text-emerald-700 hover:text-emerald-900"
                          >
                            Tiers{p.prices && p.prices.length > 0 ? ` (${p.prices.length})` : ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBarcodePrintProduct(p);
                              setBarcodePrintCount('4');
                            }}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                          >
                            Barcode
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditProduct(p)}
                            className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void deleteMasterRecord(`/masters/products/${p.id}`, `product "${p.name}"`)
                            }
                            className="text-xs font-semibold text-red-600 hover:text-red-800"
                          >
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'brands' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Companies &amp; Manufacturers</h2>
              <div className="flex items-center gap-2 text-xs">
                {companies.length > 0 && (
                  <label className="flex items-center gap-1 text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        companies.length > 0 &&
                        companies.every((c) => selectedCompanyIds.includes(c.id))
                      }
                      onChange={() =>
                        setSelectedCompanyIds((prev) =>
                          toggleSelectAllIds(
                            prev,
                            companies.map((c) => c.id),
                          ),
                        )
                      }
                    />
                    All
                  </label>
                )}
                {selectedCompanyIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleBulkDelete(
                        '/masters/companies/bulk-delete',
                        selectedCompanyIds,
                        () => setSelectedCompanyIds([]),
                        'company(s)',
                      )
                    }
                    className="rounded bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
                  >
                    Delete Selected ({selectedCompanyIds.length})
                  </button>
                )}
              </div>
            </div>
            <form onSubmit={handleAddCompany} className="mt-3 flex gap-2">
              <input
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Hindustan Unilever, L'Oreal"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white"
              >
                Add
              </button>
            </form>
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {companies.map((c) => (
                <li key={c.id} className="py-2 flex items-center justify-between gap-2 text-slate-800">
                  {editingCompanyId === c.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        value={editCompanyName}
                        onChange={(e) => setEditCompanyName(e.target.value)}
                        className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleUpdateCompany(c.id)}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCompanyId(null)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedCompanyIds.includes(c.id)}
                          onChange={() =>
                            setSelectedCompanyIds((prev) => toggleSelectedId(prev, c.id))
                          }
                        />
                        <span>{c.name}</span>
                      </label>
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCompanyId(c.id);
                            setEditCompanyName(c.name);
                          }}
                          className="font-semibold text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void deleteMasterRecord(
                              `/masters/companies/${c.id}`,
                              `company "${c.name}"`,
                            )
                          }
                          className="font-semibold text-red-600 hover:text-red-800"
                        >
                          Delete
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Brands</h2>
              <div className="flex items-center gap-2 text-xs">
                {brands.length > 0 && (
                  <label className="flex items-center gap-1 text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        brands.length > 0 && brands.every((b) => selectedBrandIds.includes(b.id))
                      }
                      onChange={() =>
                        setSelectedBrandIds((prev) =>
                          toggleSelectAllIds(
                            prev,
                            brands.map((b) => b.id),
                          ),
                        )
                      }
                    />
                    All
                  </label>
                )}
                {selectedBrandIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleBulkDelete(
                        '/masters/brands/bulk-delete',
                        selectedBrandIds,
                        () => setSelectedBrandIds([]),
                        'brand(s)',
                      )
                    }
                    className="rounded bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
                  >
                    Delete Selected ({selectedBrandIds.length})
                  </button>
                )}
              </div>
            </div>
            <form onSubmit={handleAddBrand} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="e.g. Lakme, Garnier"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <select
                value={brandCompanyId}
                onChange={(e) => setBrandCompanyId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="">Company (Optional)</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white"
              >
                Add Brand
              </button>
            </form>
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {brands.map((b) => (
                <li key={b.id} className="py-2">
                  {editingBrandId === b.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={editBrandName}
                        onChange={(e) => setEditBrandName(e.target.value)}
                        className="flex-1 min-w-[120px] rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                      <select
                        value={editBrandCompanyId}
                        onChange={(e) => setEditBrandCompanyId(e.target.value)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="">No Company</option>
                        {companies.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleUpdateBrand(b.id)}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBrandId(null)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedBrandIds.includes(b.id)}
                          onChange={() =>
                            setSelectedBrandIds((prev) => toggleSelectedId(prev, b.id))
                          }
                        />
                        <span className="font-medium text-slate-800">{b.name}</span>
                        <span className="text-xs text-slate-500">
                          {b.company?.name ?? '—'}
                        </span>
                      </label>
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBrandId(b.id);
                            setEditBrandName(b.name);
                            setEditBrandCompanyId(b.company?.id ?? '');
                          }}
                          className="font-semibold text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void deleteMasterRecord(`/masters/brands/${b.id}`, `brand "${b.name}"`)
                          }
                          className="font-semibold text-red-600 hover:text-red-800"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Categories & Subcategories</h2>
              <div className="flex items-center gap-2 text-xs">
                {categories.length > 0 && (
                  <label className="flex items-center gap-1 text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        categories.length > 0 &&
                        categories.every((c) => selectedCategoryIds.includes(c.id))
                      }
                      onChange={() =>
                        setSelectedCategoryIds((prev) =>
                          toggleSelectAllIds(
                            prev,
                            categories.map((c) => c.id),
                          ),
                        )
                      }
                    />
                    All
                  </label>
                )}
                {selectedCategoryIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleBulkDelete(
                        '/masters/categories/bulk-delete',
                        selectedCategoryIds,
                        () => setSelectedCategoryIds([]),
                        'category(s)',
                      )
                    }
                    className="rounded bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
                  >
                    Delete Selected ({selectedCategoryIds.length})
                  </button>
                )}
              </div>
            </div>
            <form
              onSubmit={handleAddCategory}
              className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              <input
                required
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                placeholder="e.g. Skincare, Lipsticks"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <select
                value={categoryParentId}
                onChange={(e) => setCategoryParentId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="">Top-level Category</option>
                {rootCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    Subcategory of: {c.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white"
              >
                Add Category
              </button>
            </form>
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {categories.map((c) => (
                <li key={c.id} className="py-2">
                  {editingCategoryId === c.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={editCategoryName}
                        onChange={(e) => setEditCategoryName(e.target.value)}
                        className="flex-1 min-w-[120px] rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                      <select
                        value={editCategoryParentId}
                        onChange={(e) => setEditCategoryParentId(e.target.value)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="">Top-level Category</option>
                        {rootCategories
                          .filter((rc) => rc.id !== c.id)
                          .map((rc) => (
                            <option key={rc.id} value={rc.id}>
                              Parent: {rc.name}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleUpdateCategory(c.id)}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCategoryId(null)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedCategoryIds.includes(c.id)}
                          onChange={() =>
                            setSelectedCategoryIds((prev) => toggleSelectedId(prev, c.id))
                          }
                        />
                        <span>{c.name}</span>
                        <span className="text-xs text-slate-500">
                          {c.parent ? `Parent: ${c.parent.name}` : 'Main'}
                        </span>
                      </label>
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCategoryId(c.id);
                            setEditCategoryName(c.name);
                            setEditCategoryParentId(c.parentId ?? '');
                          }}
                          className="font-semibold text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void deleteMasterRecord(
                              `/masters/categories/${c.id}`,
                              `category "${c.name}"`,
                            )
                          }
                          className="font-semibold text-red-600 hover:text-red-800"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Units</h2>
              <div className="flex items-center gap-2 text-xs">
                {units.length > 0 && (
                  <label className="flex items-center gap-1 text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        units.length > 0 && units.every((u) => selectedUnitIds.includes(u.id))
                      }
                      onChange={() =>
                        setSelectedUnitIds((prev) =>
                          toggleSelectAllIds(
                            prev,
                            units.map((u) => u.id),
                          ),
                        )
                      }
                    />
                    All
                  </label>
                )}
                {selectedUnitIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleBulkDelete(
                        '/masters/units/bulk-delete',
                        selectedUnitIds,
                        () => setSelectedUnitIds([]),
                        'unit(s)',
                      )
                    }
                    className="rounded bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
                  >
                    Delete Selected ({selectedUnitIds.length})
                  </button>
                )}
              </div>
            </div>
            <form onSubmit={handleAddUnit} className="mt-3 grid grid-cols-3 gap-2">
              <input
                required
                value={unitName}
                onChange={(e) => setUnitName(e.target.value)}
                placeholder="Name (e.g. Strip)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <input
                required
                value={unitShort}
                onChange={(e) => setUnitShort(e.target.value)}
                placeholder="Code (e.g. STR)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white"
              >
                Add Unit
              </button>
            </form>
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {units.map((u) => (
                <li key={u.id} className="py-2">
                  {editingUnitId === u.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={editUnitName}
                        onChange={(e) => setEditUnitName(e.target.value)}
                        className="flex-1 min-w-[110px] rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                      <input
                        value={editUnitShort}
                        onChange={(e) => setEditUnitShort(e.target.value)}
                        className="w-24 rounded border border-slate-300 px-2 py-1 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => void handleUpdateUnit(u.id)}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingUnitId(null)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedUnitIds.includes(u.id)}
                          onChange={() =>
                            setSelectedUnitIds((prev) => toggleSelectedId(prev, u.id))
                          }
                        />
                        <span>{u.name}</span>
                        <span className="font-mono text-xs text-slate-600">
                          {u.shortCode}
                        </span>
                      </label>
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUnitId(u.id);
                            setEditUnitName(u.name);
                            setEditUnitShort(u.shortCode);
                          }}
                          className="font-semibold text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void deleteMasterRecord(`/masters/units/${u.id}`, `unit "${u.name}"`)
                          }
                          className="font-semibold text-red-600 hover:text-red-800"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {barcodePrintProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 print:static print:block print:bg-white print:p-0">
          <style>{`
            @page {
              size: ${barcodeLayout === 'THERMAL_50x25' ? '50mm 25mm' : barcodeLayout === 'THERMAL_38x25' ? '38mm 25mm' : 'A4 portrait'};
              margin: 0;
            }
          `}</style>
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl print:max-h-none print:max-w-none print:overflow-visible print:border-0 print:p-2 print:shadow-none">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Barcode Label Designer — {barcodePrintProduct.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Print offline Code128 stickers on Thermal rolls (50×25 / 38×25mm) or A4 sticker sheets (24 / 40 / 65).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={barcodeLayout}
                  onChange={(e) => setBarcodeLayout(e.target.value as typeof barcodeLayout)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                >
                  <option value="A4_24">A4 Sheet (24 Labels • 3 cols)</option>
                  <option value="A4_40">A4 Sheet (40 Labels • 4 cols)</option>
                  <option value="A4_65">A4 Sheet (65 Labels • 5 cols)</option>
                  <option value="THERMAL_50x25">Thermal Roll 50×25 mm</option>
                  <option value="THERMAL_38x25">Thermal Roll 38×25 mm</option>
                </select>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={barcodeShowCompany}
                    onChange={(e) => setBarcodeShowCompany(e.target.checked)}
                  />
                  <span>Company</span>
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={barcodeShowMrp}
                    onChange={(e) => setBarcodeShowMrp(e.target.checked)}
                  />
                  <span>MRP/Rate</span>
                </label>
                <label className="font-medium text-slate-600">Qty:</label>
                <input
                  type="number"
                  min={1}
                  max={65}
                  value={barcodePrintCount}
                  onChange={(e) => setBarcodePrintCount(e.target.value)}
                  className="w-16 rounded-lg border border-slate-300 px-2 py-1"
                />
                <button
                  type="button"
                  onClick={() => triggerCleanPrint()}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
                >
                  Print Stickers
                </button>
                <button
                  type="button"
                  onClick={() => setBarcodePrintProduct(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
                >
                  Close
                </button>
              </div>
            </div>
            <div
              className={`grid gap-2 ${
                barcodeLayout.startsWith('THERMAL')
                  ? 'grid-cols-1 max-w-[210px] mx-auto print:max-w-none print:gap-0'
                  : barcodeLayout === 'A4_65'
                    ? 'grid-cols-2 sm:grid-cols-5 print:grid-cols-5'
                    : barcodeLayout === 'A4_40'
                      ? 'grid-cols-2 sm:grid-cols-4 print:grid-cols-4'
                      : 'grid-cols-2 sm:grid-cols-3 print:grid-cols-3'
              }`}
            >
              {Array.from({
                length: Math.min(65, Math.max(1, Number(barcodePrintCount) || 4)),
              }).map((_, i) => (
                <div
                  key={i}
                  className="flex flex-col items-center justify-between rounded-lg border border-dashed border-slate-300 p-2 text-center break-inside-avoid print:border-slate-400"
                >
                  {barcodeShowCompany && (
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-600 line-clamp-1">
                      {user?.business.name || 'D.G.Yard One'}
                    </div>
                  )}
                  <div className="text-[11px] font-bold text-slate-900 line-clamp-1">
                    {barcodePrintProduct.name}
                  </div>
                  {(barcodePrintProduct.variantSize || barcodePrintProduct.variantColor) && (
                    <div className="text-[9px] text-slate-600">
                      {[barcodePrintProduct.variantSize, barcodePrintProduct.variantColor]
                        .filter(Boolean)
                        .join(' / ')}
                    </div>
                  )}
                  <BarcodeSvg
                    value={barcodePrintProduct.barcode || barcodePrintProduct.sku}
                    height={barcodeLayout === 'A4_65' ? 28 : 36}
                  />
                  {barcodeShowMrp && (
                    <div className="mt-1 flex w-full justify-between text-[10px] font-semibold text-slate-800">
                      <span>MRP ₹{barcodePrintProduct.mrp}</span>
                      <span>Sale ₹{barcodePrintProduct.sellingPrice}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tierProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Customer Tier Price List
                </h3>
                <p className="text-xs text-slate-500">
                  {tierProduct.name} ({tierProduct.sku}) &bull; Default Dealer ₹{tierProduct.dealerPrice}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTierProduct(null)}
                className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>
            <div className="mt-4 space-y-2.5 text-xs">
              {tierRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2">
                  <input
                    value={row.tierName}
                    onChange={(e) =>
                      setTierRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, tierName: e.target.value } : r)),
                      )
                    }
                    placeholder="Tier (e.g. Wholesale, VIP)"
                    className="col-span-6 rounded-lg border border-slate-300 px-3 py-2 font-medium"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.price}
                    onChange={(e) =>
                      setTierRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, price: e.target.value } : r)),
                      )
                    }
                    placeholder="Price ₹ (leave blank to clear)"
                    className="col-span-4 rounded-lg border border-slate-300 px-3 py-2"
                  />
                  <button
                    type="button"
                    onClick={() => setTierRows((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-2 rounded-lg border border-rose-200 py-2 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setTierRows((prev) => [...prev, { tierName: '', price: '' }])}
                className="rounded-lg border border-dashed border-slate-300 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
              >
                + Add Custom Tier
              </button>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3 text-xs">
              <button
                type="button"
                onClick={() => setTierProduct(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={tierSaving}
                onClick={async () => {
                  setTierSaving(true);
                  setError(null);
                  try {
                    const cleanPrices = tierRows
                      .filter((r) => r.tierName.trim() && Number(r.price) > 0)
                      .map((r) => ({ tierName: r.tierName.trim(), price: Number(r.price) }));
                    await apiFetch(`/masters/products/${tierProduct.id}/tier-prices`, {
                      method: 'PUT',
                      body: JSON.stringify({ prices: cleanPrices }),
                    });
                    setTierProduct(null);
                    await loadAll();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Unable to save tier prices');
                  } finally {
                    setTierSaving(false);
                  }
                }}
                className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {tierSaving ? 'Saving...' : 'Save Tier Prices'}
              </button>
            </div>
          </div>
        </div>
      )}

      <BulkImportModal
        open={showBulkImport}
        onClose={() => setShowBulkImport(false)}
        title="Bulk Import Products Catalog"
        subtitle="Upload CSV or paste spreadsheet rows (SKU duplicates are safely skipped)"
        endpoint="/masters/products/bulk-import"
        sampleFilename="dgyard-products-template.csv"
        columns={[
          { key: 'name', label: 'Product Name', required: true, sample: 'Vitamin C Face Serum 30ml' },
          { key: 'sku', label: 'SKU', required: true, sample: 'SERUM-VITC-30' },
          { key: 'barcode', label: 'Barcode', sample: '8901234567890' },
          { key: 'hsnCode', label: 'HSN Code', sample: '330499' },
          { key: 'sacCode', label: 'SAC Code', sample: '' },
          { key: 'taxPercent', label: 'GST %', type: 'number', sample: '18' },
          { key: 'purchasePrice', label: 'Purchase Rate', type: 'number', sample: '210' },
          { key: 'dealerPrice', label: 'Dealer Rate', type: 'number', sample: '260' },
          { key: 'sellingPrice', label: 'Selling Price', required: true, type: 'number', sample: '320' },
          { key: 'mrp', label: 'MRP', type: 'number', sample: '399' },
          { key: 'minStockLevel', label: 'Min Stock', type: 'number', sample: '10' },
        ]}
        onImported={() => loadAll()}
      />
    </ErpShell>
  );
}
