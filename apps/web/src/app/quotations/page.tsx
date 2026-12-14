'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PERMISSIONS, SUPPORTED_CURRENCIES, calculateLineTotals } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { VoucherPrintView } from '@/components/voucher-print-view';
import {
  QuickDealerModal,
  QuickProductModal,
  type QuickDealerInitial,
  type QuickProductInitial,
} from '@/components/quick-master-modals';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { emailVoucherPdf, whatsappVoucherPdf } from '@/lib/email-share';
import { useBusinessPreferences } from '@/lib/industry-prefs';
import type { InvoiceBusinessProfile } from '@/lib/invoice-print';
import { handleTallyEnter } from '@/lib/tally-keyboard';

interface Dealer {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  gstin: string | null;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  hsnCode: string | null;
  dealerPrice: number;
  sellingPrice: number;
  taxPercent: number;
  variantSize?: string | null;
  variantColor?: string | null;
}

interface QuotationRow {
  id: string;
  quotationNumber: string;
  quotationDate: string;
  validUntil: string | null;
  status: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  currencyCode?: string;
  exchangeRate?: number;
  termsAndNotes: string | null;
  contactName?: string | null;
  contactMobile?: string | null;
  convertedInvoiceId: string | null;
  convertedInvId?: string | null;
  dealer: Dealer;
  items: Array<{
    id: string;
    productId: string;
    quantity: number;
    unitPrice: number;
    discountPercent: number;
    taxPercent: number;
    totalAmount: number;
    variantLabel: string | null;
    product: { id: string; name: string; sku: string; hsnCode: string | null };
  }>;
}

interface QuoteLine {
  productId: string;
  quantity: number;
  unitPrice: string;
  discountPercent: string;
  variantLabel: string;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

const STATUS_BADGE: Record<string, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  SENT: 'bg-blue-50 text-blue-700',
  ACCEPTED: 'bg-emerald-50 text-emerald-700',
  CHALLAN_ISSUED: 'bg-teal-50 text-teal-700',
  CONVERTED: 'bg-indigo-50 text-indigo-700',
  REJECTED: 'bg-rose-50 text-rose-700',
  EXPIRED: 'bg-amber-50 text-amber-700',
};

