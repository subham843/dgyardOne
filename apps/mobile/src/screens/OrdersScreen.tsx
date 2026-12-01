import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ORDER_SOURCES, calculateLineTotals, type OrderSource } from '@dgyard/shared';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { mobileApiFetch } from '../lib/api';
import {
  enqueueOfflineAction,
  generateClientRequestId,
  getCachedDealers,
  getCachedProducts,
} from '../lib/offline-db';
import { isDeviceOnline } from '../lib/sync-engine';
import { COLORS, commonStyles } from '../lib/theme';
import type { CachedDealer, CachedProduct } from '../lib/types';

interface OrderCartLine {
  productId: string;
  quantity: string;
  freeQuantity: string;
  discountPercent: string;
}

interface RemoteOrderRow {
  id: string;
  orderNumber: string;
  orderSource: string;
  status: string;
  orderDate: string;
  totalAmount: number;
  dealer: { shopName: string };
}

export function OrdersScreen({
  preselectedDealerId,
  onClearPreselect,
  onQueueUpdated,
}: {
  preselectedDealerId?: string | null;
  onClearPreselect?: () => void;
  onQueueUpdated: () => Promise<void>;
}) {
  const [subTab, setSubTab] = useState<'book' | 'history'>('book');
  const [dealers, setDealers] = useState<CachedDealer[]>([]);
  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [recentOrders, setRecentOrders] = useState<RemoteOrderRow[]>([]);

  const [dealerId, setDealerId] = useState('');
  const [orderSource, setOrderSource] = useState<OrderSource>('MARKET_VISIT');
  const [remarks, setRemarks] = useState('');
  const [cart, setCart] = useState<OrderCartLine[]>([
    { productId: '', quantity: '1', freeQuantity: '0', discountPercent: '0' },
  ]);

  const [pickerMode, setPickerMode] = useState<
    { type: 'dealer' } | { type: 'product'; rowIdx: number } | null
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadLocalMasters = useCallback(async () => {
    const [d, p] = await Promise.all([getCachedDealers(), getCachedProducts()]);
    setDealers(d);
    setProducts(p);
  }, []);

  const loadRecentOrders = useCallback(async () => {
    try {
      const online = await isDeviceOnline();
      if (!online) return;
      const res = await mobileApiFetch<{ orders: RemoteOrderRow[] }>('/orders');
      setRecentOrders(res.orders);
    } catch {
      // Ignore when offline
    }
  }, []);

  useEffect(() => {
    void loadLocalMasters();
  }, [loadLocalMasters]);

  useEffect(() => {
    if (preselectedDealerId) {
      setDealerId(preselectedDealerId);
      setSubTab('book');
      onClearPreselect?.();
    }
  }, [preselectedDealerId, onClearPreselect]);

  useEffect(() => {
    if (subTab === 'history') {
      void loadRecentOrders();
    }
  }, [subTab, loadRecentOrders]);

  const dealerItems: PickerItem[] = useMemo(
    () =>
      dealers.map((d) => ({
        id: d.id,
        title: d.shopName,
        subtitle: `${d.mobile} • Due ₹${d.outstanding.toFixed(0)}`,
        keywords: `${d.name} ${d.city ?? ''}`,
      })),
    [dealers],
  );

  const productItems: PickerItem[] = useMemo(
    () =>
      products.map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `Stk ${p.currentStock} • ₹${(p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice).toFixed(0)} • ${p.sku}`,
        keywords: `${p.barcode ?? ''} ${p.brandName ?? ''}`,
      })),
    [products],
  );

  const selectedDealer = dealers.find((d) => d.id === dealerId) ?? null;

  const totals = useMemo(
    () =>
      cart.reduce(
        (acc, line) => {
          const prod = products.find((p) => p.id === line.productId);
          const qty = Math.max(0, Number(line.quantity) || 0);
          if (!prod || qty <= 0) return acc;
          const rate = prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice;
          const calc = calculateLineTotals({
            quantity: qty,
            unitPrice: rate,
            discountPercent: Math.min(100, Math.max(0, Number(line.discountPercent) || 0)),
            taxPercent: prod.taxPercent,
            isGstApplicable: true,
          });
          return {
            gross: acc.gross + calc.grossAmount,
            tax: acc.tax + calc.taxAmount,
            net: acc.net + calc.netAmount,
          };
        },
        { gross: 0, tax: 0, net: 0 },
      ),
    [cart, products],
  );

  async function submitOrder() {
    setError(null);
    setSuccess(null);
    const validItems = cart
      .filter((l) => l.productId && Number(l.quantity) > 0)
      .map((l) => ({
        productId: l.productId,
        quantity: Math.max(1, Math.floor(Number(l.quantity) || 1)),
        freeQuantity: Math.max(0, Math.floor(Number(l.freeQuantity) || 0)),
        discountPercent: Math.min(100, Math.max(0, Number(l.discountPercent) || 0)),
      }));

    if (!dealerId) {
      setError('Select a Dealer first.');
      return;
    }
    if (validItems.length === 0) {
      setError('Add at least one product with Qty > 0.');
      return;
    }

    setSubmitting(true);
    const clientRequestId = generateClientRequestId('ord');
    const payload = {
      dealerId,
      orderSource,
      status: 'SUBMITTED',
      remarks: remarks.trim() || undefined,
      clientRequestId,
      items: validItems,
    };

    try {
      const online = await isDeviceOnline();
      if (online) {
        try {
          const res = await mobileApiFetch<{ orderNumber: string }>('/orders', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSuccess(`Order ${res.orderNumber} submitted to cloud!`);
        } catch (err) {
          // Network/timeout fallback -> queue locally so field rep never loses data
          await enqueueOfflineAction('CREATE_ORDER', payload, clientRequestId);
          setSuccess(
            `Saved to Offline Queue (${err instanceof Error ? err.message : 'Network slow'}). Will auto-sync when online.`,
          );
        }
      } else {
        await enqueueOfflineAction('CREATE_ORDER', payload, clientRequestId);
        setSuccess('Device offline: Order saved locally in Sync Queue.');
      }

      setCart([{ productId: '', quantity: '1', freeQuantity: '0', discountPercent: '0' }]);
      setRemarks('');
      await onQueueUpdated();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={commonStyles.screen}>
      <View style={styles.subTabs}>
        <TouchableOpacity
          onPress={() => setSubTab('book')}
          style={[styles.subTabBtn, subTab === 'book' && styles.subTabActive]}
        >
          <Text style={[styles.subTabText, subTab === 'book' && styles.subTabTextActive]}>
            + Book Order
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setSubTab('history')}
          style={[styles.subTabBtn, subTab === 'history' && styles.subTabActive]}
        >
          <Text style={[styles.subTabText, subTab === 'history' && styles.subTabTextActive]}>
            Recent Orders
          </Text>
        </TouchableOpacity>
      </View>

      {subTab === 'book' ? (
        <ScrollView contentContainerStyle={commonStyles.content} keyboardShouldPersistTaps="handled">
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

          <View style={commonStyles.card}>
            <Text style={commonStyles.label}>Dealer / Shop *</Text>
            <TouchableOpacity
              onPress={() => setPickerMode({ type: 'dealer' })}
              style={styles.pickerBtn}
            >
              <Text style={selectedDealer ? styles.pickerValue : styles.pickerPlaceholder}>
                {selectedDealer
                  ? `${selectedDealer.shopName} (Due ₹${selectedDealer.outstanding.toFixed(0)})`
                  : 'Tap to search Dealer...'}
              </Text>
            </TouchableOpacity>

            <Text style={[commonStyles.label, { marginTop: 12 }]}>Order Source</Text>
            <View style={styles.sourceRow}>
              {ORDER_SOURCES.map((src) => (
                <TouchableOpacity
                  key={src}
                  onPress={() => setOrderSource(src)}
                  style={[styles.chip, orderSource === src && styles.chipActive]}
                >
                  <Text style={[styles.chipText, orderSource === src && styles.chipTextActive]}>
                    {src.replace('_', ' ')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={commonStyles.cardTitle}>Order Items</Text>
              <TouchableOpacity
                onPress={() =>
                  setCart((prev) => [
                    ...prev,
                    { productId: '', quantity: '1', freeQuantity: '0', discountPercent: '0' },
                  ])
                }
              >
                <Text style={styles.addLink}>+ Add Item</Text>
              </TouchableOpacity>
            </View>

            {cart.map((line, idx) => {
              const prod = products.find((p) => p.id === line.productId);
              return (
                <View key={idx} style={styles.lineBox}>
                  <View style={styles.rowBetween}>
                    <TouchableOpacity
                      onPress={() => setPickerMode({ type: 'product', rowIdx: idx })}
                      style={[styles.pickerBtn, { flex: 1 }]}
                    >
                      <Text style={prod ? styles.pickerValue : styles.pickerPlaceholder}>
                        {prod
                          ? `${prod.name} (₹${(prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice).toFixed(0)})`
                          : `Select Product #${idx + 1}...`}
                      </Text>
                    </TouchableOpacity>
                    {cart.length > 1 ? (
                      <TouchableOpacity
                        onPress={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                        style={{ paddingHorizontal: 8 }}
                      >
                        <Text style={{ color: COLORS.rose, fontWeight: '700', fontSize: 16 }}>×</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  <View style={styles.qtyRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={commonStyles.label}>Qty</Text>
                      <TextInput
                        keyboardType="numeric"
                        value={line.quantity}
                        onChangeText={(val) =>
                          setCart((prev) => {
                            const copy = [...prev];
                            copy[idx] = { ...copy[idx], quantity: val };
                            return copy;
                          })
                        }
                        style={commonStyles.input}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={commonStyles.label}>Free</Text>
                      <TextInput
                        keyboardType="numeric"
                        value={line.freeQuantity}
                        onChangeText={(val) =>
                          setCart((prev) => {
                            const copy = [...prev];
                            copy[idx] = { ...copy[idx], freeQuantity: val };
                            return copy;
                          })
                        }
                        style={commonStyles.input}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={commonStyles.label}>Disc %</Text>
                      <TextInput
                        keyboardType="numeric"
                        value={line.discountPercent}
                        onChangeText={(val) =>
                          setCart((prev) => {
                            const copy = [...prev];
                            copy[idx] = { ...copy[idx], discountPercent: val };
                            return copy;
                          })
                        }
                        style={commonStyles.input}
                      />
                    </View>
                  </View>
                </View>
              );
            })}

            <Text style={[commonStyles.label, { marginTop: 10 }]}>Remarks</Text>
            <TextInput
              value={remarks}
              onChangeText={setRemarks}
              placeholder="Delivery instructions or scheme note..."
              style={commonStyles.input}
            />

            <View style={styles.totalBar}>
              <Text style={styles.totalSub}>GST: ₹{totals.tax.toFixed(2)}</Text>
              <Text style={styles.totalMain}>Net Total: ₹{totals.net.toFixed(2)}</Text>
            </View>

            <TouchableOpacity
              onPress={() => void submitOrder()}
              disabled={submitting}
              style={[commonStyles.primaryBtn, { marginTop: 12, opacity: submitting ? 0.6 : 1 }]}
            >
              {submitting ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={commonStyles.primaryBtnText}>Submit Order</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={commonStyles.content}>
          {recentOrders.length === 0 ? (
            <View style={commonStyles.card}>
              <Text style={{ color: COLORS.muted, fontSize: 13 }}>
                No online orders fetched yet (or device is offline).
              </Text>
            </View>
          ) : (
            recentOrders.map((o) => (
              <View key={o.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <Text style={{ fontWeight: '700', color: COLORS.text }}>{o.orderNumber}</Text>
                  <Text style={styles.badge}>{o.status}</Text>
                </View>
                <Text style={{ fontSize: 13, color: COLORS.text, marginTop: 4 }}>
                  {o.dealer.shopName}
                </Text>
                <View style={[styles.rowBetween, { marginTop: 6 }]}>
                  <Text style={{ fontSize: 11, color: COLORS.muted }}>
                    {o.orderSource} • {new Date(o.orderDate).toLocaleDateString('en-IN')}
                  </Text>
                  <Text style={{ fontWeight: '800', color: COLORS.primary }}>
                    ₹{o.totalAmount.toFixed(2)}
                  </Text>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}

      <SearchPickerModal
        visible={pickerMode !== null}
        title={pickerMode?.type === 'dealer' ? 'Select Dealer' : 'Select Product'}
        placeholder={
          pickerMode?.type === 'dealer'
            ? 'Search shop name, dealer, or mobile...'
            : 'Search product name, SKU, or barcode...'
        }
        items={pickerMode?.type === 'dealer' ? dealerItems : productItems}
        onClose={() => setPickerMode(null)}
        onSelect={(item) => {
          if (pickerMode?.type === 'dealer') {
            setDealerId(item.id);
          } else if (pickerMode?.type === 'product') {
            const idx = pickerMode.rowIdx;
            setCart((prev) => {
              const copy = [...prev];
              if (copy[idx]) copy[idx] = { ...copy[idx], productId: item.id };
              return copy;
            });
          }
          setPickerMode(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  subTabs: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  subTabBtn: { flex: 1, paddingVertical: 11, alignItems: 'center' },
  subTabActive: { borderBottomWidth: 2, borderBottomColor: COLORS.primary },
  subTabText: { fontSize: 13, fontWeight: '600', color: COLORS.muted },
  subTabTextActive: { color: COLORS.primary },
  pickerBtn: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
  },
  pickerValue: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  pickerPlaceholder: { fontSize: 13, color: COLORS.muted },
  sourceRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: COLORS.bg,
  },
  chipActive: { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
  chipText: { fontSize: 11, fontWeight: '600', color: COLORS.muted },
  chipTextActive: { color: COLORS.primary },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  addLink: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  lineBox: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
    marginTop: 8,
    gap: 8,
  },
  qtyRow: { flexDirection: 'row', gap: 8 },
  totalBar: {
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalSub: { fontSize: 12, color: COLORS.muted },
  totalMain: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  badge: {
    backgroundColor: COLORS.primarySoft,
    color: COLORS.primary,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: '700',
  },
});
