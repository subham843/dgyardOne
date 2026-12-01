import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  parseProductOcrText,
  parsePurchaseBillText,
  matchProductCandidate,
  matchSupplierCandidate,
} from '@dgyard/shared';
import { mobileApiFetch } from '../lib/api';
import {
  extractProductOnMobile,
  extractPurchaseBillOnMobile,
  hasNativeMlKit,
} from '../lib/mlkit-scanner';
import { getCachedProducts, replaceCachedProducts } from '../lib/offline-db';
import { COLORS, commonStyles } from '../lib/theme';

interface SupplierLite {
  id: string;
  name: string;
  gstin: string | null;
  mobile: string;
}

interface ProductLite {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  purchasePrice: number;
  dealerPrice: number;
  sellingPrice: number;
  taxPercent: number;
}

interface ReviewBillItemDraft {
  matchedProductId: string | null;
  createNewProduct: boolean;
  name: string;
  sku: string;
  hsnCode: string;
  quantity: string;
  rate: string;
  taxPercent: string;
}

export function SmartScanScreen() {
  const [mode, setMode] = useState<'product' | 'purchase'>('product');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierLite[]>([]);
  const [products, setProducts] = useState<ProductLite[]>([]);

  // Product review state
  const [pName, setPName] = useState('');
  const [pSku, setPSku] = useState('');
  const [pBarcode, setPBarcode] = useState('');
  const [pHsn, setPHsn] = useState('3304');
  const [pMrp, setPMrp] = useState('');
  const [pPurchaseRate, setPPurchaseRate] = useState('0');
  const [pTax, setPTax] = useState('18');
  const [matchedProdNote, setMatchedProdNote] = useState<string | null>(null);

  // Purchase review state
  const [matchedSupplierId, setMatchedSupplierId] = useState<string | null>(null);
  const [createNewSupplier, setCreateNewSupplier] = useState(false);
  const [supName, setSupName] = useState('');
  const [supGstin, setSupGstin] = useState('');
  const [supMobile, setSupMobile] = useState('');
  const [billInvNo, setBillInvNo] = useState('');
  const [billDate, setBillDate] = useState(new Date().toISOString().slice(0, 10));
  const [billItems, setBillItems] = useState<ReviewBillItemDraft[]>([]);
  const [rawOcrInput, setRawOcrInput] = useState('');

  const mlkitReady = hasNativeMlKit();

  const loadMasters = useCallback(async () => {
    try {
      const [sups, prods] = await Promise.all([
        mobileApiFetch<SupplierLite[]>('/suppliers'),
        mobileApiFetch<Array<ProductLite & { currentStock?: number; brand?: { name: string } | null }>>(
          '/masters/products',
        ),
      ]);
      setSuppliers(sups);
      setProducts(prods);
      await replaceCachedProducts(
        prods.map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
          barcode: p.barcode,
          dealerPrice: Number(p.dealerPrice || 0),
          sellingPrice: Number(p.sellingPrice || 0),
          taxPercent: Number(p.taxPercent || 0),
          currentStock: Number(p.currentStock || 0),
          brandName: p.brand?.name ?? null,
        })),
      );
    } catch {
      const cached = await getCachedProducts();
      setProducts(
        cached.map((c) => ({
          id: c.id,
          name: c.name,
          sku: c.sku,
          barcode: c.barcode,
          purchasePrice: c.dealerPrice,
          dealerPrice: c.dealerPrice,
          sellingPrice: c.sellingPrice,
          taxPercent: c.taxPercent,
        })),
      );
    }
  }, []);

  useEffect(() => {
    void loadMasters();
  }, [loadMasters]);

  async function pickPhoto(useCamera: boolean): Promise<string | null> {
    if (useCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera Required', 'Allow camera permission to scan product or bill.');
        return null;
      }
      const res = await ImagePicker.launchCameraAsync({ quality: 0.85, exif: false });
      return res.canceled || !res.assets?.[0]?.uri ? null : res.assets[0].uri;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    return res.canceled || !res.assets?.[0]?.uri ? null : res.assets[0].uri;
  }

  async function handleScanProduct(useCamera: boolean) {
    const uri = await pickPhoto(useCamera);
    if (!uri) return;
    setScanning(true);
    setMatchedProdNote(null);
    try {
      const { extracted, existingMatch } = await extractProductOnMobile(uri, products);
      setRawOcrInput(extracted.rawText || '');
      if (extracted.name) setPName(extracted.name);
      if (extracted.skuSuggestion) setPSku(extracted.skuSuggestion);
      if (extracted.barcode) setPBarcode(extracted.barcode);
      if (extracted.hsnCode) setPHsn(extracted.hsnCode);
      if (extracted.mrp) setPMrp(String(extracted.mrp));
      if (extracted.taxPercent !== null) setPTax(String(extracted.taxPercent));
      if (existingMatch) {
        setMatchedProdNote(`Existing Product Match: ${existingMatch.name} (${existingMatch.sku})`);
      }
    } catch (err) {
      Alert.alert('Local ML Kit Scan', err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setScanning(false);
    }
  }

  async function handleScanBill(useCamera: boolean) {
    const uri = await pickPhoto(useCamera);
    if (!uri) return;
    setScanning(true);
    try {
      const { extracted, matchedSupplier, matchedItems } = await extractPurchaseBillOnMobile(
        uri,
        suppliers,
        products,
      );
      applyParsedBill(extracted, matchedSupplier?.id ?? null, matchedItems);
    } catch (err) {
      Alert.alert('Local ML Kit Scan', err instanceof Error ? err.message : 'Bill scan failed');
    } finally {
      setScanning(false);
    }
  }

  function applyParsedBill(
    extracted: ReturnType<typeof parsePurchaseBillText>,
    matchedSupId: string | null,
    itemsWithMatches?: Array<
      ReturnType<typeof parsePurchaseBillText>['items'][number] & {
        matchedProduct: ProductLite | null;
      }
    >,
  ) {
    setMatchedSupplierId(matchedSupId);
    setCreateNewSupplier(!matchedSupId && Boolean(extracted.supplierName));
    setSupName(extracted.supplierName ?? '');
    setSupGstin(extracted.supplierGstin ?? '');
    setSupMobile(extracted.supplierMobile ?? '');
    setBillInvNo(extracted.supplierInvoiceNumber ?? '');
    if (extracted.purchaseDate) setBillDate(extracted.purchaseDate);

    const rows = itemsWithMatches
      ? itemsWithMatches
      : extracted.items.map((it) => ({
          ...it,
          matchedProduct: matchProductCandidate(it.productName, it.skuOrBarcode, products),
        }));

    setBillItems(
      rows.map((it) => ({
        matchedProductId: it.matchedProduct?.id ?? null,
        createNewProduct: !it.matchedProduct,
        name: it.matchedProduct?.name || it.productName,
        sku:
          it.matchedProduct?.sku ||
          `${it.productName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8) || 'ITEM'}-101`,
        hsnCode: it.hsnCode || '3304',
        quantity: String(Math.max(1, Math.round(it.quantity || 1))),
        rate: String(Math.max(0, it.purchaseRate || 0)),
        taxPercent: String(it.taxPercent ?? 18),
      })),
    );
  }

  function handleParseManualText() {
    if (!rawOcrInput.trim()) return;
    if (mode === 'product') {
      const ext = parseProductOcrText(rawOcrInput, pBarcode || null);
      if (ext.name) setPName(ext.name);
      if (ext.skuSuggestion) setPSku(ext.skuSuggestion);
      if (ext.barcode) setPBarcode(ext.barcode);
      if (ext.hsnCode) setPHsn(ext.hsnCode);
      if (ext.mrp) setPMrp(String(ext.mrp));
      if (ext.taxPercent !== null) setPTax(String(ext.taxPercent));
      const existing = matchProductCandidate(ext.name, ext.barcode, products);
      setMatchedProdNote(
        existing ? `Existing Product Match: ${existing.name} (${existing.sku})` : null,
      );
    } else {
      const ext = parsePurchaseBillText(rawOcrInput);
      const sup = matchSupplierCandidate(ext.supplierName, ext.supplierGstin, suppliers, ext.supplierMobile);
      applyParsedBill(ext, sup?.id ?? null);
    }
  }

  async function handleConfirmSaveProduct() {
    if (!pName.trim() || !pSku.trim()) {
      Alert.alert('Validation', 'Product Name and SKU are required.');
      return;
    }
    setSaving(true);
    try {
      const mrpVal = Number(pMrp) || 0;
      const buyVal = Number(pPurchaseRate) || 0;
      await mobileApiFetch('/masters/products', {
        method: 'POST',
        body: JSON.stringify({
          name: pName.trim(),
          sku: pSku.trim().toUpperCase(),
          barcode: pBarcode.trim() || undefined,
          hsnCode: pHsn.trim() || undefined,
          purchasePrice: buyVal,
          dealerPrice: mrpVal,
          sellingPrice: mrpVal,
          mrp: mrpVal,
          taxPercent: Number(pTax) || 18,
          minStockLevel: 10,
          trackBatches: true,
        }),
      });
      Alert.alert('Saved', `Product "${pName.trim()}" added to ERP.`);
      setPName('');
      setPSku('');
      setPBarcode('');
      setPMrp('');
      setMatchedProdNote(null);
      await loadMasters();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to save product');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmPostBill() {
    if (!billInvNo.trim() || billItems.length === 0) {
      Alert.alert('Validation', 'Invoice Number and at least 1 item are required.');
      return;
    }
    setSaving(true);
    try {
      let supId = matchedSupplierId;
      if (!supId && createNewSupplier && supName.trim()) {
        const cleanMob = supMobile.replace(/\D/g, '').slice(-10);
        const supRes = await mobileApiFetch<{ id: string }>('/suppliers', {
          method: 'POST',
          body: JSON.stringify({
            name: supName.trim(),
            mobile: cleanMob.length === 10 ? cleanMob : '0000000000',
            gstin: supGstin.trim().toUpperCase() || undefined,
          }),
        });
        supId = supRes.id;
      }
      if (!supId) {
        Alert.alert('Validation', 'Supplier is required.');
        setSaving(false);
        return;
      }

      const resolvedLines: Array<{
        productId: string;
        quantity: number;
        purchaseRate: number;
        taxPercent: number;
      }> = [];

      for (const row of billItems) {
        let pid = row.matchedProductId;
        if (!pid && row.createNewProduct && row.name.trim()) {
          const rate = Math.max(0, Number(row.rate) || 0);
          const createdProd = await mobileApiFetch<{ id: string }>('/masters/products', {
            method: 'POST',
            body: JSON.stringify({
              name: row.name.trim(),
              sku: row.sku.trim().toUpperCase(),
              hsnCode: row.hsnCode.trim() || undefined,
              purchasePrice: rate,
              dealerPrice: rate,
              sellingPrice: rate,
              mrp: rate,
              taxPercent: Number(row.taxPercent) || 18,
              minStockLevel: 10,
              trackBatches: true,
            }),
          });
          pid = createdProd.id;
        }
        if (pid) {
          resolvedLines.push({
            productId: pid,
            quantity: Math.max(1, Math.round(Number(row.quantity) || 1)),
            purchaseRate: Math.max(0, Number(row.rate) || 0),
            taxPercent: Math.max(0, Number(row.taxPercent) || 0),
          });
        }
      }

      if (resolvedLines.length === 0) {
        Alert.alert('Validation', 'No valid products selected.');
        setSaving(false);
        return;
      }

      const bill = await mobileApiFetch<{ billNumber: string }>('/purchases/bills', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: supId,
          supplierInvoiceNumber: billInvNo.trim(),
          purchaseDate: billDate,
          receiveStockNow: true,
          items: resolvedLines,
        }),
      });

      Alert.alert('Confirmed', `Purchase Bill ${bill.billNumber} saved & stock updated.`);
      setBillItems([]);
      setBillInvNo('');
      setSupName('');
      await loadMasters();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to post Purchase Bill');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <View style={commonStyles.card}>
        <Text style={commonStyles.cardTitle}>On-Device Smart Scanner (Zero Paid AI)</Text>
        <Text style={styles.hint}>
          {mlkitReady
            ? 'Google ML Kit OCR + Barcode active locally on device. Photos are never saved.'
            : 'Running in Expo Go: native ML Kit runs in EAS/APK build; you can also test OCR/Bill parser text below.'}
        </Text>

        <View style={styles.segmentRow}>
          <TouchableOpacity
            onPress={() => setMode('product')}
            style={[styles.segmentBtn, mode === 'product' && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, mode === 'product' && styles.segmentTextActive]}>
              Product OCR + Barcode
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setMode('purchase')}
            style={[styles.segmentBtn, mode === 'purchase' && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, mode === 'purchase' && styles.segmentTextActive]}>
              Purchase Bill OCR
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.btnRow}>
          <TouchableOpacity
            disabled={scanning}
            onPress={() => void (mode === 'product' ? handleScanProduct(true) : handleScanBill(true))}
            style={styles.primaryBtn}
          >
            {scanning ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>Camera Scan (ML Kit)</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            disabled={scanning}
            onPress={() => void (mode === 'product' ? handleScanProduct(false) : handleScanBill(false))}
            style={styles.secondaryBtn}
          >
            <Text style={styles.secondaryBtnText}>Pick Photo</Text>
          </TouchableOpacity>
        </View>

        <TextInput
          value={rawOcrInput}
          onChangeText={setRawOcrInput}
          placeholder="Optional: paste bill/label text to test local parser..."
          multiline
          style={[styles.input, { minHeight: 54, marginTop: 8 }]}
        />
        <TouchableOpacity onPress={handleParseManualText} style={styles.parseLink}>
          <Text style={styles.parseLinkText}>Parse Pasted Text Locally</Text>
        </TouchableOpacity>
      </View>

      {mode === 'product' ? (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Review Extracted Product</Text>
          {matchedProdNote && <Text style={styles.warnText}>{matchedProdNote}</Text>}

          <Text style={styles.lbl}>Product Name *</Text>
          <TextInput value={pName} onChangeText={setPName} style={styles.input} />

          <Text style={styles.lbl}>SKU *</Text>
          <TextInput value={pSku} onChangeText={setPSku} style={styles.input} />

          <Text style={styles.lbl}>Barcode</Text>
          <TextInput value={pBarcode} onChangeText={setPBarcode} style={styles.input} />

          <View style={styles.twoCol}>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>HSN</Text>
              <TextInput value={pHsn} onChangeText={setPHsn} style={styles.input} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>MRP ₹</Text>
              <TextInput value={pMrp} onChangeText={setPMrp} keyboardType="numeric" style={styles.input} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>GST %</Text>
              <TextInput value={pTax} onChangeText={setPTax} keyboardType="numeric" style={styles.input} />
            </View>
          </View>

          <Text style={styles.lbl}>Purchase Rate ₹</Text>
          <TextInput
            value={pPurchaseRate}
            onChangeText={setPPurchaseRate}
            keyboardType="numeric"
            style={styles.input}
          />

          <TouchableOpacity
            disabled={saving}
            onPress={() => void handleConfirmSaveProduct()}
            style={[styles.saveBtn, { opacity: saving ? 0.6 : 1 }]}
          >
            <Text style={styles.primaryBtnText}>
              {saving ? 'Saving...' : 'Confirm & Save Product'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Review Extracted Purchase Bill</Text>
          <Text style={styles.hint}>
            {matchedSupplierId
              ? 'Matched existing Supplier'
              : createNewSupplier
                ? 'New Supplier will be created on Confirm'
                : 'Scan a bill photo or paste text above'}
          </Text>

          <Text style={styles.lbl}>Supplier Name</Text>
          <TextInput value={supName} onChangeText={setSupName} style={styles.input} />

          <View style={styles.twoCol}>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>Invoice No</Text>
              <TextInput value={billInvNo} onChangeText={setBillInvNo} style={styles.input} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>Bill Date</Text>
              <TextInput value={billDate} onChangeText={setBillDate} style={styles.input} />
            </View>
          </View>

          {billItems.map((it, idx) => (
            <View key={idx} style={styles.itemCard}>
              <Text style={styles.itemBadge}>
                #{idx + 1} • {it.matchedProductId ? 'Existing Product Match' : 'New Product Suggested'}
              </Text>
              <TextInput
                value={it.name}
                onChangeText={(v) =>
                  setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, name: v } : r)))
                }
                style={styles.input}
              />
              <View style={styles.twoCol}>
                <TextInput
                  value={it.quantity}
                  onChangeText={(v) =>
                    setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: v } : r)))
                  }
                  keyboardType="numeric"
                  placeholder="Qty"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={it.rate}
                  onChangeText={(v) =>
                    setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, rate: v } : r)))
                  }
                  keyboardType="numeric"
                  placeholder="Rate"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={it.taxPercent}
                  onChangeText={(v) =>
                    setBillItems((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, taxPercent: v } : r)),
                    )
                  }
                  keyboardType="numeric"
                  placeholder="GST%"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
            </View>
          ))}

          <TouchableOpacity
            disabled={saving || billItems.length === 0}
            onPress={() => void handleConfirmPostBill()}
            style={[styles.saveBtn, { opacity: saving || billItems.length === 0 ? 0.5 : 1 }]}
          >
            <Text style={styles.primaryBtnText}>
              {saving ? 'Posting...' : 'Confirm & Save Purchase Bill'}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 12, color: COLORS.muted, marginBottom: 8 },
  segmentRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  segmentActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  segmentText: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  segmentTextActive: { color: '#fff' },
  btnRow: { flexDirection: 'row', gap: 8 },
  primaryBtn: {
    flex: 1,
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryBtnText: { color: COLORS.text, fontWeight: '600', fontSize: 13 },
  parseLink: { alignSelf: 'flex-end', marginTop: 6 },
  parseLinkText: { color: COLORS.primary, fontSize: 12, fontWeight: '700' },
  lbl: { fontSize: 11, fontWeight: '700', color: COLORS.muted, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    backgroundColor: '#fff',
    marginTop: 3,
  },
  twoCol: { flexDirection: 'row', gap: 8 },
  warnText: {
    backgroundColor: '#fef3c7',
    color: '#92400e',
    padding: 8,
    borderRadius: 6,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  itemCard: {
    marginTop: 8,
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#f8fafc',
  },
  itemBadge: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  saveBtn: {
    marginTop: 14,
    backgroundColor: COLORS.emerald,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
});
