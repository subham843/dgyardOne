'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  applyBillDiscount,
  PAYMENT_MODES,
  calculateLineTotals,
  getBestHsnForItem,
  isInterStateSupply,
  splitGstAmount,
  type PaymentMode,
} from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { CameraCaptureModal } from '@/components/camera-capture-modal';
import {
  PurchaseScanReviewModal,
  type VerifiedPurchaseReviewPayload,
} from '@/components/purchase-scan-review-modal';
import {
  QuickProductModal,
  QuickSupplierModal,
  type QuickProductInitial,
  type QuickSupplierInitial,
} from '@/components/quick-master-modals';
import { ShortcutsHelpButton } from '@/components/shortcuts-popover';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { VoucherPrintView } from '@/components/voucher-print-view';
import { apiFetch, apiFetchWithOfflineQueue, readInstantCache } from '@/lib/api-client';
import { scanPurchaseBillLocally, type BillScanResult } from '@/lib/image-scan';
import type { InvoiceBusinessProfile, PrintFormatTemplate } from '@/lib/invoice-print';
import { handleTallyEnter } from '@/lib/tally-keyboard';

interface BusinessPrefs {
  name?: string;
  legalName?: string | null;
  tagline?: string | null;
  gstin?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pinCode?: string | null;
  logoDataUrl?: string | null;
  invoicePageSize?: string | null;
  invoiceFooterNote?: string | null;
  signatureDataUrl?: string | null;
  stampDataUrl?: string | null;
  digitalSignatureEnabled?: boolean;
  signatoryName?: string | null;
  signatoryDesignation?: string | null;
  defaultPrintFormat?: PrintFormatTemplate;
  enableBatchNumber: boolean;
  enableMfgDate: boolean;
  enableExpiryDate: boolean;
  enableVariantMatrix?: boolean;
  enableSerialTracking?: boolean;
}

interface Godown {
  id: string;
  code: string;
  name: string;
}

interface Supplier {
  id: string;
  name: string;
  mobile: string;
  gstin: string | null;
  state?: string | null;
  outstanding: number;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  hsnCode: string | null;
  sacCode?: string | null;
  purchasePrice: number;
  dealerPrice: number;
  sellingPrice: number;
  taxPercent: number;
  isService?: boolean;
  secondaryUnitName?: string | null;
  unitConversionRate?: number | null;
}

interface PurchaseOrder {
  id: string;
  poNumber: string;
  orderDate: string;
  status: string;
  totalAmount: number;
  supplier: { id: string; name: string };
}

interface GoodsReceipt {
  id: string;
  grnNumber: string;
  receivedDate: string;
  supplier: { id: string; name: string };
  godown: { id: string; name: string; code: string };
  items: Array<{ id: string; batchNumber: string; receivedQty: number }>;
}

interface PurchaseBill {
  id: string;
  billNumber: string;
  supplierInvoiceNumber: string;
  purchaseDate: string;
  isReverseCharge?: boolean;
  isTaxInclusive?: boolean;
  costCentreId?: string | null;
  totalAmount: number;
  taxAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  paidAmount: number;
  returnedAmount?: number;
  returnedByProduct?: Record<string, number>;
  balanceAmount?: number;
  status: string;
  supplier: { id: string; name: string };
  goodsReceipt?: { id: string; grnNumber: string; godownId?: string } | null;
  items?: Array<{
    id: string;
    productId: string;
    batchNumber: string | null;
    expiryDate?: string | null;
    serialNumbers?: string | null;
    variantLabel?: string | null;
    quantity: number;
    purchaseRate: number;
    discountAmount: number;
    taxAmount: number;
    totalAmount: number;
    product: { id: string; name: string; sku: string; taxPercent?: number | string };
  }>;
}

interface SupplierPayment {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  paymentMode: PaymentMode;
  amount: number;
  referenceNo: string | null;
  supplier: { id: string; name: string };
}

interface PurchaseReturn {
  id: string;
  returnNumber: string;
  returnDate: string;
  totalAmount: number;
  reason: string | null;
  supplier: { id: string; name: string };
  purchaseBill?: { id: string; billNumber: string; supplierInvoiceNumber?: string } | null;
  items?: Array<{
    id: string;
    quantity: number;
    deductStock: boolean;
    totalAmount: number;
    product: { id: string; name: string; sku: string };
  }>;
}

interface PurchaseReturnLineDraft {
  productId: string;
  productName?: string;
  sku?: string;
  billedQty?: number;
  alreadyReturnedQty?: number;
  unitNetPerQty?: number;
  quantity: number;
  batchNumber: string;
  deductStock: boolean;
}

interface BillRowLine {
  productId: string;
  scannedName?: string;
  scannedSku?: string;
  scannedHsn?: string;
  batchNumber: string;
  manufacturingDate: string;
  expiryDate: string;
  variantLabel?: string;
  serialNumbers?: string;
  useAlternateUnit?: boolean;
  quantity: string;
  purchaseRate: string;
  customRate?: boolean;
  discountPercent: string;
  taxPercent: string;
}

type PurchaseTab = 'bills' | 'grns' | 'orders' | 'payments' | 'returns';
const todayStr = () => new Date().toISOString().slice(0, 10);

const emptyBillLine = (): BillRowLine => ({
  productId: '',
  batchNumber: '',
  manufacturingDate: '',
  expiryDate: '',
  quantity: '1',
  purchaseRate: '0',
  discountPercent: '0',
  taxPercent: '18',
});

