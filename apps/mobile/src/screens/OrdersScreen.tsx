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
import { PERMISSIONS, calculateLineTotals } from '@dgyard/shared';
import {
  EmptyNotice,
  IosSearchBar,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { QuickPartyModal, QuickProductModal } from '../components/QuickMasterModals';
import { mobileApiFetch } from '../lib/api';
import { scanBarcodeFromCamera } from '../lib/mlkit-scanner';
import {
  enqueueOfflineAction,
  generateClientRequestId,
  getCachedDealers,
  getCachedOrders,
  getCachedProducts,
} from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';
import type { CachedDealer, CachedProduct } from '../lib/types';

type OrderTab = 'book' | 'list';

interface CartLine {
  productId: string;
  quantity: string;
  freeQuantity: string;
  discountPercent: string;
  unitPrice?: string;
  customRate?: boolean;
}

interface OrderRegisterRow {
  id: string;
  orderNumber: string;
  orderDate: string;
  status: string;
  totalQuantity: number;
  totalAmount: number;
  remarks: string | null;
  dealer: { id: string; shopName: string; name: string };
}

export function OrdersScreen({
  online,
  permissions = [],
  preselectDealerId,
  onQueueUpdated,
  onClearPreselect,
}: {
  online: boolean;
  permissions?: string[];
  preselectDealerId?: string | null;
  onQueueUpdated: () => Promise<void>;
  onClearPreselect?: () => void;
}) {
  const canBook = permissions.includes(PERMISSIONS.ORDERS_BOOK);
  const canApprove = permissions.includes(PERMISSIONS.ORDERS_APPROVE);
  const canAddParty = permissions.includes(PERMISSIONS.DEALERS_MANAGE);
  const canAddItem = permissions.includes(PERMISSIONS.PRODUCTS_MANAGE);
  const [quickPartyInitial, setQuickPartyInitial] = useState<string | null>(null);
  const [quickItemFor, setQuickItemFor] = useState<{ lineIdx: number | null; initial: string } | null>(null);
  const [tab, setTab] = useState<OrderTab>(canBook ? 'book' : 'list');
  const [dealers, setDealers] = useState<CachedDealer[]>([]);
  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [orders, setOrders] = useState<OrderRegisterRow[]>([]);
  const [search, setSearch] = useState('');

  const [dealerId, setDealerId] = useState(preselectDealerId ?? '');
  const [lastDealerRates, setLastDealerRates] = useState<
    Record<
      string,
      { unitPrice: number; discountPercent: number; invoiceNumber: string; invoiceDate: string }
    >
  >({});
  const [remarks, setRemarks] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);

  useEffect(() => {
    if (!dealerId || !online) {
      if (!dealerId) setLastDealerRates({});
      return;
    }
    let active = true;
    void mobileApiFetch<{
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
          prev.map((row) => {
            if (!row.productId || row.customRate) return row;
            const hit = nextRates[row.productId];
            if (!hit) return row;
            return {
              ...row,
              unitPrice: String(hit.unitPrice),
              ...(hit.discountPercent > 0 && (!row.discountPercent || Number(row.discountPercent) === 0)
                ? { discountPercent: String(hit.discountPercent) }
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
  }, [dealerId, online]);

  const [dealerPickerOpen, setDealerPickerOpen] = useState(false);
  const [productPickerIdx, setProductPickerIdx] = useState<number | null>(null);
  const [quickProdQuery, setQuickProdQuery] = useState('');
  const [multiAddOpen, setMultiAddOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [d, p, cachedOrds] = await Promise.all([
      getCachedDealers(),
      getCachedProducts(),
      getCachedOrders(),
    ]);
    setDealers(d);
    setProducts(p);

    if (online) {
      try {
        const res = await mobileApiFetch<{ orders: OrderRegisterRow[] }>('/orders');
        setOrders(res.orders || []);
        return;
      } catch {
        // Fallback smoothly to cached SQLite orders
      }
    }
    setOrders(
      cachedOrds.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        orderDate: o.orderDate,
        status: o.status,
        totalQuantity: o.totalQuantity,
        totalAmount: o.totalAmount,
        remarks: null,
        dealer: { id: o.dealerId, shopName: o.dealerName, name: o.dealerName },
      })),
    );
  }, [online]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (preselectDealerId) {
      setDealerId(preselectDealerId);
      setTab('book');
      onClearPreselect?.();
    }
  }, [preselectDealerId, onClearPreselect]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const selectedDealer = dealers.find((d) => d.id === dealerId);

  const estimate = useMemo(() => {
    let total = 0;
    for (const row of cart) {
      const prod = productMap.get(row.productId);
      const qty = Number(row.quantity) || 0;
      if (!prod || qty <= 0) continue;
      const defaultRate = prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice;
      const parsedUnit =
        row.unitPrice !== undefined && row.unitPrice !== '' ? Number(row.unitPrice) : NaN;
      const unitPrice =
        Number.isFinite(parsedUnit) && parsedUnit >= 0
          ? parsedUnit
          : (lastDealerRates[row.productId]?.unitPrice ?? defaultRate);
      const calc = calculateLineTotals({
        unitPrice,
        quantity: qty,
        discountPercent: Number(row.discountPercent) || 0,
        taxPercent: prod.taxPercent || 0,
        isGstApplicable: true,
      });
      total += calc.netAmount;
    }
    return total;
  }, [cart, productMap, lastDealerRates]);

  async function handleBarcodeScan() {
    setScanning(true);
    setError(null);
    try {
      const code = await scanBarcodeFromCamera();
      if (!code) {
        setError('No barcode detected.');
        return;
      }
      const matched = products.find(
        (p) => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase(),
      );
      if (!matched) {
        setError(`Barcode "${code}" not matched in product catalog.`);
        return;
      }
      setCart((prev) => {
        const idx = prev.findIndex((r) => !r.productId);
        if (idx >= 0) {
          return prev.map((r, i) => (i === idx ? { ...r, productId: matched.id } : r));
        }
        return [
          ...prev,
          { productId: matched.id, quantity: '1', freeQuantity: '0', discountPercent: '0' },
        ];
      });
      setSuccess(`Added ${matched.name} (${code})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode scan failed');
    } finally {
      setScanning(false);
    }
  }

  async function handleSubmitOrder() {
    setError(null);
    setSuccess(null);
    if (!dealerId) {
      setError('Select a dealer first.');
      return;
    }
    const items = cart
      .filter((r) => r.productId && (Number(r.quantity) || 0) > 0)
      .map((r) => {
        const prod = productMap.get(r.productId);
        const defaultRate = prod ? (prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice) : 0;
        const parsedUnit = r.unitPrice !== undefined && r.unitPrice !== '' ? Number(r.unitPrice) : NaN;
        const unitPrice =
          Number.isFinite(parsedUnit) && parsedUnit >= 0
            ? parsedUnit
            : (lastDealerRates[r.productId]?.unitPrice ?? defaultRate);
        return {
          productId: r.productId,
          quantity: Number(r.quantity),
          freeQuantity: Number(r.freeQuantity) || 0,
          discountPercent: Number(r.discountPercent) || 0,
          unitPrice,
        };
      });
    if (items.length === 0) {
      setError('Add at least one product to order.');
      return;
    }

    setSubmitting(true);
    const clientRequestId = generateClientRequestId('ord');
    const payload = {
      dealerId,
      orderSource: 'MARKET_VISIT',
      remarks: remarks.trim() || undefined,
      items,
      clientRequestId,
    };

    try {
      if (online) {
        try {
          const created = await mobileApiFetch<{ orderNumber: string }>('/orders', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSuccess(`Order ${created.orderNumber} booked.`);
          setCart([]);
          setRemarks('');
          await loadData();
          setTab('list');
          return;
        } catch (err) {
          await enqueueOfflineAction('CREATE_ORDER', payload, clientRequestId);
          setSuccess(
            `Saved offline (${err instanceof Error ? err.message : 'Network slow'}) — syncs automatically.`,
          );
        }
      } else {
        await enqueueOfflineAction('CREATE_ORDER', payload, clientRequestId);
        setSuccess('Saved offline — order will sync automatically when online.');
      }
      setCart([]);
      setRemarks('');
      await onQueueUpdated();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOrderStatus(orderId: string, status: 'APPROVED' | 'REJECTED') {
    setError(null);
    try {
      await mobileApiFetch(`/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setSuccess(`Order updated to ${status}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update order status');
    }
  }

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((o) =>
      `${o.orderNumber} ${o.dealer.shopName}`.toLowerCase().includes(q),
    );
  }, [orders, search]);

  const dealerItems: PickerItem[] = useMemo(
    () =>
      dealers.map((d) => ({
        id: d.id,
        title: d.shopName,
        subtitle: `${d.name} • ${d.mobile} • Due: ${formatInr(d.outstanding)}`,
        keywords: d.city ?? '',
      })),
    [dealers],
  );

  const productItems: PickerItem[] = useMemo(
    () =>
      products.map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `${p.sku} • Rate: ${formatInr(p.dealerPrice)} • Stk: ${p.currentStock}`,
        keywords: `${p.barcode ?? ''} ${p.brandName ?? ''}`,
      })),
    [products],
  );

  const quickProdMatches = useMemo(() => {
    const q = quickProdQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) =>
        `${p.name} ${p.sku} ${p.barcode ?? ''} ${p.brandName ?? ''}`.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [products, quickProdQuery]);

  const cartCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of cart) {
      if (r.productId) {
        map[r.productId] = (map[r.productId] ?? 0) + (Number(r.quantity) || 1);
      }
    }
    return map;
  }, [cart]);

  function resolveOrderMobileRate(productId: string): { unitPrice: string; discountPercent: string } {
    const hit = lastDealerRates[productId];
    if (hit) {
      return {
        unitPrice: String(hit.unitPrice),
        discountPercent: String(hit.discountPercent || 0),
      };
    }
    const prod = productMap.get(productId);
    const fallback = prod ? (prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice) : 0;
    return { unitPrice: String(fallback), discountPercent: '0' };
  }

  function quickAddCartProduct(productId: string) {
    const resolved = resolveOrderMobileRate(productId);
    setCart((prev) => {
      const existingIdx = prev.findIndex((r) => r.productId === productId);
      if (existingIdx >= 0) {
        return prev.map((r, i) =>
          i === existingIdx ? { ...r, quantity: String((Number(r.quantity) || 0) + 1) } : r,
        );
      }
      const emptyIdx = prev.findIndex((r) => !r.productId);
      if (emptyIdx >= 0) {
        return prev.map((r, i) =>
          i === emptyIdx
            ? {
                productId,
                quantity: '1',
                freeQuantity: '0',
                discountPercent: resolved.discountPercent,
                unitPrice: resolved.unitPrice,
              }
            : r,
        );
      }
      return [
        ...prev,
        {
          productId,
          quantity: '1',
          freeQuantity: '0',
          discountPercent: resolved.discountPercent,
          unitPrice: resolved.unitPrice,
        },
      ];
    });
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {canBook && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'book', label: '+ Book Order' },
            { key: 'list', label: `Orders Register (${orders.length})` },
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

      {tab === 'book' && (
        <View style={commonStyles.card}>
          <View style={styles.rowBetween}>
            <Text style={commonStyles.cardTitle}>Book Sales Order</Text>
            <TouchableOpacity
              onPress={() => void handleBarcodeScan()}
              disabled={scanning}
              style={styles.scanChip}
            >
              <Text style={styles.scanTxt}>{scanning ? 'Scanning...' : 'Scan SKU'}</Text>
            </TouchableOpacity>
          </View>

          <Text style={commonStyles.label}>Customer / Dealer *</Text>
          <TouchableOpacity
            onPress={() => setDealerPickerOpen(true)}
            style={[commonStyles.input, { marginBottom: 12 }]}
          >
            <Text style={{ color: selectedDealer ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
              {selectedDealer
                ? `${selectedDealer.shopName} (Due: ${formatInr(selectedDealer.outstanding)})`
                : 'Select Dealer...'}
            </Text>
          </TouchableOpacity>

          <View style={styles.rowBetween}>
            <Text style={commonStyles.label}>Order Cart Items</Text>
            <TouchableOpacity onPress={() => setMultiAddOpen(true)} style={styles.multiAddBtn}>
              <Text style={styles.multiAddTxt}>+ Multi-Add Products</Text>
            </TouchableOpacity>
          </View>

          <TextInput
            value={quickProdQuery}
            onChangeText={setQuickProdQuery}
            placeholder="Search item, SKU or barcode to add..."
            style={[commonStyles.input, { marginTop: 6, marginBottom: 4 }]}
          />
          {cart.length === 0 && quickProdMatches.length === 0 && (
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
                    quickAddCartProduct(qp.id);
                    setQuickProdQuery('');
                  }}
                  style={styles.quickRow}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.text }}>{qp.name}</Text>
                    <Text style={{ fontSize: 11, color: COLORS.muted }}>
                      Stk: {qp.currentStock} • {formatInr(qp.dealerPrice || qp.sellingPrice)}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.primary }}>+ Add</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {cart.map((row, idx) => {
            const p = productMap.get(row.productId);
            const lastHit = row.productId ? lastDealerRates[row.productId] : undefined;
            const defaultRate = p ? (p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice) : 0;
            const displayRate =
              row.unitPrice !== undefined
                ? row.unitPrice
                : p
                  ? String(lastHit ? lastHit.unitPrice : defaultRate)
                  : '';
            return (
              <View key={idx} style={styles.lineBox}>
                <View style={styles.rowBetween}>
                  <TouchableOpacity
                    onPress={() => setProductPickerIdx(idx)}
                    style={[commonStyles.input, { flex: 1 }]}
                  >
                    <Text style={{ color: p ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
                      {p ? `${p.name} (${formatInr(defaultRate)})` : `Select Product #${idx + 1}...`}
                    </Text>
                  </TouchableOpacity>
                  {cart.length > 0 && (
                    <TouchableOpacity
                      onPress={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                      style={styles.rmBtn}
                    >
                      <Text style={styles.rmTxt}>✕</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {lastHit ? (
                  <Text style={{ fontSize: 11, color: COLORS.primary, fontWeight: '700' }}>
                    Last billed to this party: ₹{lastHit.unitPrice.toFixed(2)} ({lastHit.invoiceNumber})
                  </Text>
                ) : null}

                <View style={styles.qtyRow}>
                  <View style={{ flex: 1.4 }}>
                    <Text style={styles.miniLbl}>Qty</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <TouchableOpacity
                        onPress={() =>
                          setCart((prev) =>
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
                        value={row.quantity}
                        onChangeText={(v) =>
                          setCart((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: v } : r)))
                        }
                        keyboardType="numeric"
                        style={[commonStyles.input, { flex: 1, textAlign: 'center' }]}
                      />
                      <TouchableOpacity
                        onPress={() =>
                          setCart((prev) =>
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
                      value={displayRate}
                      editable={Boolean(p)}
                      onChangeText={(v) =>
                        setCart((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, unitPrice: v, customRate: true } : r,
                          ),
                        )
                      }
                      keyboardType="numeric"
                      style={commonStyles.input}
                    />
                  </View>
                  <View style={{ flex: 0.8 }}>
                    <Text style={styles.miniLbl}>Free</Text>
                    <TextInput
                      value={row.freeQuantity}
                      onChangeText={(v) =>
                        setCart((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, freeQuantity: v } : r)),
                        )
                      }
                      keyboardType="numeric"
                      style={commonStyles.input}
                    />
                  </View>
                  <View style={{ flex: 0.8 }}>
                    <Text style={styles.miniLbl}>Disc %</Text>
                    <TextInput
                      value={row.discountPercent}
                      onChangeText={(v) =>
                        setCart((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, discountPercent: v } : r)),
                        )
                      }
                      keyboardType="numeric"
                      style={commonStyles.input}
                    />
                  </View>
                </View>
              </View>
            );
          })}

          <TouchableOpacity
            onPress={() =>
              setCart((prev) => [
                ...prev,
                { productId: '', quantity: '1', freeQuantity: '0', discountPercent: '0' },
              ])
            }
            style={[commonStyles.outlineBtn, { marginTop: 8 }]}
          >
            <Text style={commonStyles.outlineBtnText}>+ Add Another Item</Text>
          </TouchableOpacity>

          <Text style={[commonStyles.label, { marginTop: 12 }]}>Remarks (Optional)</Text>
          <TextInput
            value={remarks}
            onChangeText={setRemarks}
            placeholder="Delivery instruction / scheme note..."
            style={commonStyles.input}
          />

          <View style={styles.totalBar}>
            <Text style={styles.totalLbl}>Estimated Order Value (incl. GST)</Text>
            <Text style={styles.totalVal}>{formatInr(estimate)}</Text>
          </View>

          <TouchableOpacity
            onPress={() => void handleSubmitOrder()}
            disabled={submitting}
            style={[commonStyles.primaryBtn, { marginTop: 12 }]}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>
                {online ? 'Submit Sales Order' : 'Save Order Offline'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {tab === 'list' && (
        <View style={{ gap: 10 }}>
          <IosSearchBar
            value={search}
            onChangeText={setSearch}
            placeholder="Search order number or dealer..."
          />
          {filteredOrders.length === 0 ? (
            <EmptyNotice title="No sales orders found" />
          ) : (
            filteredOrders.map((ord) => (
              <View key={ord.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.ordNo}>{ord.orderNumber}</Text>
                    <Text style={styles.shopName}>{ord.dealer.shopName}</Text>
                    <Text style={styles.metaTxt}>
                      {formatShortDate(ord.orderDate)} • {ord.totalQuantity} units
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.amtTxt}>{formatInr(ord.totalAmount)}</Text>
                    <StatusPill
                      label={ord.status}
                      tone={
                        ord.status === 'APPROVED' || ord.status === 'BILLED'
                          ? 'emerald'
                          : ord.status === 'REJECTED'
                            ? 'rose'
                            : 'amber'
                      }
                    />
                  </View>
                </View>

                {canApprove && online && ord.status === 'PENDING' && (
                  <View style={styles.actRow}>
                    <TouchableOpacity
                      onPress={() => void handleOrderStatus(ord.id, 'APPROVED')}
                      style={[styles.actChip, { backgroundColor: COLORS.emeraldSoft }]}
                    >
                      <Text style={{ color: COLORS.emerald, fontWeight: '700', fontSize: 12 }}>
                        Approve Order
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => void handleOrderStatus(ord.id, 'REJECTED')}
                      style={[styles.actChip, { backgroundColor: COLORS.roseSoft }]}
                    >
                      <Text style={{ color: COLORS.rose, fontWeight: '700', fontSize: 12 }}>
                        Reject
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))
          )}
        </View>
      )}

      <SearchPickerModal
        visible={dealerPickerOpen}
        title="Select Customer / Dealer"
        placeholder="Search shop, owner or city..."
        items={dealerItems}
        addNewLabel={canAddParty ? '+ New Party' : undefined}
        onAddNew={
          canAddParty
            ? (q) => {
                setDealerPickerOpen(false);
                setQuickPartyInitial(q);
              }
            : undefined
        }
        onClose={() => setDealerPickerOpen(false)}
        onSelect={(item) => {
          setDealerId(item.id);
          setDealerPickerOpen(false);
        }}
      />

      <SearchPickerModal
        visible={productPickerIdx !== null}
        title="Select Product"
        placeholder="Search product, SKU or barcode..."
        items={productItems}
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
          if (productPickerIdx !== null) {
            const resolved = resolveOrderMobileRate(item.id);
            setCart((prev) => {
              const copy = prev.map((r, i) =>
                i === productPickerIdx
                  ? {
                      ...r,
                      productId: item.id,
                      unitPrice: resolved.unitPrice,
                      discountPercent: resolved.discountPercent,
                      customRate: false,
                    }
                  : r,
              );
              if (productPickerIdx === copy.length - 1) {
                copy.push({ productId: '', quantity: '1', freeQuantity: '0', discountPercent: '0' });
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
        placeholder="Search product, SKU or barcode..."
        items={productItems}
        keepOpen
        selectedCounts={cartCounts}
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
        onSelect={(item) => quickAddCartProduct(item.id)}
      />

      <QuickPartyModal
        visible={quickPartyInitial !== null}
        online={online}
        initialName={quickPartyInitial ?? ''}
        onClose={() => setQuickPartyInitial(null)}
        onCreated={(created) => {
          setDealers((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
          setDealerId(created.id);
          setQuickPartyInitial(null);
          setSuccess(`Party "${created.shopName}" created & selected.`);
        }}
      />

      <QuickProductModal
        visible={quickItemFor !== null}
        online={online}
        initialName={quickItemFor?.initial ?? ''}
        onClose={() => setQuickItemFor(null)}
        onCreated={(created) => {
          setProducts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
          const rate = String(created.dealerPrice > 0 ? created.dealerPrice : created.sellingPrice);
          const idx = quickItemFor?.lineIdx ?? null;
          setCart((prev) => {
            if (idx !== null && prev[idx]) {
              return prev.map((r, i) =>
                i === idx
                  ? { ...r, productId: created.id, unitPrice: rate, discountPercent: '0', customRate: false }
                  : r,
              );
            }
            return [
              ...prev,
              {
                productId: created.id,
                quantity: '1',
                freeQuantity: '0',
                discountPercent: '0',
                unitPrice: rate,
              },
            ];
          });
          setQuickItemFor(null);
          setSuccess(`Item "${created.name}" created & added to order.`);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  scanChip: {
    backgroundColor: COLORS.violetSoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  scanTxt: { color: COLORS.violet, fontSize: 11, fontWeight: '800' },
  lineBox: {
    marginTop: 8,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  rmBtn: {
    width: 34,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.roseSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rmTxt: { color: COLORS.rose, fontWeight: '800' },
  qtyRow: { flexDirection: 'row', gap: 8 },
  miniLbl: { fontSize: 10, fontWeight: '700', color: COLORS.muted, marginBottom: 3 },
  totalBar: {
    marginTop: 12,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primarySoft,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLbl: { fontSize: 12, fontWeight: '700', color: COLORS.primaryDark },
  totalVal: { fontSize: 16, fontWeight: '800', color: COLORS.primary },
  ordNo: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  shopName: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  metaTxt: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  amtTxt: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  actRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  actChip: {
    flex: 1,
    borderRadius: RADIUS.md,
    paddingVertical: 8,
    alignItems: 'center',
  },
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
});
