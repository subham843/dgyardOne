import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { PERMISSIONS, getBestHsnForItem, parseProductOcrText, suggestHsnForItem } from '@dgyard/shared';
import {
  EmptyNotice,
  IosSearchBar,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { mobileApiFetch } from '../lib/api';
import {
  scanBarcodeFromCamera,
  scanLabelTextFromCamera,
} from '../lib/mlkit-scanner';
import {
  enqueueOfflineAction,
  generateClientRequestId,
  getCachedProducts,
} from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatInr } from '../lib/theme';
import type { CachedProduct } from '../lib/types';

type ProdTab = 'catalog' | 'form' | 'masters';

interface MasterOption {
  id: string;
  name: string;
  shortCode?: string;
}

export function ProductsScreen({
  online,
  permissions = [],
  onQueueUpdated,
}: {
  online: boolean;
  permissions?: string[];
  onQueueUpdated: () => Promise<void>;
}) {
  const canManage = permissions.includes(PERMISSIONS.PRODUCTS_MANAGE);
  const [tab, setTab] = useState<ProdTab>('catalog');
  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [brands, setBrands] = useState<MasterOption[]>([]);
  const [categories, setCategories] = useState<MasterOption[]>([]);
  const [companies, setCompanies] = useState<MasterOption[]>([]);
  const [units, setUnits] = useState<MasterOption[]>([]);

  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [hsnEdited, setHsnEdited] = useState(false);
  const [brandId, setBrandId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [taxPercent, setTaxPercent] = useState('18');
  const [taxEdited, setTaxEdited] = useState(false);
  const [purchasePrice, setPurchasePrice] = useState('');
  const [dealerPrice, setDealerPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [minStockLevel, setMinStockLevel] = useState('5');
  const [trackBatches, setTrackBatches] = useState(true);

  const [newMasterType, setNewMasterType] = useState<'brand' | 'category' | 'company' | 'unit'>('brand');
  const [newMasterName, setNewMasterName] = useState('');
  const [newUnitCode, setNewUnitCode] = useState('');
  const [pickerTarget, setPickerTarget] = useState<'brand' | 'category' | 'company' | 'unit' | null>(null);

  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const cached = await getCachedProducts();
    setProducts(cached);

    if (!online) return;
    try {
      const [prods, brs, cats, comps, uns] = await Promise.all([
        mobileApiFetch<Array<CachedProduct & { brand?: { name: string } | null }>>('/masters/products'),
        mobileApiFetch<MasterOption[]>('/masters/brands'),
        mobileApiFetch<MasterOption[]>('/masters/categories'),
        mobileApiFetch<MasterOption[]>('/masters/companies'),
        mobileApiFetch<MasterOption[]>('/masters/units'),
      ]);
      setProducts(
        prods.map((p) => ({
          ...p,
          brandName: p.brand?.name ?? p.brandName ?? null,
        })),
      );
      setBrands(brs);
      setCategories(cats);
      setCompanies(comps);
      setUnits(uns);
    } catch {
      // Keep offline SQLite catalog cleanly
    }
  }, [online]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function resetForm() {
    setEditingId(null);
    setName('');
    setSku('');
    setBarcode('');
    setHsnCode('');
    setHsnEdited(false);
    setBrandId('');
    setCategoryId('');
    setCompanyId('');
    setUnitId('');
    setTaxPercent('18');
    setTaxEdited(false);
    setPurchasePrice('');
    setDealerPrice('');
    setSellingPrice('');
    setMrp('');
    setMinStockLevel('5');
    setTrackBatches(true);
  }

  function startEdit(p: CachedProduct) {
    setEditingId(p.id);
    setName(p.name);
    setSku(p.sku);
    setBarcode(p.barcode ?? '');
    setHsnCode(p.hsnCode ?? '');
    setHsnEdited(Boolean(p.hsnCode));
    setTaxPercent(String(p.taxPercent || 18));
    setTaxEdited(true);
    setPurchasePrice(String(p.purchasePrice ?? p.dealerPrice));
    setDealerPrice(String(p.dealerPrice));
    setSellingPrice(String(p.sellingPrice));
    setMrp(String(p.mrp ?? p.sellingPrice));
    setTab('form');
  }

  async function handleScanBarcode() {
    setScanning(true);
    setError(null);
    try {
      const code = await scanBarcodeFromCamera();
      if (code) {
        setBarcode(code);
        if (!sku) setSku(`SKU-${code.slice(-6)}`);
        setSuccess(`Scanned Barcode: ${code}`);
      } else {
        setError('No barcode detected. Try clear close-up focus.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode scan failed');
    } finally {
      setScanning(false);
    }
  }

  async function handleScanLabelOcr() {
    setScanning(true);
    setError(null);
    try {
      const raw = await scanLabelTextFromCamera();
      if (!raw) {
        setError('No label text detected.');
        return;
      }
      const parsed = parseProductOcrText(raw);
      if (parsed.name) setName(parsed.name);
      if (parsed.hsnCode) {
        setHsnCode(parsed.hsnCode);
        setHsnEdited(true);
      } else if (parsed.name && !hsnEdited) {
        const autoHsn = getBestHsnForItem(parsed.name, { existingProducts: products });
        if (autoHsn) setHsnCode(autoHsn.code);
      }
      if (parsed.barcode) setBarcode(parsed.barcode);
      if (parsed.taxPercent !== null) {
        setTaxPercent(String(parsed.taxPercent));
        setTaxEdited(true);
      }
      if (parsed.mrp !== null) setMrp(String(parsed.mrp));
      if (parsed.skuSuggestion && !sku) setSku(parsed.skuSuggestion);
      setSuccess('Label text scanned on-device and fields populated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR scan failed');
    } finally {
      setScanning(false);
    }
  }

  async function handleSaveProduct() {
    setError(null);
    setSuccess(null);
    if (!name.trim() || !sku.trim()) {
      setError('Product Name and SKU are required.');
      return;
    }
    const payload = {
      name: name.trim(),
      sku: sku.trim(),
      barcode: barcode.trim() || undefined,
      hsnCode: hsnCode.trim() || undefined,
      brandId: brandId || undefined,
      categoryId: categoryId || undefined,
      companyId: companyId || undefined,
      unitId: unitId || undefined,
      taxPercent: Number(taxPercent) || 0,
      purchasePrice: Number(purchasePrice) || 0,
      dealerPrice: Number(dealerPrice) || Number(sellingPrice) || 0,
      sellingPrice: Number(sellingPrice) || Number(dealerPrice) || 0,
      mrp: Number(mrp) || undefined,
      minStockLevel: Number(minStockLevel) || 0,
      trackBatches,
    };

    setBusy(true);
    try {
      if (editingId) {
        await mobileApiFetch(`/masters/products/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setSuccess(`Product "${payload.name}" updated.`);
      } else if (online) {
        try {
          await mobileApiFetch('/masters/products', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSuccess(`Product "${payload.name}" created in catalog.`);
        } catch (err) {
          await enqueueOfflineAction('CREATE_PRODUCT', payload, generateClientRequestId('prod'));
          await onQueueUpdated();
          setSuccess(
            `Product queued offline (${err instanceof Error ? err.message : 'Network error'}).`,
          );
        }
      } else {
        await enqueueOfflineAction('CREATE_PRODUCT', payload, generateClientRequestId('prod'));
        await onQueueUpdated();
        setSuccess('Offline mode: Product saved to SQLite Sync Queue.');
      }
      resetForm();
      await loadAll();
      setTab('catalog');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product');
    } finally {
      setBusy(false);
    }
  }

  function handleDeleteProduct(p: CachedProduct) {
    Alert.alert('Delete Product', `Remove "${p.name}" from catalog?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await mobileApiFetch(`/masters/products/${p.id}`, { method: 'DELETE' });
              setSuccess(`Deleted "${p.name}".`);
              await loadAll();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Delete failed');
            }
          })();
        },
      },
    ]);
  }

  async function handleAddMaster() {
    if (!newMasterName.trim()) {
      setError('Enter master name.');
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const endpoint =
        newMasterType === 'brand'
          ? '/masters/brands'
          : newMasterType === 'category'
            ? '/masters/categories'
            : newMasterType === 'company'
              ? '/masters/companies'
              : '/masters/units';
      await mobileApiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(
          newMasterType === 'unit'
            ? { name: newMasterName.trim(), shortCode: (newUnitCode || newMasterName.slice(0, 4)).toUpperCase() }
            : { name: newMasterName.trim() },
        ),
      });
      setNewMasterName('');
      setNewUnitCode('');
      setSuccess(`Added ${newMasterType}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Master creation failed');
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      `${p.name} ${p.sku} ${p.barcode ?? ''} ${p.brandName ?? ''}`.toLowerCase().includes(q),
    );
  }, [products, search]);

  const pickerItems: PickerItem[] = useMemo(() => {
    const src =
      pickerTarget === 'brand'
        ? brands
        : pickerTarget === 'category'
          ? categories
          : pickerTarget === 'company'
            ? companies
            : units;
    return src.map((x) => ({
      id: x.id,
      title: x.shortCode ? `${x.name} (${x.shortCode})` : x.name,
    }));
  }, [pickerTarget, brands, categories, companies, units]);

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {canManage && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'catalog', label: `Catalog (${products.length})` },
            { key: 'form', label: editingId ? 'Edit Product' : '+ Add & Scan' },
            { key: 'masters', label: 'Brands & Units' },
          ]}
        />
      )}

      {error ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      ) : null}
      {success ? (
        <View style={commonStyles.successBanner}>
          <Text style={commonStyles.successText}>{success}</Text>
        </View>
      ) : null}

      {(tab === 'catalog' || !canManage) && (
        <View style={{ gap: 10 }}>
          <IosSearchBar
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, SKU, barcode or brand..."
          />
          {filtered.length === 0 ? (
            <EmptyNotice
              title="No products matched"
              subtitle={canManage ? 'Add a new SKU or scan product barcode.' : 'Try another search term.'}
            />
          ) : (
            filtered.slice(0, 100).map((p) => (
              <View key={p.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.prodName}>{p.name}</Text>
                    <Text style={styles.prodSub}>
                      SKU: {p.sku}
                      {p.brandName ? ` • ${p.brandName}` : ''}
                      {p.barcode ? ` • ${p.barcode}` : ''}
                    </Text>
                  </View>
                  <StatusPill
                    label={`Stk ${p.currentStock}`}
                    tone={p.currentStock <= 5 ? 'rose' : 'emerald'}
                  />
                </View>
                <View style={styles.priceFooter}>
                  <Text style={styles.priceTxt}>
                    Rate: {formatInr(p.dealerPrice)} • MRP/Sell: {formatInr(p.sellingPrice)} • GST {p.taxPercent}%
                  </Text>
                  {canManage && online && (
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <TouchableOpacity onPress={() => startEdit(p)}>
                        <Text style={styles.editLink}>Edit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleDeleteProduct(p)}>
                        <Text style={styles.delLink}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {canManage && tab === 'form' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>
            {editingId ? 'Edit Product' : 'Add Product + Smart ML Kit Scan'}
          </Text>

          <View style={styles.scanRow}>
            <TouchableOpacity
              onPress={() => void handleScanBarcode()}
              disabled={scanning}
              style={[styles.scanBtn, { backgroundColor: COLORS.primarySoft }]}
            >
              <Text style={[styles.scanTxt, { color: COLORS.primary }]}>
                {scanning ? 'Scanning...' : 'Scan Barcode'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void handleScanLabelOcr()}
              disabled={scanning}
              style={[styles.scanBtn, { backgroundColor: COLORS.violetSoft }]}
            >
              <Text style={[styles.scanTxt, { color: COLORS.violet }]}>
                {scanning ? 'Reading...' : 'Scan Label OCR'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.fieldGap}>
            <View>
              <Text style={commonStyles.label}>Product Name *</Text>
              <TextInput
                value={name}
                onChangeText={(nextName) => {
                  setName(nextName);
                  if (!editingId) {
                    const catName = categories.find((c) => c.id === categoryId)?.name ?? null;
                    const best = getBestHsnForItem(nextName, {
                      categoryName: catName,
                      existingProducts: products,
                    });
                    if (!hsnEdited) {
                      setHsnCode(best ? best.code : '');
                    }
                    if (!taxEdited && best) {
                      setTaxPercent(String(best.gstPercent));
                    }
                  }
                }}
                placeholder="e.g. Matte Liquid Lipstick 15ml"
                style={commonStyles.input}
              />
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>SKU Code *</Text>
                <TextInput value={sku} onChangeText={setSku} placeholder="SKU-001" style={commonStyles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Barcode</Text>
                <TextInput value={barcode} onChangeText={setBarcode} placeholder="EAN-13" style={commonStyles.input} />
              </View>
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>HSN Code</Text>
                <TextInput
                  value={hsnCode}
                  onChangeText={(v) => {
                    setHsnCode(v);
                    setHsnEdited(v.trim().length > 0);
                  }}
                  placeholder="Auto from item name"
                  style={commonStyles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>GST Tax %</Text>
                <TextInput
                  value={taxPercent}
                  onChangeText={(v) => {
                    setTaxPercent(v);
                    setTaxEdited(true);
                  }}
                  keyboardType="numeric"
                  style={commonStyles.input}
                />
              </View>
            </View>
            {(() => {
              const catName = categories.find((c) => c.id === categoryId)?.name ?? null;
              const hsnMatches = suggestHsnForItem(name, {
                categoryName: catName,
                hsnQuery: hsnCode,
                includePopularFallback: true,
                existingProducts: products,
                limit: 4,
              });
              if (hsnMatches.length === 0) return null;
              return (
                <View style={{ gap: 4, marginTop: -2 }}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: COLORS.muted }}>
                    {hsnMatches[0].score >= 68
                      ? 'Auto-suggested HSN (tap to change):'
                      : 'Quick HSN codes (type item name or tap):'}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {hsnMatches.map((m) => {
                      const selected = hsnCode.trim() === m.code;
                      return (
                        <TouchableOpacity
                          key={`${m.source}-${m.code}`}
                          onPress={() => {
                            setHsnCode(m.code);
                            setHsnEdited(true);
                            setTaxPercent(String(m.gstPercent));
                            setTaxEdited(true);
                          }}
                          style={{
                            paddingHorizontal: 9,
                            paddingVertical: 5,
                            borderRadius: RADIUS.sm,
                            borderWidth: 1,
                            borderColor: selected ? COLORS.primary : COLORS.borderStrong,
                            backgroundColor: selected ? COLORS.primarySoft : COLORS.bg,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 10.5,
                              fontWeight: '700',
                              color: selected ? COLORS.primary : COLORS.textSecondary,
                            }}
                            numberOfLines={1}
                          >
                            HSN {m.code} ({m.gstPercent}%) • {m.description}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              );
            })()}
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Purchase Rate (₹)</Text>
                <TextInput value={purchasePrice} onChangeText={setPurchasePrice} keyboardType="numeric" style={commonStyles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Dealer Rate (₹)</Text>
                <TextInput value={dealerPrice} onChangeText={setDealerPrice} keyboardType="numeric" style={commonStyles.input} />
              </View>
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Selling Rate (₹)</Text>
                <TextInput value={sellingPrice} onChangeText={setSellingPrice} keyboardType="numeric" style={commonStyles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>MRP (₹)</Text>
                <TextInput value={mrp} onChangeText={setMrp} keyboardType="numeric" style={commonStyles.input} />
              </View>
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Brand</Text>
                <TouchableOpacity onPress={() => setPickerTarget('brand')} style={commonStyles.input}>
                  <Text style={{ color: brandId ? COLORS.text : COLORS.muted }}>
                    {brands.find((b) => b.id === brandId)?.name || 'Select Brand'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Category</Text>
                <TouchableOpacity onPress={() => setPickerTarget('category')} style={commonStyles.input}>
                  <Text style={{ color: categoryId ? COLORS.text : COLORS.muted }}>
                    {categories.find((c) => c.id === categoryId)?.name || 'Select Category'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Unit</Text>
                <TouchableOpacity onPress={() => setPickerTarget('unit')} style={commonStyles.input}>
                  <Text style={{ color: unitId ? COLORS.text : COLORS.muted }}>
                    {units.find((u) => u.id === unitId)?.name || 'Select Unit'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Min Stock Alert</Text>
                <TextInput value={minStockLevel} onChangeText={setMinStockLevel} keyboardType="numeric" style={commonStyles.input} />
              </View>
            </View>
            <View style={styles.rowBetween}>
              <Text style={styles.switchLbl}>Track Batch &amp; Expiry (FEFO)</Text>
              <Switch value={trackBatches} onValueChange={setTrackBatches} />
            </View>
          </View>

          <View style={[styles.rowGap, { marginTop: 14 }]}>
            {editingId && (
              <TouchableOpacity
                onPress={resetForm}
                style={[commonStyles.outlineBtn, { flex: 1 }]}
              >
                <Text style={commonStyles.outlineBtnText}>Cancel Edit</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => void handleSaveProduct()}
              disabled={busy}
              style={[commonStyles.primaryBtn, { flex: 2 }]}
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={commonStyles.primaryBtnText}>
                  {editingId ? 'Update Product' : 'Save Product'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {canManage && tab === 'masters' && (
        <View style={{ gap: 12 }}>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Quick Create Master</Text>
            <SegmentedControl
              value={newMasterType}
              onChange={setNewMasterType}
              options={[
                { key: 'brand', label: 'Brand' },
                { key: 'category', label: 'Category' },
                { key: 'company', label: 'Company' },
                { key: 'unit', label: 'Unit' },
              ]}
            />
            <View style={{ gap: 8, marginTop: 12 }}>
              <TextInput
                value={newMasterName}
                onChangeText={setNewMasterName}
                placeholder={`New ${newMasterType} name...`}
                style={commonStyles.input}
              />
              {newMasterType === 'unit' && (
                <TextInput
                  value={newUnitCode}
                  onChangeText={setNewUnitCode}
                  placeholder="Short Code (e.g. PCS, BOX)"
                  style={commonStyles.input}
                />
              )}
              <TouchableOpacity
                onPress={() => void handleAddMaster()}
                disabled={busy}
                style={commonStyles.primaryBtn}
              >
                <Text style={commonStyles.primaryBtnText}>Save {newMasterType}</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>
              Brands ({brands.length}) • Categories ({categories.length}) • Units ({units.length})
            </Text>
            <Text style={styles.prodSub}>
              Brands: {brands.map((b) => b.name).join(', ') || 'None'}
            </Text>
            <Text style={[styles.prodSub, { marginTop: 6 }]}>
              Categories: {categories.map((c) => c.name).join(', ') || 'None'}
            </Text>
          </View>
        </View>
      )}

      <SearchPickerModal
        visible={pickerTarget !== null}
        title={`Select ${pickerTarget ?? ''}`}
        placeholder="Type to filter..."
        items={pickerItems}
        onClose={() => setPickerTarget(null)}
        onSelect={(item) => {
          if (pickerTarget === 'brand') setBrandId(item.id);
          if (pickerTarget === 'category') setCategoryId(item.id);
          if (pickerTarget === 'company') setCompanyId(item.id);
          if (pickerTarget === 'unit') setUnitId(item.id);
          setPickerTarget(null);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', gap: 10 },
  fieldGap: { gap: 10, marginTop: 10 },
  prodName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  prodSub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  priceFooter: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  priceTxt: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, flex: 1 },
  editLink: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  delLink: { fontSize: 12, fontWeight: '700', color: COLORS.rose },
  scanRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  scanBtn: { flex: 1, borderRadius: RADIUS.md, paddingVertical: 10, alignItems: 'center' },
  scanTxt: { fontSize: 12, fontWeight: '800' },
  switchLbl: { fontSize: 13, fontWeight: '600', color: COLORS.text },
});
