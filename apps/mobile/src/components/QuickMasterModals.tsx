import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getBestHsnForItem, suggestHsnForItem } from '@dgyard/shared';
import { mobileApiFetch } from '../lib/api';
import { scanBarcodeFromCamera } from '../lib/mlkit-scanner';
import { upsertCachedDealers, upsertCachedProducts } from '../lib/offline-db';
import { COLORS, FONT, RADIUS, commonStyles } from '../lib/theme';
import type { CachedDealer, CachedProduct } from '../lib/types';

export interface QuickSupplierResult {
  id: string;
  name: string;
  contactPerson: string | null;
  mobile: string;
  gstin: string | null;
  city: string | null;
  openingBalance: number;
}

function QuickModalFrame({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        enabled={Platform.OS === 'ios'}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={14} color={COLORS.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="always"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function QuickPartyModal({
  visible,
  online,
  initialName = '',
  onClose,
  onCreated,
}: {
  visible: boolean;
  online: boolean;
  initialName?: string;
  onClose: () => void;
  onCreated: (dealer: CachedDealer) => void;
}) {
  const [shopName, setShopName] = useState(initialName);
  const [contactName, setContactName] = useState('');
  const [mobile, setMobile] = useState('');
  const [city, setCity] = useState('');
  const [gstin, setGstin] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setShopName(initialName);
    setContactName('');
    setMobile('');
    setCity('');
    setGstin('');
    setOpeningBalance('0');
    setError(null);
  }, [visible, initialName]);

  async function handleSave() {
    setError(null);
    const cleanShop = shopName.trim();
    if (cleanShop.length < 2) {
      setError('Enter party / shop name.');
      return;
    }
    const cleanMobile = mobile.trim();
    if (cleanMobile && !/^[0-9]{10,15}$/.test(cleanMobile)) {
      setError('Enter a valid 10-15 digit mobile number (or leave blank).');
      return;
    }
    if (!online) {
      setError('Connect to internet to add a new party during billing.');
      return;
    }

    setSaving(true);
    try {
      const created = await mobileApiFetch<{
        id: string;
        name: string;
        shopName: string;
        mobile: string;
        gstin: string | null;
        category?: string | null;
        creditLimit?: number;
        openingBalance?: number;
        primaryAddress?: { city?: string | null } | null;
      }>('/dealers', {
        method: 'POST',
        body: JSON.stringify({
          shopName: cleanShop,
          name: contactName.trim() || undefined,
          mobile: cleanMobile || undefined,
          city: city.trim() || undefined,
          gstin: gstin.trim().toUpperCase() || undefined,
          openingBalance: Number(openingBalance) || 0,
        }),
      });

      const cached: CachedDealer = {
        id: created.id,
        name: created.name || contactName.trim() || cleanShop,
        shopName: created.shopName || cleanShop,
        mobile: created.mobile || cleanMobile || '',
        gstin: created.gstin ?? (gstin.trim().toUpperCase() || null),
        category: created.category ?? null,
        creditLimit: Number(created.creditLimit ?? 0),
        outstanding: Number(created.openingBalance ?? (Number(openingBalance) || 0)),
        city: created.primaryAddress?.city ?? (city.trim() || null),
      };
      await upsertCachedDealers([cached], false);
      onCreated(cached);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save party.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <QuickModalFrame visible={visible} title="New Customer / Party" onClose={onClose}>
      {error ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View>
        <Text style={commonStyles.label}>Party / Shop Name *</Text>
        <TextInput
          value={shopName}
          onChangeText={setShopName}
          placeholder="e.g. Sharma General Store"
          placeholderTextColor={COLORS.mutedLight}
          style={commonStyles.input}
        />
      </View>

      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>Mobile Number</Text>
          <TextInput
            value={mobile}
            onChangeText={setMobile}
            keyboardType="phone-pad"
            placeholder="10-digit mobile"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>Contact Person</Text>
          <TextInput
            value={contactName}
            onChangeText={setContactName}
            placeholder="Owner name"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
      </View>

      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>City</Text>
          <TextInput
            value={city}
            onChangeText={setCity}
            placeholder="Optional"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>GSTIN</Text>
          <TextInput
            value={gstin}
            onChangeText={setGstin}
            autoCapitalize="characters"
            placeholder="Optional"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
      </View>

      <View>
        <Text style={commonStyles.label}>Opening Due (₹)</Text>
        <TextInput
          value={openingBalance}
          onChangeText={setOpeningBalance}
          keyboardType="numeric"
          placeholder="0"
          placeholderTextColor={COLORS.mutedLight}
          style={commonStyles.input}
        />
      </View>

      <TouchableOpacity
        disabled={saving}
        onPress={() => void handleSave()}
        style={[commonStyles.primaryBtn, { marginTop: 4, opacity: saving ? 0.7 : 1 }]}
      >
        {saving ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={commonStyles.primaryBtnText}>Save Party &amp; Select</Text>
        )}
      </TouchableOpacity>
    </QuickModalFrame>
  );
}

export function QuickProductModal({
  visible,
  online,
  initialName = '',
  onClose,
  onCreated,
}: {
  visible: boolean;
  online: boolean;
  initialName?: string;
  onClose: () => void;
  onCreated: (product: CachedProduct) => void;
}) {
  const [name, setName] = useState(initialName);
  const [saleRate, setSaleRate] = useState('');
  const [purchaseRate, setPurchaseRate] = useState('');
  const [taxPercent, setTaxPercent] = useState('18');
  const [taxEdited, setTaxEdited] = useState(false);
  const [sku, setSku] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [hsnEdited, setHsnEdited] = useState(false);
  const [barcode, setBarcode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName(initialName);
    setSaleRate('');
    setPurchaseRate('');
    const best = initialName.trim() ? getBestHsnForItem(initialName) : null;
    setTaxPercent(best ? String(best.gstPercent) : '18');
    setTaxEdited(false);
    setSku('');
    setHsnCode(best ? best.code : '');
    setHsnEdited(false);
    setBarcode('');
    setError(null);
  }, [visible, initialName]);

  async function handleBarcodeScan() {
    setScanning(true);
    setError(null);
    try {
      const code = await scanBarcodeFromCamera();
      if (code) {
        setBarcode(code);
        if (!sku) setSku(`SKU-${code.slice(-6)}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setScanning(false);
    }
  }

  async function handleSave() {
    setError(null);
    const cleanName = name.trim();
    const saleNum = Number(saleRate);
    if (cleanName.length < 2) {
      setError('Enter item / product name.');
      return;
    }
    if (!Number.isFinite(saleNum) || saleNum < 0 || saleRate.trim() === '') {
      setError('Enter sale rate (₹).');
      return;
    }
    if (!online) {
      setError('Connect to internet to add a new item during billing.');
      return;
    }

    const buyNum =
      purchaseRate.trim() !== '' && Number.isFinite(Number(purchaseRate))
        ? Math.max(0, Number(purchaseRate))
        : Math.max(0, Number((saleNum * 0.8).toFixed(2)));
    const taxNum = Number.isFinite(Number(taxPercent)) ? Math.max(0, Number(taxPercent)) : 0;

    setSaving(true);
    try {
      const created = await mobileApiFetch<{
        id: string;
        name: string;
        sku: string;
        barcode?: string | null;
        hsnCode?: string | null;
        purchasePrice?: number;
        dealerPrice?: number;
        sellingPrice?: number;
        mrp?: number;
        taxPercent?: number;
        currentStock?: number;
      }>('/masters/products', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          sku: sku.trim() || undefined,
          barcode: barcode.trim() || undefined,
          hsnCode: hsnCode.trim() || undefined,
          taxPercent: taxNum,
          purchasePrice: buyNum,
          dealerPrice: saleNum,
          sellingPrice: saleNum,
          mrp: saleNum,
          trackBatches: false,
        }),
      });

      const cached: CachedProduct = {
        id: created.id,
        name: created.name || cleanName,
        sku: created.sku || sku.trim() || 'ITEM',
        barcode: created.barcode ?? (barcode.trim() || null),
        hsnCode: created.hsnCode ?? (hsnCode.trim() || null),
        purchasePrice: Number(created.purchasePrice ?? buyNum),
        mrp: Number(created.mrp ?? saleNum),
        dealerPrice: Number(created.dealerPrice ?? saleNum),
        sellingPrice: Number(created.sellingPrice ?? saleNum),
        taxPercent: Number(created.taxPercent ?? taxNum),
        currentStock: Number(created.currentStock ?? 0),
        brandName: null,
      };
      await upsertCachedProducts([cached], false);
      onCreated(cached);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save item.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <QuickModalFrame visible={visible} title="New Item / Product" onClose={onClose}>
      {error ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View>
        <Text style={commonStyles.label}>Item Name *</Text>
        <TextInput
          value={name}
          onChangeText={(nextName) => {
            setName(nextName);
            const best = getBestHsnForItem(nextName);
            if (!hsnEdited) {
              setHsnCode(best ? best.code : '');
            }
            if (!taxEdited && best) {
              setTaxPercent(String(best.gstPercent));
            }
          }}
          placeholder="e.g. Vitamin C Face Serum 30ml"
          placeholderTextColor={COLORS.mutedLight}
          style={commonStyles.input}
        />
      </View>

      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>Sale Rate (₹) *</Text>
          <TextInput
            value={saleRate}
            onChangeText={setSaleRate}
            keyboardType="numeric"
            placeholder="0.00"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>Purchase Rate (₹)</Text>
          <TextInput
            value={purchaseRate}
            onChangeText={setPurchaseRate}
            keyboardType="numeric"
            placeholder="Optional"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
      </View>

      <View>
        <Text style={commonStyles.label}>GST %</Text>
        <View style={styles.gstRow}>
          {['0', '5', '12', '18', '28'].map((rate) => {
            const active = taxPercent === rate;
            return (
              <TouchableOpacity
                key={rate}
                onPress={() => {
                  setTaxPercent(rate);
                  setTaxEdited(true);
                }}
                style={[styles.gstChip, active && styles.gstChipActive]}
              >
                <Text style={[styles.gstChipTxt, active && styles.gstChipTxtActive]}>
                  {rate}%
                </Text>
              </TouchableOpacity>
            );
          })}
          <TextInput
            value={taxPercent}
            onChangeText={(v) => {
              setTaxPercent(v);
              setTaxEdited(true);
            }}
            keyboardType="numeric"
            style={[commonStyles.input, { width: 58, paddingVertical: 6, textAlign: 'center' }]}
          />
        </View>
      </View>

      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>HSN Code</Text>
          <TextInput
            value={hsnCode}
            onChangeText={(v) => {
              setHsnCode(v);
              setHsnEdited(v.trim().length > 0);
            }}
            placeholder="Auto from item name"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>SKU</Text>
          <TextInput
            value={sku}
            onChangeText={setSku}
            placeholder="Auto if blank"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
      </View>

      {(() => {
        const hsnMatches = suggestHsnForItem(name, {
          hsnQuery: hsnCode,
          includePopularFallback: true,
          limit: 4,
        });
        if (hsnMatches.length === 0) return null;
        return (
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: COLORS.muted }}>
              {hsnMatches[0].score >= 68
                ? 'Auto-suggested HSN (tap to change):'
                : 'Quick HSN codes (type item name or tap):'}
            </Text>
            <View style={styles.gstRow}>
              {hsnMatches.map((m) => {
                const selected = hsnCode.trim() === m.code;
                return (
                  <TouchableOpacity
                    key={m.code}
                    onPress={() => {
                      setHsnCode(m.code);
                      setHsnEdited(true);
                      setTaxPercent(String(m.gstPercent));
                      setTaxEdited(true);
                    }}
                    style={[styles.gstChip, selected && styles.gstChipActive]}
                  >
                    <Text
                      style={[styles.gstChipTxt, selected && styles.gstChipTxtActive]}
                      numberOfLines={1}
                    >
                      {m.code} ({m.gstPercent}%) • {m.description}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        );
      })()}

      <View>
        <Text style={commonStyles.label}>Barcode (Optional)</Text>
        <View style={styles.row2}>
          <TextInput
            value={barcode}
            onChangeText={setBarcode}
            placeholder="Scan or type barcode"
            placeholderTextColor={COLORS.mutedLight}
            style={[commonStyles.input, { flex: 1 }]}
          />
          <TouchableOpacity
            onPress={() => void handleBarcodeScan()}
            disabled={scanning}
            style={[styles.scanBtn, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}
          >
            <Ionicons name="barcode-outline" size={14} color={COLORS.violet} />
            <Text style={styles.scanBtnTxt}>{scanning ? '...' : 'Scan'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <TouchableOpacity
        disabled={saving}
        onPress={() => void handleSave()}
        style={[commonStyles.primaryBtn, { marginTop: 4, opacity: saving ? 0.7 : 1 }]}
      >
        {saving ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={commonStyles.primaryBtnText}>Save Item &amp; Add</Text>
        )}
      </TouchableOpacity>
    </QuickModalFrame>
  );
}

export function QuickSupplierModal({
  visible,
  online,
  initialName = '',
  onClose,
  onCreated,
}: {
  visible: boolean;
  online: boolean;
  initialName?: string;
  onClose: () => void;
  onCreated: (supplier: QuickSupplierResult) => void;
}) {
  const [name, setName] = useState(initialName);
  const [mobile, setMobile] = useState('');
  const [city, setCity] = useState('');
  const [gstin, setGstin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName(initialName);
    setMobile('');
    setCity('');
    setGstin('');
    setError(null);
  }, [visible, initialName]);

  async function handleSave() {
    setError(null);
    const cleanName = name.trim();
    const cleanMobile = mobile.trim();
    if (cleanName.length < 2) {
      setError('Enter supplier name.');
      return;
    }
    if (!/^[0-9]{10,15}$/.test(cleanMobile)) {
      setError('Valid 10-15 digit mobile number is required.');
      return;
    }
    if (!online) {
      setError('Connect to internet to add a new supplier.');
      return;
    }

    setSaving(true);
    try {
      const created = await mobileApiFetch<QuickSupplierResult>('/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          mobile: cleanMobile,
          city: city.trim() || undefined,
          gstin: gstin.trim().toUpperCase() || undefined,
          openingBalance: 0,
        }),
      });
      onCreated({
        id: created.id,
        name: created.name || cleanName,
        contactPerson: created.contactPerson ?? null,
        mobile: created.mobile || cleanMobile,
        gstin: created.gstin ?? (gstin.trim().toUpperCase() || null),
        city: created.city ?? (city.trim() || null),
        openingBalance: Number(created.openingBalance ?? 0),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save supplier.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <QuickModalFrame visible={visible} title="New Supplier" onClose={onClose}>
      {error ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View>
        <Text style={commonStyles.label}>Supplier / Vendor Name *</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="e.g. Global Distributors"
          placeholderTextColor={COLORS.mutedLight}
          style={commonStyles.input}
        />
      </View>

      <View>
        <Text style={commonStyles.label}>Mobile Number *</Text>
        <TextInput
          value={mobile}
          onChangeText={setMobile}
          keyboardType="phone-pad"
          placeholder="10-digit mobile"
          placeholderTextColor={COLORS.mutedLight}
          style={commonStyles.input}
        />
      </View>

      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>City</Text>
          <TextInput
            value={city}
            onChangeText={setCity}
            placeholder="Optional"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={commonStyles.label}>GSTIN</Text>
          <TextInput
            value={gstin}
            onChangeText={setGstin}
            autoCapitalize="characters"
            placeholder="Optional"
            placeholderTextColor={COLORS.mutedLight}
            style={commonStyles.input}
          />
        </View>
      </View>

      <TouchableOpacity
        disabled={saving}
        onPress={() => void handleSave()}
        style={[commonStyles.primaryBtn, { marginTop: 4, opacity: saving ? 0.7 : 1 }]}
      >
        {saving ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={commonStyles.primaryBtnText}>Save Supplier &amp; Select</Text>
        )}
      </TouchableOpacity>
    </QuickModalFrame>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 26, 24, 0.52)',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  title: { ...FONT.bold, fontSize: 14.5, color: COLORS.text },
  closeBtn: {
    backgroundColor: COLORS.cardMuted,
    borderRadius: RADIUS.pill,
    padding: 6,
  },
  body: { padding: 14, gap: 10 },
  row2: { flexDirection: 'row', gap: 9, alignItems: 'center' },
  gstRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  gstChip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.bg,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  gstChipActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
  },
  gstChipTxt: { ...FONT.bold, fontSize: 11, color: COLORS.muted },
  gstChipTxtActive: { color: COLORS.primary },
  scanBtn: {
    backgroundColor: COLORS.violetSoft,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: '#F3CFC1',
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  scanBtnTxt: { ...FONT.bold, fontSize: 11, color: COLORS.violet },
});