export default function PurchasesPage() {
  const [tab, setTab] = useState<PurchaseTab>('bills');
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [prefs, setPrefs] = useState<BusinessPrefs>({
    enableBatchNumber: false,
    enableMfgDate: false,
    enableExpiryDate: false,
  });
  const [godowns, setGodowns] = useState<Godown[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GoodsReceipt[]>([]);
  const [bills, setBills] = useState<PurchaseBill[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [returnsList, setReturnsList] = useState<PurchaseReturn[]>([]);
  const [printReturn, setPrintReturn] = useState<PurchaseReturn | null>(null);
  const [scanningBill, setScanningBill] = useState(false);
  const [scanProgress, setScanProgress] = useState<string | null>(null);
  const [billReviewResult, setBillReviewResult] = useState<BillScanResult | null>(null);
  const [confirmingReview, setConfirmingReview] = useState(false);
  const [creatingMissingProducts, setCreatingMissingProducts] = useState(false);
  const [billCameraOpen, setBillCameraOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Quick master modals
  const [supplierModal, setSupplierModal] = useState<QuickSupplierInitial | null>(null);
  const [productModal, setProductModal] = useState<{
    rowIdx: number;
    initial: QuickProductInitial;
  } | null>(null);

  // Tally-style Purchase Voucher state
  const [billSupplierId, setBillSupplierId] = useState('');
  const [billGodownId, setBillGodownId] = useState('');
  const [billInvNo, setBillInvNo] = useState('');
  const [billDate, setBillDate] = useState(todayStr());
  const [billIsRcm, setBillIsRcm] = useState(false);
  const [billIsTaxInclusive, setBillIsTaxInclusive] = useState(false);
  const [billDiscountType, setBillDiscountType] = useState<'PERCENT' | 'FLAT'>('PERCENT');
  const [billDiscountValue, setBillDiscountValue] = useState('');
  const [billCostCentreId, setBillCostCentreId] = useState('');
  const [costCentres, setCostCentres] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [billLines, setBillLines] = useState<BillRowLine[]>([emptyBillLine()]);
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [editingBillNumber, setEditingBillNumber] = useState<string | null>(null);
  const [deletingBillId, setDeletingBillId] = useState<string | null>(null);

  // PO form state
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poDate, setPoDate] = useState(todayStr());
  const [poProductId, setPoProductId] = useState('');
  const [poQty, setPoQty] = useState('10');
  const [poRate, setPoRate] = useState('0');
  const [poCustomRate, setPoCustomRate] = useState(false);

  const [lastSupplierRates, setLastSupplierRates] = useState<
    Record<string, { rate: number; docNumber: string; date: string; source: 'BILL' | 'PO' }>
  >({});
  const [lastPoSupplierRates, setLastPoSupplierRates] = useState<
    Record<string, { rate: number; docNumber: string; date: string; source: 'BILL' | 'PO' }>
  >({});

  // GRN form state
  const [grnSupplierId, setGrnSupplierId] = useState('');
  const [grnPoId, setGrnPoId] = useState('');
  const [grnDate, setGrnDate] = useState(todayStr());
  const [grnProductId, setGrnProductId] = useState('');
  const [grnBatch, setGrnBatch] = useState('');
  const [grnMfg, setGrnMfg] = useState('');
  const [grnExpiry, setGrnExpiry] = useState('');
  const [grnQty, setGrnQty] = useState('10');
  const [grnCost, setGrnCost] = useState('0');

  // Payment form state
  const [paySupplierId, setPaySupplierId] = useState('');
  const [payBillId, setPayBillId] = useState('');
  const [payDate, setPayDate] = useState(todayStr());
  const [payMode, setPayMode] = useState<PaymentMode>('UPI');
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');

  // Return form state
  const [retSupplierId, setRetSupplierId] = useState('');
  const [retBillId, setRetBillId] = useState('');
  const [retGodownId, setRetGodownId] = useState('');
  const [retDate, setRetDate] = useState(todayStr());
  const [retReason, setRetReason] = useState('');
  const [retLines, setRetLines] = useState<PurchaseReturnLineDraft[]>([
    { productId: '', quantity: 1, batchNumber: '', deductStock: true },
  ]);
  const [retLumpSumMode, setRetLumpSumMode] = useState(false);
  const [retAmount, setRetAmount] = useState('');

  const loadAll = useCallback(async () => {
    setError(null);
    const cSup = readInstantCache<Supplier[]>('/suppliers');
    const cProd = readInstantCache<Product[]>('/masters/products?activeOnly=true');
    const cBill = readInstantCache<PurchaseBill[]>('/purchases/bills');
    if (cSup) setSuppliers(cSup);
    if (cProd) setProducts(cProd);
    if (cBill) setBills(cBill);
    try {
      const [prefData, gdnRows, sups, prods, pos, grnRows, billRows, payRows, retRows, ccRows] =
        await Promise.all([
          apiFetch<BusinessPrefs>('/business/preferences'),
          apiFetch<Godown[]>('/inventory/godowns'),
          apiFetch<Supplier[]>('/suppliers'),
          apiFetch<Product[]>('/masters/products?activeOnly=true'),
          apiFetch<PurchaseOrder[]>('/purchases/orders'),
          apiFetch<GoodsReceipt[]>('/purchases/grns'),
          apiFetch<PurchaseBill[]>('/purchases/bills'),
          apiFetch<SupplierPayment[]>('/purchases/payments'),
          apiFetch<PurchaseReturn[]>('/purchases/returns'),
          apiFetch<Array<{ id: string; code: string; name: string }>>('/accounting/cost-centres').catch(() => []),
        ]);
      setPrefs(prefData);
      setCostCentres(ccRows);
      setGodowns(gdnRows);
      if (!billGodownId && gdnRows[0]) setBillGodownId(gdnRows[0].id);
      if (!retGodownId && gdnRows[0]) setRetGodownId(gdnRows[0].id);
      setSuppliers(sups);
      setProducts(prods);
      setOrders(pos);
      setGrns(grnRows);
      setBills(billRows);
      setPayments(payRows);
      setReturnsList(retRows);
    } catch (err) {
      if (!cSup && !cProd && !cBill) {
        setError(err instanceof Error ? err.message : 'Failed to load purchase data');
      }
    }
  }, [billGodownId, retGodownId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!billSupplierId) {
      setLastSupplierRates({});
      return;
    }
    let active = true;
    void apiFetch<{
      rates: Record<
        string,
        { rate: number; docNumber: string; date: string; source: 'BILL' | 'PO' }
      >;
    }>(`/purchases/last-rates?supplierId=${encodeURIComponent(billSupplierId)}`)
      .then((res) => {
        if (!active) return;
        const nextRates = res?.rates ?? {};
        setLastSupplierRates(nextRates);
        setBillLines((prev) =>
          prev.map((l) => {
            if (!l.productId || l.customRate) return l;
            const hit = nextRates[l.productId];
            if (!hit) return l;
            return { ...l, purchaseRate: String(hit.rate) };
          }),
        );
      })
      .catch(() => {
        if (active) setLastSupplierRates({});
      });
    return () => {
      active = false;
    };
  }, [billSupplierId]);

  useEffect(() => {
    if (!poSupplierId) {
      setLastPoSupplierRates({});
      return;
    }
    let active = true;
    void apiFetch<{
      rates: Record<
        string,
        { rate: number; docNumber: string; date: string; source: 'BILL' | 'PO' }
      >;
    }>(`/purchases/last-rates?supplierId=${encodeURIComponent(poSupplierId)}`)
      .then((res) => {
        if (!active) return;
        const nextRates = res?.rates ?? {};
        setLastPoSupplierRates(nextRates);
        if (poProductId && !poCustomRate && nextRates[poProductId]) {
          setPoRate(String(nextRates[poProductId].rate));
        }
      })
      .catch(() => {
        if (active) setLastPoSupplierRates({});
      });
    return () => {
      active = false;
    };
  }, [poSupplierId, poProductId, poCustomRate]);

  const supplierOptions: TallyOption[] = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        label: s.name || 'Supplier',
        sublabel: `Due ₹${Number(s.outstanding ?? 0).toFixed(0)}`,
        keywords: `${s.mobile || ''} ${s.gstin ?? ''}`,
      })),
    [suppliers],
  );

  const productOptions: TallyOption[] = useMemo(
    () =>
      products.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: `${p.isService ? 'Service • ' : ''}₹${Number(p.purchasePrice ?? 0).toFixed(0)} • ${p.sku || ''}`,
        keywords: `${p.sku || ''} ${p.isService ? '' : p.hsnCode ?? ''}`,
      })),
    [products],
  );

  const godownOptions: TallyOption[] = useMemo(
    () => godowns.map((g) => ({ value: g.id, label: g.name, sublabel: g.code })),
    [godowns],
  );

  function updateBillLine(idx: number, patch: Partial<BillRowLine>) {
    setBillLines((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], ...patch };
      return copy;
    });
  }

  function selectBillProduct(idx: number, productId: string) {
    const prod = products.find((p) => p.id === productId);
    const lastHit = productId ? lastSupplierRates[productId] : undefined;
    const resolvedRate = lastHit ? lastHit.rate : (prod?.purchasePrice ?? 0);
    setBillLines((prev) => {
      const copy = [...prev];
      copy[idx] = {
        ...copy[idx],
        productId,
        scannedName: undefined,
        purchaseRate: productId ? String(resolvedRate) : '0',
        customRate: false,
        taxPercent: prod ? String(prod.taxPercent) : '18',
      };
      if (productId && idx === copy.length - 1) {
        copy.push(emptyBillLine());
      }
      return copy;
    });
  }

  function quickAddBillProduct(productId: string) {
    if (!productId) return;
    const prod = products.find((p) => p.id === productId);
    const lastHit = lastSupplierRates[productId];
    const resolvedRate = lastHit ? lastHit.rate : (prod?.purchasePrice ?? 0);
    setBillLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.productId === productId);
      if (existingIdx >= 0) {
        return prev.map((l, i) =>
          i === existingIdx ? { ...l, quantity: String((Number(l.quantity) || 0) + 1) } : l,
        );
      }
      const nextRow: BillRowLine = {
        ...emptyBillLine(),
        productId,
        quantity: '1',
        purchaseRate: String(resolvedRate),
        customRate: false,
        taxPercent: prod ? String(prod.taxPercent) : '18',
      };
      const emptyIdx = prev.findIndex((l) => !l.productId && !l.scannedName);
      if (emptyIdx >= 0) {
        const copy = prev.map((l, i) => (i === emptyIdx ? nextRow : l));
        if (!copy.some((l) => !l.productId && !l.scannedName)) {
          copy.push(emptyBillLine());
        }
        return copy;
      }
      return [...prev, nextRow, emptyBillLine()];
    });
  }

  const billLineData = billLines.flatMap((line) => {
      if (!line.productId) return [];
      const calc = calculateLineTotals({
        quantity: Math.max(0, Number(line.quantity) || 0),
        unitPrice: Math.max(0, Number(line.purchaseRate) || 0),
        discountPercent: Math.min(100, Math.max(0, Number(line.discountPercent) || 0)),
        taxPercent: Math.min(100, Math.max(0, Number(line.taxPercent) || 0)),
        isGstApplicable: !billIsRcm,
        isTaxInclusive: billIsTaxInclusive,
      });
      return [{
        quantity: Number(line.quantity) || 0,
        totals: calc,
        taxPercent: billIsRcm ? 0 : (Number(line.taxPercent) || 0),
      }];
    });
  const billDiscountBasis = billLineData.reduce(
    (sum, line) => sum + (billIsTaxInclusive ? line.totals.netAmount : line.totals.taxableAmount),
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
  const adjustedBillLines = applyBillDiscount(
    billLineData.map(({ totals, taxPercent }) => ({ totals, taxPercent })),
    billDiscountAmount,
    billIsTaxInclusive,
  );
  const billTotals = adjustedBillLines.reduce(
    (acc, totals, index) => ({
      gross: acc.gross + totals.grossAmount,
      discount: acc.discount + totals.discountAmount,
      taxable: acc.taxable + totals.taxableAmount,
      tax: acc.tax + totals.taxAmount,
      net: acc.net + totals.netAmount,
      qty: acc.qty + billLineData[index].quantity,
    }),
    { gross: 0, discount: 0, taxable: 0, tax: 0, net: 0, qty: 0 },
  );
  const purchaseInterState = isInterStateSupply(
    prefs.gstin,
    prefs.state,
    suppliers.find((supplier) => supplier.id === billSupplierId)?.gstin,
    suppliers.find((supplier) => supplier.id === billSupplierId)?.state,
  );
  const purchaseGstSplit = splitGstAmount(billTotals.tax, purchaseInterState);

  const cancelEditBill = useCallback(() => {
    setEditingBillId(null);
    setEditingBillNumber(null);
    setBillSupplierId('');
    setBillInvNo('');
    setBillDate(todayStr());
    setBillIsRcm(false);
    setBillIsTaxInclusive(false);
    setBillDiscountType('PERCENT');
    setBillDiscountValue('');
    setBillCostCentreId('');
    setBillLines([emptyBillLine()]);
  }, []);

  function startEditBill(b: PurchaseBill) {
    setError(null);
    setSuccess(null);
    if ((b.returnedAmount ?? 0) > 0) {
      setError(`Bill ${b.billNumber} has linked goods returns and cannot be edited.`);
      return;
    }
    setTab('bills');
    setEditingBillId(b.id);
    setEditingBillNumber(b.billNumber);
    setBillSupplierId(b.supplier?.id ?? '');
    if (b.goodsReceipt?.godownId) {
      setBillGodownId(b.goodsReceipt.godownId);
    }
    setBillInvNo(b.supplierInvoiceNumber ?? '');
    setBillDate(b.purchaseDate ? b.purchaseDate.slice(0, 10) : todayStr());
    setBillIsRcm(Boolean(b.isReverseCharge));
    setBillIsTaxInclusive(Boolean(b.isTaxInclusive));
    setBillDiscountType('PERCENT');
    setBillDiscountValue('');
    setBillCostCentreId(b.costCentreId ?? '');

    const mappedLines: BillRowLine[] = (b.items ?? []).map((it) => {
      const qty = Number(it.quantity) || 1;
      const rate = Number(it.purchaseRate) || 0;
      const gross = qty * rate;
      const discPct = gross > 0 ? Number(((Number(it.discountAmount ?? 0) / gross) * 100).toFixed(2)) : 0;
      const taxable = Number(it.totalAmount ?? 0) - Number(it.taxAmount ?? 0);
      const gstPct = b.isReverseCharge
        ? 0
        : taxable > 0
          ? Number(((Number(it.taxAmount ?? 0) / taxable) * 100).toFixed(2))
          : Number(it.product?.taxPercent ?? 18);
      return {
        productId: it.productId,
        batchNumber: it.batchNumber && it.batchNumber !== 'DEFAULT' ? it.batchNumber : '',
        manufacturingDate: '',
        expiryDate: it.expiryDate ? String(it.expiryDate).slice(0, 10) : '',
        variantLabel: it.variantLabel ?? undefined,
        serialNumbers: it.serialNumbers ?? undefined,
        quantity: String(qty),
        purchaseRate: String(rate),
        customRate: true,
        discountPercent: String(discPct),
        taxPercent: String(gstPct),
      };
    });

    setBillLines(mappedLines.length > 0 ? [...mappedLines, emptyBillLine()] : [emptyBillLine()]);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function handleDeleteBill(b: PurchaseBill) {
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
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Delete Purchase Bill ${b.billNumber} (${b.supplier?.name ?? 'Supplier'})? This reverses its stock and accounting entries.`,
      )
    ) {
      return;
    }
    setDeletingBillId(b.id);
    try {
      const res = await apiFetch<{ deleted: boolean; billNumber: string }>(
        `/purchases/bills/${encodeURIComponent(b.id)}`,
        { method: 'DELETE' },
      );
      if (editingBillId === b.id) {
        cancelEditBill();
      }
      setSuccess(`Purchase Bill ${res.billNumber} deleted, stock and ledger reversed.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete purchase bill');
    } finally {
      setDeletingBillId(null);
    }
  }

  const submitPurchaseVoucher = useCallback(async () => {
    setError(null);
    setSuccess(null);
    const validLines = billLines.filter((l) => l.productId && Number(l.quantity) > 0);
    if (!billSupplierId || !billInvNo.trim() || validLines.length === 0) {
      setError('Select Supplier, enter Supplier Invoice No, and add at least one item.');
      return;
    }
    const payload = {
      supplierId: billSupplierId,
      godownId: billGodownId || undefined,
      supplierInvoiceNumber: billInvNo.trim(),
      purchaseDate: billDate,
      isReverseCharge: billIsRcm,
      isTaxInclusive: billIsTaxInclusive,
      billDiscountAmount,
      costCentreId: billCostCentreId || undefined,
      receiveStockNow: true,
      items: validLines.map((l) => ({
        productId: l.productId,
        batchNumber: prefs.enableBatchNumber ? l.batchNumber || undefined : undefined,
        manufacturingDate: prefs.enableMfgDate ? l.manufacturingDate || undefined : undefined,
        expiryDate: prefs.enableExpiryDate ? l.expiryDate || undefined : undefined,
        variantLabel: prefs.enableVariantMatrix ? l.variantLabel || undefined : undefined,
        serialNumbers: prefs.enableSerialTracking ? l.serialNumbers || undefined : undefined,
        useAlternateUnit: Boolean(l.useAlternateUnit),
        quantity: Number(l.quantity),
        purchaseRate: Number(l.purchaseRate),
        discountPercent: Number(l.discountPercent) || 0,
        taxPercent: Number(l.taxPercent) || 0,
      })),
    };
    try {
      if (editingBillId) {
        const res = await apiFetch<{ billNumber: string }>(
          `/purchases/bills/${encodeURIComponent(editingBillId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          },
        );
        cancelEditBill();
        setSuccess(
          `Purchase Bill ${res.billNumber} updated, stock & ledger entries adjusted.`,
        );
        await loadAll();
        return;
      }

      const supName = suppliers.find((s) => s.id === billSupplierId)?.name ?? 'Supplier';
      const res = await apiFetchWithOfflineQueue<{ billNumber: string }>(
        '/purchases/bills',
        'POST',
        payload,
        `Purchase Bill (${supName} #${billInvNo.trim()})`,
      );
      setBillInvNo('');
      setBillLines([emptyBillLine()]);
      setBillDiscountValue('');
      setBillCostCentreId('');
      if (res.queuedOffline) {
        setSuccess('Device offline: Purchase Voucher saved in Offline Sync Queue.');
      } else {
        setSuccess(
          `Purchase Voucher ${res.data.billNumber} saved, stock updated & ledger posted.`,
        );
        await loadAll();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post purchase voucher');
    }
  }, [
    billLines,
    billSupplierId,
    billInvNo,
    billGodownId,
    billDate,
    billIsRcm,
    billIsTaxInclusive,
    billDiscountAmount,
    billCostCentreId,
    editingBillId,
    cancelEditBill,
    suppliers,
    prefs,
    loadAll,
  ]);

  useEffect(() => {
    if (tab !== 'bills') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void submitPurchaseVoucher();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, submitPurchaseVoucher]);

  async function scanBillFile(file: File) {
    setScanningBill(true);
    setScanProgress('Starting local scan...');
    setError(null);
    setSuccess(null);
    try {
      const scanned = await scanPurchaseBillLocally(file, { suppliers, products }, setScanProgress);
      setBillReviewResult(scanned);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract bill locally');
    } finally {
      setScanningBill(false);
      setScanProgress(null);
    }
  }

  async function applyVerifiedPurchaseReview(
    payload: VerifiedPurchaseReviewPayload,
    postImmediately: boolean,
  ) {
    setConfirmingReview(true);
    setError(null);
    setSuccess(null);
    try {
      // 1. Resolve Supplier (avoid duplicates; create only if user confirmed new supplier)
      let finalSupplierId = payload.existingSupplierId;
      let supplierDisplayName =
        suppliers.find((s) => s.id === finalSupplierId)?.name ?? payload.newSupplierName;

      if (payload.supplierMode === 'create' && payload.newSupplierName) {
        const dup = suppliers.find(
          (s) =>
            s.name.trim().toLowerCase() === payload.newSupplierName.toLowerCase() ||
            (payload.newSupplierGstin &&
              s.gstin?.trim().toUpperCase() === payload.newSupplierGstin),
        );
        if (dup) {
          finalSupplierId = dup.id;
          supplierDisplayName = dup.name;
        } else {
          const cleanMob = payload.newSupplierMobile.replace(/\D/g, '').slice(-10);
          const createdSup = await apiFetch<{ id: string; name: string }>('/suppliers', {
            method: 'POST',
            body: JSON.stringify({
              name: payload.newSupplierName,
              mobile: cleanMob.length === 10 ? cleanMob : '0000000000',
              gstin: payload.newSupplierGstin || undefined,
            }),
          });
          finalSupplierId = createdSup.id;
          supplierDisplayName = createdSup.name;
        }
      }

      // 2. Resolve Products (avoid duplicates across existing products & within this review)
      const createdByName = new Map<string, string>();
      const usedSkus = new Set(products.map((p) => p.sku.toUpperCase()));
      const finalRows: BillRowLine[] = [];

      for (const row of payload.items) {
        let prodId = row.productId;
        if (row.mode === 'create') {
          const cleanName = row.newProductName.trim();
          const nameKey = cleanName.toLowerCase();
          const existingProd = products.find((p) => p.name.trim().toLowerCase() === nameKey);
          if (existingProd) {
            prodId = existingProd.id;
          } else if (createdByName.has(nameKey)) {
            prodId = createdByName.get(nameKey)!;
          } else {
            let sku =
              row.newProductSku.replace(/[^a-zA-Z0-9-_]/g, '').toUpperCase() ||
              `${cleanName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8) || 'ITEM'}-101`;
            if (usedSkus.has(sku)) {
              let c = 101;
              while (usedSkus.has(`${sku}-${c}`)) c += 1;
              sku = `${sku}-${c}`;
            }
            usedSkus.add(sku);
            const rate = Math.max(0, Number(row.purchaseRate) || 0);
            const mrp = Math.max(rate, Number(row.newProductMrp) || 0);
            const createdProd = await apiFetch<{ id: string }>('/masters/products', {
              method: 'POST',
              body: JSON.stringify({
                name: cleanName,
                sku,
                barcode: row.newProductBarcode || undefined,
                hsnCode: row.newProductHsn || undefined,
                purchasePrice: rate,
                dealerPrice: mrp,
                sellingPrice: mrp,
                mrp,
                taxPercent: Math.max(0, Number(row.taxPercent) || 18),
                minStockLevel: 10,
                trackBatches: true,
              }),
            });
            prodId = createdProd.id;
            createdByName.set(nameKey, prodId);
          }
        }

        finalRows.push({
          productId: prodId,
          batchNumber: row.batchNumber,
          manufacturingDate: row.manufacturingDate,
          expiryDate: row.expiryDate,
          quantity: row.quantity,
          purchaseRate: row.purchaseRate,
          discountPercent: row.discountPercent,
          taxPercent: row.taxPercent,
        });
      }

      if (finalSupplierId) setBillSupplierId(finalSupplierId);
      if (payload.supplierInvoiceNumber) setBillInvNo(payload.supplierInvoiceNumber);
      if (payload.purchaseDate) setBillDate(payload.purchaseDate);
      if (finalRows.length > 0) setBillLines(finalRows);

      if (postImmediately) {
        const res = await apiFetchWithOfflineQueue<{ billNumber: string }>(
          '/purchases/bills',
          'POST',
          {
            supplierId: finalSupplierId,
            godownId: billGodownId || undefined,
            supplierInvoiceNumber: payload.supplierInvoiceNumber,
            purchaseDate: payload.purchaseDate,
            receiveStockNow: true,
            items: finalRows.map((l) => ({
              productId: l.productId,
              batchNumber: prefs.enableBatchNumber ? l.batchNumber || undefined : undefined,
              manufacturingDate: prefs.enableMfgDate ? l.manufacturingDate || undefined : undefined,
              expiryDate: prefs.enableExpiryDate ? l.expiryDate || undefined : undefined,
              quantity: Math.max(1, Math.round(Number(l.quantity) || 1)),
              purchaseRate: Math.max(0, Number(l.purchaseRate) || 0),
              discountPercent: Math.max(0, Number(l.discountPercent) || 0),
              taxPercent: Math.max(0, Number(l.taxPercent) || 0),
            })),
          },
          `Purchase Bill: ${supplierDisplayName}`,
        );
        setBillInvNo('');
        setBillLines([emptyBillLine()]);
        setBillDiscountValue('');
        setSuccess(
          res.queuedOffline
            ? 'Purchase Bill queued offline — will auto-sync when online!'
            : `Purchase Bill ${res.data.billNumber} confirmed & posted — inventory & accounts updated.`,
        );
      } else {
        setSuccess(
          `Verified bill details applied (${finalRows.length} item(s); ${createdByName.size} new product(s)). Review totals & press Ctrl+S to Save.`,
        );
      }

      setBillReviewResult(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply verified purchase bill');
    } finally {
      setConfirmingReview(false);
    }
  }

  async function handleAutoCreateMissingBillProducts() {
    const missingRows = billLines.filter((l) => !l.productId && l.scannedName?.trim());
    if (missingRows.length === 0) return;
    setCreatingMissingProducts(true);
    setError(null);
    try {
      const createdByName = new Map<string, string>();
      for (const row of missingRows) {
        const cleanName = row.scannedName!.trim();
        const key = cleanName.toLowerCase();
        if (createdByName.has(key)) continue;

        const baseSku =
          (row.scannedSku || cleanName.slice(0, 6))
            .replace(/[^a-zA-Z0-9-]/g, '')
            .toUpperCase() || 'ITEM';
        const sku = `${baseSku}-${Math.floor(100 + Math.random() * 900)}`;
        const rate = Math.max(0, Number(row.purchaseRate) || 0);
        const autoHsn = !row.scannedHsn ? getBestHsnForItem(cleanName) : null;
        const created = await apiFetch<{ id: string }>('/masters/products', {
          method: 'POST',
          body: JSON.stringify({
            name: cleanName,
            sku,
            hsnCode: row.scannedHsn || autoHsn?.code || undefined,
            purchasePrice: rate,
            dealerPrice: rate,
            sellingPrice: rate,
            mrp: rate,
            taxPercent: Math.max(0, Number(row.taxPercent ?? autoHsn?.gstPercent) || 18),
            minStockLevel: 10,
            trackBatches: true,
          }),
        });
        createdByName.set(key, created.id);
      }

      setBillLines((prev) =>
        prev.map((line) => {
          if (line.productId || !line.scannedName) return line;
          const newId = createdByName.get(line.scannedName.trim().toLowerCase());
          return newId ? { ...line, productId: newId, scannedName: undefined } : line;
        }),
      );
      setSuccess(`${createdByName.size} new product(s) created & linked to this purchase bill.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create missing products');
    } finally {
      setCreatingMissingProducts(false);
    }
  }

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/purchases/orders', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: poSupplierId,
          orderDate: poDate,
          items: [{ productId: poProductId, quantity: Number(poQty), rate: Number(poRate), taxPercent: 18 }],
        }),
      });
      setSuccess('Purchase Order created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create purchase order');
    }
  }

  async function handleCreateGrn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/purchases/grns', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: grnSupplierId,
          purchaseOrderId: grnPoId || undefined,
          receivedDate: grnDate,
          items: [
            {
              productId: grnProductId,
              batchNumber: prefs.enableBatchNumber ? grnBatch || undefined : undefined,
              manufacturingDate: prefs.enableMfgDate ? grnMfg || undefined : undefined,
              expiryDate: prefs.enableExpiryDate ? grnExpiry || undefined : undefined,
              receivedQty: Number(grnQty),
              unitCost: Number(grnCost),
            },
          ],
        }),
      });
      setGrnBatch('');
      setSuccess('Goods Receipt saved & stock updated.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create GRN');
    }
  }

  async function handleCreatePayment(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/purchases/payments', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: paySupplierId,
          purchaseBillId: payBillId || undefined,
          paymentDate: payDate,
          paymentMode: payMode,
          amount: Number(payAmount),
          referenceNo: payRef || undefined,
        }),
      });
      setPayAmount('');
      setPayRef('');
      setSuccess('Supplier payment recorded & ledger updated.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record supplier payment');
    }
  }

  function populateReturnFromBill(bill: PurchaseBill) {
    setRetSupplierId(bill.supplier.id);
    setRetBillId(bill.id);
    if (bill.goodsReceipt?.godownId) setRetGodownId(bill.goodsReceipt.godownId);
    else if (billGodownId) setRetGodownId(billGodownId);
    setRetLumpSumMode(false);
    setRetLines(
      (bill.items ?? []).map((it) => ({
        productId: it.productId,
        productName: it.product.name,
        sku: it.product.sku,
        billedQty: it.quantity,
        alreadyReturnedQty: bill.returnedByProduct?.[it.productId] ?? 0,
        unitNetPerQty: it.quantity > 0 ? it.totalAmount / it.quantity : it.purchaseRate,
        quantity: 0,
        batchNumber: it.batchNumber ?? '',
        deductStock: true,
      })),
    );
  }

  function startBillReturn(bill: PurchaseBill) {
    setError(null);
    setSuccess(null);
    populateReturnFromBill(bill);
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
      const calc = calculateLineTotals({
        quantity: rl.quantity,
        unitPrice: p.purchasePrice,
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
      if (!retSupplierId) {
        setError('Select a Supplier for purchase return.');
        return;
      }
      try {
        if (retLumpSumMode) {
          const amt = Number(retAmount);
          if (!(amt > 0)) {
            setError('Enter a valid return amount > 0.');
            return;
          }
          await apiFetch('/purchases/returns', {
            method: 'POST',
            body: JSON.stringify({
              supplierId: retSupplierId,
              purchaseBillId: retBillId || undefined,
              godownId: retGodownId || undefined,
              returnDate: retDate,
              totalAmount: amt,
              reason: retReason || undefined,
            }),
          });
        } else {
          const validItems = retLines.filter((l) => l.productId && l.quantity > 0);
          if (validItems.length === 0) {
            setError('Enter return quantity (> 0) for at least one item.');
            return;
          }
          await apiFetch('/purchases/returns', {
            method: 'POST',
            body: JSON.stringify({
              supplierId: retSupplierId,
              purchaseBillId: retBillId || undefined,
              godownId: retGodownId || undefined,
              returnDate: retDate,
              reason: retReason || undefined,
              items: validItems.map((l) => ({
                productId: l.productId,
                godownId: retGodownId || undefined,
                batchNumber: l.batchNumber.trim() || undefined,
                quantity: l.quantity,
                deductStock: l.deductStock,
              })),
            }),
          });
        }
        setRetAmount('');
        setRetReason('');
        setRetBillId('');
        setRetLines([{ productId: '', quantity: 1, batchNumber: '', deductStock: true }]);
        setSuccess(
          'Purchase Return & Debit Note posted; godown stock and supplier balance updated.',
        );
        await loadAll();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to record purchase return');
      }
    },
    [
      retSupplierId,
      retLumpSumMode,
      retAmount,
      retBillId,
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

  const selectedSupplier = suppliers.find((s) => s.id === billSupplierId);

  return (
    <ErpShell
      title="Purchases"
      subtitle="Add supplier bills, scan invoices & manage payments"
    >
      <div className="mb-4 flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1 w-fit print:hidden">
        {[
          { key: 'bills' as const, label: `Purchase Bills (${bills.length})` },
          { key: 'grns' as const, label: `Goods Receipts (${grns.length})` },
          { key: 'orders' as const, label: `Purchase Orders (${orders.length})` },
          { key: 'payments' as const, label: `Payments (${payments.length})` },
          { key: 'returns' as const, label: `Returns (${returnsList.length})` },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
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

      {tab === 'bills' && (
        <div className="space-y-6">
          <form
            onKeyDown={handleTallyEnter}
            onSubmit={(e) => {
              e.preventDefault();
              void submitPurchaseVoucher();
            }}
            className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-visible"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-slate-200 bg-slate-50/90 px-4 py-3 text-xs">
              <div className="flex items-center gap-2.5">
                <span
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold text-white ${
                    editingBillId ? 'bg-indigo-600' : 'bg-amber-500'
                  }`}
                >
                  {editingBillId ? 'Editing Purchase Bill' : 'New Purchase Bill'}
                </span>
                <span className="font-medium text-slate-600">
                  {editingBillId ? `Voucher # ${editingBillNumber}` : 'Voucher # Auto-generated'}
                </span>
                {editingBillId && (
                  <button
                    type="button"
                    onClick={cancelEditBill}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanningBill}
                  onClick={() => setBillCameraOpen(true)}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {scanningBill ? scanProgress || 'Scanning...' : 'Scan Bill (Camera)'}
                </button>
                <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100">
                  {scanningBill ? scanProgress || 'Scanning...' : 'Upload Bill / PDF'}
                  <input
                    type="file"
                    accept="image/*,application/pdf,.pdf"
                    disabled={scanningBill}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void scanBillFile(file);
                    }}
                    className="hidden"
                  />
                </label>
                <ShortcutsHelpButton />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-white p-4 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Supplier *
                </label>
                <div className="mt-1">
                  <TallyCombobox
                    required
                    options={supplierOptions}
                    value={billSupplierId}
                    onChange={setBillSupplierId}
                    placeholder="Search supplier name or mobile..."
                    createLabel="New Supplier"
                    onQuickCreate={(q) => setSupplierModal({ name: q })}
                    onQuickEdit={(id) => {
                      const s = suppliers.find((x) => x.id === id);
                      if (s) {
                        setSupplierModal({
                          id: s.id,
                          name: s.name,
                          mobile: s.mobile,
                          gstin: s.gstin,
                        });
                      }
                    }}
                  />
                </div>
                {selectedSupplier && (
                  <div className="mt-1 text-xs font-semibold text-rose-700">
                    Payable Due: ₹{selectedSupplier.outstanding.toFixed(2)}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Supplier Invoice No *
                </label>
                <input
                  required
                  data-tally-field="true"
                  value={billInvNo}
                  onChange={(e) => setBillInvNo(e.target.value)}
                  placeholder="e.g. SUP-2026-01"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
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
                    value={billDate}
                    onChange={(e) => setBillDate(e.target.value)}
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
                      value={billGodownId}
                      onChange={setBillGodownId}
                      placeholder="Godown..."
                    />
                  </div>
                </div>
              </div>
            </div>

            {billLines.some((l) => !l.productId && l.scannedName) && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs">
                <span className="text-amber-900">
                  <strong>{billLines.filter((l) => !l.productId && l.scannedName).length}</strong>{' '}
                  scanned item(s) in this bill are not yet in your Product Master.
                </span>
                <button
                  type="button"
                  disabled={creatingMissingProducts}
                  onClick={() => void handleAutoCreateMissingBillProducts()}
                  className="rounded bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {creatingMissingProducts
                    ? 'Creating New Products...'
                    : '+ Create Missing New Products & Link'}
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/50 px-4 py-2.5 text-xs">
              <span className="font-semibold text-slate-700">Add Items</span>
              <div className="w-full sm:w-96">
                <TallyCombobox
                  options={productOptions}
                  value=""
                  resetOnSelect
                  onChange={(val) => quickAddBillProduct(val)}
                  placeholder="Search item, SKU or barcode..."
                />
              </div>
            </div>

            <div className="overflow-x-visible">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-2 py-2 w-8">#</th>
                    <th className="px-2 py-2 min-w-[240px]">Product Item</th>
                    {prefs.enableBatchNumber && <th className="px-2 py-2 w-28">Batch #</th>}
                    {prefs.enableMfgDate && <th className="px-2 py-2 w-32">Mfg Date</th>}
                    {prefs.enableExpiryDate && <th className="px-2 py-2 w-32">Exp Date</th>}
                    {prefs.enableVariantMatrix && <th className="px-2 py-2 w-28">Size / Variant</th>}
                    {prefs.enableSerialTracking && <th className="px-2 py-2 w-36">IMEI / Serial No.</th>}
                    <th className="px-2 py-2 w-20 text-right">Qty</th>
                    <th className="px-2 py-2 w-24 text-right">Rate ₹</th>
                    <th className="px-2 py-2 w-16 text-right">Disc%</th>
                    <th className="px-2 py-2 w-16 text-right">GST%</th>
                    <th className="px-2 py-2 w-28 text-right">Amount ₹</th>
                    <th className="px-2 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {billLines.map((line, idx) => {
                    const rowCalc = calculateLineTotals({
                      quantity: Math.max(0, Number(line.quantity) || 0),
                      unitPrice: Math.max(0, Number(line.purchaseRate) || 0),
                      discountPercent: Math.min(100, Math.max(0, Number(line.discountPercent) || 0)),
                      taxPercent: Math.min(100, Math.max(0, Number(line.taxPercent) || 0)),
                      isGstApplicable: !billIsRcm,
                      isTaxInclusive: billIsTaxInclusive,
                    });
                    return (
                      <tr key={idx} className="hover:bg-amber-50/40">
                        <td className="px-2 py-1.5 text-slate-500">{idx + 1}</td>
                        <td className="px-2 py-1.5">
                          <TallyCombobox
                            required={!billLines.some((l) => l.productId) && idx === 0}
                            options={productOptions}
                            value={line.productId}
                            onChange={(val) => selectBillProduct(idx, val)}
                            placeholder="Type product name or SKU..."
                            createLabel="New Item"
                            onQuickCreate={(q) =>
                              setProductModal({
                                rowIdx: idx,
                                initial: {
                                  name: q || line.scannedName || '',
                                  sku: line.scannedSku,
                                  hsnCode: line.scannedHsn,
                                  purchasePrice: Number(line.purchaseRate) || 0,
                                  dealerPrice: Number(line.purchaseRate) || 0,
                                  sellingPrice: Number(line.purchaseRate) || 0,
                                  taxPercent: Number(line.taxPercent) || 18,
                                },
                              })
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
                          {!line.productId && line.scannedName && (
                            <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-amber-800">
                              <span className="truncate">Scanned: {line.scannedName}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setProductModal({
                                    rowIdx: idx,
                                    initial: {
                                      name: line.scannedName,
                                      sku: line.scannedSku,
                                      hsnCode: line.scannedHsn,
                                      purchasePrice: Number(line.purchaseRate) || 0,
                                      dealerPrice: Number(line.purchaseRate) || 0,
                                      sellingPrice: Number(line.purchaseRate) || 0,
                                      taxPercent: Number(line.taxPercent) || 18,
                                    },
                                  })
                                }
                                className="shrink-0 font-semibold text-blue-700 underline hover:text-blue-900"
                              >
                                + Quick Create
                              </button>
                            </div>
                          )}
                        </td>
                        {prefs.enableBatchNumber && (
                          <td className="px-2 py-1.5">
                            <input
                              data-tally-field="true"
                              value={line.batchNumber}
                              onChange={(e) => updateBillLine(idx, { batchNumber: e.target.value })}
                              placeholder="Optional"
                              className="w-full rounded border border-slate-300 px-2 py-1"
                            />
                          </td>
                        )}
                        {prefs.enableMfgDate && (
                          <td className="px-2 py-1.5">
                            <input
                              type="date"
                              data-tally-field="true"
                              value={line.manufacturingDate}
                              onChange={(e) =>
                                updateBillLine(idx, { manufacturingDate: e.target.value })
                              }
                              className="w-full rounded border border-slate-300 px-1.5 py-1"
                            />
                          </td>
                        )}
                        {prefs.enableExpiryDate && (
                          <td className="px-2 py-1.5">
                            <input
                              type="date"
                              data-tally-field="true"
                              value={line.expiryDate}
                              onChange={(e) => updateBillLine(idx, { expiryDate: e.target.value })}
                              className="w-full rounded border border-slate-300 px-1.5 py-1"
                            />
                          </td>
                        )}
                        {prefs.enableVariantMatrix && (
                          <td className="px-2 py-1.5">
                            <input
                              data-tally-field="true"
                              value={line.variantLabel ?? ''}
                              onChange={(e) => updateBillLine(idx, { variantLabel: e.target.value })}
                              placeholder="Size / Color"
                              className="w-full rounded border border-slate-300 px-2 py-1"
                            />
                          </td>
                        )}
                        {prefs.enableSerialTracking && (
                          <td className="px-2 py-1.5">
                            <input
                              data-tally-field="true"
                              value={line.serialNumbers ?? ''}
                              onChange={(e) => updateBillLine(idx, { serialNumbers: e.target.value })}
                              placeholder="Serial / IMEI..."
                              className="w-full rounded border border-slate-300 px-2 py-1"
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
                              onChange={(e) => updateBillLine(idx, { quantity: e.target.value })}
                              className="w-16 rounded border border-slate-300 px-2 py-1 text-right"
                            />
                            {(() => {
                              const cp = products.find((p) => p.id === line.productId);
                              if (!cp?.secondaryUnitName || !(cp.unitConversionRate && cp.unitConversionRate > 1)) {
                                return null;
                              }
                              return (
                                <select
                                  value={line.useAlternateUnit ? 'ALT' : 'BASE'}
                                  onChange={(e) => {
                                    const useAlt = e.target.value === 'ALT';
                                    const factor = cp.unitConversionRate ?? 1;
                                    const baseRate = cp.purchasePrice || Number(line.purchaseRate) || 0;
                                    updateBillLine(idx, {
                                      useAlternateUnit: useAlt,
                                      purchaseRate: String(useAlt ? (baseRate * factor).toFixed(2) : baseRate.toFixed(2)),
                                    });
                                  }}
                                  className="rounded border border-indigo-200 bg-indigo-50 px-1 py-1 text-[10px] font-semibold text-indigo-700"
                                >
                                  <option value="BASE">Pcs</option>
                                  <option value="ALT">{cp.secondaryUnitName} (×{cp.unitConversionRate})</option>
                                </select>
                              );
                            })()}
                          </div>
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            step="0.01"
                            data-tally-field="true"
                            value={line.purchaseRate}
                            onChange={(e) =>
                              updateBillLine(idx, { purchaseRate: e.target.value, customRate: true })
                            }
                            className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                          />
                          {line.productId && lastSupplierRates[line.productId] && (
                            <div className="mt-0.5 text-right text-[10px] font-semibold text-indigo-600">
                              Last: ₹{lastSupplierRates[line.productId].rate.toFixed(2)} ({lastSupplierRates[line.productId].docNumber})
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
                            onChange={(e) =>
                              updateBillLine(idx, { discountPercent: e.target.value })
                            }
                            className="w-full rounded border border-slate-300 px-1.5 py-1 text-right"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="any"
                            data-tally-field="true"
                            value={line.taxPercent}
                            onChange={(e) => updateBillLine(idx, { taxPercent: e.target.value })}
                            className="w-full rounded border border-slate-300 px-1.5 py-1 text-right"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right font-semibold text-slate-900">
                          {line.productId ? `₹${rowCalc.netAmount.toFixed(2)}` : '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {billLines.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setBillLines((prev) => prev.filter((_, i) => i !== idx))
                              }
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
                  onClick={() => setBillLines((prev) => [...prev, emptyBillLine()])}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  + Add Row
                </button>
                <button
                  type="button"
                  onClick={() => setShowMoreOptions((p) => !p)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  {showMoreOptions ? 'Hide Extra Options' : '+ More Options'}
                </button>
                {(showMoreOptions || billIsRcm || Boolean(billCostCentreId)) && (
                  <>
                    <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={billIsRcm}
                        onChange={(e) => setBillIsRcm(e.target.checked)}
                      />
                      <span>Reverse Charge</span>
                    </label>
                    {costCentres.length > 0 && (
                      <select
                        value={billCostCentreId}
                        onChange={(e) => setBillCostCentreId(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-medium text-slate-700"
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
                <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={billIsTaxInclusive}
                    onChange={(e) => setBillIsTaxInclusive(e.target.checked)}
                  />
                  <span>Prices include GST</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-5 text-xs">
                <span>Qty: <strong>{billTotals.qty}</strong></span>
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
                    aria-label="Overall purchase bill discount"
                  />
                  <select
                    value={billDiscountType}
                    onChange={(e) => setBillDiscountType(e.target.value as 'PERCENT' | 'FLAT')}
                    className="rounded border border-slate-300 bg-white px-1.5 py-1"
                    aria-label="Purchase bill discount type"
                  >
                    <option value="PERCENT">%</option>
                    <option value="FLAT">₹</option>
                  </select>
                </span>
                <span>Taxable: <strong>₹{billTotals.taxable.toFixed(2)}</strong></span>
                <span>
                  {purchaseInterState
                    ? `IGST ₹${purchaseGstSplit.igstAmount.toFixed(2)}`
                    : `CGST ₹${purchaseGstSplit.cgstAmount.toFixed(2)} • SGST ₹${purchaseGstSplit.sgstAmount.toFixed(2)}`}
                </span>
                <span className="text-base font-bold text-slate-900">
                  Total: ₹{billTotals.net.toFixed(2)}
                </span>
                {editingBillId && (
                  <button
                    type="button"
                    onClick={cancelEditBill}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
                >
                  {editingBillId ? 'Update Purchase Bill' : 'Save Purchase Bill'}
                </button>
              </div>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Supplier Inv</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bills.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">{b.billNumber}</td>
                    <td className="px-4 py-3">{b.supplier?.name ?? 'Supplier'}</td>
                    <td className="px-4 py-3 text-slate-600">{b.supplierInvoiceNumber}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {new Date(b.purchaseDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      ₹{Number(b.totalAmount ?? 0).toFixed(2)}
                      {(Number(b.igstAmount ?? 0) > 0 ||
                        Number(b.cgstAmount ?? 0) > 0 ||
                        Number(b.sgstAmount ?? 0) > 0) && (
                        <div className="text-[10px] font-medium text-slate-500">
                          {Number(b.igstAmount ?? 0) > 0
                            ? `IGST ₹${Number(b.igstAmount).toFixed(2)}`
                            : `CGST ₹${Number(b.cgstAmount ?? 0).toFixed(2)} • SGST ₹${Number(b.sgstAmount ?? 0).toFixed(2)}`}
                        </div>
                      )}
                      {(b.returnedAmount ?? 0) > 0 && (
                        <div className="text-[11px] font-medium text-rose-700">
                          Ret: -₹{Number(b.returnedAmount ?? 0).toFixed(2)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-emerald-700">
                      ₹{Number(b.paidAmount ?? 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-medium">{b.status}</td>
                    <td className="px-4 py-3 text-right text-xs">
                      <div className="flex flex-wrap justify-end gap-2.5">
                        <button
                          type="button"
                          onClick={() => startEditBill(b)}
                          disabled={(b.returnedAmount ?? 0) > 0 || deletingBillId === b.id}
                          title={
                            (b.returnedAmount ?? 0) > 0
                              ? 'Bills with goods returns cannot be edited'
                              : 'Edit purchase bill'
                          }
                          className="font-semibold text-indigo-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteBill(b)}
                          disabled={
                            deletingBillId === b.id ||
                            Number(b.paidAmount ?? 0) > 0 ||
                            (b.returnedAmount ?? 0) > 0
                          }
                          title={
                            Number(b.paidAmount ?? 0) > 0
                              ? 'Bills with payments cannot be deleted'
                              : (b.returnedAmount ?? 0) > 0
                                ? 'Delete linked goods returns first'
                                : 'Delete purchase bill'
                          }
                          className="font-semibold text-slate-600 hover:text-rose-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {deletingBillId === b.id ? 'Deleting...' : 'Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => startBillReturn(b)}
                          className="font-semibold text-rose-700 hover:underline"
                        >
                          Goods Return
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'grns' && (
        <div className="space-y-6">
          <form
            onKeyDown={handleTallyEnter}
            onSubmit={handleCreateGrn}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4"
          >
            <TallyCombobox
              required
              options={supplierOptions}
              value={grnSupplierId}
              onChange={setGrnSupplierId}
              placeholder="Type Supplier... (Alt+C New)"
              onQuickCreate={(q) => setSupplierModal({ name: q })}
            />
            <select
              data-tally-field="true"
              value={grnPoId}
              onChange={(e) => setGrnPoId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="">-- Direct GRN --</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.poNumber} ({o.supplier.name})
                </option>
              ))}
            </select>
            <input
              type="date"
              required
              data-tally-field="true"
              value={grnDate}
              onChange={(e) => setGrnDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <TallyCombobox
              required
              options={productOptions}
              value={grnProductId}
              onChange={setGrnProductId}
              placeholder="Type Product... (Alt+C New)"
              onQuickCreate={(q) => setProductModal({ rowIdx: -1, initial: { name: q } })}
            />
            {prefs.enableBatchNumber && (
              <input
                data-tally-field="true"
                value={grnBatch}
                onChange={(e) => setGrnBatch(e.target.value)}
                placeholder="Batch # (Optional)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            )}
            {prefs.enableMfgDate && (
              <input
                type="date"
                data-tally-field="true"
                value={grnMfg}
                onChange={(e) => setGrnMfg(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            )}
            {prefs.enableExpiryDate && (
              <input
                type="date"
                data-tally-field="true"
                value={grnExpiry}
                onChange={(e) => setGrnExpiry(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            )}
            <input
              type="number"
              min={1}
              required
              data-tally-field="true"
              value={grnQty}
              onChange={(e) => setGrnQty(e.target.value)}
              placeholder="Qty"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <input
              type="number"
              step="0.01"
              required
              data-tally-field="true"
              value={grnCost}
              onChange={(e) => setGrnCost(e.target.value)}
              placeholder="Unit Cost ₹"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Receive Stock
            </button>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">GRN #</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Godown</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Items</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {grns.map((g) => (
                  <tr key={g.id}>
                    <td className="px-4 py-3 font-medium">{g.grnNumber}</td>
                    <td className="px-4 py-3">{g.supplier.name}</td>
                    <td className="px-4 py-3">{g.godown.name}</td>
                    <td className="px-4 py-3">
                      {new Date(g.receivedDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right">{g.items.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'orders' && (
        <div className="space-y-6">
          <form
            onKeyDown={handleTallyEnter}
            onSubmit={handleCreatePo}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-6"
          >
            <TallyCombobox
              required
              options={supplierOptions}
              value={poSupplierId}
              onChange={setPoSupplierId}
              placeholder="Type Supplier..."
              onQuickCreate={(q) => setSupplierModal({ name: q })}
            />
            <input
              type="date"
              required
              data-tally-field="true"
              value={poDate}
              onChange={(e) => setPoDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <TallyCombobox
              required
              options={productOptions}
              value={poProductId}
              onChange={(val) => {
                setPoProductId(val);
                setPoCustomRate(false);
                if (val) {
                  const hit = lastPoSupplierRates[val];
                  const prod = products.find((p) => p.id === val);
                  setPoRate(String(hit ? hit.rate : (prod?.purchasePrice ?? 0)));
                }
              }}
              placeholder="Type Product..."
              onQuickCreate={(q) => setProductModal({ rowIdx: -1, initial: { name: q } })}
            />
            <input
              type="number"
              min={1}
              required
              data-tally-field="true"
              value={poQty}
              onChange={(e) => setPoQty(e.target.value)}
              placeholder="Qty"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <div>
              <input
                type="number"
                step="0.01"
                required
                data-tally-field="true"
                value={poRate}
                onChange={(e) => {
                  setPoCustomRate(true);
                  setPoRate(e.target.value);
                }}
                placeholder="Rate ₹"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              {poProductId && lastPoSupplierRates[poProductId] && (
                <div className="mt-0.5 text-[10px] font-semibold text-indigo-600">
                  Last: ₹{lastPoSupplierRates[poProductId].rate.toFixed(2)} ({lastPoSupplierRates[poProductId].docNumber})
                </div>
              )}
            </div>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white"
            >
              Create PO
            </button>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">PO #</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3 font-medium">{o.poNumber}</td>
                    <td className="px-4 py-3">{o.supplier.name}</td>
                    <td className="px-4 py-3">
                      {new Date(o.orderDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right">₹{o.totalAmount.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right text-xs font-medium">{o.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-6">
          <form
            onKeyDown={handleTallyEnter}
            onSubmit={handleCreatePayment}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-6"
          >
            <TallyCombobox
              required
              options={supplierOptions}
              value={paySupplierId}
              onChange={setPaySupplierId}
              placeholder="Type Supplier..."
            />
            <select
              data-tally-field="true"
              value={payBillId}
              onChange={(e) => setPayBillId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="">-- Bill (Optional) --</option>
              {bills
                .filter((b) => !paySupplierId || b.supplier.id === paySupplierId)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.billNumber} (Bal: ₹{(b.totalAmount - b.paidAmount).toFixed(0)})
                  </option>
                ))}
            </select>
            <input
              type="date"
              required
              data-tally-field="true"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <select
              data-tally-field="true"
              value={payMode}
              onChange={(e) => setPayMode(e.target.value as PaymentMode)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="0.01"
              required
              data-tally-field="true"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              placeholder="Amount ₹ *"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <div className="flex gap-2">
              <input
                data-tally-field="true"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="UTR/Ref"
                className="w-24 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="flex-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Pay
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Payment #</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Mode / Ref</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-medium">{p.paymentNumber}</td>
                    <td className="px-4 py-3">{p.supplier.name}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {p.paymentMode} {p.referenceNo ? `(${p.referenceNo})` : ''}
                    </td>
                    <td className="px-4 py-3">
                      {new Date(p.paymentDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                      ₹{p.amount.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'returns' && printReturn && (
        <VoucherPrintView
          business={{
            name: prefs.name || 'Authorized Company',
            legalName: prefs.legalName,
            tagline: prefs.tagline,
            gstin: prefs.gstin,
            phone: prefs.phone,
            email: prefs.email,
            address: prefs.address,
            city: prefs.city,
            state: prefs.state,
            pinCode: prefs.pinCode,
            logoDataUrl: prefs.logoDataUrl,
            invoicePageSize: prefs.invoicePageSize,
            invoiceFooterNote: prefs.invoiceFooterNote,
            signatureDataUrl: prefs.signatureDataUrl,
            stampDataUrl: prefs.stampDataUrl,
            digitalSignatureEnabled: prefs.digitalSignatureEnabled,
            signatoryName: prefs.signatoryName,
            signatoryDesignation: prefs.signatoryDesignation,
            defaultPrintFormat: prefs.defaultPrintFormat,
          } satisfies InvoiceBusinessProfile}
          voucher={{
            docCategory: 'PURCHASE_RETURN',
            docHeading: 'PURCHASE RETURN / DEBIT NOTE',
            docNumber: printReturn.returnNumber,
            docDate: printReturn.returnDate,
            extraMeta: printReturn.purchaseBill?.billNumber
              ? [{ label: 'Against Purchase Bill', value: printReturn.purchaseBill.billNumber }]
              : undefined,
            partyLabel: 'Returned To (Supplier)',
            partyName: printReturn.supplier.name,
            items:
              printReturn.items && printReturn.items.length > 0
                ? printReturn.items.map((it) => ({
                    id: it.id,
                    name: it.product.name,
                    sublabel: `SKU: ${it.product.sku} • ${it.deductStock ? 'Stock Deducted' : 'No Stock Change'}`,
                    quantity: it.quantity,
                    unitPrice: it.quantity > 0 ? it.totalAmount / it.quantity : 0,
                    totalAmount: it.totalAmount,
                  }))
                : [
                    {
                      id: printReturn.id,
                      name: printReturn.reason || 'Purchase Goods Return / Debit Adjustment',
                      quantity: 1,
                      unitPrice: printReturn.totalAmount,
                      totalAmount: printReturn.totalAmount,
                    },
                  ],
            totalAmount: printReturn.totalAmount,
            notesLabel: 'Return Reason & Notes',
            notesText: printReturn.reason || prefs.invoiceFooterNote || undefined,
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
                <span className="rounded bg-amber-300 px-2 py-0.5 font-bold text-slate-900">
                  PURCHASE RETURN / SUPPLIER DEBIT NOTE
                </span>
                <span>Type to search • Enter: Next • Ctrl+S: Post Return</span>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={retLumpSumMode}
                  onChange={(e) => setRetLumpSumMode(e.target.checked)}
                />
                Lump-Sum Debit (No Stock Deduction)
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:grid-cols-5">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Supplier *
                </label>
                <div className="mt-1">
                  <TallyCombobox
                    required
                    options={supplierOptions}
                    value={retSupplierId}
                    onChange={(val) => {
                      setRetSupplierId(val);
                      if (retBillId) {
                        const b = bills.find((x) => x.id === retBillId);
                        if (b && b.supplier.id !== val) setRetBillId('');
                      }
                    }}
                    placeholder="Type Supplier..."
                    onQuickCreate={(q) => setSupplierModal({ name: q })}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Against Bill (Optional)
                </label>
                <select
                  data-tally-field="true"
                  value={retBillId}
                  onChange={(e) => {
                    const bId = e.target.value;
                    setRetBillId(bId);
                    if (bId) {
                      const b = bills.find((x) => x.id === bId);
                      if (b) populateReturnFromBill(b);
                    } else {
                      setRetLines([
                        { productId: '', quantity: 1, batchNumber: '', deductStock: true },
                      ]);
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                >
                  <option value="">-- Direct Return (No Bill) --</option>
                  {bills
                    .filter((b) => !retSupplierId || b.supplier.id === retSupplierId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.billNumber} ({b.supplierInvoiceNumber})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  From Godown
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
                  placeholder="Damaged / Expired / Short..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
            </div>

            {retLumpSumMode ? (
              <div className="p-4 flex flex-wrap items-end gap-4">
                <div className="w-64">
                  <label className="block text-[11px] font-semibold uppercase text-slate-600">
                    Debit Note Amount ₹ *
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
                {retBillId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-4 py-2 text-xs text-amber-900 border-b border-amber-200">
                    <span>
                      Loaded items from Purchase Bill. Enter quantity to return to supplier (0 skips
                      line).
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
                                (l.billedQty ?? l.quantity) - (l.alreadyReturnedQty ?? 0),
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
                          setRetLines((prev) => prev.map((l) => ({ ...l, quantity: 0 })))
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
                      {retBillId && <th className="px-3 py-2 text-right">Billed / Rem</th>}
                      <th className="px-3 py-2 w-24 text-right">Return Qty</th>
                      {prefs.enableBatchNumber && <th className="px-3 py-2 w-28">Batch No</th>}
                      <th className="px-3 py-2 w-32 text-center">Deduct Stock?</th>
                      <th className="px-3 py-2 w-28 text-right">Return ₹</th>
                      {!retBillId && <th className="px-2 py-2 w-8"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {retLines.map((rl, idx) => {
                      const prod = products.find((x) => x.id === rl.productId);
                      const maxRem =
                        rl.billedQty !== undefined
                          ? Math.max(0, rl.billedQty - (rl.alreadyReturnedQty ?? 0))
                          : undefined;
                      let lineTotal = 0;
                      if (rl.productId && rl.quantity > 0) {
                        if (rl.unitNetPerQty !== undefined) {
                          lineTotal = rl.unitNetPerQty * rl.quantity;
                        } else if (prod) {
                          lineTotal = calculateLineTotals({
                            quantity: rl.quantity,
                            unitPrice: prod.purchasePrice,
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
                            {retBillId ? (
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
                                placeholder="Type product to return..."
                              />
                            )}
                          </td>
                          {retBillId && (
                            <td className="px-3 py-1.5 text-right text-slate-600">
                              {rl.billedQty} /{' '}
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
                          {prefs.enableBatchNumber && (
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
                                placeholder="FEFO / Batch"
                                className="w-full rounded border border-slate-300 px-2 py-1"
                              />
                            </td>
                          )}
                          <td className="px-3 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={rl.deductStock}
                              onChange={(e) =>
                                setRetLines((prev) => {
                                  const copy = [...prev];
                                  copy[idx] = { ...copy[idx], deductStock: e.target.checked };
                                  return copy;
                                })
                              }
                              title="Keep checked to deduct returned stock from godown (uncheck if stock was already written off)"
                            />
                          </td>
                          <td className="px-3 py-1.5 text-right font-semibold text-slate-900">
                            ₹{lineTotal.toFixed(2)}
                          </td>
                          {!retBillId && (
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
                {!retLumpSumMode && !retBillId && (
                  <button
                    type="button"
                    onClick={() =>
                      setRetLines((prev) => [
                        ...prev,
                        { productId: '', quantity: 1, batchNumber: '', deductStock: true },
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
                  Return Total: ₹{returnCalculatedTotal.toFixed(2)}
                </span>
                <button
                  type="submit"
                  className="rounded-lg bg-rose-600 px-5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  Post Purchase Return (Ctrl+S)
                </button>
              </div>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Return #</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Bill</th>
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
                    <td className="px-4 py-3">{r.supplier.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.purchaseBill?.billNumber ?? 'Direct'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.items && r.items.length > 0 && (
                        <div className="space-y-0.5">
                          {r.items.map((it) => (
                            <div key={it.id}>
                              • {it.product.name} × {it.quantity}{' '}
                              <span className="text-[10px] text-slate-500">
                                ({it.deductStock ? 'Stock Deducted' : 'No Stock Change'})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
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

      {supplierModal && (
        <QuickSupplierModal
          initial={supplierModal}
          onClose={() => setSupplierModal(null)}
          onSaved={(saved) => {
            setSupplierModal(null);
            if (tab === 'bills') setBillSupplierId(saved.id);
            else if (tab === 'grns') setGrnSupplierId(saved.id);
            else if (tab === 'orders') setPoSupplierId(saved.id);
            else if (tab === 'returns') setRetSupplierId(saved.id);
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
            if (idx >= 0) {
              updateBillLine(idx, {
                productId: saved.id,
                scannedName: undefined,
                purchaseRate: String(saved.purchasePrice),
                taxPercent: String(saved.taxPercent),
              });
            } else if (tab === 'grns') {
              setGrnProductId(saved.id);
              setGrnCost(String(saved.purchasePrice));
            } else if (tab === 'orders') {
              setPoProductId(saved.id);
              setPoRate(String(saved.purchasePrice));
            }
            void loadAll();
          }}
        />
      )}
      {billCameraOpen && (
        <CameraCaptureModal
          title="Capture Purchase Bill Photo (Local OCR • Not Saved)"
          enableBarcodeDetection={false}
          onCapture={(file) => void scanBillFile(file)}
          onClose={() => setBillCameraOpen(false)}
        />
      )}
      {billReviewResult && (
        <PurchaseScanReviewModal
          scanResult={billReviewResult}
          suppliers={suppliers}
          products={products}
          submitting={confirmingReview}
          onCancel={() => setBillReviewResult(null)}
          onConfirmFillForm={(payload) => applyVerifiedPurchaseReview(payload, false)}
          onConfirmPostNow={(payload) => applyVerifiedPurchaseReview(payload, true)}
        />
      )}
    </ErpShell>
  );
}
