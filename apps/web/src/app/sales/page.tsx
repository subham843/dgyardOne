'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  applyBillDiscount,
  calculateLineTotals,
  DELIVERY_MODES,
  DELIVERY_STATUSES,
  isInterStateSupply,
  PERMISSIONS,
  SUPPORTED_CURRENCIES,
  splitGstAmount,
  type DeliveryMode,
  type DeliveryStatus,
} from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { InvoicePrintView } from '@/components/invoice-print-view';
import { VoucherPrintView } from '@/components/voucher-print-view';
import { MotionModal } from '@/components/motion-primitives';
import {
  QuickDealerModal,
  QuickProductModal,
  type QuickDealerInitial,
  type QuickProductInitial,
} from '@/components/quick-master-modals';
import { ShortcutsHelpButton } from '@/components/shortcuts-popover';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch, apiFetchWithOfflineQueue, readInstantCache } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { emailInvoicePdf, whatsappInvoicePdf } from '@/lib/email-share';
import type { InvoiceBusinessProfile } from '@/lib/invoice-print';
import { handleTallyEnter } from '@/lib/tally-keyboard';

interface Dealer {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  gstin: string | null;
  primaryAddress?: { state?: string | null } | null;
  category?: string | null;
  outstanding: number;
  creditLimit?: number;
  loyaltyPoints?: number;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  hsnCode: string | null;
  sacCode?: string | null;
  isService?: boolean;
  purchasePrice: number;
  dealerPrice: number;
  sellingPrice: number;
  taxPercent: number;
  currentStock: number;
  secondaryUnitName?: string | null;
  unitConversionRate?: number | null;
  prices?: Array<{ tierName: string; price: number }>;
}

function resolveTierRate(
  product: Product | undefined,
  dealerCategory?: string | null,
): number | null {
  if (!product || !dealerCategory || !product.prices?.length) return null;
  const target = dealerCategory.trim().toLowerCase();
  const exact = product.prices.find((r) => r.tierName.trim().toLowerCase() === target);
  if (exact && exact.price > 0) return exact.price;
  const partial = product.prices.find((r) => {
    const k = r.tierName.trim().toLowerCase();
    return target.includes(k) || k.includes(target);
  });
  return partial && partial.price > 0 ? partial.price : null;
}

interface Godown {
  id: string;
  code: string;
  name: string;
}

interface ApprovedOrder {
  id: string;
  orderNumber: string;
  status: string;
  dealer: { id: string; name: string; shopName: string };
  items: Array<{
    productId: string;
    productName: string;
    quantity: number;
    freeQuantity: number;
    discountPercent: number;
  }>;
}

interface SalesInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  isGstInvoice: boolean;
  godownId?: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  totalAmount: number;
  paidAmount: number;
  returnedAmount?: number;
  returnedByProduct?: Record<string, { quantity: number; freeQuantity: number }>;
  balanceAmount: number;
  status: string;
  godown?: { id: string; name: string; code: string } | null;
  dealer: {
    id: string;
    name: string;
    shopName: string;
    mobile: string;
    gstin: string | null;
    addresses?: Array<{
      addressLine?: string | null;
      city?: string | null;
      state?: string | null;
      pinCode?: string | null;
    }>;
  };
  salesOrder: { orderNumber: string } | null;
  items: Array<{
    id: string;
    productId: string;
    quantity: number;
    freeQuantity: number;
    unitPrice: number;
    discountAmount: number;
    taxAmount: number;
    totalAmount: number;
    product: {
      name: string;
      sku: string;
      hsnCode: string | null;
      sacCode?: string | null;
      isService?: boolean;
    };
  }>;
}

interface SalesReturnRow {
  id: string;
  returnNumber: string;
  returnDate: string;
  totalAmount: number;
  reason: string | null;
  dealer: { shopName: string };
  salesInvoice?: { id: string; invoiceNumber: string } | null;
  creditNotes: Array<{ noteNumber: string; amount: number }>;
  items?: Array<{
    id: string;
    quantity: number;
    freeQuantity: number;
    restock: boolean;
    totalAmount: number;
    product: { id: string; name: string; sku: string };
  }>;
}

interface ReturnLineDraft {
  productId: string;
  productName?: string;
  sku?: string;
  invoicedQty?: number;
  invoicedFreeQty?: number;
  alreadyReturnedQty?: number;
  alreadyReturnedFreeQty?: number;
  unitNetPerQty?: number;
  quantity: number;
  freeQuantity: number;
  batchNumber: string;
  restock: boolean;
}

type SalesTab = 'invoices' | 'create' | 'returns' | 'recurring' | 'coupons';
const todayStr = () => new Date().toISOString().slice(0, 10);

