'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PERMISSIONS, calculateLineTotals } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useBusinessPreferences } from '@/lib/industry-prefs';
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
  termsAndNotes: string | null;
  convertedInvoiceId: string | null;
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
  CONVERTED: 'bg-indigo-50 text-indigo-700',
  REJECTED: 'bg-rose-50 text-rose-700',
  EXPIRED: 'bg-amber-50 text-amber-700',
};

export default function QuotationsPage() {
  const { user } = useAuth();
  const { prefs } = useBusinessPreferences();
  const canCreate = user?.permissions.includes(PERMISSIONS.SALES_CREATE) ?? false;

  const [tab, setTab] = useState<'list' | 'create'>('list');
  const [quotations, setQuotations] = useState<QuotationRow[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [printQuote, setPrintQuote] = useState<QuotationRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [dealerId, setDealerId] = useState('');
  const [quotationDate, setQuotationDate] = useState(todayStr());
  const [validUntil, setValidUntil] = useState('');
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
        sublabel: `${d.name} • ${d.mobile}`,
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
          quotationDate,
          validUntil: validUntil || undefined,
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
    }
  }

  function shareQuoteWhatsApp(q: QuotationRow) {
    const phone = (q.dealer.mobile || '').replace(/\D/g, '');
    const itemsText = q.items
      .map(
        (it, i) =>
          `${i + 1}. ${it.product.name} x ${it.quantity} = ₹${it.totalAmount.toFixed(2)}`,
      )
      .join('\n');
    const msg = `*Quotation ${q.quotationNumber}*\nDate: ${new Date(q.quotationDate).toLocaleDateString('en-IN')}\nParty: ${q.dealer.shopName || q.dealer.name}\n\n${itemsText}\n\n*Total Estimate: ₹${q.totalAmount.toFixed(2)}*\n\nSent via ${prefs.name || 'D.G.Yard One'}`;
    const url = phone
      ? `https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <ErpShell
      title="Quotations & Estimates"
      subtitle="Prepare proforma estimates, share on WhatsApp, print & convert to Tax Invoice in 1 click"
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
        <Link
          href="/sales"
          className="text-xs font-semibold text-indigo-600 hover:underline"
        >
          Go to Tax Invoices →
        </Link>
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
        <div className="rounded-2xl border border-slate-300 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 print:hidden">
            <h3 className="text-sm font-bold text-slate-900">
              Print Estimate — {printQuote.quotationNumber}
            </h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Print / Save PDF
              </button>
              <button
                type="button"
                onClick={() => setPrintQuote(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-300 pb-4">
            <div className="flex items-start gap-3">
              {prefs.logoDataUrl && (
                <img
                  src={prefs.logoDataUrl}
                  alt={prefs.name}
                  className="h-14 w-16 rounded border border-slate-200 object-contain p-1"
                />
              )}
              <div>
                <div className="text-lg font-extrabold text-slate-900">
                  {prefs.name || 'D.G.Yard One'}
                </div>
                {prefs.gstin && <div className="text-xs font-semibold">GSTIN: {prefs.gstin}</div>}
                {prefs.phone && <div className="text-xs text-slate-600">Ph: {prefs.phone}</div>}
              </div>
            </div>
            <div className="text-right text-xs">
              <div className="text-sm font-extrabold uppercase tracking-wider text-indigo-700">
                QUOTATION / ESTIMATE
              </div>
              <div className="mt-1 font-bold">{printQuote.quotationNumber}</div>
              <div>Date: {new Date(printQuote.quotationDate).toLocaleDateString('en-IN')}</div>
              {printQuote.validUntil && (
                <div>
                  Valid Until: {new Date(printQuote.validUntil).toLocaleDateString('en-IN')}
                </div>
              )}
            </div>
          </div>

          <div className="my-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="font-bold uppercase text-slate-500">Prepared For: </span>
            <span className="font-bold text-slate-900">
              {printQuote.dealer.shopName || printQuote.dealer.name}
            </span>{' '}
            ({printQuote.dealer.mobile})
          </div>

          <table className="min-w-full border border-slate-300 text-xs">
            <thead className="bg-slate-100 text-left font-bold uppercase text-slate-700">
              <tr>
                <th className="border-b border-slate-300 px-2.5 py-2">#</th>
                <th className="border-b border-slate-300 px-2.5 py-2">Item</th>
                <th className="border-b border-slate-300 px-2.5 py-2 text-right">Qty</th>
                <th className="border-b border-slate-300 px-2.5 py-2 text-right">Rate</th>
                <th className="border-b border-slate-300 px-2.5 py-2 text-right">Disc%</th>
                <th className="border-b border-slate-300 px-2.5 py-2 text-right">GST%</th>
                <th className="border-b border-slate-300 px-2.5 py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {printQuote.items.map((it, idx) => (
                <tr key={it.id}>
                  <td className="px-2.5 py-2">{idx + 1}</td>
                  <td className="px-2.5 py-2 font-medium">
                    {it.product.name}
                    {it.variantLabel ? (
                      <span className="ml-1.5 text-[11px] text-slate-500">({it.variantLabel})</span>
                    ) : null}
                  </td>
                  <td className="px-2.5 py-2 text-right">{it.quantity}</td>
                  <td className="px-2.5 py-2 text-right">₹{it.unitPrice.toFixed(2)}</td>
                  <td className="px-2.5 py-2 text-right">{it.discountPercent}%</td>
                  <td className="px-2.5 py-2 text-right">{it.taxPercent}%</td>
                  <td className="px-2.5 py-2 text-right font-semibold">
                    ₹{it.totalAmount.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-4 flex flex-wrap justify-between gap-4 text-xs">
            <div className="max-w-md whitespace-pre-line text-slate-600">
              {printQuote.termsAndNotes}
            </div>
            <div className="w-56 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>₹{printQuote.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>GST</span>
                <span>₹{printQuote.taxAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-300 pt-1 text-sm font-bold text-slate-900">
                <span>Estimated Total</span>
                <span>₹{printQuote.totalAmount.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'create' && !printQuote && (
        <form
          onKeyDown={handleTallyEnter}
          onSubmit={handleCreateQuotation}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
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
                          step="0.5"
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
              <div className="flex gap-5">
                <span>Taxable: ₹{(totals.gross - totals.discount).toFixed(2)}</span>
                <span>GST: ₹{totals.tax.toFixed(2)}</span>
                <span className="text-base font-bold text-slate-900">
                  Estimate: ₹{totals.net.toFixed(2)}
                </span>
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
                    <div className="text-xs text-slate-500">{q.dealer.mobile}</div>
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
                    ₹{q.totalAmount.toFixed(2)}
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
                      WhatsApp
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
                        <button
                          type="button"
                          onClick={() => void handleConvertToInvoice(q)}
                          className="rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700"
                        >
                          Convert to Invoice
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ErpShell>
  );
}
