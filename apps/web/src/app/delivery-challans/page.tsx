'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PERMISSIONS } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { VoucherPrintView } from '@/components/voucher-print-view';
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

interface Godown {
  id: string;
  code: string;
  name: string;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  hsnCode: string | null;
  dealerPrice: number;
  sellingPrice: number;
}

interface ChallanRow {
  id: string;
  challanNumber: string;
  challanDate: string;
  challanType: string;
  status: string;
  transporterName: string | null;
  vehicleNumber: string | null;
  lrNumber: string | null;
  ewayBillNumber: string | null;
  remarks: string | null;
  convertedInvoiceId?: string | null;
  totalValue: number;
  dealer: Dealer;
  godown: Godown;
  items: Array<{
    id: string;
    quantity: number;
    unitPrice: number;
    totalAmount: number;
    batchNumber: string | null;
    serialNumbers: string | null;
    variantLabel: string | null;
    product: { id: string; name: string; sku: string; hsnCode: string | null };
  }>;
}

interface ChallanLine {
  productId: string;
  quantity: number;
  unitPrice: string;
  batchNumber: string;
  serialNumbers: string;
  variantLabel: string;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

export default function DeliveryChallansPage() {
  const { user } = useAuth();
  const { prefs } = useBusinessPreferences();
  const canCreate = user?.permissions.includes(PERMISSIONS.SALES_CREATE) ?? false;

  const [tab, setTab] = useState<'list' | 'create'>('list');
  const [challans, setChallans] = useState<ChallanRow[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [godowns, setGodowns] = useState<Godown[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [printChallan, setPrintChallan] = useState<ChallanRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [dealerId, setDealerId] = useState('');
  const [godownId, setGodownId] = useState('');
  const [challanDate, setChallanDate] = useState(todayStr());
  const [challanType, setChallanType] = useState<
    'DISPATCH' | 'JOB_WORK' | 'APPROVAL_SAMPLE' | 'RETURNABLE'
  >('DISPATCH');
  const [transporterName, setTransporterName] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [lrNumber, setLrNumber] = useState('');
  const [ewayBillNumber, setEwayBillNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<ChallanLine[]>([
    { productId: '', quantity: 1, unitPrice: '0', batchNumber: '', serialNumbers: '', variantLabel: '' },
  ]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRows, dRows, gRows, pRows] = await Promise.all([
        apiFetch<ChallanRow[]>('/delivery-challans'),
        apiFetch<Dealer[]>('/dealers'),
        apiFetch<Godown[]>('/inventory/godowns'),
        apiFetch<Product[]>('/masters/products?activeOnly=true'),
      ]);
      setChallans(cRows);
      setDealers(dRows);
      setGodowns(gRows);
      if (!godownId && gRows[0]) setGodownId(gRows[0].id);
      setProducts(pRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load delivery challans');
    } finally {
      setLoading(false);
    }
  }, [godownId]);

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

  async function handleCreateChallan(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const validItems = lines.filter((l) => l.productId && l.quantity > 0);
    if (!dealerId || validItems.length === 0) {
      setError('Select a party and at least one item.');
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetch<ChallanRow>('/delivery-challans', {
        method: 'POST',
        body: JSON.stringify({
          dealerId,
          godownId: godownId || undefined,
          challanDate,
          challanType,
          transporterName: transporterName.trim() || undefined,
          vehicleNumber: vehicleNumber.trim() || undefined,
          lrNumber: lrNumber.trim() || undefined,
          ewayBillNumber: ewayBillNumber.trim() || undefined,
          remarks: remarks.trim() || undefined,
          items: validItems.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
            unitPrice: Number(l.unitPrice) || 0,
            batchNumber: prefs.enableBatchNumber ? l.batchNumber.trim() || undefined : undefined,
            serialNumbers: prefs.enableSerialTracking
              ? l.serialNumbers.trim() || undefined
              : undefined,
            variantLabel: prefs.enableVariantMatrix
              ? l.variantLabel.trim() || undefined
              : undefined,
          })),
        }),
      });
      setSuccess(`Delivery Challan ${created.challanNumber} issued & stock updated.`);
      setLines([
        { productId: '', quantity: 1, unitPrice: '0', batchNumber: '', serialNumbers: '', variantLabel: '' },
      ]);
      setTransporterName('');
      setVehicleNumber('');
      setLrNumber('');
      setEwayBillNumber('');
      setRemarks('');
      setTab('list');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create delivery challan');
    } finally {
      setSaving(false);
    }
  }

  async function handleConvert(c: ChallanRow) {
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ invoice: { invoiceNumber: string } }>(
        `/delivery-challans/${c.id}/convert-to-invoice`,
        { method: 'POST' },
      );
      setSuccess(
        `Challan ${c.challanNumber} billed to Tax Invoice ${res.invoice?.invoiceNumber ?? ''}.`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert challan');
    }
  }

  return (
    <ErpShell
      title="Delivery Challans"
      subtitle="Create dispatch slips and convert to sales bills"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 print:hidden">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setPrintChallan(null);
              setTab('list');
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              tab === 'list' ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            All Challans ({challans.length})
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setPrintChallan(null);
                setTab('create');
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                tab === 'create'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              + New Delivery Challan
            </button>
          )}
        </div>
        <Link href="/sales" className="text-xs font-semibold text-indigo-600 hover:underline">
          Sales Invoices →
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

      {printChallan && (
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
            docCategory: 'CHALLAN',
            docHeading: `DELIVERY CHALLAN (${printChallan.challanType.replace(/_/g, ' ')})`,
            docNumber: printChallan.challanNumber,
            docDate: printChallan.challanDate,
            extraMeta: [
              { label: 'Dispatch From', value: printChallan.godown.name },
              ...(printChallan.transporterName
                ? [{ label: 'Transporter', value: printChallan.transporterName }]
                : []),
              ...(printChallan.vehicleNumber
                ? [{ label: 'Vehicle #', value: printChallan.vehicleNumber }]
                : []),
              ...(printChallan.lrNumber ? [{ label: 'LR / GR #', value: printChallan.lrNumber }] : []),
              ...(printChallan.ewayBillNumber
                ? [{ label: 'E-Way Bill', value: printChallan.ewayBillNumber }]
                : []),
            ],
            partyLabel: 'Consignee / Party',
            partyName: printChallan.dealer.shopName || printChallan.dealer.name,
            partyPhone: printChallan.dealer.mobile,
            partySublabel: `${printChallan.dealer.name} • ${printChallan.dealer.mobile}`,
            partyGstin: printChallan.dealer.gstin,
            items: printChallan.items.map((it) => ({
              id: it.id,
              name: it.product.name,
              sublabel: [
                `SKU: ${it.product.sku}`,
                it.batchNumber ? `Batch: ${it.batchNumber}` : null,
                it.variantLabel || null,
                it.serialNumbers ? `S/N: ${it.serialNumbers}` : null,
              ]
                .filter(Boolean)
                .join(' • '),
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              totalAmount: it.totalAmount,
            })),
            totalAmount: printChallan.items.reduce((s, it) => s + Number(it.totalAmount ?? 0), 0),
            notesLabel: 'Challan Declaration',
            notesText:
              prefs.invoiceFooterNote ||
              'Goods dispatched on approval / transit under Delivery Challan.',
            showReceiverSignature: true,
          }}
          onClose={() => setPrintChallan(null)}
        />
      )}

      {tab === 'create' && !printChallan && (
        <form
          onKeyDown={handleTallyEnter}
          onSubmit={handleCreateChallan}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Party *</label>
              <TallyCombobox
                required
                options={dealerOptions}
                value={dealerId}
                onChange={setDealerId}
                placeholder="Select party..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Godown</label>
              <select
                value={godownId}
                onChange={(e) => setGodownId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {godowns.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Challan Type</label>
              <select
                value={challanType}
                onChange={(e) => setChallanType(e.target.value as any)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="DISPATCH">Sales Dispatch</option>
                <option value="JOB_WORK">Job Work</option>
                <option value="APPROVAL_SAMPLE">Approval / Sample</option>
                <option value="RETURNABLE">Returnable Material</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Date</label>
              <input
                type="date"
                value={challanDate}
                onChange={(e) => setChallanDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Transporter</label>
              <input
                value={transporterName}
                onChange={(e) => setTransporterName(e.target.value)}
                placeholder="e.g. VRL / Local Tempo"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Vehicle #</label>
              <input
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                placeholder="MH12AB1234"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                LR # / E-Way Bill #
              </label>
              <div className="flex gap-1.5">
                <input
                  value={lrNumber}
                  onChange={(e) => setLrNumber(e.target.value)}
                  placeholder="LR #"
                  className="w-1/2 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                />
                <input
                  value={ewayBillNumber}
                  onChange={(e) => setEwayBillNumber(e.target.value)}
                  placeholder="E-Way #"
                  className="w-1/2 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-visible">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2 w-8">#</th>
                  <th className="px-2 py-2 min-w-[230px]">Product</th>
                  {prefs.enableBatchNumber && <th className="px-2 py-2 w-28">Batch #</th>}
                  {prefs.enableVariantMatrix && <th className="px-2 py-2 w-28">Size / Variant</th>}
                  {prefs.enableSerialTracking && <th className="px-2 py-2 w-36">IMEI / Serial No.</th>}
                  <th className="px-2 py-2 w-20 text-right">Qty</th>
                  <th className="px-2 py-2 w-24 text-right">Est. Rate ₹</th>
                  <th className="px-2 py-2 w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line, idx) => (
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
                          copy[idx] = { ...copy[idx], productId: val, unitPrice: String(rate) };
                          if (val && idx === copy.length - 1) {
                            copy.push({
                              productId: '',
                              quantity: 1,
                              unitPrice: '0',
                              batchNumber: '',
                              serialNumbers: '',
                              variantLabel: '',
                            });
                          }
                          setLines(copy);
                        }}
                        placeholder="Select item..."
                      />
                    </td>
                    {prefs.enableBatchNumber && (
                      <td className="px-2 py-1.5">
                        <input
                          value={line.batchNumber}
                          onChange={(e) => {
                            const copy = [...lines];
                            copy[idx] = { ...copy[idx], batchNumber: e.target.value };
                            setLines(copy);
                          }}
                          placeholder="Batch"
                          className="w-full rounded border border-slate-300 px-2 py-1"
                        />
                      </td>
                    )}
                    {prefs.enableVariantMatrix && (
                      <td className="px-2 py-1.5">
                        <input
                          value={line.variantLabel}
                          onChange={(e) => {
                            const copy = [...lines];
                            copy[idx] = { ...copy[idx], variantLabel: e.target.value };
                            setLines(copy);
                          }}
                          placeholder="Size / Color"
                          className="w-full rounded border border-slate-300 px-2 py-1"
                        />
                      </td>
                    )}
                    {prefs.enableSerialTracking && (
                      <td className="px-2 py-1.5">
                        <input
                          value={line.serialNumbers}
                          onChange={(e) => {
                            const copy = [...lines];
                            copy[idx] = { ...copy[idx], serialNumbers: e.target.value };
                            setLines(copy);
                          }}
                          placeholder="IMEI / Serial"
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
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Dispatch remarks / instructions..."
              className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Issuing...' : 'Issue Delivery Challan'}
            </button>
          </div>
        </form>
      )}

      {tab === 'list' && !printChallan && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Challan #</th>
                <th className="px-4 py-3">Party</th>
                <th className="px-4 py-3">Type / Vehicle</th>
                <th className="px-4 py-3 text-right">Est. Value</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                    Loading challans...
                  </td>
                </tr>
              )}
              {!loading && challans.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                    No delivery challans issued yet.
                  </td>
                </tr>
              )}
              {challans.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{c.challanNumber}</div>
                    <div className="text-[11px] text-slate-500">
                      {new Date(c.challanDate).toLocaleDateString('en-IN')}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">
                      {c.dealer.shopName || c.dealer.name}
                    </div>
                    <div className="text-xs text-slate-500">{c.godown.name}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div className="font-medium">{c.challanType.replace('_', ' ')}</div>
                    {c.vehicleNumber && <div className="text-[11px]">{c.vehicleNumber}</div>}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    ₹{c.totalValue.toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold">{c.status}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setPrintChallan(c)}
                      className="font-semibold text-slate-700 hover:underline"
                    >
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void whatsappVoucherPdf(
                          {
                            docHeading: `Delivery Challan (${c.challanType.replace(/_/g, ' ')})`,
                            docNumber: c.challanNumber,
                            docDate: c.challanDate,
                            partyLabel: 'Consignee / Party',
                            partyName: c.dealer.shopName || c.dealer.name,
                            partyGstin: c.dealer.gstin,
                            extraMeta: [
                              { label: 'Dispatch From', value: c.godown.name },
                              ...(c.vehicleNumber ? [{ label: 'Vehicle No', value: c.vehicleNumber }] : []),
                              ...(c.lrNumber ? [{ label: 'LR / GR No', value: c.lrNumber }] : []),
                            ],
                            items: c.items.map((it) => ({
                              name: it.product.name,
                              quantity: it.quantity,
                              unitPrice: it.unitPrice,
                              totalAmount: it.totalAmount,
                            })),
                            totalAmount: c.totalValue,
                          },
                          c.dealer.mobile,
                          {
                            ...prefs,
                            name: prefs.name || user?.business.name || 'Authorized Company',
                          },
                        )
                      }
                      className="font-semibold text-emerald-700 hover:underline"
                    >
                      WhatsApp PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void emailVoucherPdf(
                          {
                            docHeading: `Delivery Challan (${c.challanType.replace(/_/g, ' ')})`,
                            docNumber: c.challanNumber,
                            docDate: c.challanDate,
                            partyLabel: 'Consignee / Party',
                            partyName: c.dealer.shopName || c.dealer.name,
                            partyGstin: c.dealer.gstin,
                            extraMeta: [
                              { label: 'Dispatch From', value: c.godown.name },
                              ...(c.vehicleNumber ? [{ label: 'Vehicle No', value: c.vehicleNumber }] : []),
                              ...(c.lrNumber ? [{ label: 'LR / GR No', value: c.lrNumber }] : []),
                            ],
                            items: c.items.map((it) => ({
                              name: it.product.name,
                              quantity: it.quantity,
                              unitPrice: it.unitPrice,
                              totalAmount: it.totalAmount,
                            })),
                            totalAmount: c.totalValue,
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
                    {canCreate &&
                      !c.convertedInvoiceId &&
                      c.status !== 'BILLED' &&
                      c.status !== 'CONVERTED_TO_INVOICE' &&
                      c.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          onClick={() => void handleConvert(c)}
                          className="rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700"
                        >
                          Convert to Invoice
                        </button>
                      )}
                    {c.convertedInvoiceId && (
                      <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Billed
                      </span>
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
