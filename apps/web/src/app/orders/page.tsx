'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ORDER_SOURCES,
  ORDER_STATUSES,
  PERMISSIONS,
  calculateLineTotals,
  type OrderSource,
  type OrderStatus,
} from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import {
  QuickDealerModal,
  QuickProductModal,
  type QuickDealerInitial,
  type QuickProductInitial,
} from '@/components/quick-master-modals';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { handleTallyEnter } from '@/lib/tally-keyboard';

interface OrderRow {
  id: string;
  orderNumber: string;
  orderSource: OrderSource;
  status: OrderStatus;
  orderDate: string;
  dealerId: string;
  dealer: { id: string; name: string; shopName: string; mobile: string };
  bookedBy: string;
  totalQuantity: number;
  totalAmount: number;
  remarks: string | null;
  invoices?: Array<{ id: string; invoiceNumber: string }>;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    sku: string;
    quantity: number;
    freeQuantity: number;
    unitPrice: number;
    discountPercent: number;
    taxPercent: number;
    totalAmount: number;
  }>;
}

interface OrdersResponse {
  summary: { count: number; totalAmount: number; totalQuantity: number };
  orders: OrderRow[];
}

interface DealerMaster {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  gstin?: string | null;
  outstanding: number;
}

interface ProductMaster {
  id: string;
  name: string;
  sku: string;
  hsnCode?: string | null;
  barcode?: string | null;
  purchasePrice: number;
  dealerPrice: number;
  sellingPrice: number;
  taxPercent: number;
  currentStock: number;
}

interface EditLine {
  productId: string;
  quantity: number;
  freeQuantity: number;
  discountPercent: number;
  unitPrice?: number;
  customRate?: boolean;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

export default function OrdersPage() {
  const { user } = useAuth();
  const canApprove = user?.permissions.includes(PERMISSIONS.ORDERS_APPROVE) ?? false;
  const canCancel = user?.permissions.includes(PERMISSIONS.ORDERS_CANCEL) ?? false;
  const canEdit =
    (user?.permissions.includes(PERMISSIONS.ORDERS_BOOK) ||
      user?.permissions.includes(PERMISSIONS.ORDERS_APPROVE)) ??
    false;

  const [date, setDate] = useState(todayStr());
  const [sourceFilter, setSourceFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [data, setData] = useState<OrdersResponse | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Masters for Edit Order modal
  const [dealers, setDealers] = useState<DealerMaster[]>([]);
  const [products, setProducts] = useState<ProductMaster[]>([]);
  const [editingOrder, setEditingOrder] = useState<OrderRow | null>(null);
  const [editDealerId, setEditDealerId] = useState('');
  const [editSource, setEditSource] = useState<OrderSource>('PHONE');
  const [editDate, setEditDate] = useState(todayStr());
  const [editRemarks, setEditRemarks] = useState('');
  const [editLines, setEditLines] = useState<EditLine[]>([]);
  const [lastDealerRates, setLastDealerRates] = useState<
    Record<string, { unitPrice: number; discountPercent: number; invoiceNumber: string; invoiceDate: string }>
  >({});
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (!editDealerId) {
      setLastDealerRates({});
      return;
    }
    let active = true;
    void apiFetch<{
      rates: Record<
        string,
        { unitPrice: number; discountPercent: number; invoiceNumber: string; invoiceDate: string }
      >;
    }>(`/sales/last-rates?dealerId=${encodeURIComponent(editDealerId)}`)
      .then((res) => {
        if (active) setLastDealerRates(res?.rates ?? {});
      })
      .catch(() => {
        if (active) setLastDealerRates({});
      });
    return () => {
      active = false;
    };
  }, [editDealerId]);

  const [dealerModal, setDealerModal] = useState<QuickDealerInitial | null>(null);
  const [productModal, setProductModal] = useState<{
    rowIdx: number;
    initial: QuickProductInitial;
  } | null>(null);