export default function SalesPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<SalesTab>('create');
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [enableBatchNumber, setEnableBatchNumber] = useState(false);
  const [enableVariantMatrix, setEnableVariantMatrix] = useState(false);
  const [enableSerialTracking, setEnableSerialTracking] = useState(false);
  const [tdsAmount, setTdsAmount] = useState('');
  const [tcsAmount, setTcsAmount] = useState('');
  const [businessProfile, setBusinessProfile] = useState<InvoiceBusinessProfile | null>(null);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [returnsList, setReturnsList] = useState<SalesReturnRow[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [godowns, setGodowns] = useState<Godown[]>([]);
  const [approvedOrders, setApprovedOrders] = useState<ApprovedOrder[]>([]);
  const [staffList, setStaffList] = useState<
    Array<{ id: string; roleCode?: string; profile: { fullName: string; mobile?: string } }>
  >([]);
  const [printInvoice, setPrintInvoice] = useState<SalesInvoice | null>(null);
  const [printReturn, setPrintReturn] = useState<SalesReturnRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Post-Sale Delivery Assignment Popup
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

  // Quick Master Modals state
  const [dealerModal, setDealerModal] = useState<QuickDealerInitial | null>(null);
  const [productModal, setProductModal] = useState<{
    rowIdx: number;
    initial: QuickProductInitial;
  } | null>(null);

  // Tally Sales Voucher state
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [dealerId, setDealerId] = useState('');
  const [godownId, setGodownId] = useState('');
  const [isGst, setIsGst] = useState(true);
  const [isTaxInclusive, setIsTaxInclusive] = useState(false);
  const [billDiscountType, setBillDiscountType] = useState<'PERCENT' | 'FLAT'>('PERCENT');
  const [billDiscountValue, setBillDiscountValue] = useState('');
  const [isPartial, setIsPartial] = useState(false);
  const [invoiceDate, setInvoiceDate] = useState(todayStr());
  const [currencyCode, setCurrencyCode] = useState('INR');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [isReverseCharge, setIsReverseCharge] = useState(false);
  const [costCentreId, setCostCentreId] = useState('');
  const [overrideCreditLimit, setOverrideCreditLimit] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [redeemLoyaltyPoints, setRedeemLoyaltyPoints] = useState('');
  const [costCentres, setCostCentres] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [creditLimitMode, setCreditLimitMode] = useState<'WARN' | 'BLOCK'>('WARN');
  const [loyaltyRedeemValue, setLoyaltyRedeemValue] = useState(1);

  const [recurringList, setRecurringList] = useState<Array<any>>([]);
  const [recForm, setRecForm] = useState({
    title: '',
    dealerId: '',
    productId: '',
    quantity: '1',
    frequency: 'MONTHLY' as 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY',
    nextRunDate: todayStr(),
    autoRemind: true,
  });
  const [couponsList, setCouponsList] = useState<Array<any>>([]);
  const [couponForm, setCouponForm] = useState({
    code: '',
    discountType: 'PERCENT' as 'PERCENT' | 'FLAT',
    discountValue: '10',
    minBillAmount: '0',
    maxDiscountAmount: '',
    expiresAt: '',
  });
  const [einvoiceModal, setEinvoiceModal] = useState<{
    invoiceId: string;
    invoiceNumber: string;
    irn: string;
    ackNumber: string;
    ewayBillNumber: string;
    nicPayload?: Record<string, unknown> | null;
    loading?: boolean;
  } | null>(null);

  const [collectNow, setCollectNow] = useState(false);
  const [collectMode, setCollectMode] = useState<'CASH' | 'UPI' | 'NEFT_RTGS' | 'CHEQUE'>('CASH');
  const [collectAmount, setCollectAmount] = useState('');
  const [lines, setLines] = useState<
    Array<{
      productId: string;
      quantity: number;
      freeQuantity: number;
      discountPercent: number;
      unitPrice?: number;
      customRate?: boolean;
      variantLabel?: string;
      serialNumbers?: string;
      useAlternateUnit?: boolean;
    }>
  >([{ productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 }]);
  const [lastDealerRates, setLastDealerRates] = useState<
    Record<
      string,
      { unitPrice: number; discountPercent: number; invoiceNumber: string; invoiceDate: string }
    >
  >({});

  // Sales return form
  const [retDealerId, setRetDealerId] = useState('');
  const [retInvoiceId, setRetInvoiceId] = useState('');
  const [retGodownId, setRetGodownId] = useState('');
  const [retDate, setRetDate] = useState(todayStr());
  const [retReason, setRetReason] = useState('');
  const [retLines, setRetLines] = useState<ReturnLineDraft[]>([
    { productId: '', quantity: 1, freeQuantity: 0, batchNumber: '', restock: true },
  ]);
  const [retLumpSumMode, setRetLumpSumMode] = useState(false);
  const [retAmount, setRetAmount] = useState('');

  const loadAll = useCallback(async () => {
    setError(null);
    const cInv = readInstantCache<SalesInvoice[]>('/sales/invoices');
    const cDlr = readInstantCache<Dealer[]>('/dealers');
    const cProd = readInstantCache<Product[]>('/masters/products?activeOnly=true');
    if (Array.isArray(cInv)) setInvoices(cInv);
    if (Array.isArray(cDlr)) setDealers(cDlr);
    if (Array.isArray(cProd)) setProducts(cProd);
    try {
      const canViewStaff =
        Array.isArray(user?.permissions) && user.permissions.includes(PERMISSIONS.STAFF_VIEW);
      const [invRows, retRows, dealerRows, prodRows, gdnRows, ordRes, prefs, stRows, ccRows, recRows, cpRows] =
        await Promise.all([
          apiFetch<SalesInvoice[]>('/sales/invoices'),
          apiFetch<SalesReturnRow[]>('/sales/returns'),
          apiFetch<Dealer[]>('/dealers'),
          apiFetch<Product[]>('/masters/products?activeOnly=true'),
          apiFetch<Godown[]>('/inventory/godowns'),
          apiFetch<{ orders: ApprovedOrder[] }>('/orders?status=APPROVED'),
          apiFetch<
            InvoiceBusinessProfile & {
              enableBatchNumber?: boolean;
              enableVariantMatrix?: boolean;
              enableSerialTracking?: boolean;
              creditLimitMode?: 'WARN' | 'BLOCK';
              loyaltyRedeemValue?: number;
              baseCurrency?: string;
            }
          >('/business/preferences'),
          canViewStaff
            ? apiFetch<
                Array<{ id: string; roleCode?: string; profile: { fullName: string; mobile?: string } }>
              >('/staff').catch(() => [])
            : Promise.resolve([]),
          apiFetch<Array<{ id: string; code: string; name: string }>>('/accounting/cost-centres').catch(() => []),
          apiFetch<Array<any>>('/sales/recurring').catch(() => []),
          apiFetch<Array<any>>('/sales/coupons').catch(() => []),
        ]);
      setInvoices(Array.isArray(invRows) ? invRows : []);
      setReturnsList(Array.isArray(retRows) ? retRows : []);
      setDealers(Array.isArray(dealerRows) ? dealerRows : []);
      setProducts(Array.isArray(prodRows) ? prodRows : []);
      setGodowns(Array.isArray(gdnRows) ? gdnRows : []);
      setStaffList(Array.isArray(stRows) ? stRows : []);
      setCostCentres(Array.isArray(ccRows) ? ccRows : []);
      setRecurringList(Array.isArray(recRows) ? recRows : []);
      setCouponsList(Array.isArray(cpRows) ? cpRows : []);
      setCreditLimitMode(prefs?.creditLimitMode || 'WARN');
      setLoyaltyRedeemValue(Number(prefs?.loyaltyRedeemValue ?? 1));
      if (prefs?.baseCurrency && currencyCode === 'INR') setCurrencyCode(prefs.baseCurrency);
      setEnableBatchNumber(Boolean(prefs?.enableBatchNumber));
      setEnableVariantMatrix(Boolean(prefs?.enableVariantMatrix));
      setEnableSerialTracking(Boolean(prefs?.enableSerialTracking));
      if (prefs) setBusinessProfile(prefs);
      if (!godownId && Array.isArray(gdnRows) && gdnRows[0]) setGodownId(gdnRows[0].id);
      if (!retGodownId && Array.isArray(gdnRows) && gdnRows[0]) setRetGodownId(gdnRows[0].id);
      setApprovedOrders(
        Array.isArray(ordRes)
          ? ordRes
          : Array.isArray(ordRes?.orders)
            ? ordRes.orders
            : [],
      );
    } catch (err) {
      if (!cInv && !cDlr && !cProd) {
        setError(err instanceof Error ? err.message : 'Failed to load sales data');
      }
    }
  }, [godownId, retGodownId]);

  const openInvoicePrintPreview = useCallback(
    async (invoiceId: string) => {
      const existing = invoices.find((inv) => inv.id === invoiceId);
      if (existing) {
        setTab('invoices');
        setPrintInvoice(existing);
        return;
      }
      try {
        const fresh = await apiFetch<SalesInvoice[]>('/sales/invoices');
        setInvoices(fresh);
        const matched = fresh.find((inv) => inv.id === invoiceId);
        if (matched) {
          setTab('invoices');
          setPrintInvoice(matched);
        }
      } catch {
        // Fallback: stay on invoices list if fetch fails
      }
    },
    [invoices],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const dealerOptions: TallyOption[] = useMemo(
    () =>
      dealers.map((d) => ({
        value: d.id,
        label: d.shopName || d.name || 'Dealer',
        sublabel: `${d.mobile || ''} • Due ₹${Number(d.outstanding ?? 0).toFixed(0)}`,
        keywords: `${d.name || ''} ${d.gstin ?? ''}`,
      })),
    [dealers],
  );

  const productOptions: TallyOption[] = useMemo(
    () =>
      products.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: `${p.isService ? 'Service' : `Stk: ${Number(p.currentStock ?? 0)}`} • ₹${Number(
          Number(p.dealerPrice ?? 0) > 0 ? p.dealerPrice : p.sellingPrice ?? 0,
        ).toFixed(0)}`,
        keywords: `${p.sku || ''} ${p.isService ? p.sacCode ?? '' : p.hsnCode ?? ''}`,
      })),
    [products],
  );

  const godownOptions: TallyOption[] = useMemo(
    () => godowns.map((g) => ({ value: g.id, label: g.name, sublabel: g.code })),
    [godowns],
  );

  const orderOptions: TallyOption[] = useMemo(
    () => [
      { value: '', label: 'Direct Counter / Field Sale' },
      ...approvedOrders.map((o) => ({
        value: o.id,
        label: o.orderNumber,
        sublabel: o.dealer.shopName,
      })),
    ],
    [approvedOrders],
  );

  useEffect(() => {
    if (!dealerId) {
      setLastDealerRates({});
      return;
    }
    let active = true;
    void apiFetch<{
      rates: Record<
        string,
        { unitPrice: number; discountPercent: number; invoiceNumber: string; invoiceDate: string }
      >;
    }>(`/sales/last-rates?dealerId=${encodeURIComponent(dealerId)}`)
      .then((res) => {
        if (!active) return;
        const nextRates = res?.rates ?? {};
        setLastDealerRates(nextRates);
        setLines((prev) =>
          prev.map((l) => {
            if (!l.productId || l.customRate) return l;
            const hit = nextRates[l.productId];
            if (!hit) return l;
            return {
              ...l,
              unitPrice: hit.unitPrice,
              ...(hit.discountPercent > 0 && l.discountPercent === 0
                ? { discountPercent: hit.discountPercent }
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
  }, [dealerId]);

  function resolveSalesDefaultRate(productId: string): {
    unitPrice: number;
    discountPercent: number;
  } {
    const hit = lastDealerRates[productId];
    if (hit) {
      return { unitPrice: hit.unitPrice, discountPercent: hit.discountPercent };
    }
    const p = products.find((x) => x.id === productId);
    const activeDealer = dealers.find((d) => d.id === dealerId);
    const tierPrice = resolveTierRate(p, activeDealer?.category);
    const base = tierPrice ?? (p ? (p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice) : 0);
    return { unitPrice: base, discountPercent: 0 };
  }

  function quickAddSalesProduct(productId: string) {
    if (!productId) return;
    const resolved = resolveSalesDefaultRate(productId);
    setLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.productId === productId);
      if (existingIdx >= 0) {
        return prev.map((l, i) =>
          i === existingIdx ? { ...l, quantity: l.quantity + 1 } : l,
        );
      }
      const emptyIdx = prev.findIndex((l) => !l.productId);
      if (emptyIdx >= 0) {
        const next = prev.map((l, i) =>
          i === emptyIdx
            ? {
                productId,
                quantity: 1,
                freeQuantity: 0,
                discountPercent: resolved.discountPercent,
                unitPrice: resolved.unitPrice,
              }
            : l,
        );
        if (!next.some((l) => !l.productId)) {
          next.push({ productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 });
        }
        return next;
      }
      return [
        ...prev,
        {
          productId,
          quantity: 1,
          freeQuantity: 0,
          discountPercent: resolved.discountPercent,
          unitPrice: resolved.unitPrice,
        },
        { productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 },
      ];
    });
  }

  function handleSelectOrder(orderId: string) {
    setSelectedOrderId(orderId);
    const ord = approvedOrders.find((o) => o.id === orderId);
    if (ord) {
      setDealerId(ord.dealer.id);
      setLines(
        ord.items.map((it) => ({
          productId: it.productId,
          quantity: it.quantity,
          freeQuantity: it.freeQuantity,
          discountPercent: it.discountPercent,
        })),
      );
    }
  }

  const voucherLineData = lines.flatMap((l) => {
      const p = products.find((x) => x.id === l.productId);
      if (!p) return [];
      const activeDealer = dealers.find((d) => d.id === dealerId);
      const fallbackRate =
        resolveTierRate(p, activeDealer?.category) ??
        (p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice);
      const rate =
        typeof l.unitPrice === 'number' && Number.isFinite(l.unitPrice)
          ? l.unitPrice
          : (lastDealerRates[l.productId]?.unitPrice ?? fallbackRate);
      const calc = calculateLineTotals({
        quantity: l.quantity,
        unitPrice: rate,
        discountPercent: l.discountPercent,
        taxPercent: p.taxPercent,
        isGstApplicable: isGst && !isReverseCharge,
        isTaxInclusive,
      });
      return [{
        quantity: l.quantity + l.freeQuantity,
        totals: calc,
        taxPercent: isGst && !isReverseCharge ? p.taxPercent : 0,
      }];
    });
  const billDiscountBasis = voucherLineData.reduce(
    (sum, line) => sum + (isTaxInclusive ? line.totals.netAmount : line.totals.taxableAmount),
    0,
  );
  const billDiscountInput = Math.max(0, Number(billDiscountValue) || 0);
  const billDiscountAmount = Number(
    Math.min(
      billDiscountBasis,
      billDiscountType === 'PERCENT'
        ? (billDiscountBasis * Math.min(100, billDiscountInput)) / 100
        : billDiscountInput,
    ).toFixed(2),
  );
  const adjustedVoucherLines = applyBillDiscount(
    voucherLineData.map(({ totals, taxPercent }) => ({ totals, taxPercent })),
    billDiscountAmount,
    isTaxInclusive,
  );
  const voucherTotals = adjustedVoucherLines.reduce(
    (acc, totals, index) => ({
      qty: acc.qty + voucherLineData[index].quantity,
      gross: acc.gross + totals.grossAmount,
      discount: acc.discount + totals.discountAmount,
      taxable: acc.taxable + totals.taxableAmount,
      tax: acc.tax + totals.taxAmount,
      net: acc.net + totals.netAmount,
    }),
    { qty: 0, gross: 0, discount: 0, taxable: 0, tax: 0, net: 0 },
  );
  const interStateSupply = isInterStateSupply(
    businessProfile?.gstin,
    businessProfile?.state,
    dealers.find((dealer) => dealer.id === dealerId)?.gstin,
    dealers.find((dealer) => dealer.id === dealerId)?.primaryAddress?.state,
  );
  const voucherGstSplit = splitGstAmount(voucherTotals.tax, interStateSupply);

  const submitSalesVoucher = useCallback(async () => {
    setError(null);
    setSuccess(null);
    const validLines = lines
      .filter((l) => l.productId && l.quantity > 0)
      .map((l) => {
        const p = products.find((x) => x.id === l.productId);
        const activeDealer = dealers.find((d) => d.id === dealerId);
        const fallbackRate =
          resolveTierRate(p, activeDealer?.category) ??
          (p ? (p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice) : 0);
        const unitPrice =
          typeof l.unitPrice === 'number' && Number.isFinite(l.unitPrice)
            ? l.unitPrice
            : (lastDealerRates[l.productId]?.unitPrice ?? fallbackRate);
        return {
          productId: l.productId,
          quantity: l.quantity,
          freeQuantity: l.freeQuantity,
          discountPercent: l.discountPercent,
          unitPrice,
          variantLabel: enableVariantMatrix ? l.variantLabel || undefined : undefined,
          serialNumbers: enableSerialTracking ? l.serialNumbers || undefined : undefined,
          useAlternateUnit: Boolean(l.useAlternateUnit),
        };
      });
    if (!dealerId || validLines.length === 0) {
      setError('Select a Party (Dealer) and add at least one item.');
      return;
    }
    try {
      const partyName = dealers.find((d) => d.id === dealerId)?.shopName ?? 'Dealer';
      const res = await apiFetchWithOfflineQueue<{
        id: string;
        invoiceNumber: string;
        totalAmount: number;
        stockWarning?: string;
      }>(
        '/sales/invoices',
        'POST',
        {
          dealerId,
          godownId: godownId || undefined,
          salesOrderId: selectedOrderId || undefined,
          isPartialDispatch: selectedOrderId ? isPartial : false,
          isGstInvoice: isGst,
          isTaxInclusive,
          billDiscountAmount,
          invoiceDate,
          currencyCode,
          exchangeRate: Number(exchangeRate) > 0 ? Number(exchangeRate) : 1,
          couponCode: appliedCoupon?.code || undefined,
          redeemLoyaltyPoints: Number(redeemLoyaltyPoints) > 0 ? Math.floor(Number(redeemLoyaltyPoints)) : undefined,
          isReverseCharge,
          costCentreId: costCentreId || undefined,
          overrideCreditLimit,
          tdsAmount: Number(tdsAmount || 0) > 0 ? Number(tdsAmount) : undefined,
          tcsAmount: Number(tcsAmount || 0) > 0 ? Number(tcsAmount) : undefined,
          items: validLines,
        },
        `Sales Invoice (${partyName})`,
      );
      const paidVal = collectNow ? Number(collectAmount || 0) : 0;
      if (!res.queuedOffline && paidVal > 0 && res.data?.id) {
        try {
          await apiFetch('/collections', {
            method: 'POST',
            body: JSON.stringify({
              dealerId,
              amount: Math.min(paidVal, Number(res.data.totalAmount || paidVal)),
              paymentMode: collectMode,
              paymentDate: invoiceDate,
              allocations: [
                {
                  salesInvoiceId: res.data.id,
                  allocatedAmount: Math.min(paidVal, Number(res.data.totalAmount || paidVal)),
                },
              ],
              remarks: `Counter receipt against ${res.data.invoiceNumber}`,
            }),
          });
        } catch {
          // Invoice is already saved; collection can be retried cleanly
        }
      }
      setSelectedOrderId('');
      setCollectNow(false);
      setCollectAmount('');
      setTdsAmount('');
      setTcsAmount('');
      setBillDiscountValue('');
      setCouponCode('');
      setAppliedCoupon(null);
      setRedeemLoyaltyPoints('');
      setOverrideCreditLimit(false);
      setLines([{ productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 }]);
      if (res.queuedOffline) {
        setSuccess('Saved offline — invoice will sync automatically when online.');
      } else {
        setTab('invoices');
        setSuccess(
          paidVal > 0
            ? `Invoice ${res.data.invoiceNumber} created & ₹${paidVal.toFixed(0)} (${collectMode}) received.${res.data.stockWarning ? ` ⚠ ${res.data.stockWarning}` : ''}`
            : `Invoice ${res.data.invoiceNumber} created, stock updated & ready for dispatch.${res.data.stockWarning ? ` ⚠ ${res.data.stockWarning}` : ''}`,
        );
        if (res.data?.id) {
          setDelivMode('STAFF_DELIVERY');
          setDelivStaffId(staffList[0]?.id ?? '');
          setDelivStatus(staffList[0]?.id ? 'ASSIGNED' : 'PENDING_DELIVERY');
          setDelivTransport('');
          setDelivTracking('');
          setDelivReceiver(partyName);
          setDelivRemarks('');
          setDeliveryModal({
            invoiceId: res.data.id,
            invoiceNumber: res.data.invoiceNumber,
            dealerName: partyName,
            totalAmount: Number(res.data.totalAmount || 0),
          });
        }
        await loadAll();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create sales voucher');
    }
  }, [
    lines,
    dealerId,
    godownId,
    selectedOrderId,
    isPartial,
    isGst,
    isTaxInclusive,
    billDiscountAmount,
    invoiceDate,
    collectNow,
    collectMode,
    collectAmount,
    dealers,
    products,
    lastDealerRates,
    staffList,
    loadAll,
  ]);

  useEffect(() => {
    if (tab !== 'create') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void submitSalesVoucher();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, submitSalesVoucher]);

  function populateReturnFromInvoice(inv: SalesInvoice) {
    setRetDealerId(inv.dealer.id);
    setRetInvoiceId(inv.id);
    setRetGodownId(inv.godownId || godownId);
    setRetLumpSumMode(false);
    setRetLines(
      inv.items.map((it) => {
        const alreadyRet = inv.returnedByProduct?.[it.productId] ?? {
          quantity: 0,
          freeQuantity: 0,
        };
        return {
          productId: it.productId,
          productName: it.product.name,
          sku: it.product.sku,
          invoicedQty: it.quantity,
          invoicedFreeQty: it.freeQuantity,
          alreadyReturnedQty: alreadyRet.quantity,
          alreadyReturnedFreeQty: alreadyRet.freeQuantity,
          unitNetPerQty: it.quantity > 0 ? it.totalAmount / it.quantity : it.unitPrice,
          quantity: 0,
          freeQuantity: 0,
          batchNumber: '',
          restock: true,
        };
      }),
    );
  }

  function startInvoiceReturn(inv: SalesInvoice) {
    setError(null);
    setSuccess(null);
    setPrintInvoice(null);
    populateReturnFromInvoice(inv);
    setTab('returns');
  }

  const returnCalculatedTotal = useMemo(() => {
    if (retLumpSumMode) return Number(retAmount) || 0;
    return retLines.reduce((sum, rl) => {
      if (!rl.productId || rl.quantity <= 0) return sum;
      if (rl.unitNetPerQty !== undefined) {
        return sum + rl.unitNetPerQty * rl.quantity;
      }
      const p = products.find((x) => x.id === rl.productId);
      if (!p) return sum;
      const rate = p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice;
      const calc = calculateLineTotals({
        quantity: rl.quantity,
        unitPrice: rate,
        discountPercent: 0,
        taxPercent: p.taxPercent,
        isGstApplicable: true,
      });
      return sum + calc.netAmount;
    }, 0);
  }, [retLumpSumMode, retAmount, retLines, products]);

  const handleCreateReturn = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      setError(null);
      setSuccess(null);

      if (!retDealerId) {
        setError('Select a Party (Dealer) for goods return.');
        return;
      }

      try {
        if (retLumpSumMode) {
          const amt = Number(retAmount);
          if (!(amt > 0)) {
            setError('Enter a valid credit note amount > 0.');
            return;
          }
          await apiFetch('/sales/returns', {
            method: 'POST',
            body: JSON.stringify({
              dealerId: retDealerId,
              salesInvoiceId: retInvoiceId || undefined,
              godownId: retGodownId || undefined,
              returnDate: retDate,
              totalAmount: amt,
              reason: retReason || undefined,
            }),
          });
        } else {
          const validItems = retLines.filter(
            (l) => l.productId && (l.quantity > 0 || l.freeQuantity > 0),
          );
          if (validItems.length === 0) {
            setError('Enter return quantity (> 0) for at least one item.');
            return;
          }
          await apiFetch('/sales/returns', {
            method: 'POST',
            body: JSON.stringify({
              dealerId: retDealerId,
              salesInvoiceId: retInvoiceId || undefined,
              godownId: retGodownId || undefined,
              returnDate: retDate,
              reason: retReason || undefined,
              items: validItems.map((l) => ({
                productId: l.productId,
                godownId: retGodownId || undefined,
                batchNumber: l.batchNumber.trim() || undefined,
                quantity: l.quantity,
                freeQuantity: l.freeQuantity,
                restock: l.restock,
              })),
            }),
          });
        }

        setRetAmount('');
        setRetReason('');
        setRetInvoiceId('');
        setRetLines([{ productId: '', quantity: 1, freeQuantity: 0, batchNumber: '', restock: true }]);
        setSuccess('Goods return & Credit Note posted; stock and dealer ledger updated.');
        await loadAll();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to record sales return');
      }
    },
    [
      retDealerId,
      retLumpSumMode,
      retAmount,
      retInvoiceId,
      retGodownId,
      retDate,
      retReason,
      retLines,
      loadAll,
    ],
  );

  useEffect(() => {
    if (tab !== 'returns') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleCreateReturn();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, handleCreateReturn]);

  function shareWhatsAppPdf(inv: SalesInvoice) {
    void whatsappInvoicePdf(
      inv,
      businessProfile ?? {
        name: user?.business.name ?? 'D.G.Yard One',
        tagline: user?.business.tagline ?? null,
      },
    );
  }

  const selectedDealer = dealers.find((d) => d.id === dealerId);

  return (
    <ErpShell
      title="Sales & Billing"
      subtitle="Create bills, receive payments & manage returns"
    >
      <div className="mb-4 flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1 w-fit print:hidden">
        {[
          { key: 'create' as const, label: '+ New Sales Bill' },
          { key: 'invoices' as const, label: `Invoices (${invoices.length})` },
          { key: 'returns' as const, label: `Returns (${returnsList.length})` },
          { key: 'recurring' as const, label: `Recurring Bills (${recurringList.length})` },
          { key: 'coupons' as const, label: `Coupons (${couponsList.length})` },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setPrintInvoice(null);
              setPrintReturn(null);
              setTab(t.key);
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
              tab === t.key ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 print:hidden">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700 print:hidden">
          {success}
        </div>
      )}

      {tab === 'create' && (
        <form
          onKeyDown={handleTallyEnter}
          onSubmit={(e) => {
            e.preventDefault();
            void submitSalesVoucher();
          }}
          className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-visible"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-slate-200 bg-slate-50/90 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white">
                Sales Invoice
              </span>
              <span className="font-medium text-slate-500">Invoice # Auto-generated</span>
            </div>
            <ShortcutsHelpButton />
          </div>

          <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-white p-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">
                Customer / Dealer *
              </label>
              <div className="mt-1">
                <TallyCombobox
                  required
                  options={dealerOptions}
                  value={dealerId}
                  onChange={setDealerId}
                  placeholder="Search dealer name or mobile..."
                  createLabel="New Dealer"
                  onQuickCreate={(q) => setDealerModal({ shopName: q, name: q })}
                  onQuickEdit={(id) => {
                    const d = dealers.find((x) => x.id === id);
                    if (d) {
                      setDealerModal({
                        id: d.id,
                        shopName: d.shopName,
                        name: d.name,
                        mobile: d.mobile,
                        gstin: d.gstin,
                      });
                    }
                  }}
                />
              </div>
              {selectedDealer && (
                <div className="mt-1 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-3 font-semibold text-amber-700">
                    <span>Due Balance: ₹{Number(selectedDealer.outstanding ?? 0).toFixed(2)}</span>
                    {(selectedDealer.loyaltyPoints ?? 0) > 0 && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">
                        {selectedDealer.loyaltyPoints} Loyalty Pts
                      </span>
                    )}
                  </div>
                  {(selectedDealer.creditLimit ?? 0) > 0 && (() => {
                    const limit = Number(selectedDealer.creditLimit ?? 0);
                    const projected = Number(selectedDealer.outstanding ?? 0) + voucherTotals.net;
                    const exceeded = projected > limit;
                    return (
                      <div
                        className={`rounded-lg border px-2 py-1 text-[11px] ${
                          exceeded
                            ? 'border-rose-200 bg-rose-50 text-rose-800'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        Credit Limit: ₹{limit.toFixed(0)} • Projected: ₹{projected.toFixed(0)}
                        {exceeded && ` (${creditLimitMode === 'BLOCK' ? 'BLOCKED' : 'OVER LIMIT'})`}
                        {exceeded && user?.permissions.includes(PERMISSIONS.CREDIT_LIMIT_APPROVE) && (
                          <label className="ml-2 inline-flex items-center gap-1 font-bold">
                            <input
                              type="checkbox"
                              checked={overrideCreditLimit}
                              onChange={(e) => setOverrideCreditLimit(e.target.checked)}
                            />
                            Override
                          </label>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Link Approved Order
              </label>
              <div className="mt-1">
                <TallyCombobox
                  options={orderOptions}
                  value={selectedOrderId}
                  onChange={handleSelectOrder}
                  placeholder="Direct Sale or Order #..."
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Date *
                </label>
                <input
                  type="date"
                  required
                  data-tally-field="true"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Godown
                </label>
                <div className="mt-1">
                  <TallyCombobox
                    options={godownOptions}
                    value={godownId}
                    onChange={setGodownId}
                    placeholder="Godown..."
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-4 py-2 text-xs bg-white">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input type="checkbox" checked={isGst} onChange={(e) => setIsGst(e.target.checked)} />
                <span>GST Tax Invoice</span>
              </label>
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isTaxInclusive}
                  onChange={(e) => setIsTaxInclusive(e.target.checked)}
                />
                <span>Prices include GST</span>
              </label>
              <button
                type="button"
                onClick={() => setShowMoreOptions((p) => !p)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-50"
              >
                {showMoreOptions ? 'Hide Extra Options' : '+ More Options'}
              </button>
              {(showMoreOptions ||
                isReverseCharge ||
                currencyCode !== 'INR' ||
                Boolean(costCentreId)) && (
                <>
                  <label className="flex items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={isReverseCharge}
                      onChange={(e) => setIsReverseCharge(e.target.checked)}
                    />
                    <span>Reverse Charge</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={currencyCode}
                      onChange={(e) => {
                        const code = e.target.value;
                        setCurrencyCode(code);
                        if (code === 'INR') setExchangeRate('1');
                      }}
                      className="rounded border border-slate-300 bg-white px-2 py-1 font-semibold"
                    >
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                    {currencyCode !== 'INR' && (
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={exchangeRate}
                        onChange={(e) => setExchangeRate(e.target.value)}
                        placeholder="Rate to INR"
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-right"
                        title="1 Foreign Unit = ₹"
                      />
                    )}
                  </div>
                  {costCentres.length > 0 && (
                    <select
                      value={costCentreId}
                      onChange={(e) => setCostCentreId(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700"
                    >
                      <option value="">Department (Optional)</option>
                      {costCentres.map((cc) => (
                        <option key={cc.id} value={cc.id}>
                          {cc.code} — {cc.name}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              )}
              {selectedOrderId && (
                <label className="flex items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={isPartial}
                    onChange={(e) => setIsPartial(e.target.checked)}
                  />
                  <span>Partial Dispatch</span>
                </label>
              )}
            </div>
            <div className="w-full sm:w-96">
              <TallyCombobox
                options={productOptions}
                value=""
                resetOnSelect
                onChange={(val) => quickAddSalesProduct(val)}
                placeholder="Search item, SKU or barcode..."
              />
            </div>
          </div>

          <div className="overflow-x-visible">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2 w-8">#</th>
                  <th className="px-2 py-2 min-w-[260px]">Product Item</th>
                  {enableVariantMatrix && <th className="px-2 py-2 w-28">Size / Variant</th>}
                  {enableSerialTracking && <th className="px-2 py-2 w-36">IMEI / Serial No.</th>}
                  <th className="px-2 py-2 w-20 text-right">Qty</th>
                  <th className="px-2 py-2 w-16 text-right">Free</th>
                  <th className="px-2 py-2 w-24 text-right">Rate ₹</th>
                  <th className="px-2 py-2 w-16 text-right">Disc%</th>
                  <th className="px-2 py-2 w-16 text-right">GST%</th>
                  <th className="px-2 py-2 w-28 text-right">Amount ₹</th>
                  <th className="px-2 py-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line, idx) => {
                  const p = products.find((x) => x.id === line.productId);
                  const activeDealer = dealers.find((d) => d.id === dealerId);
                  const fallbackRate =
                    resolveTierRate(p, activeDealer?.category) ??
                    (p ? (p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice) : 0);
                  const lastPartyRate = line.productId ? lastDealerRates[line.productId] : undefined;
                  const rate =
                    typeof line.unitPrice === 'number' && Number.isFinite(line.unitPrice)
                      ? line.unitPrice
                      : (lastPartyRate?.unitPrice ?? fallbackRate);
                  const calc = p
                    ? calculateLineTotals({
                        quantity: line.quantity,
                        unitPrice: rate,
                        discountPercent: line.discountPercent,
                        taxPercent: p.taxPercent,
                        isGstApplicable: isGst && !isReverseCharge,
                        isTaxInclusive,
                      })
                    : null;
                  return (
                    <tr key={idx} className="hover:bg-emerald-50/30">
                      <td className="px-2 py-1.5 text-slate-500">{idx + 1}</td>
                      <td className="px-2 py-1.5">
                        <TallyCombobox
                          required={!lines.some((l) => l.productId) && idx === 0}
                          options={productOptions}
                          value={line.productId}
                          onChange={(val) => {
                            const resolved = val
                              ? resolveSalesDefaultRate(val)
                              : { unitPrice: undefined, discountPercent: 0 };
                            const copy = [...lines];
                            copy[idx] = {
                              ...copy[idx],
                              productId: val,
                              unitPrice: resolved.unitPrice,
                              discountPercent: resolved.discountPercent,
                              customRate: false,
                            };
                            if (val && idx === copy.length - 1) {
                              copy.push({ productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 });
                            }
                            setLines(copy);
                          }}
                          placeholder="Type product name or SKU..."
                          createLabel="New Item"
                          onQuickCreate={(q) =>
                            setProductModal({ rowIdx: idx, initial: { name: q } })
                          }
                          onQuickEdit={(id) => {
                            const prod = products.find((x) => x.id === id);
                            if (prod) {
                              setProductModal({
                                rowIdx: idx,
                                initial: {
                                  id: prod.id,
                                  name: prod.name,
                                  sku: prod.sku,
                                  hsnCode: prod.hsnCode,
                                  sacCode: prod.sacCode,
                                  isService: prod.isService,
                                  purchasePrice: prod.purchasePrice,
                                  dealerPrice: prod.dealerPrice,
                                  sellingPrice: prod.sellingPrice,
                                  taxPercent: prod.taxPercent,
                                },
                              });
                            }
                          }}
                        />
                      </td>
                      {enableVariantMatrix && (
                        <td className="px-2 py-1.5">
                          <input
                            data-tally-field="true"
                            value={line.variantLabel ?? ''}
                            onChange={(e) => {
                              const copy = [...lines];
                              copy[idx] = { ...copy[idx], variantLabel: e.target.value };
                              setLines(copy);
                            }}
                            placeholder="Size / Color"
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                        </td>
                      )}
                      {enableSerialTracking && (
                        <td className="px-2 py-1.5">
                          <input
                            data-tally-field="true"
                            value={line.serialNumbers ?? ''}
                            onChange={(e) => {
                              const copy = [...lines];
                              copy[idx] = { ...copy[idx], serialNumbers: e.target.value };
                              setLines(copy);
                            }}
                            placeholder="Serial / IMEI..."
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                        </td>
                      )}
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            data-tally-field="true"
                            value={line.quantity}
                            onChange={(e) => {
                              const copy = [...lines];
                              copy[idx] = {
                                ...copy[idx],
                                quantity: Math.max(1, Number(e.target.value) || 1),
                              };
                              setLines(copy);
                            }}
                            className="w-16 rounded border border-slate-300 px-2 py-1 text-right"
                          />
                          {p?.secondaryUnitName && (p.unitConversionRate ?? 1) > 1 && (
                            <select
                              value={line.useAlternateUnit ? 'ALT' : 'BASE'}
                              onChange={(e) => {
                                const useAlt = e.target.value === 'ALT';
                                const factor = p.unitConversionRate ?? 1;
                                const copy = [...lines];
                                const curBase = line.unitPrice ?? fallbackRate;
                                copy[idx] = {
                                  ...copy[idx],
                                  useAlternateUnit: useAlt,
                                  unitPrice: useAlt
                                    ? Number(((line.useAlternateUnit ? curBase : curBase * factor)).toFixed(2))
                                    : Number(((line.useAlternateUnit ? curBase / factor : curBase)).toFixed(2)),
                                  customRate: true,
                                };
                                setLines(copy);
                              }}
                              className="rounded border border-indigo-200 bg-indigo-50 px-1 py-1 text-[10px] font-semibold text-indigo-700"
                            >
                              <option value="BASE">Pcs</option>
                              <option value="ALT">{p.secondaryUnitName} (×{p.unitConversionRate})</option>
                            </select>
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          data-tally-field="true"
                          value={line.freeQuantity}
                          onChange={(e) => {
                            const copy = [...lines];
                            copy[idx] = {
                              ...copy[idx],
                              freeQuantity: Math.max(0, Number(e.target.value) || 0),
                            };
                            setLines(copy);
                          }}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          disabled={!p}
                          data-tally-field="true"
                          value={p ? rate : ''}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            const copy = [...lines];
                            copy[idx] = {
                              ...copy[idx],
                              unitPrice: val,
                              customRate: true,
                            };
                            setLines(copy);
                          }}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-right disabled:bg-slate-50"
                        />
                        {lastPartyRate && (
                          <div className="mt-0.5 text-right text-[10px] font-semibold text-indigo-600">
                            Last: ₹{lastPartyRate.unitPrice.toFixed(2)} ({lastPartyRate.invoiceNumber})
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          data-tally-field="true"
                          value={line.discountPercent}
                          onChange={(e) => {
                            const copy = [...lines];
                            copy[idx] = {
                              ...copy[idx],
                              discountPercent: Math.min(
                                100,
                                Math.max(0, Number(e.target.value) || 0),
                              ),
                            };
                            setLines(copy);
                          }}
                          className="w-full rounded border border-slate-300 px-1.5 py-1 text-right"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-600">
                        {p ? `${isGst ? p.taxPercent : 0}%` : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold text-slate-900">
                        {calc ? `₹${calc.netAmount.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-rose-600 hover:underline"
                          >
                            ×
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-b-2xl border-t border-slate-200 bg-slate-50/90 px-4 py-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 },
                  ])
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
              >
                + Add Row
              </button>

              <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={collectNow}
                  onChange={(e) => {
                    setCollectNow(e.target.checked);
                    if (e.target.checked && !collectAmount && voucherTotals.net > 0) {
                      setCollectAmount(voucherTotals.net.toFixed(2));
                    }
                  }}
                />
                <span>Receive Payment Now</span>
              </label>

              {collectNow && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={collectMode}
                    onChange={(e) => setCollectMode(e.target.value as any)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="NEFT_RTGS">Bank</option>
                    <option value="CHEQUE">Cheque</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={collectAmount}
                    onChange={(e) => setCollectAmount(e.target.value)}
                    placeholder="₹ Amount"
                    className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right text-xs font-semibold"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              {(showMoreOptions ||
                Boolean(appliedCoupon) ||
                Number(redeemLoyaltyPoints) > 0 ||
                Number(tdsAmount) > 0 ||
                Number(tcsAmount) > 0) && (
                <>
                  <div className="flex items-center gap-1">
                    <input
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="Coupon"
                      className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-xs uppercase"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!couponCode.trim()) return;
                        setError(null);
                        try {
                          const res = await apiFetch<{ code: string; discountAmount: number }>(
                            '/sales/coupons/validate',
                            {
                              method: 'POST',
                              body: JSON.stringify({
                                code: couponCode,
                                billSubtotal: voucherTotals.gross,
                              }),
                            },
                          );
                          setAppliedCoupon(res);
                        } catch (err) {
                          setAppliedCoupon(null);
                          setError(err instanceof Error ? err.message : 'Invalid coupon');
                        }
                      }}
                      className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1 font-semibold text-indigo-700"
                    >
                      Apply
                    </button>
                  </div>
                  {selectedDealer && (selectedDealer.loyaltyPoints ?? 0) > 0 && (
                    <input
                      type="number"
                      min={0}
                      max={selectedDealer.loyaltyPoints}
                      value={redeemLoyaltyPoints}
                      onChange={(e) => setRedeemLoyaltyPoints(e.target.value)}
                      placeholder={`Pts (${selectedDealer.loyaltyPoints})`}
                      className="w-24 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs"
                      title={`Redeem Loyalty Points (1 pt = ₹${loyaltyRedeemValue})`}
                    />
                  )}
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">TDS ₹</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={tdsAmount}
                      onChange={(e) => setTdsAmount(e.target.value)}
                      placeholder="0"
                      className="w-16 rounded border border-slate-300 bg-white px-1.5 py-1 text-right text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">TCS ₹</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={tcsAmount}
                      onChange={(e) => setTcsAmount(e.target.value)}
                      placeholder="0"
                      className="w-16 rounded border border-slate-300 bg-white px-1.5 py-1 text-right text-xs"
                    />
                  </div>
                </>
              )}
              <span>Qty: <strong>{voucherTotals.qty}</strong></span>
              <span className="flex items-center gap-1">
                Bill Discount
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  max={billDiscountType === 'PERCENT' ? 100 : undefined}
                  value={billDiscountValue}
                  onChange={(e) => setBillDiscountValue(e.target.value)}
                  className="w-20 rounded border border-slate-300 bg-white px-1.5 py-1 text-right"
                  aria-label="Overall bill discount"
                />
                <select
                  value={billDiscountType}
                  onChange={(e) => setBillDiscountType(e.target.value as 'PERCENT' | 'FLAT')}
                  className="rounded border border-slate-300 bg-white px-1.5 py-1"
                  aria-label="Bill discount type"
                >
                  <option value="PERCENT">%</option>
                  <option value="FLAT">₹</option>
                </select>
              </span>
              <span>Taxable: <strong>₹{voucherTotals.taxable.toFixed(2)}</strong></span>
              <span>
                {interStateSupply
                  ? `IGST ₹${voucherGstSplit.igstAmount.toFixed(2)}`
                  : `CGST ₹${voucherGstSplit.cgstAmount.toFixed(2)} • SGST ₹${voucherGstSplit.sgstAmount.toFixed(2)}`}
              </span>
              {(() => {
                const couponDisc = appliedCoupon?.discountAmount ?? 0;
                const loyaltyDisc = (Number(redeemLoyaltyPoints) || 0) * loyaltyRedeemValue;
                const finalNet = Math.max(
                  0,
                  voucherTotals.net -
                    (Number(tdsAmount) || 0) +
                    (Number(tcsAmount) || 0) -
                    couponDisc -
                    loyaltyDisc,
                );
                const fxRate = Number(exchangeRate) || 1;
                return (
                  <span className="text-base font-bold text-slate-900">
                    Total: ₹{finalNet.toFixed(2)}
                    {currencyCode !== 'INR' && fxRate > 0 && (
                      <span className="ml-1.5 text-xs font-semibold text-indigo-700">
                        ({currencyCode} {(finalNet / fxRate).toFixed(2)})
                      </span>
                    )}
                  </span>
                );
              })()}
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                Save Invoice
              </button>
            </div>
          </div>
        </form>
      )}

      {tab === 'invoices' && !printInvoice && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Dealer</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Share / Print</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {inv.invoiceNumber}
                    {inv.salesOrder && (
                      <div className="text-[11px] text-slate-500">
                        Order: {inv.salesOrder.orderNumber}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{inv.dealer?.shopName ?? 'Customer'}</div>
                    <div className="text-xs text-slate-500">{inv.dealer?.mobile ?? ''}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {new Date(inv.invoiceDate).toLocaleDateString('en-IN')}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">
                    ₹{Number(inv.totalAmount ?? 0).toFixed(2)}
                    {(inv.returnedAmount ?? 0) > 0 && (
                      <div className="text-[11px] font-medium text-rose-700">
                        Ret: -₹{Number(inv.returnedAmount ?? 0).toFixed(2)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-emerald-700">
                    ₹{Number(inv.paidAmount ?? 0).toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-amber-700">
                    ₹{Number(inv.balanceAmount ?? 0).toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-xs font-medium">{inv.status}</td>
                  <td className="px-4 py-3 text-right space-x-2 text-xs whitespace-nowrap">
                    {inv.status !== 'CANCELLED' && (
                      <button
                        type="button"
                        onClick={() => startInvoiceReturn(inv)}
                        className="font-semibold text-rose-700 hover:underline"
                      >
                        Goods Return
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPrintInvoice(inv)}
                      className="font-medium text-blue-600 hover:underline"
                    >
                      Print / PDF
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const anyInv = inv as any;
                        setEinvoiceModal({
                          invoiceId: inv.id,
                          invoiceNumber: inv.invoiceNumber,
                          irn: anyInv.irn || '',
                          ackNumber: anyInv.ackNumber || '',
                          ewayBillNumber: anyInv.ewayBillNumber || '',
                          nicPayload: null,
                          loading: true,
                        });
                        try {
                          const res = await apiFetch<{ nicPayload: Record<string, unknown> }>(
                            `/sales/invoices/${inv.id}/einvoice`,
                            { method: 'POST', body: JSON.stringify({}) },
                          );
                          setEinvoiceModal((prev) =>
                            prev ? { ...prev, nicPayload: res.nicPayload, loading: false } : null,
                          );
                        } catch {
                          setEinvoiceModal((prev) => (prev ? { ...prev, loading: false } : null));
                        }
                      }}
                      className="font-medium text-indigo-700 hover:underline"
                    >
                      E-Invoice / E-Way
                    </button>
                    <button
                      type="button"
                      onClick={() => shareWhatsAppPdf(inv)}
                      className="font-medium text-emerald-700 hover:underline"
                    >
                      WhatsApp PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void emailInvoicePdf(
                          inv,
                          businessProfile ?? {
                            name: user?.business.name ?? 'D.G.Yard One',
                            tagline: user?.business.tagline ?? null,
                          },
                        )
                      }
                      className="font-medium text-indigo-700 hover:underline"
                    >
                      Email PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {printInvoice && (
        <InvoicePrintView
          invoice={printInvoice}
          business={
            businessProfile ?? {
              name: user?.business.name ?? 'D.G.Yard One',
              tagline: user?.business.tagline ?? null,
            }
          }
          onBack={() => setPrintInvoice(null)}
          onGoodsReturn={() => startInvoiceReturn(printInvoice)}
        />
      )}

      {tab === 'returns' && printReturn && (
        <VoucherPrintView
          business={businessProfile ?? { name: 'Authorized Company' }}
          voucher={{
            docCategory: 'SALES_RETURN',
            docHeading: 'GOODS RETURN / CREDIT NOTE',
            docNumber: printReturn.returnNumber,
            docDate: printReturn.returnDate,
            extraMeta: [
              ...(printReturn.creditNotes.length > 0
                ? [
                    {
                      label: 'Credit Note',
                      value: printReturn.creditNotes.map((c) => c.noteNumber).join(', '),
                    },
                  ]
                : []),
              ...(printReturn.salesInvoice?.invoiceNumber
                ? [{ label: 'Against Invoice', value: printReturn.salesInvoice.invoiceNumber }]
                : []),
            ],
            partyLabel: 'Returned By (Party)',
            partyName: printReturn.dealer.shopName,
            items:
              printReturn.items && printReturn.items.length > 0
                ? printReturn.items.map((it) => ({
                    id: it.id,
                    name: it.product.name,
                    sublabel: `SKU: ${it.product.sku} • ${it.restock ? 'Restocked' : 'Damaged/No Stock'}`,
                    quantity: it.quantity,
                    freeQuantity: it.freeQuantity,
                    unitPrice: it.quantity > 0 ? it.totalAmount / it.quantity : 0,
                    totalAmount: it.totalAmount,
                  }))
                : [
                    {
                      id: printReturn.id,
                      name: printReturn.reason || 'Lump-Sum Goods Return / Credit Adjustment',
                      quantity: 1,
                      unitPrice: printReturn.totalAmount,
                      totalAmount: printReturn.totalAmount,
                    },
                  ],
            totalAmount: printReturn.totalAmount,
            notesLabel: 'Return Reason & Remarks',
            notesText: printReturn.reason || businessProfile?.invoiceFooterNote || undefined,
            showReceiverSignature: true,
          }}
          onClose={() => setPrintReturn(null)}
        />
      )}

      {tab === 'returns' && !printReturn && (
        <div className="space-y-6">
          <form
            onKeyDown={handleTallyEnter}
            onSubmit={handleCreateReturn}
            className="rounded-xl border-2 border-slate-300 bg-white shadow-sm overflow-visible"
          >
            <div className="flex flex-wrap items-center justify-between rounded-t-lg bg-slate-800 px-4 py-2 text-xs text-white">
              <div className="flex items-center gap-3">
                <span className="rounded bg-rose-300 px-2 py-0.5 font-bold text-slate-900">
                  GOODS RETURN / CREDIT NOTE
                </span>
                <span>Type to search • Enter: Next • Ctrl+S: Post Return</span>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={retLumpSumMode}
                  onChange={(e) => setRetLumpSumMode(e.target.checked)}
                />
                Lump-Sum Credit (No Item Restock)
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:grid-cols-5">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Party (Dealer) *
                </label>
                <div className="mt-1">
                  <TallyCombobox
                    required
                    options={dealerOptions}
                    value={retDealerId}
                    onChange={(val) => {
                      setRetDealerId(val);
                      if (retInvoiceId) {
                        const inv = invoices.find((i) => i.id === retInvoiceId);
                        if (inv && inv.dealer.id !== val) {
                          setRetInvoiceId('');
                        }
                      }
                    }}
                    placeholder="Type dealer..."
                    createLabel="New Dealer"
                    onQuickCreate={(q) => setDealerModal({ shopName: q, name: q })}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Against Invoice (Optional)
                </label>
                <select
                  data-tally-field="true"
                  value={retInvoiceId}
                  onChange={(e) => {
                    const invId = e.target.value;
                    setRetInvoiceId(invId);
                    if (invId) {
                      const inv = invoices.find((i) => i.id === invId);
                      if (inv) populateReturnFromInvoice(inv);
                    } else {
                      setRetLines([
                        {
                          productId: '',
                          quantity: 1,
                          freeQuantity: 0,
                          batchNumber: '',
                          restock: true,
                        },
                      ]);
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                >
                  <option value="">-- Direct Return (No Invoice) --</option>
                  {invoices
                    .filter((i) => i.status !== 'CANCELLED' && (!retDealerId || i.dealer.id === retDealerId))
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.invoiceNumber} (₹{i.totalAmount.toFixed(0)})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Return Godown
                </label>
                <div className="mt-1">
                  <TallyCombobox
                    options={godownOptions}
                    value={retGodownId}
                    onChange={setRetGodownId}
                    placeholder="Select Godown..."
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Return Date *
                </label>
                <input
                  type="date"
                  required
                  data-tally-field="true"
                  value={retDate}
                  onChange={(e) => setRetDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Return Reason
                </label>
                <input
                  data-tally-field="true"
                  value={retReason}
                  onChange={(e) => setRetReason(e.target.value)}
                  placeholder="Damaged / Expired / Excess..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
            </div>

            {retLumpSumMode ? (
              <div className="p-4 flex flex-wrap items-end gap-4">
                <div className="w-64">
                  <label className="block text-[11px] font-semibold uppercase text-slate-600">
                    Credit Note Amount ₹ *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    data-tally-field="true"
                    value={retAmount}
                    onChange={(e) => setRetAmount(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
            ) : (
              <div className="overflow-visible">
                {retInvoiceId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-4 py-2 text-xs text-amber-900 border-b border-amber-200">
                    <span>
                      Loaded items from invoice. Enter quantity to return (0 skips line).
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setRetLines((prev) =>
                            prev.map((l) => ({
                              ...l,
                              quantity: Math.max(
                                0,
                                (l.invoicedQty ?? l.quantity) - (l.alreadyReturnedQty ?? 0),
                              ),
                              freeQuantity: Math.max(
                                0,
                                (l.invoicedFreeQty ?? 0) - (l.alreadyReturnedFreeQty ?? 0),
                              ),
                            })),
                          )
                        }
                        className="rounded border border-amber-400 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        Return Full Remaining Qty
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRetLines((prev) =>
                            prev.map((l) => ({ ...l, quantity: 0, freeQuantity: 0 })),
                          )
                        }
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-100"
                      >
                        Clear Qty
                      </button>
                    </div>
                  </div>
                )}

                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-100 text-left font-semibold uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2 w-8">#</th>
                      <th className="px-3 py-2">Product Item</th>
                      {retInvoiceId && (
                        <th className="px-3 py-2 text-right">Invoiced / Rem</th>
                      )}
                      <th className="px-3 py-2 w-24 text-right">Return Qty</th>
                      <th className="px-3 py-2 w-20 text-right">Free Qty</th>
                      {enableBatchNumber && <th className="px-3 py-2 w-28">Batch No</th>}
                      <th className="px-3 py-2 w-28 text-center">Restock?</th>
                      <th className="px-3 py-2 w-28 text-right">Credit ₹</th>
                      {!retInvoiceId && <th className="px-2 py-2 w-8"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {retLines.map((rl, idx) => {
                      const prod = products.find((x) => x.id === rl.productId);
                      const maxRem =
                        rl.invoicedQty !== undefined
                          ? Math.max(0, rl.invoicedQty - (rl.alreadyReturnedQty ?? 0))
                          : undefined;
                      const maxRemFree =
                        rl.invoicedFreeQty !== undefined
                          ? Math.max(0, rl.invoicedFreeQty - (rl.alreadyReturnedFreeQty ?? 0))
                          : undefined;
                      let lineCredit = 0;
                      if (rl.productId && rl.quantity > 0) {
                        if (rl.unitNetPerQty !== undefined) {
                          lineCredit = rl.unitNetPerQty * rl.quantity;
                        } else if (prod) {
                          const rate =
                            prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice;
                          lineCredit = calculateLineTotals({
                            quantity: rl.quantity,
                            unitPrice: rate,
                            discountPercent: 0,
                            taxPercent: prod.taxPercent,
                            isGstApplicable: true,
                          }).netAmount;
                        }
                      }

                      return (
                        <tr key={idx}>
                          <td className="px-3 py-1.5 text-slate-400">{idx + 1}</td>
                          <td className="px-3 py-1.5">
                            {retInvoiceId ? (
                              <div>
                                <div className="font-medium text-slate-900">
                                  {rl.productName ?? prod?.name}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {rl.sku ?? prod?.sku}
                                </div>
                              </div>
                            ) : (
                              <TallyCombobox
                                options={productOptions}
                                value={rl.productId}
                                onChange={(val) =>
                                  setRetLines((prev) => {
                                    const copy = [...prev];
                                    copy[idx] = { ...copy[idx], productId: val };
                                    return copy;
                                  })
                                }
                                placeholder="Type returned product..."
                              />
                            )}
                          </td>
                          {retInvoiceId && (
                            <td className="px-3 py-1.5 text-right text-slate-600">
                              {rl.invoicedQty} /{' '}
                              <span className="font-semibold text-blue-700">{maxRem}</span>
                              {(rl.alreadyReturnedQty ?? 0) > 0 && (
                                <div className="text-[10px] text-rose-600">
                                  ({rl.alreadyReturnedQty} already ret)
                                </div>
                              )}
                            </td>
                          )}
                          <td className="px-3 py-1.5">
                            <input
                              type="number"
                              min={0}
                              max={maxRem}
                              data-tally-field="true"
                              value={rl.quantity}
                              onChange={(e) => {
                                const raw = Math.max(0, Number(e.target.value) || 0);
                                const val = maxRem !== undefined ? Math.min(maxRem, raw) : raw;
                                setRetLines((prev) => {
                                  const copy = [...prev];
                                  copy[idx] = { ...copy[idx], quantity: val };
                                  return copy;
                                });
                              }}
                              className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="number"
                              min={0}
                              max={maxRemFree}
                              data-tally-field="true"
                              value={rl.freeQuantity}
                              onChange={(e) => {
                                const raw = Math.max(0, Number(e.target.value) || 0);
                                const val =
                                  maxRemFree !== undefined ? Math.min(maxRemFree, raw) : raw;
                                setRetLines((prev) => {
                                  const copy = [...prev];
                                  copy[idx] = { ...copy[idx], freeQuantity: val };
                                  return copy;
                                });
                              }}
                              className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                            />
                          </td>
                          {enableBatchNumber && (
                            <td className="px-3 py-1.5">
                              <input
                                data-tally-field="true"
                                value={rl.batchNumber}
                                onChange={(e) =>
                                  setRetLines((prev) => {
                                    const copy = [...prev];
                                    copy[idx] = { ...copy[idx], batchNumber: e.target.value };
                                    return copy;
                                  })
                                }
                                placeholder="Auto/Batch"
                                className="w-full rounded border border-slate-300 px-2 py-1"
                              />
                            </td>
                          )}
                          <td className="px-3 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={rl.restock}
                              onChange={(e) =>
                                setRetLines((prev) => {
                                  const copy = [...prev];
                                  copy[idx] = { ...copy[idx], restock: e.target.checked };
                                  return copy;
                                })
                              }
                              title="Uncheck if damaged/expired and should NOT be added back to sellable stock"
                            />
                          </td>
                          <td className="px-3 py-1.5 text-right font-semibold text-slate-900">
                            ₹{lineCredit.toFixed(2)}
                          </td>
                          {!retInvoiceId && (
                            <td className="px-2 py-1.5 text-right">
                              {retLines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRetLines((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-rose-600 hover:underline"
                                >
                                  ×
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-b-lg border-t border-slate-200 bg-slate-50 px-4 py-3">
              <div>
                {!retLumpSumMode && !retInvoiceId && (
                  <button
                    type="button"
                    onClick={() =>
                      setRetLines((prev) => [
                        ...prev,
                        {
                          productId: '',
                          quantity: 1,
                          freeQuantity: 0,
                          batchNumber: '',
                          restock: true,
                        },
                      ])
                    }
                    className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    + Add Return Item
                  </button>
                )}
              </div>

              <div className="flex items-center gap-4">
                <span className="text-base font-bold text-slate-900">
                  Credit Total: ₹{returnCalculatedTotal.toFixed(2)}
                </span>
                <button
                  type="submit"
                  className="rounded-lg bg-rose-600 px-5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  Post Goods Return & Credit Note (Ctrl+S)
                </button>
              </div>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Return #</th>
                  <th className="px-4 py-3">Credit Note</th>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Dealer</th>
                  <th className="px-4 py-3">Returned Items / Reason</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {returnsList.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-medium">{r.returnNumber}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {r.creditNotes.map((c) => c.noteNumber).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.salesInvoice?.invoiceNumber ?? 'Direct'}
                    </td>
                    <td className="px-4 py-3">{r.dealer.shopName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.items && r.items.length > 0 ? (
                        <div className="space-y-0.5">
                          {r.items.map((it) => (
                            <div key={it.id}>
                              • {it.product.name} × {it.quantity}
                              {it.freeQuantity > 0 ? `+${it.freeQuantity}f` : ''}{' '}
                              <span className="text-[10px] text-slate-500">
                                ({it.restock ? 'Restocked' : 'Damaged/No Stock'})
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                      {r.reason && <div className="italic text-slate-500">{r.reason}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {new Date(r.returnDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      ₹{r.totalAmount.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setPrintReturn(r)}
                        className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        Print / PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'recurring' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              setSuccess(null);
              try {
                await apiFetch('/sales/recurring', {
                  method: 'POST',
                  body: JSON.stringify({
                    dealerId: recForm.dealerId,
                    godownId: godownId || undefined,
                    title: recForm.title,
                    frequency: recForm.frequency,
                    nextRunDate: recForm.nextRunDate,
                    autoRemind: recForm.autoRemind,
                    items: [{ productId: recForm.productId, quantity: Math.max(1, Number(recForm.quantity) || 1) }],
                  }),
                });
                setSuccess(`Recurring schedule "${recForm.title}" created.`);
                setRecForm((f) => ({ ...f, title: '' }));
                await loadAll();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Failed to create recurring schedule');
              }
            }}
            className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-4 space-y-3 text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">New Recurring Auto-Bill</h3>
            <input
              required
              value={recForm.title}
              onChange={(e) => setRecForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Plan / Contract Name (e.g. Monthly AMC) *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <TallyCombobox
              required
              options={dealerOptions}
              value={recForm.dealerId}
              onChange={(v) => setRecForm((f) => ({ ...f, dealerId: v }))}
              placeholder="Select Customer / Dealer *"
            />
            <TallyCombobox
              required
              options={productOptions}
              value={recForm.productId}
              onChange={(v) => setRecForm((f) => ({ ...f, productId: v }))}
              placeholder="Select Product / Service *"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                min={1}
                value={recForm.quantity}
                onChange={(e) => setRecForm((f) => ({ ...f, quantity: e.target.value }))}
                placeholder="Qty"
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <select
                value={recForm.frequency}
                onChange={(e) => setRecForm((f) => ({ ...f, frequency: e.target.value as any }))}
                className="rounded-lg border border-slate-300 bg-white px-2 py-2 font-semibold"
              >
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
                <option value="YEARLY">Yearly</option>
              </select>
              <input
                type="date"
                value={recForm.nextRunDate}
                onChange={(e) => setRecForm((f) => ({ ...f, nextRunDate: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2 py-2"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-indigo-600 py-2.5 font-semibold text-white hover:bg-indigo-700"
            >
              Save Recurring Schedule
            </button>
          </form>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-8">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Title &amp; Customer</th>
                  <th className="px-4 py-3">Frequency</th>
                  <th className="px-4 py-3">Next Run</th>
                  <th className="px-4 py-3 text-right">Runs</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recurringList.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{r.title}</div>
                      <div className="text-[11px] text-slate-500">{r.dealer?.shopName}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold">{r.frequency}</td>
                    <td className="px-4 py-3">{new Date(r.nextRunDate).toLocaleDateString('en-IN')}</td>
                    <td className="px-4 py-3 text-right font-semibold">{r.totalRuns}</td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            const res = await apiFetch<{ invoice: { invoiceNumber: string } }>(
                              `/sales/recurring/${r.id}/run`,
                              { method: 'POST' },
                            );
                            setSuccess(`Generated Invoice ${res.invoice?.invoiceNumber} from "${r.title}".`);
                            await loadAll();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Run failed');
                          }
                        }}
                        className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                      >
                        Run Now
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/sales/recurring/${r.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isActive: !r.isActive }),
                          });
                          await loadAll();
                        }}
                        className="rounded border border-slate-300 px-2 py-1 font-medium text-slate-700"
                      >
                        {r.isActive ? 'Pause' : 'Resume'}
                      </button>
                    </td>
                  </tr>
                ))}
                {recurringList.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      No recurring billing schedules configured yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'coupons' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              setSuccess(null);
              try {
                await apiFetch('/sales/coupons', {
                  method: 'POST',
                  body: JSON.stringify({
                    code: couponForm.code,
                    discountType: couponForm.discountType,
                    discountValue: Number(couponForm.discountValue),
                    minBillAmount: Number(couponForm.minBillAmount || 0),
                    maxDiscountAmount: couponForm.maxDiscountAmount
                      ? Number(couponForm.maxDiscountAmount)
                      : null,
                    expiresAt: couponForm.expiresAt || null,
                  }),
                });
                setSuccess(`Coupon "${couponForm.code.toUpperCase()}" created.`);
                setCouponForm((f) => ({ ...f, code: '' }));
                await loadAll();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Failed to create coupon');
              }
            }}
            className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-4 space-y-3 text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">Create Discount Coupon</h3>
            <input
              required
              value={couponForm.code}
              onChange={(e) => setCouponForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
              placeholder="Code (e.g. FESTIVE10) *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 uppercase font-bold"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={couponForm.discountType}
                onChange={(e) => setCouponForm((f) => ({ ...f, discountType: e.target.value as any }))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="PERCENT">% Off</option>
                <option value="FLAT">Flat ₹ Off</option>
              </select>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={couponForm.discountValue}
                onChange={(e) => setCouponForm((f) => ({ ...f, discountValue: e.target.value }))}
                placeholder="Value *"
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                type="number"
                min="0"
                value={couponForm.minBillAmount}
                onChange={(e) => setCouponForm((f) => ({ ...f, minBillAmount: e.target.value }))}
                placeholder="Min Bill ₹"
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                type="number"
                min="0"
                value={couponForm.maxDiscountAmount}
                onChange={(e) => setCouponForm((f) => ({ ...f, maxDiscountAmount: e.target.value }))}
                placeholder="Max Cap ₹"
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-indigo-600 py-2.5 font-semibold text-white hover:bg-indigo-700"
            >
              Save Coupon
            </button>
          </form>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-8">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Coupon Code</th>
                  <th className="px-4 py-3">Discount</th>
                  <th className="px-4 py-3 text-right">Min Bill</th>
                  <th className="px-4 py-3 text-right">Used</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {couponsList.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-mono font-bold text-indigo-700">{c.code}</td>
                    <td className="px-4 py-3">
                      {c.discountType === 'FLAT' ? `₹${c.discountValue}` : `${c.discountValue}%`}
                      {c.maxDiscountAmount ? ` (Max ₹${c.maxDiscountAmount})` : ''}
                    </td>
                    <td className="px-4 py-3 text-right">₹{c.minBillAmount}</td>
                    <td className="px-4 py-3 text-right">{c.usageCount}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/sales/coupons/${c.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isActive: !c.isActive }),
                          });
                          await loadAll();
                        }}
                        className={`rounded px-2 py-0.5 font-semibold ${
                          c.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {c.isActive ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <MotionModal
        open={einvoiceModal !== null}
        onClose={() => setEinvoiceModal(null)}
        maxWidthClass="max-w-2xl"
      >
        {einvoiceModal && (
          <div className="p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  GST E-Invoice &amp; E-Way Bill — {einvoiceModal.invoiceNumber}
                </h3>
                <p className="text-slate-500">
                  Download GST portal file or save IRN and E-Way bill details.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEinvoiceModal(null)}
                className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-600"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold">IRN Number</label>
                <input
                  value={einvoiceModal.irn}
                  onChange={(e) =>
                    setEinvoiceModal((p) => (p ? { ...p, irn: e.target.value } : null))
                  }
                  placeholder="Paste generated IRN..."
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Ack Number</label>
                <input
                  value={einvoiceModal.ackNumber}
                  onChange={(e) =>
                    setEinvoiceModal((p) => (p ? { ...p, ackNumber: e.target.value } : null))
                  }
                  placeholder="Ack #"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold">E-Way Bill Number</label>
                <input
                  value={einvoiceModal.ewayBillNumber}
                  onChange={(e) =>
                    setEinvoiceModal((p) => (p ? { ...p, ewayBillNumber: e.target.value } : null))
                  }
                  placeholder="12-digit E-Way Bill #"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    setError(null);
                    try {
                      if (einvoiceModal.irn.trim()) {
                        await apiFetch(`/sales/invoices/${einvoiceModal.invoiceId}/einvoice`, {
                          method: 'POST',
                          body: JSON.stringify({
                            irn: einvoiceModal.irn,
                            ackNumber: einvoiceModal.ackNumber || undefined,
                          }),
                        });
                      }
                      if (einvoiceModal.ewayBillNumber.trim()) {
                        await apiFetch(`/sales/invoices/${einvoiceModal.invoiceId}/eway-bill`, {
                          method: 'POST',
                          body: JSON.stringify({
                            ewayBillNumber: einvoiceModal.ewayBillNumber,
                          }),
                        });
                      }
                      setSuccess(`Updated E-Invoice / E-Way metadata on ${einvoiceModal.invoiceNumber}.`);
                      setEinvoiceModal(null);
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed to save IRN / E-Way');
                    }
                  }}
                  className="w-full rounded-lg bg-indigo-600 px-3 py-2 font-semibold text-white hover:bg-indigo-700"
                >
                  Save IRN / E-Way
                </button>
              </div>
            </div>

            {einvoiceModal.nicPayload && (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-bold text-slate-700">NIC E-Invoice JSON v1.1 Payload</span>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(einvoiceModal.nicPayload, null, 2)], {
                        type: 'application/json',
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `EINV-${einvoiceModal.invoiceNumber}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700"
                  >
                    Download NIC JSON
                  </button>
                </div>
                <pre className="max-h-48 overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-3 text-[11px] text-emerald-300">
                  {JSON.stringify(einvoiceModal.nicPayload, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </MotionModal>

      {dealerModal && (
        <QuickDealerModal
          initial={dealerModal}
          onClose={() => setDealerModal(null)}
          onSaved={(saved) => {
            setDealerModal(null);
            if (tab === 'returns') setRetDealerId(saved.id);
            else setDealerId(saved.id);
            void loadAll();
          }}
        />
      )}

      {productModal && (
        <QuickProductModal
          initial={productModal.initial}
          onClose={() => setProductModal(null)}
          onSaved={(saved) => {
            const idx = productModal.rowIdx;
            setProductModal(null);
            setLines((prev) => {
              const copy = [...prev];
              if (copy[idx]) copy[idx] = { ...copy[idx], productId: saved.id };
              return copy;
            });
            void loadAll();
          }}
        />
      )}

      <MotionModal
        open={deliveryModal !== null}
        onClose={() => setDeliveryModal(null)}
        maxWidthClass="max-w-lg"
      >
        {deliveryModal && (
          <div className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Assign Delivery • {deliveryModal.invoiceNumber}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {deliveryModal.dealerName} • ₹{Number(deliveryModal.totalAmount || 0).toFixed(2)}
                </p>
                <p className="mt-1 text-[11px] font-medium text-indigo-600">
                  Saving automatically generates a Delivery Challan and opens Print Preview.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeliveryModal(null)}
                aria-label="Close"
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-50"
              >
                Close
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Select Delivery Option
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {DELIVERY_MODES.map((m) => {
                    const labels: Record<DeliveryMode, string> = {
                      STAFF_DELIVERY: 'Staff Delivery',
                      SELF_PICKUP: 'Self Pickup',
                      TRANSPORT: 'Transport / LR',
                    };
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setDelivMode(m);
                          if (m === 'SELF_PICKUP') setDelivStatus('DELIVERED');
                          else if (m === 'TRANSPORT') setDelivStatus('DISPATCHED');
                          else setDelivStatus(delivStaffId ? 'ASSIGNED' : 'PENDING_DELIVERY');
                        }}
                        className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${
                          delivMode === m
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700 shadow-sm'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {labels[m]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {delivMode === 'STAFF_DELIVERY' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Assign Delivery Staff
                  </label>
                  <select
                    value={delivStaffId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDelivStaffId(val);
                      if (val && delivStatus === 'PENDING_DELIVERY') setDelivStatus('ASSIGNED');
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">-- Select Staff Member --</option>
                    {staffList.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.profile.fullName}
                        {st.roleCode ? ` (${st.roleCode.replaceAll('_', ' ')})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {delivMode === 'SELF_PICKUP' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Picked Up By (Customer / Representative)
                  </label>
                  <input
                    value={delivReceiver}
                    onChange={(e) => setDelivReceiver(e.target.value)}
                    placeholder="Customer name"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}

              {delivMode === 'TRANSPORT' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Transporter / Courier Name
                    </label>
                    <input
                      value={delivTransport}
                      onChange={(e) => setDelivTransport(e.target.value)}
                      placeholder="e.g. VRL / DTDC / Auto"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      LR / Tracking Number
                    </label>
                    <input
                      value={delivTracking}
                      onChange={(e) => setDelivTracking(e.target.value)}
                      placeholder="Optional LR No."
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Delivery Status
                  </label>
                  <select
                    value={delivStatus}
                    onChange={(e) => setDelivStatus(e.target.value as DeliveryStatus)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {DELIVERY_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s.replaceAll('_', ' ')}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Delivery Note / Remarks
                  </label>
                  <input
                    value={delivRemarks}
                    onChange={(e) => setDelivRemarks(e.target.value)}
                    placeholder="Optional note..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={delivSaving}
                onClick={() => {
                  const targetId = deliveryModal.invoiceId;
                  setDeliveryModal(null);
                  void openInvoicePrintPreview(targetId);
                }}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Skip &amp; Print Bill
              </button>
              <button
                type="button"
                disabled={delivSaving}
                onClick={async () => {
                  const targetId = deliveryModal.invoiceId;
                  const targetNumber = deliveryModal.invoiceNumber;
                  setDelivSaving(true);
                  setError(null);
                  try {
                    const updated = await apiFetch<{
                      deliveryChallan?: { id: string; challanNumber: string; status: string } | null;
                    }>(`/deliveries/by-invoice/${targetId}`, {
                      method: 'PATCH',
                      body: JSON.stringify({
                        deliveryMode: delivMode,
                        assignedStaffId: delivMode === 'STAFF_DELIVERY' ? delivStaffId || null : null,
                        status: delivStatus,
                        transportName: delivMode === 'TRANSPORT' ? delivTransport || null : null,
                        trackingNumber: delivMode === 'TRANSPORT' ? delivTracking || null : null,
                        receiverName: delivMode === 'SELF_PICKUP' ? delivReceiver || null : null,
                        remarks: delivRemarks || null,
                      }),
                    });
                    const modeLabel =
                      delivMode === 'SELF_PICKUP'
                        ? 'Self Pickup'
                        : delivMode === 'TRANSPORT'
                          ? `Transport (${delivTransport || 'Dispatched'})`
                          : 'Staff Delivery';
                    const challanLabel = updated?.deliveryChallan?.challanNumber
                      ? ` • Challan ${updated.deliveryChallan.challanNumber} saved`
                      : '';
                    setSuccess(
                      `Invoice ${targetNumber} • ${modeLabel} (${delivStatus.replaceAll('_', ' ')})${challanLabel}.`,
                    );
                    setDeliveryModal(null);
                    await openInvoicePrintPreview(targetId);
                  } catch (err) {
                    setError(
                      err instanceof Error ? err.message : 'Failed to save delivery assignment',
                    );
                  } finally {
                    setDelivSaving(false);
                  }
                }}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
              >
                {delivSaving ? 'Saving...' : 'Save & Print Bill'}
              </button>
            </div>
          </div>
        )}
      </MotionModal>
    </ErpShell>
  );
}
