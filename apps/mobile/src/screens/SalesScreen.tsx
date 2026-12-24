import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  calculateLineTotals,
  DELIVERY_MODES,
  DELIVERY_STATUSES,
  PERMISSIONS,
  SUPPORTED_CURRENCIES,
  type DeliveryMode,
  type DeliveryStatus,
} from '@dgyard/shared';
import {
  InvoiceSheetModal,
  type MobileInvoiceDetail,
} from '../components/InvoiceSheetModal';
import {
  EmptyNotice,
  IosSearchBar,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { QuickPartyModal, QuickProductModal } from '../components/QuickMasterModals';
import {
  AnimatedIconToggle,
  LottieSuccessBanner,
  PressableScale,
} from '../components/MotionMobile';
import { mobileApiFetch } from '../lib/api';
import { scanBarcodeFromCamera } from '../lib/mlkit-scanner';
import {
  enqueueOfflineAction,
  generateClientRequestId,
  getCachedBusinessProfile,
  getCachedDealers,
  getCachedInvoices,
  getCachedProducts,
} from '../lib/offline-db';
import { COLORS, FONT, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';
import type {
  CachedDealer,
  CachedProduct,
  MobileBusinessProfile,
} from '../lib/types';

type SalesTab = 'create' | 'register' | 'returns';

interface Godown {
  id: string;
  name: string;
  code: string;
}

interface ApprovedOrder {
  id: string;
  orderNumber: string;
  dealerId: string;
  dealer: { shopName: string };
  items: Array<{
    productId: string;
    quantity: number;
    freeQuantity: number;
    discountPercent: number;
  }>;
}

interface CartRow {
  productId: string;
  quantity: string;
  freeQuantity: string;
  discountPercent: string;
  unitPrice?: string;
  customRate?: boolean;
}

interface ReturnRow {
  id: string;
  returnNumber: string;
  returnDate: string;
  totalAmount: number;
  reason: string | null;
  dealer: { shopName: string };
}

export function SalesScreen({
  online,
  permissions = [],
  onQueueUpdated,
}: {
  online: boolean;
  permissions?: string[];
  onQueueUpdated: () => Promise<void>;
}) {
  const canCreate = permissions.includes(PERMISSIONS.SALES_CREATE);
  const canReturn = permissions.includes(PERMISSIONS.SALES_RETURN);
  const canAddParty = permissions.includes(PERMISSIONS.DEALERS_MANAGE);
  const canAddItem = permissions.includes(PERMISSIONS.PRODUCTS_MANAGE);
  const [tab, setTab] = useState<SalesTab>(canCreate ? 'create' : 'register');
  const [dealers, setDealers] = useState<CachedDealer[]>([]);
  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [godowns, setGodowns] = useState<Godown[]>([]);
  const [approvedOrders, setApprovedOrders] = useState<ApprovedOrder[]>([]);
  const [staffList, setStaffList] = useState<
    Array<{ id: string; roleCode?: string; profile: { fullName: string } }>
  >([]);
  const [invoices, setInvoices] = useState<MobileInvoiceDetail[]>([]);
  const [returnsList, setReturnsList] = useState<ReturnRow[]>([]);
  const [businessProfile, setBusinessProfile] = useState<MobileBusinessProfile | null>(null);

  const [deliveryModal, setDeliveryModal] = useState<{
    invoiceId: string;
    invoiceNumber: string;
    dealerName: string;
    totalAmount: number;
  } | null>(null);
  const [delivMode, setDelivMode] = useState<DeliveryMode>('STAFF_DELIVERY');
  const [delivStaffId, setDelivStaffId] = useState('');
  const [delivStatus, setDelivStatus] = useState<DeliveryStatus>('ASSIGNED');
  const [delivTransport, setDelivTransport] = useState('');
  const [delivTracking, setDelivTracking] = useState('');
  const [delivReceiver, setDelivReceiver] = useState('');
  const [delivRemarks, setDelivRemarks] = useState('');
  const [delivSaving, setDelivSaving] = useState(false);

  const [dealerId, setDealerId] = useState('');
  const [lastDealerRates, setLastDealerRates] = useState<
    Record<
      string,
      { unitPrice: number; discountPercent: number; invoiceNumber: string; invoiceDate: string }
    >
  >({});
  const [godownId, setGodownId] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [isGst, setIsGst] = useState(true);
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [currencyCode, setCurrencyCode] = useState('INR');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [cart, setCart] = useState<CartRow[]>([]);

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

  const [retDealerId, setRetDealerId] = useState('');
  const [retInvoiceId, setRetInvoiceId] = useState('');
  const [retAmount, setRetAmount] = useState('');
  const [retReason, setRetReason] = useState('');

  const [search, setSearch] = useState('');
  const [quickProdQuery, setQuickProdQuery] = useState('');
  const [multiAddOpen, setMultiAddOpen] = useState(false);
  const [dealerPickerMode, setDealerPickerMode] = useState<'sale' | 'return' | null>(null);
  const [orderPickerOpen, setOrderPickerOpen] = useState(false);
  const [productPickerIdx, setProductPickerIdx] = useState<number | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<MobileInvoiceDetail | null>(null);

  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [quickPartyFor, setQuickPartyFor] = useState<{ target: 'sale' | 'return'; initial: string } | null>(null);
  const [quickItemFor, setQuickItemFor] = useState<{ lineIdx: number | null; initial: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanningBarcode, setScanningBarcode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [lottieBanner, setLottieBanner] = useState<{ title: string; subtitle?: string } | null>(
    null,
  );

  const loadData = useCallback(async () => {
    const [d, p, biz, offlineInvs] = await Promise.all([
      getCachedDealers(),
      getCachedProducts(),
      getCachedBusinessProfile(),
      getCachedInvoices(),
    ]);
    setDealers(d);
    setProducts(p);
    if (biz) setBusinessProfile(biz);

    if (online) {
      try {
        const [invRes, retRes, gdnRes, ordRes, prefs, stRes] = await Promise.all([
          mobileApiFetch<MobileInvoiceDetail[]>('/sales/invoices'),
          mobileApiFetch<ReturnRow[]>('/sales/returns'),
          mobileApiFetch<Godown[]>('/inventory/godowns'),
          mobileApiFetch<{ orders: ApprovedOrder[] }>('/orders?status=APPROVED'),
          mobileApiFetch<MobileBusinessProfile>('/business/preferences'),
          mobileApiFetch<Array<{ id: string; roleCode?: string; profile: { fullName: string } }>>(
            '/staff',
          ).catch(() => []),
        ]);
        setInvoices(invRes);
        setReturnsList(retRes);
        setGodowns(gdnRes);
        if (!godownId && gdnRes[0]) setGodownId(gdnRes[0].id);
        setApprovedOrders(ordRes.orders || []);
        if (prefs) setBusinessProfile(prefs);
        setStaffList(Array.isArray(stRes) ? stRes : []);
        return;
      } catch {
        // Offline fallback below
      }
    }

    setInvoices(
      offlineInvs.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        isGstInvoice: true,
        subtotal: inv.totalAmount,
        discountAmount: 0,
        taxAmount: 0,
        totalAmount: inv.totalAmount,
        paidAmount: inv.paidAmount,
        balanceAmount: inv.balanceAmount,
        status: inv.paymentStatus,
        dealer: {
          id: inv.dealerId,
          name: inv.dealerName,
          shopName: inv.dealerName,
          mobile: '',
          gstin: null,
        },
        items: [],
      })),
    );
  }, [online, godownId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const selectedDealer = dealers.find((d) => d.id === dealerId);

  const dealerPickerItems: PickerItem[] = useMemo(
    () =>
      dealers.map((d) => ({
        id: d.id,
        title: d.shopName,
        subtitle: `${d.name} • ${d.mobile} • Due: ${formatInr(d.outstanding)}`,
        keywords: `${d.gstin ?? ''} ${d.city ?? ''}`,
      })),
    [dealers],
  );

  const productPickerItems: PickerItem[] = useMemo(
    () =>
      products.map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `${p.sku} • Rate: ${formatInr(p.dealerPrice || p.sellingPrice)} • Stock: ${p.currentStock}`,
        keywords: `${p.barcode ?? ''} ${p.brandName ?? ''}`,
      })),
    [products],
  );

  const totals = useMemo(() => {
    let subtotal = 0;
    let discount = 0;
    let tax = 0;
    let grandTotal = 0;
    for (const row of cart) {
      const prod = productMap.get(row.productId);
      const qty = Number(row.quantity) || 0;
      if (!prod || qty <= 0) continue;
      const defaultRate = prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice;
      const parsedUnit =
        row.unitPrice !== undefined && row.unitPrice !== '' ? Number(row.unitPrice) : NaN;
      const unitPrice = Number.isFinite(parsedUnit) && parsedUnit >= 0
        ? parsedUnit
        : (lastDealerRates[row.productId]?.unitPrice ?? defaultRate);
      const calc = calculateLineTotals({
        unitPrice,
        quantity: qty,
        discountPercent: Number(row.discountPercent) || 0,
        taxPercent: prod.taxPercent || 0,
        isGstApplicable: isGst,
      });
      subtotal += calc.grossAmount;
      discount += calc.discountAmount;
      tax += calc.taxAmount;
      grandTotal += calc.netAmount;
    }
    return { subtotal, discount, tax, grandTotal };
  }, [cart, productMap, lastDealerRates, isGst]);

  function applyApprovedOrder(orderId: string) {
    setSelectedOrderId(orderId);
    const ord = approvedOrders.find((o) => o.id === orderId);
    if (!ord) return;
    setDealerId(ord.dealerId);
    if (ord.items.length > 0) {
      setCart(
        ord.items.map((it) => ({
          productId: it.productId,
          quantity: String(it.quantity),
          freeQuantity: String(it.freeQuantity || 0),
          discountPercent: String(it.discountPercent || 0),
        })),
      );
    }
  }

  async function handleBarcodeQuickAdd() {
    setScanningBarcode(true);
    setError(null);
    try {
      const code = await scanBarcodeFromCamera();
      if (!code) {
        setError('No barcode detected. Try clear close-up lighting.');
        return;
      }
      const matched = products.find(
        (p) => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase(),
      );
      if (!matched) {
        setError(`Scanned barcode "${code}" does not match any cached product.`);
        return;
      }
      setCart((prev) => {
        const existingIdx = prev.findIndex((r) => r.productId === matched.id);
        if (existingIdx >= 0) {
          return prev.map((r, i) =>
            i === existingIdx ? { ...r, quantity: String((Number(r.quantity) || 0) + 1) } : r,
          );
        }
        const emptyIdx = prev.findIndex((r) => !r.productId);
        if (emptyIdx >= 0) {
          return prev.map((r, i) =>
            i === emptyIdx ? { ...r, productId: matched.id, quantity: '1' } : r,
          );
        }
        return [
          ...prev,
          { productId: matched.id, quantity: '1', freeQuantity: '0', discountPercent: '0' },
        ];
      });
      setSuccess(`Added ${matched.name} via barcode ${code}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode scan failed');
    } finally {
      setScanningBarcode(false);
    }
  }

  async function handleApplyCoupon() {
    setError(null);
    if (!couponInput.trim()) {
      setAppliedCoupon(null);
      return;
    }
    if (!online) {
      setError('Connect to internet to validate coupon discount.');
      return;
    }
    try {
      const res = await mobileApiFetch<{ code: string; discountAmount: number }>('/sales/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({
          code: couponInput.trim(),
          billSubtotal: totals.grandTotal,
        }),
      });
      setAppliedCoupon({ code: res.code, discountAmount: Number(res.discountAmount || 0) });
      setSuccess(`Coupon ${res.code} applied (-${formatInr(res.discountAmount)}).`);
    } catch (err) {
      setAppliedCoupon(null);
      setError(err instanceof Error ? err.message : 'Invalid coupon');
    }
  }

  async function handleCreateInvoice() {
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
        const unitPrice = Number.isFinite(parsedUnit) && parsedUnit >= 0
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
      setError('Add at least one product with valid quantity.');
      return;
    }

    setBusy(true);
    const clientRequestId = generateClientRequestId('inv');
    const payload = {
      dealerId,
      godownId: godownId || undefined,
      salesOrderId: selectedOrderId || undefined,
      isGstInvoice: isGst,
      invoiceDate,
      currencyCode,
      exchangeRate: Number(exchangeRate) > 0 ? Number(exchangeRate) : 1,
      couponCode: appliedCoupon?.code || (couponInput.trim() ? couponInput.trim().toUpperCase() : undefined),
      items,
      clientRequestId,
    };

    try {
      if (online) {
        try {
          const created = await mobileApiFetch<{
            id: string;
            invoiceNumber: string;
            totalAmount?: number;
          }>('/sales/invoices', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          const partyName = dealers.find((d) => d.id === dealerId)?.shopName ?? 'Dealer';
          setSuccess(`Invoice ${created.invoiceNumber} created & ledger updated.`);
          setCart([]);
          setSelectedOrderId('');
          setAppliedCoupon(null);
          setCouponInput('');
          setCurrencyCode('INR');
          setExchangeRate('1');
          setTab('register');
          setDelivMode('STAFF_DELIVERY');
          setDelivStaffId(staffList[0]?.id ?? '');
          setDelivStatus(staffList[0]?.id ? 'ASSIGNED' : 'PENDING_DELIVERY');
          setDelivTransport('');
          setDelivTracking('');
          setDelivReceiver(partyName);
          setDelivRemarks('');
          if (created.id) {
            setDeliveryModal({
              invoiceId: created.id,
              invoiceNumber: created.invoiceNumber,
              dealerName: partyName,
              totalAmount: Number(created.totalAmount ?? totals.grandTotal ?? 0),
            });
          }
          await loadData();
          return;
        } catch (err) {
          await enqueueOfflineAction('CREATE_SALES_INVOICE', payload, clientRequestId);
          setSuccess(
            `Saved offline (${err instanceof Error ? err.message : 'Network slow'}) — syncs automatically.`,
          );
        }
      } else {
        await enqueueOfflineAction('CREATE_SALES_INVOICE', payload, clientRequestId);
        setSuccess('Saved offline — invoice will sync automatically when online.');
      }
      setCart([]);
      setSelectedOrderId('');
      await onQueueUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateReturn() {
    setError(null);
    setSuccess(null);
    if (!retDealerId) {
      setError('Select dealer for Credit Note.');
      return;
    }
    const amt = Number(retAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid positive return amount.');
      return;
    }
    setBusy(true);
    try {
      const created = await mobileApiFetch<{ returnNumber: string }>('/sales/returns', {
        method: 'POST',
        body: JSON.stringify({
          dealerId: retDealerId,
          salesInvoiceId: retInvoiceId || undefined,
          returnDate: new Date().toISOString().slice(0, 10),
          totalAmount: amt,
          reason: retReason.trim() || undefined,
        }),
      });
      setSuccess(`Sales Return ${created.returnNumber} & Credit Note posted.`);
      setRetAmount('');
      setRetReason('');
      setRetInvoiceId('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Return failed (requires online connection)');
    } finally {
      setBusy(false);
    }
  }

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter((inv) =>
      `${inv.invoiceNumber} ${inv.dealer.shopName} ${inv.dealer.name}`
        .toLowerCase()
        .includes(q),
    );
  }, [invoices, search]);

  const quickProdMatches = useMemo(() => {
    const q = quickProdQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => `${p.name} ${p.sku} ${p.barcode ?? ''}`.toLowerCase().includes(q))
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

  function resolveMobileSaleRate(productId: string): { unitPrice: string; discountPercent: string } {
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
    const resolved = resolveMobileSaleRate(productId);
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

  const salesTabs: Array<{
    key: SalesTab;
    label: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
  }> = [
    ...(canCreate ? [{ key: 'create' as const, label: 'New Bill', icon: 'add-circle-outline' as const }] : []),
    { key: 'register' as const, label: `Bills (${invoices.length})`, icon: 'receipt-outline' as const },
    ...(canReturn ? [{ key: 'returns' as const, label: `Returns (${returnsList.length})`, icon: 'return-down-back-outline' as const }] : []),
  ];

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {salesTabs.length > 1 && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={salesTabs}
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

      {tab === 'create' && (
        <View style={commonStyles.card}>
          <View style={styles.rowBetween}>
            <Text style={commonStyles.cardTitle}>New Bill</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <AnimatedIconToggle
                active={isGst}
                label={isGst ? 'GST On' : 'No GST'}
                activeIcon="shield-checkmark"
                inactiveIcon="shield-outline"
                onPress={() => setIsGst((v) => !v)}
              />
              <PressableScale
                onPress={() => void handleBarcodeQuickAdd()}
                disabled={scanningBarcode}
                style={styles.scanChip}
              >
                <Ionicons name="barcode-outline" size={13} color={COLORS.violet} />
                <Text style={styles.scanChipTxt}>
                  {scanningBarcode ? 'Scan...' : 'Scan'}
                </Text>
              </PressableScale>
            </View>
          </View>

          <View style={[styles.rowBetween, { marginBottom: 4 }]}>
            <Text style={[commonStyles.label, { marginBottom: 0 }]}>Customer / Party</Text>
            {canAddParty && (
              <TouchableOpacity
                onPress={() => setQuickPartyFor({ target: 'sale', initial: '' })}
                style={styles.inlineAddLink}
              >
                <Ionicons name="person-add-outline" size={12} color={COLORS.primary} />
                <Text style={styles.moreToggleTxt}>New Party</Text>
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            onPress={() => setDealerPickerMode('sale')}
            style={[commonStyles.input, styles.pickerRow, { marginBottom: 11 }]}
          >
            <Ionicons name="storefront-outline" size={14} color={selectedDealer ? COLORS.primary : COLORS.mutedLight} />
            <Text numberOfLines={1} style={[{ flex: 1, fontSize: 12.5 }, FONT.semibold, { color: selectedDealer ? COLORS.text : COLORS.muted }]}>
              {selectedDealer
                ? `${selectedDealer.shopName} (Due: ${formatInr(selectedDealer.outstanding)})`
                : 'Select party...'}
            </Text>
            <Ionicons name="chevron-down" size={13} color={COLORS.mutedLight} />
          </TouchableOpacity>

          <View style={[styles.rowBetween, { marginBottom: 6 }]}>
            <Text style={[commonStyles.label, { marginBottom: 0 }]}>Items</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {canAddItem && (
                <PressableScale
                  onPress={() => setQuickItemFor({ lineIdx: null, initial: quickProdQuery.trim() })}
                  style={[styles.multiAddBtn, { backgroundColor: COLORS.violetSoft }]}
                >
                  <Ionicons name="add-circle-outline" size={12} color={COLORS.violet} />
                  <Text style={[styles.multiAddTxt, { color: COLORS.violet }]}>New Item</Text>
                </PressableScale>
              )}
              <PressableScale onPress={() => setMultiAddOpen(true)} style={styles.multiAddBtn}>
                <Ionicons name="layers-outline" size={12} color={COLORS.primary} />
                <Text style={styles.multiAddTxt}>Pick Items</Text>
              </PressableScale>
            </View>
          </View>

          <TextInput
            value={quickProdQuery}
            onChangeText={setQuickProdQuery}
            placeholder="Search item or barcode..."
            style={[commonStyles.input, { marginBottom: 6 }]}
          />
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
            const prod = productMap.get(row.productId);
            const lastHit = row.productId ? lastDealerRates[row.productId] : undefined;
            const defaultRate = prod ? (prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice) : 0;
            const displayRate =
              row.unitPrice !== undefined
                ? row.unitPrice
                : prod
                  ? String(lastHit ? lastHit.unitPrice : defaultRate)
                  : '';
            const lineCalc = prod
              ? calculateLineTotals({
                  unitPrice: Number(displayRate) || 0,
                  quantity: Number(row.quantity) || 0,
                  discountPercent: Number(row.discountPercent) || 0,
                  taxPercent: prod.taxPercent || 0,
                  isGstApplicable: isGst,
                })
              : null;
            return (
              <View key={idx} style={styles.lineCard}>
                <View style={styles.rowBetween}>
                  <TouchableOpacity
                    onPress={() => setProductPickerIdx(idx)}
                    style={[commonStyles.input, { flex: 1 }]}
                  >
                    <Text numberOfLines={1} style={{ color: prod ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
                      {prod ? prod.name : `Select item #${idx + 1}...`}
                    </Text>
                  </TouchableOpacity>
                  {lineCalc ? (
                    <Text style={styles.lineAmt}>{formatInr(lineCalc.netAmount)}</Text>
                  ) : null}
                    <TouchableOpacity
                      onPress={() => setCart((p) => p.filter((_, i) => i !== idx))}
                      style={styles.removeBtn}
                    >
                      <Ionicons name="trash-outline" size={14} color={COLORS.rose} />
                    </TouchableOpacity>
                </View>
                <View style={styles.qtyRow}>
                  <View style={{ flex: 1.35 }}>
                    <Text style={styles.miniLbl}>Qty</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <TouchableOpacity
                        onPress={() =>
                          setCart((p) =>
                            p.map((r, i) =>
                              i === idx
                                ? { ...r, quantity: String(Math.max(1, (Number(r.quantity) || 1) - 1)) }
                                : r,
                            ),
                          )
                        }
                        style={styles.stepBtn}
                      >
                        <Ionicons name="remove" size={14} color={COLORS.text} />
                      </TouchableOpacity>
                      <TextInput
                        value={row.quantity}
                        onChangeText={(v) =>
                          setCart((p) => p.map((r, i) => (i === idx ? { ...r, quantity: v } : r)))
                        }
                        keyboardType="numeric"
                        style={[commonStyles.input, { flex: 1, textAlign: 'center', paddingVertical: 7, fontSize: 12.5 }]}
                      />
                      <TouchableOpacity
                        onPress={() =>
                          setCart((p) =>
                            p.map((r, i) =>
                              i === idx ? { ...r, quantity: String((Number(r.quantity) || 0) + 1) } : r,
                            ),
                          )
                        }
                        style={styles.stepBtn}
                      >
                        <Ionicons name="add" size={14} color={COLORS.text} />
                      </TouchableOpacity>
                    </View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniLbl}>Rate (₹)</Text>
                    <TextInput
                      value={displayRate}
                      editable={Boolean(prod)}
                      onChangeText={(v) =>
                        setCart((p) =>
                          p.map((r, i) =>
                            i === idx ? { ...r, unitPrice: v, customRate: true } : r,
                          ),
                        )
                      }
                      keyboardType="numeric"
                      style={[commonStyles.input, { paddingVertical: 8 }]}
                    />
                  </View>
                  <View style={{ flex: 0.75 }}>
                    <Text style={styles.miniLbl}>Disc %</Text>
                    <TextInput
                      value={row.discountPercent}
                      onChangeText={(v) =>
                        setCart((p) =>
                          p.map((r, i) => (i === idx ? { ...r, discountPercent: v } : r)),
                        )
                      }
                      keyboardType="numeric"
                      style={[commonStyles.input, { paddingVertical: 8 }]}
                    />
                  </View>
                  {showMoreOptions && (
                    <View style={{ flex: 0.65 }}>
                      <Text style={styles.miniLbl}>Free</Text>
                      <TextInput
                        value={row.freeQuantity}
                        onChangeText={(v) =>
                          setCart((p) =>
                            p.map((r, i) => (i === idx ? { ...r, freeQuantity: v } : r)),
                          )
                        }
                        keyboardType="numeric"
                        style={[commonStyles.input, { paddingVertical: 8 }]}
                      />
                    </View>
                  )}
                </View>
              </View>
            );
          })}

          <TouchableOpacity
            onPress={() => setShowMoreOptions((v) => !v)}
            style={styles.moreToggle}
          >
            <Ionicons name="options-outline" size={13} color={COLORS.primary} />
            <Text style={styles.moreToggleTxt}>
              {showMoreOptions ? 'Hide Extra Options' : 'Date, Godown & Coupon'}
            </Text>
            <Ionicons
              name={showMoreOptions ? 'chevron-up' : 'chevron-down'}
              size={13}
              color={COLORS.primary}
            />
          </TouchableOpacity>

          {showMoreOptions && (
            <View style={styles.extraBox}>
              {approvedOrders.length > 0 && (
                <View>
                  <Text style={commonStyles.label}>Pull Approved Order</Text>
                  <TouchableOpacity
                    onPress={() => setOrderPickerOpen(true)}
                    style={commonStyles.input}
                  >
                    <Text style={{ color: selectedOrderId ? COLORS.text : COLORS.muted }}>
                      {selectedOrderId
                        ? approvedOrders.find((o) => o.id === selectedOrderId)?.orderNumber
                        : 'Select approved order...'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.rowGap}>
                <View style={{ flex: 1 }}>
                  <Text style={commonStyles.label}>Date</Text>
                  <TextInput
                    value={invoiceDate}
                    onChangeText={setInvoiceDate}
                    placeholder="YYYY-MM-DD"
                    style={commonStyles.input}
                  />
                </View>
                <View style={styles.gstSwitchWrap}>
                  <Text style={commonStyles.label}>GST</Text>
                  <Switch
                    value={isGst}
                    onValueChange={setIsGst}
                    trackColor={{ false: COLORS.borderStrong, true: '#74ABA0' }}
                    thumbColor={isGst ? COLORS.primary : '#FFFFFF'}
                  />
                </View>
              </View>

              {godowns.length > 0 && (
                <View>
                  <Text style={commonStyles.label}>Godown</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {godowns.map((g) => {
                        const active = godownId === g.id;
                        return (
                          <TouchableOpacity
                            key={g.id}
                            onPress={() => setGodownId(g.id)}
                            style={[styles.gdnChip, active && styles.gdnChipActive]}
                          >
                            <Text style={[styles.gdnTxt, active && styles.gdnTxtActive]}>
                              {g.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </ScrollView>
                </View>
              )}

              <View style={[styles.rowGap, { alignItems: 'flex-end' }]}>
                <View style={{ flex: 1 }}>
                  <Text style={commonStyles.label}>Coupon</Text>
                  <TextInput
                    value={couponInput}
                    onChangeText={setCouponInput}
                    placeholder="Promo code"
                    autoCapitalize="characters"
                    style={commonStyles.input}
                  />
                </View>
                <TouchableOpacity onPress={() => void handleApplyCoupon()} style={commonStyles.outlineBtn}>
                  <Text style={commonStyles.outlineBtnText}>Apply</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.rowGap}>
                <View style={{ flex: 1 }}>
                  <Text style={commonStyles.label}>Currency</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <TouchableOpacity
                          key={c.code}
                          onPress={() => {
                            setCurrencyCode(c.code);
                            if (c.code === 'INR') setExchangeRate('1');
                          }}
                          style={[
                            styles.gdnChip,
                            currencyCode === c.code && styles.gdnChipActive,
                          ]}
                        >
                          <Text style={[styles.gdnTxt, currencyCode === c.code && styles.gdnTxtActive]}>
                            {c.code}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                </View>
                {currencyCode !== 'INR' && (
                  <View style={{ width: 88 }}>
                    <Text style={commonStyles.label}>Rate ₹</Text>
                    <TextInput
                      value={exchangeRate}
                      onChangeText={setExchangeRate}
                      keyboardType="numeric"
                      style={commonStyles.input}
                    />
                  </View>
                )}
              </View>
            </View>
          )}

          <View style={styles.summaryBox}>
            {totals.discount > 0 && (
              <View style={styles.rowBetween}>
                <Text style={styles.sumLbl}>Discount</Text>
                <Text style={styles.sumVal}>-{formatInr(totals.discount)}</Text>
              </View>
            )}
            {appliedCoupon && (
              <View style={styles.rowBetween}>
                <Text style={styles.sumLbl}>Coupon ({appliedCoupon.code})</Text>
                <Text style={[styles.sumVal, { color: COLORS.emerald }]}>
                  -{formatInr(appliedCoupon.discountAmount)}
                </Text>
              </View>
            )}
            {isGst && totals.tax > 0 && (
              <View style={styles.rowBetween}>
                <Text style={styles.sumLbl}>GST Tax</Text>
                <Text style={styles.sumVal}>{formatInr(totals.tax)}</Text>
              </View>
            )}
            <View style={[styles.rowBetween, (totals.discount > 0 || (isGst && totals.tax > 0)) ? styles.grandLine : null]}>
              <Text style={styles.grandLbl}>Bill Total</Text>
              <Text style={styles.grandVal}>
                {formatInr(Math.max(0, totals.grandTotal - (appliedCoupon?.discountAmount ?? 0)))}
              </Text>
            </View>
            {currencyCode !== 'INR' && Number(exchangeRate) > 0 && (
              <View style={styles.rowBetween}>
                <Text style={styles.sumLbl}>Foreign Total</Text>
                <Text style={[styles.sumVal, { color: COLORS.primary }]}>
                  {currencyCode}{' '}
                  {(
                    Math.max(0, totals.grandTotal - (appliedCoupon?.discountAmount ?? 0)) /
                    Number(exchangeRate)
                  ).toFixed(2)}
                </Text>
              </View>
            )}
          </View>

          <PressableScale
            onPress={() => void handleCreateInvoice()}
            disabled={busy}
            style={[commonStyles.primaryBtn, { marginTop: 12 }]}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={16} color="#FFFFFF" />
                <Text style={commonStyles.primaryBtnText}>
                  {online
                    ? `Save Bill · ${formatInr(Math.max(0, totals.grandTotal - (appliedCoupon?.discountAmount ?? 0)))}`
                    : `Save Offline · ${formatInr(Math.max(0, totals.grandTotal - (appliedCoupon?.discountAmount ?? 0)))}`}
                </Text>
              </>
            )}
          </PressableScale>
        </View>
      )}

      {tab === 'register' && (
        <View style={{ gap: 12 }}>
          <IosSearchBar
            value={search}
            onChangeText={setSearch}
            placeholder="Search invoice number or dealer..."
          />
          {filteredInvoices.length === 0 ? (
            <EmptyNotice
              title="No invoices found"
              subtitle="Create a sales bill or sync cloud invoices."
            />
          ) : (
            filteredInvoices.map((inv) => (
              <View key={inv.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.invNumber}>{inv.invoiceNumber}</Text>
                    <Text style={styles.dealerTitle}>{inv.dealer.shopName}</Text>
                    <Text style={styles.metaTxt}>{formatShortDate(inv.invoiceDate)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.amountTxt}>{formatInr(inv.totalAmount)}</Text>
                    <StatusPill
                      label={inv.status}
                      tone={
                        inv.status === 'PAID'
                          ? 'emerald'
                          : inv.status === 'CANCELLED'
                            ? 'rose'
                            : 'amber'
                      }
                    />
                  </View>
                </View>
                <View style={styles.invFooter}>
                  <Text style={styles.balTxt}>Due: {formatInr(inv.balanceAmount)}</Text>
                  <PressableScale
                    onPress={() => setPreviewInvoice(inv)}
                    style={styles.previewBtn}
                  >
                    <Ionicons name="print-outline" size={13} color={COLORS.primary} />
                    <Text style={styles.previewBtnTxt}>Print &amp; Share</Text>
                  </PressableScale>
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {tab === 'returns' && (
        <View style={{ gap: 12 }}>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Issue Goods Return / Credit Note</Text>
            <Text style={commonStyles.label}>Dealer</Text>
            <TouchableOpacity
              onPress={() => setDealerPickerMode('return')}
              style={[commonStyles.input, { marginBottom: 10 }]}
            >
              <Text style={{ color: retDealerId ? COLORS.text : COLORS.muted }}>
                {dealers.find((d) => d.id === retDealerId)?.shopName || 'Select Dealer...'}
              </Text>
            </TouchableOpacity>
            <Text style={commonStyles.label}>Return Amount (₹)</Text>
            <TextInput
              value={retAmount}
              onChangeText={setRetAmount}
              keyboardType="numeric"
              placeholder="e.g. 500"
              style={[commonStyles.input, { marginBottom: 10 }]}
            />
            <Text style={commonStyles.label}>Reason</Text>
            <TextInput
              value={retReason}
              onChangeText={setRetReason}
              placeholder="Damaged / Expired / Adjustment"
              style={commonStyles.input}
            />
            <TouchableOpacity
              onPress={() => void handleCreateReturn()}
              disabled={busy}
              style={[commonStyles.primaryBtn, { marginTop: 12 }]}
            >
              <Text style={commonStyles.primaryBtnText}>Post Credit Note</Text>
            </TouchableOpacity>
          </View>

          {returnsList.map((r) => (
            <View key={r.id} style={commonStyles.card}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.invNumber}>{r.returnNumber}</Text>
                  <Text style={styles.dealerTitle}>{r.dealer.shopName}</Text>
                  <Text style={styles.metaTxt}>{r.reason || formatShortDate(r.returnDate)}</Text>
                </View>
                <Text style={[styles.amountTxt, { color: COLORS.rose }]}>
                  -{formatInr(r.totalAmount)}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}

      <SearchPickerModal
        visible={dealerPickerMode !== null}
        title="Select Dealer"
        placeholder="Search shop, owner, mobile or city..."
        items={dealerPickerItems}
        addNewLabel={canAddParty ? '+ New Party' : undefined}
        onAddNew={
          canAddParty
            ? (q) => {
                const target = dealerPickerMode === 'return' ? 'return' : 'sale';
                setDealerPickerMode(null);
                setQuickPartyFor({ target, initial: q });
              }
            : undefined
        }
        onClose={() => setDealerPickerMode(null)}
        onSelect={(item) => {
          if (dealerPickerMode === 'sale') setDealerId(item.id);
          else setRetDealerId(item.id);
          setDealerPickerMode(null);
        }}
      />

      <SearchPickerModal
        visible={orderPickerOpen}
        title="Select Approved Order"
        placeholder="Search order number or dealer..."
        items={approvedOrders.map((o) => ({
          id: o.id,
          title: o.orderNumber,
          subtitle: o.dealer.shopName,
        }))}
        onClose={() => setOrderPickerOpen(false)}
        onSelect={(item) => {
          applyApprovedOrder(item.id);
          setOrderPickerOpen(false);
        }}
      />

      <SearchPickerModal
        visible={productPickerIdx !== null}
        title="Select Product"
        placeholder="Search product name, SKU or barcode..."
        items={productPickerItems}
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
            const resolved = resolveMobileSaleRate(item.id);
            setCart((p) => {
              const copy = p.map((r, i) =>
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
        placeholder="Search product name, SKU or barcode..."
        items={productPickerItems}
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
        visible={quickPartyFor !== null}
        online={online}
        initialName={quickPartyFor?.initial ?? ''}
        onClose={() => setQuickPartyFor(null)}
        onCreated={(created) => {
          setDealers((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
          if (quickPartyFor?.target === 'return') setRetDealerId(created.id);
          else setDealerId(created.id);
          setQuickPartyFor(null);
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
          const targetIdx = quickItemFor?.lineIdx ?? null;
          setCart((prev) => {
            if (targetIdx !== null && prev[targetIdx]) {
              return prev.map((r, i) =>
                i === targetIdx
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
          setQuickProdQuery('');
          setQuickItemFor(null);
          setSuccess(`Item "${created.name}" created & added to bill.`);
        }}
      />

      <InvoiceSheetModal
        visible={previewInvoice !== null}
        invoice={previewInvoice}
        business={businessProfile}
        onClose={() => setPreviewInvoice(null)}
        onGoodsReturn={(inv) => {
          setRetDealerId(inv.dealer.id);
          setRetInvoiceId(inv.id);
          setRetAmount(String(inv.balanceAmount > 0 ? inv.balanceAmount : inv.totalAmount));
          setTab('returns');
        }}
      />

      <Modal
        visible={deliveryModal !== null}
        transparent
        animationType="none"
        onRequestClose={() => setDeliveryModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.modalTitle}>
                Assign Delivery • {deliveryModal?.invoiceNumber}
              </Text>
              <Text style={styles.modalSub}>
                {deliveryModal?.dealerName} • {formatInr(deliveryModal?.totalAmount ?? 0)}
              </Text>

              <Text style={commonStyles.label}>Select Delivery Option</Text>
              <View style={styles.chipRow}>
                {DELIVERY_MODES.map((m) => {
                  const labels: Record<DeliveryMode, string> = {
                    STAFF_DELIVERY: 'Staff Delivery',
                    SELF_PICKUP: 'Self Pickup',
                    TRANSPORT: 'Transport / LR',
                  };
                  return (
                    <TouchableOpacity
                      key={m}
                      onPress={() => {
                        setDelivMode(m);
                        if (m === 'SELF_PICKUP') setDelivStatus('DELIVERED');
                        else if (m === 'TRANSPORT') setDelivStatus('DISPATCHED');
                        else setDelivStatus(delivStaffId ? 'ASSIGNED' : 'PENDING_DELIVERY');
                      }}
                      style={[styles.chip, delivMode === m && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, delivMode === m && styles.chipTxtActive]}>
                        {labels[m]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {delivMode === 'STAFF_DELIVERY' && (
                <>
                  <Text style={[commonStyles.label, { marginTop: 10 }]}>Assign Delivery Staff</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.chipRow}>
                      <TouchableOpacity
                        onPress={() => setDelivStaffId('')}
                        style={[styles.chip, !delivStaffId && styles.chipActive]}
                      >
                        <Text style={[styles.chipTxt, !delivStaffId && styles.chipTxtActive]}>
                          Unassigned
                        </Text>
                      </TouchableOpacity>
                      {staffList.map((st) => (
                        <TouchableOpacity
                          key={st.id}
                          onPress={() => {
                            setDelivStaffId(st.id);
                            if (delivStatus === 'PENDING_DELIVERY') setDelivStatus('ASSIGNED');
                          }}
                          style={[styles.chip, delivStaffId === st.id && styles.chipActive]}
                        >
                          <Text
                            style={[
                              styles.chipTxt,
                              delivStaffId === st.id && styles.chipTxtActive,
                            ]}
                          >
                            {st.profile.fullName}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                </>
              )}

              {delivMode === 'SELF_PICKUP' && (
                <>
                  <Text style={[commonStyles.label, { marginTop: 10 }]}>
                    Picked Up By (Customer / Representative)
                  </Text>
                  <TextInput
                    value={delivReceiver}
                    onChangeText={setDelivReceiver}
                    placeholder="Customer name"
                    style={commonStyles.input}
                  />
                </>
              )}

              {delivMode === 'TRANSPORT' && (
                <View style={{ marginTop: 10, gap: 8 }}>
                  <View>
                    <Text style={commonStyles.label}>Transporter / Courier</Text>
                    <TextInput
                      value={delivTransport}
                      onChangeText={setDelivTransport}
                      placeholder="e.g. VRL / DTDC / Auto"
                      style={commonStyles.input}
                    />
                  </View>
                  <View>
                    <Text style={commonStyles.label}>LR / Tracking Number</Text>
                    <TextInput
                      value={delivTracking}
                      onChangeText={setDelivTracking}
                      placeholder="Optional tracking number"
                      style={commonStyles.input}
                    />
                  </View>
                </View>
              )}

              <Text style={[commonStyles.label, { marginTop: 10 }]}>Delivery Status</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.chipRow}>
                  {DELIVERY_STATUSES.map((s) => (
                    <TouchableOpacity
                      key={s}
                      onPress={() => setDelivStatus(s)}
                      style={[styles.chip, delivStatus === s && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, delivStatus === s && styles.chipTxtActive]}>
                        {s.replaceAll('_', ' ')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>

              <Text style={[commonStyles.label, { marginTop: 10 }]}>Delivery Remarks</Text>
              <TextInput
                value={delivRemarks}
                onChangeText={setDelivRemarks}
                placeholder="Optional dispatch note..."
                style={commonStyles.input}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  onPress={() => setDeliveryModal(null)}
                  style={[commonStyles.outlineBtn, { flex: 1 }]}
                >
                  <Text style={commonStyles.outlineBtnText}>Decide Later</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={delivSaving}
                  onPress={async () => {
                    if (!deliveryModal) return;
                    setDelivSaving(true);
                    try {
                      await mobileApiFetch(`/deliveries/by-invoice/${deliveryModal.invoiceId}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          deliveryMode: delivMode,
                          assignedStaffId:
                            delivMode === 'STAFF_DELIVERY' ? delivStaffId || null : null,
                          status: delivStatus,
                          transportName:
                            delivMode === 'TRANSPORT' ? delivTransport || null : null,
                          trackingNumber:
                            delivMode === 'TRANSPORT' ? delivTracking || null : null,
                          receiverName:
                            delivMode === 'SELF_PICKUP' ? delivReceiver || null : null,
                          remarks: delivRemarks || null,
                        }),
                      });
                      setSuccess(
                        `Invoice ${deliveryModal.invoiceNumber} delivery saved (${delivStatus.replaceAll('_', ' ')}).`,
                      );
                      setLottieBanner({
                        title: `Delivery Saved • ${deliveryModal.invoiceNumber}`,
                        subtitle: `${delivMode.replaceAll('_', ' ')} (${delivStatus.replaceAll('_', ' ')})`,
                      });
                      setDeliveryModal(null);
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : 'Unable to save delivery option',
                      );
                    } finally {
                      setDelivSaving(false);
                    }
                  }}
                  style={[commonStyles.primaryBtn, { flex: 1 }]}
                >
                  {delivSaving ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={commonStyles.primaryBtnText}>Save Delivery</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
      <LottieSuccessBanner
        visible={lottieBanner !== null}
        title={lottieBanner?.title ?? ''}
        subtitle={lottieBanner?.subtitle}
        onDone={() => setLottieBanner(null)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', gap: 10, alignItems: 'flex-end' },
  gstSwitchWrap: { alignItems: 'center', paddingBottom: 4 },
  scanChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.violetSoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#F3CFC1',
  },
  scanChipTxt: { ...FONT.bold, color: COLORS.violet, fontSize: 10.5 },
  inlineAddLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  gdnChip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: COLORS.card,
  },
  gdnChipActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  gdnTxt: { fontSize: 12, fontWeight: '600', color: COLORS.muted },
  gdnTxtActive: { color: COLORS.primary, fontWeight: '700' },
  lineCard: {
    marginTop: 8,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  qtyRow: { flexDirection: 'row', gap: 8 },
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
  summaryBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 4,
  },
  gstPill: {
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.cardMuted,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  gstPillActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
  },
  gstPillTxt: { fontSize: 11, fontWeight: '700', color: COLORS.muted },
  gstPillTxtActive: { color: COLORS.primary },
  lineAmt: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  moreToggle: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 6,
  },
  moreToggleTxt: { ...FONT.bold, fontSize: 11, color: COLORS.primary },
  extraBox: {
    marginTop: 4,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.cardMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  sumLbl: { fontSize: 12, color: COLORS.muted },
  sumVal: { fontSize: 12, fontWeight: '600', color: COLORS.text },
  grandLine: { marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.border },
  grandLbl: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  grandVal: { fontSize: 15, fontWeight: '800', color: COLORS.primary },
  invNumber: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  dealerTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  metaTxt: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  amountTxt: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  invFooter: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  balTxt: { fontSize: 12, fontWeight: '700', color: COLORS.amber },
  previewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 11,
    paddingVertical: 5.5,
  },
  previewBtnTxt: { ...FONT.bold, color: COLORS.primary, fontSize: 11 },
  multiAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: RADIUS.pill,
  },
  multiAddTxt: { ...FONT.bold, fontSize: 10.5, color: COLORS.primary },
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    maxHeight: '86%',
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  modalSub: { fontSize: 12, color: COLORS.muted, marginTop: 2, marginBottom: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: COLORS.bg,
  },
  chipActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  chipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.muted },
  chipTxtActive: { color: COLORS.primary },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 16, paddingBottom: 8 },
});
