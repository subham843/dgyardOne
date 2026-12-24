import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { PERMISSIONS } from '@dgyard/shared';
import {
  EmptyNotice,
  IosSearchBar,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { QuickProductModal, QuickSupplierModal } from '../components/QuickMasterModals';
import { mobileApiFetch } from '../lib/api';
import { scanPurchaseBillFromCameraOrGallery } from '../lib/mlkit-scanner';
import {
  enqueueOfflineAction,
  generateClientRequestId,
  getCachedProducts,
} from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';
import type { CachedProduct } from '../lib/types';

type PurchaseTab = 'create' | 'bills' | 'orders' | 'pay';

interface SupplierRow {
  id: string;
  name: string;
  mobile: string;
  gstin: string | null;
}

interface Godown {
  id: string;
  name: string;
  code: string;
}

interface PurchaseBillRow {
  id: string;
  billNumber: string;
  supplierInvoiceNumber?: string | null;
  supplierBillNumber?: string | null;
  purchaseDate: string;
  isReverseCharge?: boolean;
  isTaxInclusive?: boolean;
  totalAmount: number;
  paidAmount: number;
  returnedAmount?: number;
  status: string;
  supplier: { id: string; name: string };
  goodsReceipt?: { id: string; grnNumber: string; godownId?: string } | null;
  items?: Array<{
    id: string;
    productId: string;
    batchNumber: string | null;
    expiryDate?: string | null;
    quantity: number;
    purchaseRate: number;
    discountAmount: number;
    taxAmount: number;
    totalAmount: number;
    product?: { id: string; name: string; sku: string; taxPercent?: number | string };
  }>;
}

interface PurchaseOrderRow {
  id: string;
  poNumber: string;
  orderDate: string;
  totalAmount: number;
  status: string;
  supplier: { name: string };
}

interface BillLine {
  productId: string;
  quantity: string;
  purchaseRate: string;
  customRate?: boolean;
  taxPercent: string;
  batchNumber: string;
  expiryDate: string;
}

export function PurchasesScreen({
  online,
  permissions = [],
  onQueueUpdated,
}: {
  online: boolean;
  permissions?: string[];
  onQueueUpdated: () => Promise<void>;
}) {
  const canManage = permissions.includes(PERMISSIONS.PURCHASE_MANAGE);
  const canAddSupplier = permissions.includes(PERMISSIONS.SUPPLIERS_MANAGE);
  const canAddItem = permissions.includes(PERMISSIONS.PRODUCTS_MANAGE);
  const [quickSupFor, setQuickSupFor] = useState<{ target: 'bill' | 'pay'; initial: string } | null>(null);
  const [quickItemFor, setQuickItemFor] = useState<{ lineIdx: number | null; initial: string } | null>(null);
  const [tab, setTab] = useState<PurchaseTab>(canManage ? 'create' : 'bills');
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [godowns, setGodowns] = useState<Godown[]>([]);
  const [bills, setBills] = useState<PurchaseBillRow[]>([]);
  const [pos, setPos] = useState<PurchaseOrderRow[]>([]);

  const [supplierId, setSupplierId] = useState('');
  const [lastSupplierRates, setLastSupplierRates] = useState<
    Record<string, { rate: number; docNumber: string; date: string; source: 'BILL' | 'PO' }>
  >({});
  const [godownId, setGodownId] = useState('');
  const [supplierBillNumber, setSupplierBillNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [lines, setLines] = useState<BillLine[]>([]);
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [editingBillNumber, setEditingBillNumber] = useState<string | null>(null);

  useEffect(() => {
    if (!supplierId || !online) {
      if (!supplierId) setLastSupplierRates({});
      return;
    }
    let active = true;
    void mobileApiFetch<{
      rates: Record<
        string,
        { rate: number; docNumber: string; date: string; source: 'BILL' | 'PO' }
      >;
    }>(`/purchases/last-rates?supplierId=${encodeURIComponent(supplierId)}`)
      .then((res) => {
        if (!active) return;
        const nextRates = res?.rates ?? {};
        setLastSupplierRates(nextRates);
        setLines((prev) =>
          prev.map((row) => {
            if (!row.productId || row.customRate) return row;
            const hit = nextRates[row.productId];
            if (!hit) return row;
            return { ...row, purchaseRate: String(hit.rate) };
          }),
        );
      })
      .catch(() => {
        if (active) setLastSupplierRates({});
      });
    return () => {
      active = false;
    };
  }, [supplierId, online]);

  const [paySupplierId, setPaySupplierId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'CASH' | 'UPI' | 'NEFT_RTGS' | 'CHEQUE'>('UPI');
  const [payRef, setPayRef] = useState('');

  const [search, setSearch] = useState('');
  const [quickProdQuery, setQuickProdQuery] = useState('');
  const [multiAddOpen, setMultiAddOpen] = useState(false);
  const [supplierPickerTarget, setSupplierPickerTarget] = useState<'bill' | 'pay' | null>(null);
  const [productPickerIdx, setProductPickerIdx] = useState<number | null>(null);

  const [busy, setBusy] = useState(false);
  const [scanningBill, setScanningBill] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const cachedProds = await getCachedProducts();
    setProducts(cachedProds);

    if (!online) return;
    try {
      const [sups, gdns, billList, poList] = await Promise.all([
        mobileApiFetch<SupplierRow[]>('/suppliers'),
        mobileApiFetch<Godown[]>('/inventory/godowns'),
        mobileApiFetch<PurchaseBillRow[]>('/purchases/bills'),
        mobileApiFetch<PurchaseOrderRow[]>('/purchases/orders'),
      ]);
      setSuppliers(sups);
      setGodowns(gdns);
      if (!godownId && gdns[0]) setGodownId(gdns[0].id);
      setBills(billList);
      setPos(poList);
    } catch {
      // Offline / permission bounded
    }
  }, [online, godownId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const estimatedTotal = useMemo(() => {
    return lines.reduce((sum, l) => {
      const q = Number(l.quantity) || 0;
      const r = Number(l.purchaseRate) || 0;
      const t = Number(l.taxPercent) || 0;
      return sum + q * r * (1 + t / 100);
    }, 0);
  }, [lines]);

  async function handleScanBill(source: 'camera' | 'gallery') {
    setScanningBill(true);
    setError(null);
    setSuccess(null);
    try {
      const rawText = await scanPurchaseBillFromCameraOrGallery(source);
      if (!rawText) {
        setError('No readable invoice text detected.');
        return;
      }
      const parsed = await mobileApiFetch<{
        supplierInvoiceNo?: string;
        invoiceDate?: string;
        matchedSupplierId?: string | null;
        items?: Array<{
          matchedProductId?: string | null;
          rawName?: string;
          quantity?: number;
          rate?: number;
          taxPercent?: number;
          batchNumber?: string;
          expiryDate?: string;
        }>;
      }>('/purchases/scan-bill', {
        method: 'POST',
        body: JSON.stringify({ rawText }),
      });

      if (parsed.matchedSupplierId) setSupplierId(parsed.matchedSupplierId);
      if (parsed.supplierInvoiceNo) setSupplierBillNumber(parsed.supplierInvoiceNo);
      if (parsed.invoiceDate) setPurchaseDate(parsed.invoiceDate);
      if (parsed.items && parsed.items.length > 0) {
        setLines(
          parsed.items.map((it) => ({
            productId: it.matchedProductId || '',
            quantity: String(it.quantity ?? 1),
            purchaseRate: String(it.rate ?? 0),
            taxPercent: String(it.taxPercent ?? 18),
            batchNumber: it.batchNumber ?? '',
            expiryDate: it.expiryDate ?? '',
          })),
        );
      }
      setSuccess(
        `Scanned bill cleanly (${parsed.items?.length ?? 0} line items detected). Review & Post!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bill OCR scan failed');
    } finally {
      setScanningBill(false);
    }
  }

  function cancelEditBill() {
    setEditingBillId(null);
    setEditingBillNumber(null);
    setSupplierId('');
    setSupplierBillNumber('');
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    setLines([]);
  }

  function startEditBill(b: PurchaseBillRow) {
    setError(null);
    setSuccess(null);
    if ((b.returnedAmount ?? 0) > 0) {
      setError(`Bill ${b.billNumber} has linked goods returns and cannot be edited.`);
      return;
    }
    setEditingBillId(b.id);
    setEditingBillNumber(b.billNumber);
    setSupplierId(b.supplier?.id ?? '');
    if (b.goodsReceipt?.godownId) {
      setGodownId(b.goodsReceipt.godownId);
    }
    setSupplierBillNumber(b.supplierInvoiceNumber ?? b.supplierBillNumber ?? '');
    setPurchaseDate(b.purchaseDate ? b.purchaseDate.slice(0, 10) : new Date().toISOString().slice(0, 10));
    const mapped: BillLine[] = (b.items ?? []).map((it) => {
      const taxable = Number(it.totalAmount ?? 0) - Number(it.taxAmount ?? 0);
      const gstPct = b.isReverseCharge
        ? 0
        : taxable > 0
          ? Number(((Number(it.taxAmount ?? 0) / taxable) * 100).toFixed(2))
          : Number(it.product?.taxPercent ?? 18);
      return {
        productId: it.productId,
        quantity: String(Number(it.quantity) || 1),
        purchaseRate: String(Number(it.purchaseRate) || 0),
        customRate: true,
        taxPercent: String(gstPct),
        batchNumber: it.batchNumber && it.batchNumber !== 'DEFAULT' ? it.batchNumber : '',
        expiryDate: it.expiryDate ? String(it.expiryDate).slice(0, 10) : '',
      };
    });
    setLines(mapped);
    setTab('create');
  }

  function confirmDeleteBill(b: PurchaseBillRow) {
    setError(null);
    setSuccess(null);
    if ((b.returnedAmount ?? 0) > 0) {
      setError(`Delete goods returns linked to ${b.billNumber} first.`);
      return;
    }
    if (Number(b.paidAmount ?? 0) > 0) {
      setError(`Bill ${b.billNumber} has recorded payments and cannot be deleted.`);
      return;
    }
    if (!online) {
      setError('Connect to the internet to delete a purchase bill.');
      return;
    }
    Alert.alert(
      'Delete Purchase Bill',
      `Delete ${b.billNumber} (${b.supplier?.name ?? 'Supplier'})? This reverses its stock and ledger entries.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusy(true);
              try {
                const res = await mobileApiFetch<{ deleted: boolean; billNumber: string }>(
                  `/purchases/bills/${encodeURIComponent(b.id)}`,
                  { method: 'DELETE' },
                );
                if (editingBillId === b.id) cancelEditBill();
                setSuccess(`Purchase Bill ${res.billNumber} deleted & stock reversed.`);
                await loadData();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Failed to delete purchase bill');
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ],
    );
  }

  async function handlePostBill() {
    setError(null);
    setSuccess(null);
    if (!supplierId) {
      setError('Select a supplier.');
      return;
    }
    const items = lines
      .filter((l) => l.productId && (Number(l.quantity) || 0) > 0)
      .map((l) => ({
        productId: l.productId,
        quantity: Number(l.quantity),
        purchaseRate: Number(l.purchaseRate) || 0,
        taxPercent: Number(l.taxPercent) || 0,
        batchNumber: l.batchNumber.trim() || undefined,
        expiryDate: l.expiryDate.trim() || undefined,
      }));
    if (items.length === 0) {
      setError('Add at least one valid product line.');
      return;
    }

    const invNo = supplierBillNumber.trim() || `MOB-${Date.now().toString().slice(-6)}`;
    setBusy(true);
    const clientRequestId = generateClientRequestId('pur');
    const payload = {
      supplierId,
      godownId: godownId || undefined,
      supplierInvoiceNumber: invNo,
      supplierBillNumber: invNo,
      purchaseDate,
      receiveStockNow: true,
      items,
      clientRequestId,
    };

    try {
      if (editingBillId) {
        if (!online) {
          setError('Connect to the internet to update an existing purchase bill.');
          return;
        }
        try {
          const res = await mobileApiFetch<{ billNumber: string }>(
            `/purchases/bills/${encodeURIComponent(editingBillId)}`,
            {
              method: 'PATCH',
              body: JSON.stringify({
                supplierId,
                godownId: godownId || undefined,
                supplierInvoiceNumber: invNo,
                purchaseDate,
                receiveStockNow: true,
                items,
              }),
            },
          );
          cancelEditBill();
          setSuccess(`Purchase Bill ${res.billNumber} updated & stock adjusted.`);
          await loadData();
          setTab('bills');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to update purchase bill');
        }
        return;
      }

      if (online) {
        try {
          const res = await mobileApiFetch<{ billNumber: string }>('/purchases/bills', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSuccess(`Purchase Bill ${res.billNumber} saved & stock updated.`);
          setLines([]);
          setSupplierBillNumber('');
          await loadData();
          setTab('bills');
          return;
        } catch (err) {
          await enqueueOfflineAction('CREATE_PURCHASE_BILL', payload, clientRequestId);
          await onQueueUpdated();
          setSuccess(
            `Saved offline (${err instanceof Error ? err.message : 'Network error'}) — syncs automatically.`,
          );
        }
      } else {
        await enqueueOfflineAction('CREATE_PURCHASE_BILL', payload, clientRequestId);
        await onQueueUpdated();
        setSuccess('Saved offline — purchase bill will sync automatically when online.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordSupplierPayment() {
    setError(null);
    setSuccess(null);
    const amt = Number(payAmount);
    if (!paySupplierId || !Number.isFinite(amt) || amt <= 0) {
      setError('Select supplier and enter valid payment amount.');
      return;
    }
    setBusy(true);
    try {
      const res = await mobileApiFetch<{ paymentNumber: string }>('/purchases/payments', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: paySupplierId,
          paymentDate: new Date().toISOString().slice(0, 10),
          paymentMode: payMode,
          amount: amt,
          referenceNo: payRef.trim() || undefined,
        }),
      });
      setSuccess(`Supplier payment ${res.paymentNumber} recorded.`);
      setPayAmount('');
      setPayRef('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Supplier payment failed');
    } finally {
      setBusy(false);
    }
  }

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return bills;
    return bills.filter((b) =>
      `${b.billNumber} ${b.supplierBillNumber ?? ''} ${b.supplier.name}`.toLowerCase().includes(q),
    );
  }, [bills, search]);

  const supplierPickerItems: PickerItem[] = useMemo(
    () =>
      suppliers.map((s) => ({
        id: s.id,
        title: s.name,
        subtitle: `${s.mobile}${s.gstin ? ` • ${s.gstin}` : ''}`,
      })),
    [suppliers],
  );

  const quickProdMatches = useMemo(() => {
    const q = quickProdQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => `${p.name} ${p.sku} ${p.barcode ?? ''}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [products, quickProdQuery]);

  const lineCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of lines) {
      if (r.productId) {
        map[r.productId] = (map[r.productId] ?? 0) + (Number(r.quantity) || 1);
      }
    }
    return map;
  }, [lines]);

  function quickAddBillLine(productId: string) {
    const prod = productMap.get(productId);
    if (!prod) return;
    const hit = lastSupplierRates[productId];
    const resolvedRate = hit ? hit.rate : (prod.purchasePrice ?? prod.dealerPrice);
    setLines((prev) => {
      const existingIdx = prev.findIndex((r) => r.productId === productId);
      if (existingIdx >= 0) {
        return prev.map((r, i) =>
          i === existingIdx ? { ...r, quantity: String((Number(r.quantity) || 0) + 1) } : r,
        );
      }
      const nextRow: BillLine = {
        productId,
        quantity: '1',
        purchaseRate: String(resolvedRate),
        customRate: false,
        taxPercent: String(prod.taxPercent || 18),
        batchNumber: '',
        expiryDate: '',
      };
      const emptyIdx = prev.findIndex((r) => !r.productId);
      if (emptyIdx >= 0) {
        return prev.map((r, i) => (i === emptyIdx ? nextRow : r));
      }
      return [...prev, nextRow];
    });
  }

  const purTabs: Array<{ key: PurchaseTab; label: string }> = [
    ...(canManage ? [{ key: 'create' as const, label: editingBillId ? 'Edit Bill' : '+ Purchase Bill' }] : []),
    { key: 'bills' as const, label: `Bills (${bills.length})` },
    { key: 'orders' as const, label: `PO (${pos.length})` },
    ...(canManage ? [{ key: 'pay' as const, label: 'Supplier Pay' }] : []),
  ];

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={purTabs}
      />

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

      {tab === 'create' && (
        <View style={commonStyles.card}>
          <View style={[styles.rowBetween, { marginBottom: 8 }]}>
            <Text style={[commonStyles.cardTitle, { marginBottom: 0 }]}>
              {editingBillId ? `Editing ${editingBillNumber}` : 'Purchase Bill Entry & Bill Scan'}
            </Text>
            {editingBillId ? (
              <TouchableOpacity onPress={cancelEditBill} style={styles.cancelEditPill}>
                <Text style={styles.cancelEditTxt}>Cancel Edit</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <View style={styles.scanRow}>
            <TouchableOpacity
              onPress={() => void handleScanBill('camera')}
              disabled={scanningBill || !online}
              style={[styles.scanBtn, { backgroundColor: COLORS.primarySoft }]}
            >
              <Text style={[styles.scanTxt, { color: COLORS.primary }]}>
                {scanningBill ? 'Reading...' : 'Scan Bill Camera'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void handleScanBill('gallery')}
              disabled={scanningBill || !online}
              style={[styles.scanBtn, { backgroundColor: COLORS.violetSoft }]}
            >
              <Text style={[styles.scanTxt, { color: COLORS.violet }]}>Pick Bill Photo</Text>
            </TouchableOpacity>
          </View>

          <Text style={commonStyles.label}>Supplier *</Text>
          <TouchableOpacity
            onPress={() => setSupplierPickerTarget('bill')}
            style={[commonStyles.input, { marginBottom: 10 }]}
          >
            <Text style={{ color: supplierId ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
              {suppliers.find((s) => s.id === supplierId)?.name || 'Select Supplier...'}
            </Text>
          </TouchableOpacity>

          <View style={styles.rowGap}>
            <View style={{ flex: 1 }}>
              <Text style={commonStyles.label}>Supplier Bill No.</Text>
              <TextInput
                value={supplierBillNumber}
                onChangeText={setSupplierBillNumber}
                placeholder="e.g. SUP-441"
                style={commonStyles.input}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={commonStyles.label}>Purchase Date</Text>
              <TextInput
                value={purchaseDate}
                onChangeText={setPurchaseDate}
                placeholder="YYYY-MM-DD"
                style={commonStyles.input}
              />
            </View>
          </View>

          <View style={[styles.rowBetween, { marginTop: 12 }]}>
            <Text style={commonStyles.label}>Items &amp; Batch Stock-In</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {canAddItem && (
                <TouchableOpacity
                  onPress={() => setQuickItemFor({ lineIdx: null, initial: quickProdQuery.trim() })}
                  style={[styles.multiAddBtn, { backgroundColor: COLORS.violetSoft }]}
                >
                  <Text style={[styles.multiAddTxt, { color: COLORS.violet }]}>+ New Item</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => setMultiAddOpen(true)} style={styles.multiAddBtn}>
                <Text style={styles.multiAddTxt}>+ Multi-Add Products</Text>
              </TouchableOpacity>
            </View>
          </View>

          <TextInput
            value={quickProdQuery}
            onChangeText={setQuickProdQuery}
            placeholder="Search item, SKU or barcode to add..."
            style={[commonStyles.input, { marginTop: 6, marginBottom: 4 }]}
          />
          {lines.length === 0 && quickProdMatches.length === 0 && (
            <Text style={{ fontSize: 11, color: COLORS.muted, marginVertical: 6 }}>
              No items yet — search above or tap + Multi-Add Products.
            </Text>
          )}
          {quickProdMatches.length > 0 && (
            <View style={styles.quickDrop}>
              {quickProdMatches.map((qp) => (
                <TouchableOpacity
                  key={qp.id}
                  onPress={() => {
                    quickAddBillLine(qp.id);
                    setQuickProdQuery('');
                  }}
                  style={styles.quickRow}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.text }}>{qp.name}</Text>
                    <Text style={{ fontSize: 11, color: COLORS.muted }}>
                      Cost: {formatInr(qp.purchasePrice ?? qp.dealerPrice)} • {qp.sku}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.primary }}>+ Add</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {lines.map((l, idx) => {
            const p = productMap.get(l.productId);
            return (
              <View key={idx} style={styles.lineCard}>
                <View style={styles.rowBetween}>
                  <TouchableOpacity
                    onPress={() => setProductPickerIdx(idx)}
                    style={[commonStyles.input, { flex: 1 }]}
                  >
                    <Text style={{ color: p ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
                      {p ? p.name : `Select Product #${idx + 1}...`}
                    </Text>
                  </TouchableOpacity>
                  {lines.length > 0 && (
                    <TouchableOpacity
                      onPress={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      style={styles.removeBtn}
                    >
                      <Text style={styles.removeTxt}>✕</Text>
                    </TouchableOpacity>
                  )}
                </View>

                <View style={styles.rowGap}>
                  <View style={{ flex: 1.4 }}>
                    <Text style={styles.miniLbl}>Qty</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <TouchableOpacity
                        onPress={() =>
                          setLines((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, quantity: String(Math.max(1, (Number(r.quantity) || 1) - 1)) }
                                : r,
                            ),
                          )
                        }
                        style={styles.stepBtn}
                      >
                        <Text style={styles.stepTxt}>-</Text>
                      </TouchableOpacity>
                      <TextInput
                        value={l.quantity}
                        onChangeText={(v) =>
                          setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: v } : r)))
                        }
                        keyboardType="numeric"
                        style={[commonStyles.input, { flex: 1, textAlign: 'center' }]}
                      />
                      <TouchableOpacity
                        onPress={() =>
                          setLines((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, quantity: String((Number(r.quantity) || 0) + 1) } : r,
                            ),
                          )
                        }
                        style={styles.stepBtn}
                      >
                        <Text style={styles.stepTxt}>+</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniLbl}>Rate (₹)</Text>
                    <TextInput
                      value={l.purchaseRate}
                      onChangeText={(v) =>
                        setLines((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, purchaseRate: v, customRate: true } : r,
                          ),
                        )
                      }
                      keyboardType="numeric"
                      style={commonStyles.input}
                    />
                    {l.productId && lastSupplierRates[l.productId] ? (
                      <Text style={{ fontSize: 10, color: COLORS.primary, fontWeight: '700', marginTop: 2 }}>
                        Last: ₹{lastSupplierRates[l.productId].rate.toFixed(2)} ({lastSupplierRates[l.productId].docNumber})
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniLbl}>GST %</Text>
                    <TextInput
                      value={l.taxPercent}
                      onChangeText={(v) =>
                        setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, taxPercent: v } : r)))
                      }
                      keyboardType="numeric"
                      style={commonStyles.input}
                    />
                  </View>
                </View>

                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniLbl}>Batch No (Optional)</Text>
                    <TextInput
                      value={l.batchNumber}
                      onChangeText={(v) =>
                        setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, batchNumber: v } : r)))
                      }
                      placeholder="B-01"
                      style={commonStyles.input}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniLbl}>Expiry (YYYY-MM-DD)</Text>
                    <TextInput
                      value={l.expiryDate}
                      onChangeText={(v) =>
                        setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, expiryDate: v } : r)))
                      }
                      placeholder="2028-12-31"
                      style={commonStyles.input}
                    />
                  </View>
                </View>
              </View>
            );
          })}

          <TouchableOpacity
            onPress={() =>
              setLines((prev) => [
                ...prev,
                { productId: '', quantity: '1', purchaseRate: '0', taxPercent: '18', batchNumber: '', expiryDate: '' },
              ])
            }
            style={[commonStyles.outlineBtn, { marginTop: 8 }]}
          >
            <Text style={commonStyles.outlineBtnText}>+ Add Item Row</Text>
          </TouchableOpacity>

          <View style={styles.totBar}>
            <Text style={styles.totLbl}>Estimated Bill Total</Text>
            <Text style={styles.totVal}>{formatInr(estimatedTotal)}</Text>
          </View>

          <TouchableOpacity
            onPress={() => void handlePostBill()}
            disabled={busy}
            style={[commonStyles.primaryBtn, { marginTop: 12 }]}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>
                {editingBillId
                  ? 'Update Purchase Bill'
                  : online
                    ? 'Post Purchase Bill'
                    : 'Queue Purchase Offline'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {tab === 'bills' && (
        <View style={{ gap: 10 }}>
          <IosSearchBar
            value={search}
            onChangeText={setSearch}
            placeholder="Search bill number or supplier..."
          />
          {filteredBills.length === 0 ? (
            <EmptyNotice title="No purchase bills" subtitle="Post a purchase voucher to update godown batches." />
          ) : (
            filteredBills.map((b) => {
              const invDisplay = b.supplierInvoiceNumber || b.supplierBillNumber;
              const editDisabled = (b.returnedAmount ?? 0) > 0 || busy;
              const deleteDisabled =
                Number(b.paidAmount ?? 0) > 0 || (b.returnedAmount ?? 0) > 0 || busy || !online;
              return (
                <View key={b.id} style={commonStyles.card}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.billNo}>
                        {b.billNumber}
                        {invDisplay ? ` (${invDisplay})` : ''}
                      </Text>
                      <Text style={styles.supName}>{b.supplier.name}</Text>
                      <Text style={styles.metaTxt}>{formatShortDate(b.purchaseDate)}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Text style={styles.amtTxt}>{formatInr(b.totalAmount)}</Text>
                      <StatusPill label={b.status} tone={b.status === 'PAID' ? 'emerald' : 'amber'} />
                    </View>
                  </View>
                  {canManage ? (
                    <View style={styles.billActionRow}>
                      <TouchableOpacity
                        onPress={() => startEditBill(b)}
                        disabled={editDisabled}
                        style={[styles.editActionPill, editDisabled && { opacity: 0.4 }]}
                      >
                        <Text style={styles.editActionTxt}>Edit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => confirmDeleteBill(b)}
                        disabled={deleteDisabled}
                        style={[styles.deleteActionPill, deleteDisabled && { opacity: 0.4 }]}
                      >
                        <Text style={styles.deleteActionTxt}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </View>
      )}

      {tab === 'orders' && (
        <View style={{ gap: 10 }}>
          {pos.length === 0 ? (
            <EmptyNotice title="No Purchase Orders found" />
          ) : (
            pos.map((po) => (
              <View key={po.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.billNo}>{po.poNumber}</Text>
                    <Text style={styles.supName}>{po.supplier.name}</Text>
                    <Text style={styles.metaTxt}>{formatShortDate(po.orderDate)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.amtTxt}>{formatInr(po.totalAmount)}</Text>
                    <StatusPill label={po.status} tone="sky" />
                  </View>
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {tab === 'pay' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Record Supplier Payment</Text>
          <Text style={commonStyles.label}>Supplier *</Text>
          <TouchableOpacity
            onPress={() => setSupplierPickerTarget('pay')}
            style={[commonStyles.input, { marginBottom: 10 }]}
          >
            <Text style={{ color: paySupplierId ? COLORS.text : COLORS.muted }}>
              {suppliers.find((s) => s.id === paySupplierId)?.name || 'Select Supplier...'}
            </Text>
          </TouchableOpacity>
          <Text style={commonStyles.label}>Mode</Text>
          <SegmentedControl
            value={payMode}
            onChange={setPayMode}
            options={[
              { key: 'UPI', label: 'UPI' },
              { key: 'CASH', label: 'Cash' },
              { key: 'NEFT_RTGS', label: 'Bank' },
              { key: 'CHEQUE', label: 'Cheque' },
            ]}
          />
          <Text style={[commonStyles.label, { marginTop: 12 }]}>Amount (₹)</Text>
          <TextInput
            value={payAmount}
            onChangeText={setPayAmount}
            keyboardType="numeric"
            placeholder="0.00"
            style={[commonStyles.input, { marginBottom: 10 }]}
          />
          <Text style={commonStyles.label}>Reference / UTR</Text>
          <TextInput
            value={payRef}
            onChangeText={setPayRef}
            placeholder="Optional reference..."
            style={commonStyles.input}
          />
          <TouchableOpacity
            onPress={() => void handleRecordSupplierPayment()}
            disabled={busy || !online}
            style={[commonStyles.primaryBtn, { marginTop: 12 }]}
          >
            <Text style={commonStyles.primaryBtnText}>Save Supplier Payment</Text>
          </TouchableOpacity>
        </View>
      )}

      <SearchPickerModal
        visible={supplierPickerTarget !== null}
        title="Select Supplier"
        placeholder="Search supplier name, mobile or GSTIN..."
        items={supplierPickerItems}
        addNewLabel={canAddSupplier ? '+ New Supplier' : undefined}
        onAddNew={
          canAddSupplier
            ? (q) => {
                const target = supplierPickerTarget === 'pay' ? 'pay' : 'bill';
                setSupplierPickerTarget(null);
                setQuickSupFor({ target, initial: q });
              }
            : undefined
        }
        onClose={() => setSupplierPickerTarget(null)}
        onSelect={(item) => {
          if (supplierPickerTarget === 'bill') setSupplierId(item.id);
          else setPaySupplierId(item.id);
          setSupplierPickerTarget(null);
        }}
      />

      <SearchPickerModal
        visible={productPickerIdx !== null}
        title="Select Product"
        placeholder="Search product name or SKU..."
        items={products.map((p) => ({
          id: p.id,
          title: p.name,
          subtitle: `${p.sku} • Cost: ${formatInr(p.purchasePrice ?? p.dealerPrice)}`,
        }))}
        addNewLabel={canAddItem ? '+ New Item' : undefined}
        onAddNew={
          canAddItem
            ? (q) => {
                const idx = productPickerIdx;
                setProductPickerIdx(null);
                setQuickItemFor({ lineIdx: idx, initial: q });
              }
            : undefined
        }
        onClose={() => setProductPickerIdx(null)}
        onSelect={(item) => {
          const prod = productMap.get(item.id);
          if (productPickerIdx !== null && prod) {
            const hit = lastSupplierRates[prod.id];
            const resolvedRate = hit ? hit.rate : (prod.purchasePrice ?? prod.dealerPrice);
            setLines((prev) => {
              const copy = prev.map((r, i) =>
                i === productPickerIdx
                  ? {
                      ...r,
                      productId: prod.id,
                      purchaseRate: String(resolvedRate),
                      customRate: false,
                      taxPercent: String(prod.taxPercent || 18),
                    }
                  : r,
              );
              if (productPickerIdx === copy.length - 1) {
                copy.push({
                  productId: '',
                  quantity: '1',
                  purchaseRate: '0',
                  taxPercent: '18',
                  batchNumber: '',
                  expiryDate: '',
                });
              }
              return copy;
            });
          }
          setProductPickerIdx(null);
        }}
      />

      <SearchPickerModal
        visible={multiAddOpen}
        title="Tap Products to Add (+Qty)"
        placeholder="Search product name or SKU..."
        items={products.map((p) => ({
          id: p.id,
          title: p.name,
          subtitle: `${p.sku} • Cost: ${formatInr(p.purchasePrice ?? p.dealerPrice)}`,
        }))}
        keepOpen
        selectedCounts={lineCounts}
        addNewLabel={canAddItem ? '+ New Item' : undefined}
        onAddNew={
          canAddItem
            ? (q) => {
                setMultiAddOpen(false);
                setQuickItemFor({ lineIdx: null, initial: q });
              }
            : undefined
        }
        onClose={() => setMultiAddOpen(false)}
        onSelect={(item) => quickAddBillLine(item.id)}
      />

      <QuickSupplierModal
        visible={quickSupFor !== null}
        online={online}
        initialName={quickSupFor?.initial ?? ''}
        onClose={() => setQuickSupFor(null)}
        onCreated={(created) => {
          setSuppliers((prev) => [
            { id: created.id, name: created.name, mobile: created.mobile, gstin: created.gstin },
            ...prev.filter((s) => s.id !== created.id),
          ]);
          if (quickSupFor?.target === 'pay') setPaySupplierId(created.id);
          else setSupplierId(created.id);
          setQuickSupFor(null);
          setSuccess(`Supplier "${created.name}" created & selected.`);
        }}
      />

      <QuickProductModal
        visible={quickItemFor !== null}
        online={online}
        initialName={quickItemFor?.initial ?? ''}
        onClose={() => setQuickItemFor(null)}
        onCreated={(created) => {
          setProducts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
          const costRate = String(created.purchasePrice ?? created.dealerPrice);
          const taxPct = String(created.taxPercent || 18);
          const idx = quickItemFor?.lineIdx ?? null;
          setLines((prev) => {
            if (idx !== null && prev[idx]) {
              return prev.map((r, i) =>
                i === idx
                  ? { ...r, productId: created.id, purchaseRate: costRate, taxPercent: taxPct, customRate: false }
                  : r,
              );
            }
            return [
              ...prev,
              {
                productId: created.id,
                quantity: '1',
                purchaseRate: costRate,
                taxPercent: taxPct,
                batchNumber: '',
                expiryDate: '',
              },
            ];
          });
          setQuickProdQuery('');
          setQuickItemFor(null);
          setSuccess(`Item "${created.name}" created & added.`);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', gap: 8 },
  scanRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  scanBtn: { flex: 1, borderRadius: RADIUS.md, paddingVertical: 10, alignItems: 'center' },
  scanTxt: { fontSize: 12, fontWeight: '800' },
  lineCard: {
    marginTop: 8,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  miniLbl: { fontSize: 10, fontWeight: '700', color: COLORS.muted, marginBottom: 3 },
  removeBtn: {
    width: 34,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.roseSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeTxt: { color: COLORS.rose, fontWeight: '800' },
  totBar: {
    marginTop: 12,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primarySoft,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totLbl: { fontSize: 13, fontWeight: '700', color: COLORS.primaryDark },
  totVal: { fontSize: 16, fontWeight: '800', color: COLORS.primary },
  billNo: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  supName: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  metaTxt: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  amtTxt: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  multiAddBtn: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  multiAddTxt: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  quickDrop: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: '#FFFFFF',
    marginBottom: 8,
    overflow: 'hidden',
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  stepBtn: {
    width: 30,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTxt: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  cancelEditPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.cardMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cancelEditTxt: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  billActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  editActionPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primarySoft,
  },
  editActionTxt: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  deleteActionPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.roseSoft,
  },
  deleteActionTxt: { fontSize: 12, fontWeight: '700', color: COLORS.rose },
});