export default function QuotationsPage() {
  const { user } = useAuth();
  const { prefs } = useBusinessPreferences();
  const canCreate = user?.permissions.includes(PERMISSIONS.SALES_CREATE) ?? false;
  const canManageDealers = user?.permissions.includes(PERMISSIONS.DEALERS_MANAGE) ?? false;
  const canManageProducts = user?.permissions.includes(PERMISSIONS.PRODUCTS_MANAGE) ?? false;

  const [tab, setTab] = useState<'list' | 'create'>('list');
  const [quotations, setQuotations] = useState<QuotationRow[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [printQuote, setPrintQuote] = useState<QuotationRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [dealerModal, setDealerModal] = useState<QuickDealerInitial | null>(null);
  const [productModal, setProductModal] = useState<{
    rowIdx: number;
    initial: QuickProductInitial;
  } | null>(null);

  const [dealerId, setDealerId] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactMobile, setContactMobile] = useState('');
  const [quotationDate, setQuotationDate] = useState(todayStr());
  const [validUntil, setValidUntil] = useState('');
  const [currencyCode, setCurrencyCode] = useState('INR');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [termsAndNotes, setTermsAndNotes] = useState(
    '1. Prices valid for 15 days from quotation date.\n2. Taxes extra as applicable.',
  );
  const [lines, setLines] = useState<QuoteLine[]>([
    { productId: '', quantity: 1, unitPrice: '0', discountPercent: '0', variantLabel: '' },
  ]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [qRows, dRows, pRows] = await Promise.all([
        apiFetch<QuotationRow[]>('/quotations'),
        apiFetch<Dealer[]>('/dealers'),
        apiFetch<Product[]>('/masters/products?activeOnly=true'),
      ]);
      setQuotations(qRows);
      setDealers(dRows);
      setProducts(pRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quotations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const dealerOptions: TallyOption[] = useMemo(
    () =>
      dealers.map((d) => ({
        value: d.id,
        label: d.shopName || d.name,
        sublabel: [
          d.name !== d.shopName ? d.name : null,
          d.mobile || null,
        ]
          .filter(Boolean)
          .join(' • ') || undefined,
      })),
    [dealers],
  );

  const productOptions: TallyOption[] = useMemo(
    () =>
      products.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: `${p.sku} • ₹${(p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice).toFixed(2)}`,
      })),
    [products],
  );

  const totals = useMemo(() => {
    return lines.reduce(
      (acc, l) => {
        const p = products.find((x) => x.id === l.productId);
        if (!p || l.quantity <= 0) return acc;
        const calc = calculateLineTotals({
          quantity: l.quantity,
          unitPrice: Number(l.unitPrice) || 0,
          discountPercent: Number(l.discountPercent) || 0,
          taxPercent: p.taxPercent,
          isGstApplicable: true,
        });
        return {
          gross: acc.gross + calc.grossAmount,
          discount: acc.discount + calc.discountAmount,
          tax: acc.tax + calc.taxAmount,
          net: acc.net + calc.netAmount,
        };
      },
      { gross: 0, discount: 0, tax: 0, net: 0 },
    );
  }, [lines, products]);

  async function handleCreateQuotation(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const validItems = lines.filter((l) => l.productId && l.quantity > 0);
    if (!dealerId || validItems.length === 0) {
      setError('Select a customer/dealer and add at least one product.');
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetch<QuotationRow>('/quotations', {
        method: 'POST',
        body: JSON.stringify({
          dealerId,
          contactName: contactName.trim() || undefined,
          contactMobile: contactMobile.trim() || undefined,
          quotationDate,
          validUntil: validUntil || undefined,
          currencyCode,
          exchangeRate: Number(exchangeRate) > 0 ? Number(exchangeRate) : 1,
          termsAndNotes: termsAndNotes.trim() || undefined,
          items: validItems.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
            unitPrice: Number(l.unitPrice) || 0,
            discountPercent: Number(l.discountPercent) || 0,
            variantLabel: prefs.enableVariantMatrix ? l.variantLabel.trim() || undefined : undefined,
          })),
        }),
      });
      setSuccess(`Quotation ${created.quotationNumber} created.`);
      setLines([{ productId: '', quantity: 1, unitPrice: '0', discountPercent: '0', variantLabel: '' }]);
      setContactName('');
      setContactMobile('');
      setTab('list');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create quotation');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(id: string, status: 'SENT' | 'ACCEPTED' | 'REJECTED') {
    setError(null);
    try {
      await apiFetch(`/quotations/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  }

  async function handleConvertToInvoice(q: QuotationRow) {
    setError(null);
    setSuccess(null);
    setConvertingId(q.id);
    try {
      const res = await apiFetch<{ invoice: { invoiceNumber: string } }>(
        `/quotations/${q.id}/convert-to-invoice`,
        { method: 'POST' },
      );
      setSuccess(
        `Quotation ${q.quotationNumber} converted to Tax Invoice ${res.invoice?.invoiceNumber ?? ''}.`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert quotation');
    } finally {
      setConvertingId(null);
    }
  }

  async function handleConvertToChallan(q: QuotationRow) {
    setError(null);
    setSuccess(null);
    setConvertingId(q.id);
    try {
      const res = await apiFetch<{ challan: { challanNumber: string } }>(
        `/quotations/${q.id}/convert-to-challan`,
        { method: 'POST' },
      );
      setSuccess(
        `Quotation ${q.quotationNumber} converted to Delivery Challan ${res.challan?.challanNumber ?? ''}.`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert quotation to delivery challan');
    } finally {
      setConvertingId(null);
    }
  }

  function shareQuoteWhatsApp(q: QuotationRow) {
    void whatsappVoucherPdf(
      {
        docHeading: 'Quotation / Estimate',
        docNumber: q.quotationNumber,
        docDate: q.quotationDate,
        validUntil: q.validUntil,
        partyLabel: 'Prepared For',
        partyName: q.dealer.shopName || q.dealer.name,
        partySublabel: [
          q.contactName ? `Attn: ${q.contactName}` : null,
          q.contactMobile || q.dealer.mobile || null,
          !q.contactName && q.dealer.name !== q.dealer.shopName ? q.dealer.name : null,
        ]
          .filter(Boolean)
          .join(' • ') || undefined,
        partyGstin: q.dealer.gstin,
        items: q.items.map((it) => ({
          name: it.product.name,
          hsnCode: it.product.hsnCode,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discountPercent: it.discountPercent,
          taxPercent: it.taxPercent,
          totalAmount: it.totalAmount,
        })),
        subtotal: q.subtotal,
        taxAmount: q.taxAmount,
        totalAmount: q.totalAmount,
        notesText: q.termsAndNotes,
      },
      q.contactMobile || q.dealer.mobile,
      { ...prefs, name: prefs.name || user?.business.name || 'Authorized Company' },
    );
  }

  return (
    <ErpShell
      title="Quotations & Estimates"
      subtitle="Prepare estimates, share on WhatsApp, print & convert to Delivery Challan or Invoice in 1 click"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 print:hidden">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setPrintQuote(null);
              setTab('list');
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              tab === 'list' ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            All Quotations ({quotations.length})
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setPrintQuote(null);
                setTab('create');
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                tab === 'create'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              + New Quotation / Estimate
            </button>
          )}
        </div>
        <div className="flex items-center gap-4">
          <Link
            href="/delivery-challans"
            className="text-xs font-semibold text-teal-700 hover:underline"
          >
            Delivery Challans →
          </Link>
          <Link
            href="/sales"
            className="text-xs font-semibold text-indigo-600 hover:underline"
          >
            Tax Invoices →
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 print:hidden">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700 print:hidden">
          {success}
        </div>
      )}

      {printQuote && (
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
            docCategory: 'QUOTATION',
            docHeading: 'QUOTATION / ESTIMATE',
            docNumber: printQuote.quotationNumber,
            docDate: printQuote.quotationDate,
            extraMeta: [
              ...(printQuote.validUntil
                ? [
                    {
                      label: 'Valid Until',
                      value: new Date(printQuote.validUntil).toLocaleDateString('en-IN'),
                    },
                  ]
                : []),
              ...(printQuote.currencyCode && printQuote.currencyCode !== 'INR'
                ? [
                    {
                      label: 'Foreign Estimate',
                      value: `${printQuote.currencyCode} ${(printQuote.totalAmount / (printQuote.exchangeRate || 1)).toFixed(2)} (@ ₹${Number(printQuote.exchangeRate || 1).toFixed(2)})`,
                    },
                  ]
                : []),
            ],
            partyLabel: 'Prepared For',
            partyName: printQuote.dealer.shopName || printQuote.dealer.name,
            partyPhone: printQuote.contactMobile || printQuote.dealer.mobile || undefined,
            partySublabel: [
              printQuote.contactName ? `Attn: ${printQuote.contactName}` : null,
              printQuote.contactMobile || printQuote.dealer.mobile || null,
              !printQuote.contactName && printQuote.dealer.name !== printQuote.dealer.shopName
                ? printQuote.dealer.name
                : null,
            ]
              .filter(Boolean)
              .join(' • ') || undefined,
            partyGstin: printQuote.dealer.gstin,
            items: printQuote.items.map((it) => ({
              id: it.id,
              name: it.product.name,
              sublabel: [
                `SKU: ${it.product.sku}`,
                it.variantLabel || null,
              ]
                .filter(Boolean)
                .join(' • '),
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              discountPercent: it.discountPercent,
              taxPercent: it.taxPercent,
              totalAmount: it.totalAmount,
            })),
            subtotal: printQuote.subtotal,
            taxAmount: printQuote.taxAmount,
            totalAmount: printQuote.totalAmount,
            notesLabel: 'Terms & Validity Notes',
            notesText: printQuote.termsAndNotes || prefs.invoiceFooterNote || undefined,
          }}
          onClose={() => setPrintQuote(null)}
        />
      )}

      {tab === 'create' && !printQuote && (
        <form
          onKeyDown={handleTallyEnter}
          onSubmit={handleCreateQuotation}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-6">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Customer / Dealer *
              </label>
              <TallyCombobox
                required
                options={dealerOptions}
                value={dealerId}
                onChange={setDealerId}
                placeholder="Select party..."
                createLabel="New Customer"
                onQuickCreate={
                  canManageDealers
                    ? (query) => setDealerModal({ shopName: query })
                    : undefined
                }
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Company/GST details stay with this customer; buyer contact can change for each quotation.
              </p>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Attention / Buyer (optional)
              </label>
              <input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Contact person for this quotation"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Buyer Contact No. (optional)
              </label>
              <input
                type="tel"
                value={contactMobile}
                onChange={(e) => setContactMobile(e.target.value)}
                placeholder="Order-specific contact number"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Quote Date</label>
              <input
                type="date"
                value={quotationDate}
                onChange={(e) => setQuotationDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Valid Until</label>
              <input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Currency</label>
              <select
                value={currencyCode}
                onChange={(e) => {
                  const cur = e.target.value;
                  setCurrencyCode(cur);
                  if (cur === 'INR') setExchangeRate('1');
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Rate (₹ / Unit)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                disabled={currencyCode === 'INR'}
                value={exchangeRate}
                onChange={(e) => setExchangeRate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-100"
              />
            </div>
          </div>

          <div className="overflow-x-visible">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2 w-8">#</th>
                  <th className="px-2 py-2 min-w-[240px]">Product</th>
                  {prefs.enableVariantMatrix && <th className="px-2 py-2 w-28">Size / Variant</th>}
                  <th className="px-2 py-2 w-20 text-right">Qty</th>
                  <th className="px-2 py-2 w-24 text-right">Rate ₹</th>
                  <th className="px-2 py-2 w-16 text-right">Disc%</th>
                  <th className="px-2 py-2 w-28 text-right">Amount ₹</th>
                  <th className="px-2 py-2 w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line, idx) => {
                  const p = products.find((x) => x.id === line.productId);
                  const calc = p
                    ? calculateLineTotals({
                        quantity: line.quantity,
                        unitPrice: Number(line.unitPrice) || 0,
                        discountPercent: Number(line.discountPercent) || 0,
                        taxPercent: p.taxPercent,
                        isGstApplicable: true,
                      })
                    : null;
                  return (
                    <tr key={idx}>
                      <td className="px-2 py-1.5 text-slate-500">{idx + 1}</td>
                      <td className="px-2 py-1.5">
                        <TallyCombobox
                          options={productOptions}
                          value={line.productId}
                          onChange={(val) => {
                            const prod = products.find((x) => x.id === val);
                            const rate = prod
                              ? prod.dealerPrice > 0
                                ? prod.dealerPrice
                                : prod.sellingPrice
                              : 0;
                            const copy = [...lines];
                            copy[idx] = {
                              ...copy[idx],
                              productId: val,
                              unitPrice: String(rate),
                              variantLabel: [prod?.variantSize, prod?.variantColor]
                                .filter(Boolean)
                                .join(' / '),
                            };
                            if (val && idx === copy.length - 1) {
                              copy.push({
                                productId: '',
                                quantity: 1,
                                unitPrice: '0',
                                discountPercent: '0',
                                variantLabel: '',
                              });
                            }
                            setLines(copy);
                          }}
                          placeholder="Choose product..."
                          createLabel="New Product"
                          onQuickCreate={
                            canManageProducts
                              ? (query) => setProductModal({ rowIdx: idx, initial: { name: query } })
                              : undefined
                          }
                        />
                      </td>
                      {prefs.enableVariantMatrix && (
                        <td className="px-2 py-1.5">
                          <input
                            value={line.variantLabel}
                            onChange={(e) => {
                              const copy = [...lines];
                              copy[idx] = { ...copy[idx], variantLabel: e.target.value };
                              setLines(copy);
                            }}
                            placeholder="Size/Color"
                            className="w-full rounded border border-slate-300 px-2 py-1"
                          />
                        </td>
                      )}
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={1}
                          value={line.quantity}
                          onChange={(e) => {
                            const copy = [...lines];
                            copy[idx] = {
                              ...copy[idx],
                              quantity: Math.max(1, Number(e.target.value) || 1),
                            };
                            setLines(copy);
                          }}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(e) => {
                            const copy = [...lines];
                            copy[idx] = { ...copy[idx], unitPrice: e.target.value };
                            setLines(copy);
                          }}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-right"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          value={line.discountPercent}
                          onChange={(e) => {
                            const copy = [...lines];
                            copy[idx] = { ...copy[idx], discountPercent: e.target.value };
                            setLines(copy);
                          }}
                          className="w-full rounded border border-slate-300 px-1.5 py-1 text-right"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold">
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

          <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Terms &amp; Remarks
              </label>
              <textarea
                rows={2}
                value={termsAndNotes}
                onChange={(e) => setTermsAndNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-2 text-xs"
              />
            </div>
            <div className="flex flex-col items-end justify-between gap-2 text-xs">
              <div className="flex flex-wrap gap-5 items-baseline">
                <span>Taxable: ₹{(totals.gross - totals.discount).toFixed(2)}</span>
                <span>GST: ₹{totals.tax.toFixed(2)}</span>
                <span className="text-base font-bold text-slate-900">
                  Estimate: ₹{totals.net.toFixed(2)}
                </span>
                {currencyCode !== 'INR' && Number(exchangeRate) > 0 && (
                  <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                    ≈ {currencyCode} {(totals.net / Number(exchangeRate)).toFixed(2)}
                  </span>
                )}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Quotation'}
              </button>
            </div>
          </div>
        </form>
      )}

      {tab === 'list' && !printQuote && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Quote #</th>
                <th className="px-4 py-3">Party</th>
                <th className="px-4 py-3">Date / Valid</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                    Loading quotations...
                  </td>
                </tr>
              )}
              {!loading && quotations.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                    No quotations created yet. Click &ldquo;+ New Quotation / Estimate&rdquo; to create one.
                  </td>
                </tr>
              )}
              {quotations.map((q) => (
                <tr key={q.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold text-slate-900">{q.quotationNumber}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">
                      {q.dealer.shopName || q.dealer.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {q.contactName ? `Attn: ${q.contactName}` : q.dealer.name !== q.dealer.shopName ? q.dealer.name : ''}
                      {(q.contactMobile || q.dealer.mobile) && (
                        <> • {q.contactMobile || q.dealer.mobile}</>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{new Date(q.quotationDate).toLocaleDateString('en-IN')}</div>
                    {q.validUntil && (
                      <div className="text-[11px] text-slate-400">
                        Till {new Date(q.validUntil).toLocaleDateString('en-IN')}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    <div>₹{q.totalAmount.toFixed(2)}</div>
                    {q.currencyCode && q.currencyCode !== 'INR' && (
                      <div className="text-[11px] font-medium text-indigo-600">
                        {q.currencyCode} {(q.totalAmount / (q.exchangeRate || 1)).toFixed(2)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${
                        STATUS_BADGE[q.status] ?? 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {q.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setPrintQuote(q)}
                      className="font-semibold text-slate-700 hover:underline"
                    >
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={() => shareQuoteWhatsApp(q)}
                      className="font-semibold text-emerald-700 hover:underline"
                    >
                      WhatsApp PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void emailVoucherPdf(
                          {
                            docHeading: 'Quotation / Estimate',
                            docNumber: q.quotationNumber,
                            docDate: q.quotationDate,
                            validUntil: q.validUntil,
                            partyLabel: 'Prepared For',
                            partyName: q.dealer.shopName || q.dealer.name,
                            partySublabel: [
                              q.contactName ? `Attn: ${q.contactName}` : null,
                              q.contactMobile || q.dealer.mobile || null,
                              !q.contactName && q.dealer.name !== q.dealer.shopName
                                ? q.dealer.name
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' • ') || undefined,
                            partyGstin: q.dealer.gstin,
                            items: q.items.map((it) => ({
                              name: it.product.name,
                              hsnCode: it.product.hsnCode,
                              quantity: it.quantity,
                              unitPrice: it.unitPrice,
                              discountPercent: it.discountPercent,
                              taxPercent: it.taxPercent,
                              totalAmount: it.totalAmount,
                            })),
                            subtotal: q.subtotal,
                            taxAmount: q.taxAmount,
                            totalAmount: q.totalAmount,
                            notesText: q.termsAndNotes,
                          },
                          {
                            ...prefs,
                            name: prefs.name || user?.business.name || 'Authorized Company',
                          },
                        )
                      }
                      className="font-semibold text-indigo-700 hover:underline"
                    >
                      Email PDF
                    </button>
                    {canCreate && q.status !== 'CONVERTED' && q.status !== 'REJECTED' && (
                      <>
                        {q.status === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => void handleStatusChange(q.id, 'ACCEPTED')}
                            className="font-semibold text-blue-600 hover:underline"
                          >
                            Accept
                          </button>
                        )}
                        {q.status !== 'CHALLAN_ISSUED' && (
                          <button
                            type="button"
                            disabled={convertingId === q.id}
                            onClick={() => void handleConvertToChallan(q)}
                            className="rounded-md bg-teal-600 px-2.5 py-1 font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                          >
                            Convert to Challan
                          </button>
                        )}
                        {!q.convertedInvId && !q.convertedInvoiceId && (
                          <button
                            type="button"
                            disabled={convertingId === q.id}
                            onClick={() => void handleConvertToInvoice(q)}
                            className="rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                          >
                            Convert to Invoice
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dealerModal && (
        <QuickDealerModal
          initial={dealerModal}
          onClose={() => setDealerModal(null)}
          onSaved={(dealer) => {
            const savedDealer: Dealer = {
              id: dealer.id,
              name: dealer.name,
              shopName: dealer.shopName,
              mobile: dealer.mobile,
              gstin: dealer.gstin,
            };
            setDealers((current) => [
              savedDealer,
              ...current.filter((item) => item.id !== savedDealer.id),
            ]);
            setDealerId(savedDealer.id);
            setDealerModal(null);
          }}
        />
      )}
      {productModal && (
        <QuickProductModal
          initial={productModal.initial}
          onClose={() => setProductModal(null)}
          onSaved={(saved) => {
            const rowIdx = productModal.rowIdx;
            const product: Product = {
              id: saved.id,
              name: saved.name,
              sku: saved.sku,
              hsnCode: saved.hsnCode,
              dealerPrice: saved.dealerPrice,
              sellingPrice: saved.sellingPrice,
              taxPercent: saved.taxPercent,
            };
            const unitPrice = product.dealerPrice > 0 ? product.dealerPrice : product.sellingPrice;
            setProducts((current) => [
              product,
              ...current.filter((item) => item.id !== product.id),
            ]);
            setLines((current) => {
              const next = [...current];
              if (!next[rowIdx]) return current;
              next[rowIdx] = {
                ...next[rowIdx],
                productId: product.id,
                unitPrice: String(unitPrice),
              };
              if (rowIdx === next.length - 1) {
                next.push({
                  productId: '',
                  quantity: 1,
                  unitPrice: '0',
                  discountPercent: '0',
                  variantLabel: '',
                });
              }
              return next;
            });
            setProductModal(null);
          }}
        />
      )}
    </ErpShell>
  );
}