  const loadOrders = useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams();
      if (date) params.set('date', date);
      if (sourceFilter) params.set('orderSource', sourceFilter);
      if (statusFilter) params.set('status', statusFilter);
      const res = await apiFetch<OrdersResponse>(`/orders?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load orders');
    }
  }, [date, sourceFilter, statusFilter]);

  const loadMasters = useCallback(async () => {
    try {
      const [dlrs, prods] = await Promise.all([
        apiFetch<DealerMaster[]>('/dealers'),
        apiFetch<ProductMaster[]>('/masters/products?activeOnly=true'),
      ]);
      setDealers(dlrs);
      setProducts(prods);
    } catch {
      // Masters are only needed when editing; handled if user opens Edit
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (canEdit) {
      void loadMasters();
    }
  }, [canEdit, loadMasters]);

  async function updateStatus(orderId: string, status: OrderStatus) {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update order status');
    }
  }

  function isOrderEditable(o: OrderRow): boolean {
    if (!canEdit) return false;
    if (['DRAFT', 'SUBMITTED', 'ON_HOLD', 'APPROVED', 'PARTIALLY_FULFILLED'].includes(o.status)) {
      return true;
    }
    if (o.status === 'DISPATCHED' && (!o.invoices || o.invoices.length === 0)) {
      return true;
    }
    return false;
  }

  function openEditModal(o: OrderRow) {
    setError(null);
    setSuccess(null);
    if (dealers.length === 0 || products.length === 0) {
      void loadMasters();
    }
    setEditingOrder(o);
    setEditDealerId(o.dealer.id);
    setEditSource(o.orderSource);
    setEditDate(new Date(o.orderDate).toISOString().slice(0, 10));
    setEditRemarks(o.remarks ?? '');
    setEditLines(
      o.items.map((it) => ({
        productId: it.productId,
        quantity: it.quantity,
        freeQuantity: it.freeQuantity,
        discountPercent: it.discountPercent,
        unitPrice: it.unitPrice,
        customRate: true,
      })),
    );
  }

  const saveEditedOrder = useCallback(async () => {
    if (!editingOrder) return;
    const validLines = editLines
      .filter((l) => l.productId && l.quantity > 0)
      .map((l) => {
        const prod = products.find((p) => p.id === l.productId);
        const fallbackRate = prod ? (prod.dealerPrice > 0 ? prod.dealerPrice : prod.sellingPrice) : 0;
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
        };
      });
    if (!editDealerId || validLines.length === 0) {
      setError('Select a dealer and keep at least one item with qty > 0.');
      return;
    }
    setSavingEdit(true);
    setError(null);
    try {
      const updated = await apiFetch<{ orderNumber: string; status: OrderStatus }>(
        `/orders/${editingOrder.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            dealerId: editDealerId,
            orderSource: editSource,
            orderDate: editDate,
            remarks: editRemarks.trim() || null,
            items: validLines,
          }),
        },
      );
      setEditingOrder(null);
      setSuccess(`Order ${updated.orderNumber} updated (Status: ${updated.status}).`);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update order');
    } finally {
      setSavingEdit(false);
    }
  }, [editingOrder, editDealerId, editSource, editDate, editRemarks, editLines, products, lastDealerRates, loadOrders]);

  useEffect(() => {
    if (!editingOrder) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dealerModal && !productModal) {
        setEditingOrder(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveEditedOrder();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingOrder, dealerModal, productModal, saveEditedOrder]);

  const dealerOptions: TallyOption[] = useMemo(
    () =>
      dealers.map((d) => ({
        value: d.id,
        label: d.shopName,
        sublabel: `${d.mobile} • Due ₹${d.outstanding.toFixed(0)}`,
        keywords: `${d.name} ${d.gstin ?? ''}`,
      })),
    [dealers],
  );

  const productOptions: TallyOption[] = useMemo(
    () =>
      products.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: `Stk: ${p.currentStock} • ₹${(p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice).toFixed(0)}`,
        keywords: `${p.sku} ${p.barcode ?? ''}`,
      })),
    [products],
  );

  const editTotals = useMemo(
    () =>
      editLines.reduce(
        (acc, l) => {
          const p = products.find((x) => x.id === l.productId);
          if (!p) return acc;
          const rate = p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice;
          const calc = calculateLineTotals({
            quantity: l.quantity,
            unitPrice: rate,
            discountPercent: l.discountPercent,
            taxPercent: p.taxPercent,
            isGstApplicable: true,
          });
          return {
            qty: acc.qty + l.quantity + l.freeQuantity,
            gross: acc.gross + calc.grossAmount,
            discount: acc.discount + calc.discountAmount,
            tax: acc.tax + calc.taxAmount,
            net: acc.net + calc.netAmount,
          };
        },
        { qty: 0, gross: 0, discount: 0, tax: 0, net: 0 },
      ),
    [editLines, products],
  );

  return (
    <ErpShell
      title="Daily Order Register & Order Management"
      subtitle="View, approve, and edit Phone, Market Visit, and Counter orders even after order receipt"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => setDate(todayStr())}
            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setDate('')}
            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            All Dates
          </button>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All Sources</option>
            {ORDER_SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All Statuses</option>
            {ORDER_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-700">
          <span>Orders: {data?.summary.count ?? 0}</span>
          <span>Qty: {data?.summary.totalQuantity ?? 0}</span>
          <span className="text-blue-700">
            Total: ₹{(data?.summary.totalAmount ?? 0).toFixed(2)}
          </span>
          <Link
            href="/order-booking"
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            + Book Order
          </Link>
        </div>
      </div>

      {error && !editingOrder && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {success}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Order #</th>
              <th className="px-4 py-3">Dealer</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Booked By</th>
              <th className="px-4 py-3">Date/Time</th>
              <th className="px-4 py-3 text-right">Qty</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.orders ?? []).length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-6 text-center text-slate-500">
                  No orders match the selected filters.
                </td>
              </tr>
            ) : (
              data?.orders.map((o) => (
                <React.Fragment key={o.id}>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <button
                        type="button"
                        onClick={() => setExpandedId(expandedId === o.id ? null : o.id)}
                        className="text-blue-600 hover:underline"
                      >
                        {o.orderNumber}
                      </button>
                      {o.invoices && o.invoices.length > 0 && (
                        <div className="text-[11px] text-emerald-700">
                          Inv: {o.invoices.map((i) => i.invoiceNumber).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{o.dealer.shopName}</div>
                      <div className="text-xs text-slate-500">{o.dealer.mobile}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">{o.orderSource}</td>
                    <td className="px-4 py-3 text-slate-700">{o.bookedBy}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {new Date(o.orderDate).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right">{o.totalQuantity}</td>
                    <td className="px-4 py-3 text-right font-semibold">
                      ₹{o.totalAmount.toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                        {o.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 text-xs whitespace-nowrap">
                      {isOrderEditable(o) && (
                        <button
                          type="button"
                          onClick={() => openEditModal(o)}
                          className="font-semibold text-blue-700 hover:underline"
                        >
                          Edit Order
                        </button>
                      )}
                      {canApprove && ['SUBMITTED', 'ON_HOLD'].includes(o.status) && (
                        <button
                          type="button"
                          onClick={() => void updateStatus(o.id, 'APPROVED')}
                          className="font-semibold text-emerald-700 hover:underline"
                        >
                          Approve
                        </button>
                      )}
                      {canApprove && o.status === 'SUBMITTED' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void updateStatus(o.id, 'ON_HOLD')}
                            className="text-amber-700 hover:underline"
                          >
                            Hold
                          </button>
                          <button
                            type="button"
                            onClick={() => void updateStatus(o.id, 'REJECTED')}
                            className="text-rose-700 hover:underline"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {canCancel &&
                        ['DRAFT', 'SUBMITTED', 'APPROVED', 'ON_HOLD'].includes(o.status) && (
                          <button
                            type="button"
                            onClick={() => void updateStatus(o.id, 'CANCELLED')}
                            className="text-slate-600 hover:underline"
                          >
                            Cancel
                          </button>
                        )}
                    </td>
                  </tr>
                  {expandedId === o.id && (
                    <tr className="bg-slate-50">
                      <td colSpan={9} className="px-6 py-3">
                        <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
                          <span>
                            Order Items {o.remarks ? `— Remarks: ${o.remarks}` : ''}
                          </span>
                          {isOrderEditable(o) && (
                            <button
                              type="button"
                              onClick={() => openEditModal(o)}
                              className="rounded border border-blue-200 bg-white px-2 py-0.5 text-blue-700 hover:bg-blue-50"
                            >
                              Modify Items / Qty
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 text-xs text-slate-600">
                          {o.items.map((it) => (
                            <div key={it.id}>
                              • {it.productName}: {it.quantity}
                              {it.freeQuantity > 0 ? `+${it.freeQuantity} free` : ''} × ₹
                              {it.unitPrice.toFixed(2)} = ₹{it.totalAmount.toFixed(2)}
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editingOrder && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-4xl rounded-xl border-2 border-slate-300 bg-white shadow-2xl overflow-visible max-h-[92vh] flex flex-col">
            <div className="flex flex-wrap items-center justify-between rounded-t-lg bg-slate-800 px-4 py-2.5 text-xs text-white">
              <div className="flex items-center gap-2">
                <span className="rounded bg-amber-300 px-2 py-0.5 font-bold text-slate-900">
                  EDIT ORDER
                </span>
                <span className="font-semibold">{editingOrder.orderNumber}</span>
                <span className="text-slate-300">({editingOrder.status})</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="hidden sm:inline text-slate-300">
                  Alt+C: New • Alt+E: Edit • Ctrl+S: Save • Esc: Close
                </span>
                <button
                  type="button"
                  onClick={() => setEditingOrder(null)}
                  className="rounded px-2 py-0.5 text-slate-300 hover:bg-slate-700 hover:text-white"
                >
                  Esc
                </button>
              </div>
            </div>

            <form
              onKeyDown={handleTallyEnter}
              onSubmit={(e) => {
                e.preventDefault();
                void saveEditedOrder();
              }}
              className="overflow-y-auto p-4 space-y-4"
            >
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              {editingOrder.status === 'APPROVED' && !canApprove && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Note: Editing an already APPROVED order without approval permission moves it back
                  to SUBMITTED for manager re-approval.
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold uppercase text-slate-600">
                    Dealer / Shop (Alt+C New • Alt+E Edit) *
                  </label>
                  <div className="mt-1">
                    <TallyCombobox
                      required
                      options={dealerOptions}
                      value={editDealerId}
                      onChange={setEditDealerId}
                      placeholder="Type dealer or shop name..."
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
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase text-slate-600">
                    Order Source
                  </label>
                  <select
                    data-tally-field="true"
                    value={editSource}
                    onChange={(e) => setEditSource(e.target.value as OrderSource)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  >
                    {ORDER_SOURCES.map((src) => (
                      <option key={src} value={src}>
                        {src}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase text-slate-600">
                    Order Date
                  </label>
                  <input
                    type="date"
                    data-tally-field="true"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-600">
                  Remarks
                </label>
                <input
                  data-tally-field="true"
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                  placeholder="Delivery note / order edit remarks..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div className="overflow-visible rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-100 text-left font-semibold uppercase text-slate-600">
                    <tr>
                      <th className="px-2 py-2 w-8">#</th>
                      <th className="px-2 py-2">Product Item (Type to search)</th>
                      <th className="px-2 py-2 w-20 text-right">Qty</th>
                      <th className="px-2 py-2 w-20 text-right">Free</th>
                      <th className="px-2 py-2 w-24 text-right">Rate</th>
                      <th className="px-2 py-2 w-20 text-right">Disc %</th>
                      <th className="px-2 py-2 w-28 text-right">Amount</th>
                      <th className="px-2 py-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {editLines.map((line, idx) => {
                      const prod = products.find((p) => p.id === line.productId);
                      const fallbackRate = prod
                        ? prod.dealerPrice > 0
                          ? prod.dealerPrice
                          : prod.sellingPrice
                        : 0;
                      const lastPartyRate = line.productId ? lastDealerRates[line.productId] : undefined;
                      const rate =
                        typeof line.unitPrice === 'number' && Number.isFinite(line.unitPrice)
                          ? line.unitPrice
                          : (lastPartyRate?.unitPrice ?? fallbackRate);
                      const calc = prod
                        ? calculateLineTotals({
                            quantity: line.quantity,
                            unitPrice: rate,
                            discountPercent: line.discountPercent,
                            taxPercent: prod.taxPercent,
                            isGstApplicable: true,
                          })
                        : null;
                      return (
                        <tr key={idx}>
                          <td className="px-2 py-1.5 text-slate-400">{idx + 1}</td>
                          <td className="px-2 py-1.5">
                            <TallyCombobox
                              options={productOptions}
                              value={line.productId}
                              onChange={(val) =>
                                setEditLines((prev) => {
                                  const copy = [...prev];
                                  const hit = val ? lastDealerRates[val] : undefined;
                                  const pickedProd = products.find((p) => p.id === val);
                                  const defRate = pickedProd
                                    ? pickedProd.dealerPrice > 0
                                      ? pickedProd.dealerPrice
                                      : pickedProd.sellingPrice
                                    : undefined;
                                  copy[idx] = {
                                    ...copy[idx],
                                    productId: val,
                                    unitPrice: hit ? hit.unitPrice : defRate,
                                    discountPercent: hit ? hit.discountPercent : copy[idx].discountPercent,
                                    customRate: false,
                                  };
                                  if (val && idx === copy.length - 1) {
                                    copy.push({
                                      productId: '',
                                      quantity: 1,
                                      freeQuantity: 0,
                                      discountPercent: 0,
                                    });
                                  }
                                  return copy;
                                })
                              }
                              placeholder="Type product or SKU..."
                              createLabel="New Item"
                              onQuickCreate={(q) =>
                                setProductModal({ rowIdx: idx, initial: { name: q } })
                              }
                              onQuickEdit={(id) => {
                                const prodItem = products.find((x) => x.id === id);
                                if (prodItem) {
                                  setProductModal({
                                    rowIdx: idx,
                                    initial: {
                                      id: prodItem.id,
                                      name: prodItem.name,
                                      sku: prodItem.sku,
                                      hsnCode: prodItem.hsnCode,
                                      purchasePrice: prodItem.purchasePrice,
                                      dealerPrice: prodItem.dealerPrice,
                                      sellingPrice: prodItem.sellingPrice,
                                      taxPercent: prodItem.taxPercent,
                                    },
                                  });
                                }
                              }}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={1}
                              data-tally-field="true"
                              value={line.quantity}
                              onChange={(e) =>
                                setEditLines((prev) => {
                                  const copy = [...prev];
                                  copy[idx] = {
                                    ...copy[idx],
                                    quantity: Math.max(1, Number(e.target.value) || 1),
                                  };
                                  return copy;
                                })
                              }
                              className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              data-tally-field="true"
                              value={line.freeQuantity}
                              onChange={(e) =>
                                setEditLines((prev) => {
                                  const copy = [...prev];
                                  copy[idx] = {
                                    ...copy[idx],
                                    freeQuantity: Math.max(0, Number(e.target.value) || 0),
                                  };
                                  return copy;
                                })
                              }
                              className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={!prod}
                              data-tally-field="true"
                              value={prod ? rate : ''}
                              onChange={(e) =>
                                setEditLines((prev) => {
                                  const copy = [...prev];
                                  copy[idx] = {
                                    ...copy[idx],
                                    unitPrice: Math.max(0, Number(e.target.value) || 0),
                                    customRate: true,
                                  };
                                  return copy;
                                })
                              }
                              className="w-full rounded border border-slate-300 px-2 py-1 text-right disabled:bg-slate-50"
                            />
                            {lastPartyRate && (
                              <div className="mt-0.5 text-right text-[10px] font-semibold text-indigo-600">
                                Last: ₹{lastPartyRate.unitPrice.toFixed(2)}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              data-tally-field="true"
                              value={line.discountPercent}
                              onChange={(e) =>
                                setEditLines((prev) => {
                                  const copy = [...prev];
                                  copy[idx] = {
                                    ...copy[idx],
                                    discountPercent: Math.min(
                                      100,
                                      Math.max(0, Number(e.target.value) || 0),
                                    ),
                                  };
                                  return copy;
                                })
                              }
                              className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right font-semibold">
                            {calc ? `₹${calc.netAmount.toFixed(2)}` : '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            {editLines.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditLines((prev) => prev.filter((_, i) => i !== idx))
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

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() =>
                    setEditLines((prev) => [
                      ...prev,
                      { productId: '', quantity: 1, freeQuantity: 0, discountPercent: 0 },
                    ])
                  }
                  className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  + Add Item Row
                </button>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <span>Qty: {editTotals.qty}</span>
                  <span>GST: ₹{editTotals.tax.toFixed(2)}</span>
                  <span className="text-base font-bold text-slate-900">
                    Total: ₹{editTotals.net.toFixed(2)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingOrder(null)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="rounded-lg bg-blue-600 px-5 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {savingEdit ? 'Saving...' : 'Save Order Changes (Ctrl+S)'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {dealerModal && (
        <QuickDealerModal
          initial={dealerModal}
          onClose={() => setDealerModal(null)}
          onSaved={(saved) => {
            setDealerModal(null);
            setEditDealerId(saved.id);
            void loadMasters();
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
            setEditLines((prev) => {
              const copy = [...prev];
              if (copy[idx]) copy[idx] = { ...copy[idx], productId: saved.id };
              return copy;
            });
            void loadMasters();
          }}
        />
      )}
    </ErpShell>
  );
}
