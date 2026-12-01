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
import { PERMISSIONS, hasAnyPermission } from '@dgyard/shared';
import {
  EmptyNotice,
  IosSearchBar,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { mobileApiFetch } from '../lib/api';
import { getCachedProducts } from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';
import type { CachedProduct } from '../lib/types';

type InvTab = 'summary' | 'batches' | 'transfer' | 'adjust';

interface Godown {
  id: string;
  name: string;
  code: string;
}

interface BatchBalanceRow {
  id: string;
  quantity: number;
  product: { id: string; name: string; sku: string };
  godown: { id: string; name: string; code: string };
  batch: { batchNumber: string; expiryDate: string | null; purchaseCost: number };
}

interface SummaryProductRow {
  productId: string;
  name: string;
  sku: string;
  totalQuantity: number;
  minStockLevel: number;
  stockValue: number;
}

export function InventoryScreen({
  online,
  permissions = [],
}: {
  online: boolean;
  permissions?: string[];
}) {
  const canTransfer = permissions.includes(PERMISSIONS.INVENTORY_DISPATCH);
  const canAdjust = permissions.includes(PERMISSIONS.INVENTORY_ADJUST);
  const canViewCost = hasAnyPermission(permissions, [
    PERMISSIONS.PURCHASE_VIEW,
    PERMISSIONS.ACCOUNTING_VIEW,
    PERMISSIONS.INVENTORY_ADJUST,
  ]);
  const [tab, setTab] = useState<InvTab>('summary');
  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [godowns, setGodowns] = useState<Godown[]>([]);
  const [balances, setBalances] = useState<BatchBalanceRow[]>([]);
  const [summaryRows, setSummaryRows] = useState<SummaryProductRow[]>([]);
  const [alertsCount, setAlertsCount] = useState({ lowStock: 0, nearExpiry: 0 });
  const [search, setSearch] = useState('');

  const [trFromGodown, setTrFromGodown] = useState('');
  const [trToGodown, setTrToGodown] = useState('');
  const [trProductId, setTrProductId] = useState('');
  const [trQty, setTrQty] = useState('1');

  const [adjGodown, setAdjGodown] = useState('');
  const [adjProductId, setAdjProductId] = useState('');
  const [adjDelta, setAdjDelta] = useState('');
  const [adjReason, setAdjReason] = useState('Stock Audit');
  const [pickerFor, setPickerFor] = useState<'transfer' | 'adjust' | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const cached = await getCachedProducts();
    setProducts(cached);

    if (!online) {
      setSummaryRows(
        cached.map((p) => ({
          productId: p.id,
          name: p.name,
          sku: p.sku,
          totalQuantity: p.currentStock,
          minStockLevel: 5,
          stockValue: p.currentStock * (p.purchasePrice ?? p.dealerPrice),
        })),
      );
      return;
    }

    try {
      const [gdns, bals, sumRes, alerts] = await Promise.all([
        mobileApiFetch<Godown[]>('/inventory/godowns'),
        mobileApiFetch<BatchBalanceRow[]>('/inventory/balances'),
        mobileApiFetch<{ items?: SummaryProductRow[] }>('/inventory/summary'),
        mobileApiFetch<{ lowStockCount?: number; nearExpiryCount?: number }>('/inventory/alerts?days=60'),
      ]);
      setGodowns(gdns);
      if (!trFromGodown && gdns[0]) setTrFromGodown(gdns[0].id);
      if (!adjGodown && gdns[0]) setAdjGodown(gdns[0].id);
      if (!trToGodown && gdns[1]) setTrToGodown(gdns[1].id);
      setBalances(bals);
      if (sumRes.items) setSummaryRows(sumRes.items);
      setAlertsCount({
        lowStock: alerts.lowStockCount ?? 0,
        nearExpiry: alerts.nearExpiryCount ?? 0,
      });
    } catch {
      // fallback safely
    }
  }, [online, trFromGodown, trToGodown, adjGodown]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleTransfer() {
    setError(null);
    setSuccess(null);
    if (!trFromGodown || !trToGodown || trFromGodown === trToGodown || !trProductId) {
      setError('Choose different source & destination godowns and select a product.');
      return;
    }
    const qty = Number(trQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('Enter valid positive transfer quantity.');
      return;
    }
    setBusy(true);
    try {
      await mobileApiFetch('/inventory/transfers', {
        method: 'POST',
        body: JSON.stringify({
          fromGodownId: trFromGodown,
          toGodownId: trToGodown,
          items: [{ productId: trProductId, quantity: qty }],
        }),
      });
      setSuccess('Stock transfer completed.');
      setTrQty('1');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stock transfer failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleAdjustment() {
    setError(null);
    setSuccess(null);
    const delta = Number(adjDelta);
    if (!adjGodown || !adjProductId || !Number.isFinite(delta) || delta === 0) {
      setError('Select godown, product and non-zero quantity delta (+/-).');
      return;
    }
    setBusy(true);
    try {
      await mobileApiFetch('/inventory/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          godownId: adjGodown,
          productId: adjProductId,
          quantityDelta: delta,
          reason: adjReason.trim() || 'Stock Audit',
        }),
      });
      setSuccess('Stock adjustment posted.');
      setAdjDelta('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stock adjustment failed');
    } finally {
      setBusy(false);
    }
  }

  const filteredSummary = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return summaryRows;
    return summaryRows.filter((s) => `${s.name} ${s.sku}`.toLowerCase().includes(q));
  }, [summaryRows, search]);

  const pickerItems: PickerItem[] = useMemo(
    () =>
      products.map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `${p.sku} • Stk: ${p.currentStock}`,
      })),
    [products],
  );

  const invTabs: Array<{ key: InvTab; label: string }> = [
    { key: 'summary', label: 'Stock' },
    { key: 'batches', label: `Batches (${balances.length})` },
    ...(canTransfer ? [{ key: 'transfer' as const, label: 'Transfer' }] : []),
    ...(canAdjust ? [{ key: 'adjust' as const, label: 'Adjust' }] : []),
  ];

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={invTabs}
      />

      <View style={styles.alertStrip}>
        <StatusPill label={`Low Stock: ${alertsCount.lowStock}`} tone="rose" />
        <StatusPill label={`Near Expiry (60d): ${alertsCount.nearExpiry}`} tone="amber" />
        <StatusPill label={`Godowns: ${godowns.length}`} tone="sky" />
      </View>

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

      {tab === 'summary' && (
        <View style={{ gap: 10 }}>
          <IosSearchBar value={search} onChangeText={setSearch} placeholder="Search SKU stock..." />
          {filteredSummary.length === 0 ? (
            <EmptyNotice title="No stock rows" />
          ) : (
            filteredSummary.map((row) => (
              <View key={row.productId} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{row.name}</Text>
                    <Text style={styles.sub}>
                      SKU: {row.sku}
                      {canViewCost ? ` • Valuation: ${formatInr(row.stockValue)}` : ''}
                    </Text>
                  </View>
                  <StatusPill
                    label={`${row.totalQuantity} Units`}
                    tone={row.totalQuantity <= row.minStockLevel ? 'rose' : 'emerald'}
                  />
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {tab === 'batches' && (
        <View style={{ gap: 10 }}>
          {balances.length === 0 ? (
            <EmptyNotice title="No batch stock rows" subtitle="Requires live server connection." />
          ) : (
            balances.map((b) => (
              <View key={b.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{b.product.name}</Text>
                    <Text style={styles.sub}>
                      {b.godown.name} • Batch: {b.batch.batchNumber} • Exp: {formatShortDate(b.batch.expiryDate)}
                    </Text>
                  </View>
                  <StatusPill label={`Qty ${b.quantity}`} tone="indigo" />
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {tab === 'transfer' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Inter-Godown Stock Transfer</Text>
          <Text style={commonStyles.label}>From Godown</Text>
          <View style={styles.chipRow}>
            {godowns.map((g) => (
              <TouchableOpacity
                key={g.id}
                onPress={() => setTrFromGodown(g.id)}
                style={[styles.chip, trFromGodown === g.id && styles.chipActive]}
              >
                <Text style={[styles.chipTxt, trFromGodown === g.id && styles.chipTxtActive]}>
                  {g.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={[commonStyles.label, { marginTop: 10 }]}>To Godown</Text>
          <View style={styles.chipRow}>
            {godowns.map((g) => (
              <TouchableOpacity
                key={g.id}
                onPress={() => setTrToGodown(g.id)}
                style={[styles.chip, trToGodown === g.id && styles.chipActive]}
              >
                <Text style={[styles.chipTxt, trToGodown === g.id && styles.chipTxtActive]}>
                  {g.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={[commonStyles.label, { marginTop: 10 }]}>Product</Text>
          <TouchableOpacity onPress={() => setPickerFor('transfer')} style={[commonStyles.input, { marginBottom: 10 }]}>
            <Text style={{ color: trProductId ? COLORS.text : COLORS.muted }}>
              {products.find((p) => p.id === trProductId)?.name || 'Select Product...'}
            </Text>
          </TouchableOpacity>
          <Text style={commonStyles.label}>Quantity</Text>
          <TextInput value={trQty} onChangeText={setTrQty} keyboardType="numeric" style={commonStyles.input} />
          <TouchableOpacity
            onPress={() => void handleTransfer()}
            disabled={busy || !online}
            style={[commonStyles.primaryBtn, { marginTop: 14 }]}
          >
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={commonStyles.primaryBtnText}>Transfer Stock</Text>}
          </TouchableOpacity>
        </View>
      )}

      {tab === 'adjust' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Manual Stock Adjustment (+/-)</Text>
          <Text style={commonStyles.label}>Godown</Text>
          <View style={styles.chipRow}>
            {godowns.map((g) => (
              <TouchableOpacity
                key={g.id}
                onPress={() => setAdjGodown(g.id)}
                style={[styles.chip, adjGodown === g.id && styles.chipActive]}
              >
                <Text style={[styles.chipTxt, adjGodown === g.id && styles.chipTxtActive]}>
                  {g.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={[commonStyles.label, { marginTop: 10 }]}>Product</Text>
          <TouchableOpacity onPress={() => setPickerFor('adjust')} style={[commonStyles.input, { marginBottom: 10 }]}>
            <Text style={{ color: adjProductId ? COLORS.text : COLORS.muted }}>
              {products.find((p) => p.id === adjProductId)?.name || 'Select Product...'}
            </Text>
          </TouchableOpacity>
          <Text style={commonStyles.label}>Quantity Delta (e.g. 5 or -2)</Text>
          <TextInput value={adjDelta} onChangeText={setAdjDelta} keyboardType="numbers-and-punctuation" style={[commonStyles.input, { marginBottom: 10 }]} />
          <Text style={commonStyles.label}>Reason</Text>
          <TextInput value={adjReason} onChangeText={setAdjReason} style={commonStyles.input} />
          <TouchableOpacity
            onPress={() => void handleAdjustment()}
            disabled={busy || !online}
            style={[commonStyles.primaryBtn, { marginTop: 14 }]}
          >
            <Text style={commonStyles.primaryBtnText}>Post Adjustment</Text>
          </TouchableOpacity>
        </View>
      )}

      <SearchPickerModal
        visible={pickerFor !== null}
        title="Select Product"
        placeholder="Search SKU or name..."
        items={pickerItems}
        onClose={() => setPickerFor(null)}
        onSelect={(item) => {
          if (pickerFor === 'transfer') setTrProductId(item.id);
          if (pickerFor === 'adjust') setAdjProductId(item.id);
          setPickerFor(null);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  alertStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  name: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
    backgroundColor: COLORS.card,
  },
  chipActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  chipTxt: { fontSize: 11, fontWeight: '600', color: COLORS.muted },
  chipTxtActive: { color: COLORS.primary, fontWeight: '700' },
});
