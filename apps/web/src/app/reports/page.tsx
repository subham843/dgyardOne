'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { downloadCaAuditWorkbook, type CaAuditPackPayload } from '@/lib/ca-audit-export';
import { downloadCsv } from '@/lib/export-utils';
import { triggerCleanPrint } from '@/lib/invoice-print';

type ReportTab =
  | 'sales'
  | 'gst'
  | 'gstr3b'
  | 'gstr2b'
  | 'margins'
  | 'inventory'
  | 'orders'
  | 'collections'
  | 'staff';

const todayStr = () => new Date().toISOString().slice(0, 10);
const monthStartStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};

export default function ReportsPage() {
  const { user } = useAuth();
  const perms = user?.permissions ?? [];

  const availableTabs: Array<{ key: ReportTab; label: string }> = [
    ...(perms.includes(PERMISSIONS.REPORTS_SALES)
      ? [
          { key: 'sales' as const, label: 'Sales & Returns' },
          { key: 'orders' as const, label: 'Orders Register' },
        ]
      : []),
    ...(perms.includes(PERMISSIONS.REPORTS_FINANCIAL)
      ? [
          { key: 'gst' as const, label: 'GST Summary' },
          { key: 'gstr3b' as const, label: 'GSTR-3B / CMP-08' },
          { key: 'gstr2b' as const, label: 'GSTR-2B Reconcile' },
          { key: 'margins' as const, label: 'Margins & Valuation' },
        ]
      : []),
    ...(perms.includes(PERMISSIONS.REPORTS_INVENTORY)
      ? [{ key: 'inventory' as const, label: 'Stock & Expiry' }]
      : []),
    ...(perms.includes(PERMISSIONS.REPORTS_FINANCIAL) ||
    perms.includes(PERMISSIONS.REPORTS_SALES)
      ? [{ key: 'collections' as const, label: 'Collections & Dues' }]
      : []),
    ...(perms.includes(PERMISSIONS.REPORTS_STAFF)
      ? [{ key: 'staff' as const, label: 'Staff Performance' }]
      : []),
  ];

  const [tab, setTab] = useState<ReportTab>(availableTabs[0]?.key ?? 'sales');
  const [from, setFrom] = useState(monthStartStr());
  const [to, setTo] = useState(todayStr());
  const [payload, setPayload] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadingJson, setDownloadingJson] = useState(false);
  const [caBusy, setCaBusy] = useState(false);
  const [gstr2bInput, setGstr2bInput] = useState('');
  const [gstr2bResult, setGstr2bResult] = useState<any>(null);
  const [gstr2bBusy, setGstr2bBusy] = useState(false);

  async function handleDownloadCaAuditPack() {
    setCaBusy(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const pack = await apiFetch<CaAuditPackPayload>(
        `/reports/ca-audit-pack${qs.toString() ? `?${qs.toString()}` : ''}`,
      );
      downloadCaAuditWorkbook(pack);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate CA Audit Pack');
    } finally {
      setCaBusy(false);
    }
  }

  async function handleRunGstr2bReconcile() {
    setGstr2bBusy(true);
    setError(null);
    try {
      const raw = gstr2bInput.trim();
      if (!raw) throw new Error('Paste GSTR-2B JSON or CSV lines (GSTIN, InvoiceNo, Taxable, Tax)');
      let rows: Array<{
        gstin: string;
        invoiceNumber: string;
        taxableAmount: number;
        taxAmount: number;
      }> = [];
      if (raw.startsWith('{') || raw.startsWith('[')) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          rows = parsed.map((r: any) => ({
            gstin: String(r.gstin || r.ctin || ''),
            invoiceNumber: String(r.invoiceNumber || r.inum || ''),
            taxableAmount: Number(r.taxableAmount ?? r.txval ?? 0),
            taxAmount: Number(r.taxAmount ?? r.tax ?? 0),
          }));
        } else if (parsed?.data?.docdata?.b2b) {
          for (const sup of parsed.data.docdata.b2b) {
            for (const inv of sup.inv || []) {
              rows.push({
                gstin: String(sup.ctin || ''),
                invoiceNumber: String(inv.inum || ''),
                taxableAmount: Number(inv.txval ?? 0),
                taxAmount: Number((inv.igst ?? 0) + (inv.cgst ?? 0) + (inv.sgst ?? 0)),
              });
            }
          }
        }
      } else {
        rows = raw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .filter((l) => !/^gstin/i.test(l))
          .map((line) => {
            const parts = line.split(',').map((p) => p.trim());
            return {
              gstin: parts[0] || '',
              invoiceNumber: parts[1] || '',
              taxableAmount: Number(parts[2] || 0),
              taxAmount: Number(parts[3] || 0),
            };
          });
      }
      if (rows.length === 0) throw new Error('No valid supplier invoice rows parsed');
      const res = await apiFetch('/reports/gst/gstr2b-reconcile', {
        method: 'POST',
        body: JSON.stringify({ from: from || undefined, to: to || undefined, rows }),
      });
      setGstr2bResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reconcile GSTR-2B');
    } finally {
      setGstr2bBusy(false);
    }
  }

  async function downloadGstComplianceJson(mode: 'gstr1' | 'eway') {
    setDownloadingJson(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const data = await apiFetch<Record<string, unknown>>(
        `/reports/gst/gstr1-export${qs.toString() ? `?${qs.toString()}` : ''}`,
      );
      const exportPayload =
        mode === 'eway'
          ? {
              gstin: data.gstin,
              legalName: data.legalName,
              fp: data.fp,
              ewayEligibleInvoices: data.ewayEligible ?? [],
            }
          : {
              gstin: data.gstin,
              legal_name: data.legalName,
              fp: data.fp,
              b2b: data.b2b ?? [],
              b2cs: data.b2cs ?? [],
              hsn: data.hsn ?? [],
            };
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${mode}-${from || 'all'}-to-${to || 'today'}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate compliance JSON');
    } finally {
      setDownloadingJson(false);
    }
  }

  const loadReport = useCallback(async () => {
    if (tab === 'gstr2b') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      const url =
        tab === 'inventory'
          ? '/reports/inventory'
          : tab === 'gstr3b'
            ? `/reports/gst/gstr3b${qStr}`
            : tab === 'margins'
              ? `/reports/profit-margins${qStr}`
              : `/reports/${tab}${qStr}`;
      const res = await apiFetch(url);
      setPayload(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [tab, from, to]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  function exportActiveCsv() {
    if (!payload) return;
    if (tab === 'sales') {
      downloadCsv(
        `sales-report-${from}-to-${to}`,
        ['Invoice #', 'Date', 'Dealer', 'GST?', 'Taxable', 'GST', 'Total', 'Paid', 'Status'],
        (payload.invoices ?? []).map((i: any) => [
          i.invoiceNumber,
          new Date(i.invoiceDate).toLocaleDateString('en-IN'),
          i.dealerShop,
          i.isGstInvoice ? 'GST' : 'Non-GST',
          i.subtotal,
          i.taxAmount,
          i.totalAmount,
          i.paidAmount,
          i.status,
        ]),
      );
    } else if (tab === 'gst') {
      downloadCsv(
        `gst-report-${from}-to-${to}`,
        ['Type', 'Doc #', 'Date', 'Party', 'GSTIN', 'Taxable', 'GST', 'Total'],
        [
          ...(payload.salesInvoices ?? []).map((s: any) => [
            'Output Sales',
            s.invoiceNumber,
            new Date(s.invoiceDate).toLocaleDateString('en-IN'),
            s.party,
            s.gstin,
            s.taxable,
            s.gstAmount,
            s.totalAmount,
          ]),
          ...(payload.purchaseBills ?? []).map((b: any) => [
            'Input Purchase',
            b.billNumber,
            new Date(b.purchaseDate).toLocaleDateString('en-IN'),
            b.party,
            b.gstin,
            b.taxable,
            b.gstAmount,
            b.totalAmount,
          ]),
        ],
      );
    } else if (tab === 'inventory') {
      downloadCsv(
        `inventory-valuation-${todayStr()}`,
        ['SKU', 'Product', 'Brand', 'Stock Qty', 'Min Stock', 'Purchase Val', 'Sell Val', 'Damaged', 'Expired'],
        (payload.products ?? []).map((p: any) => [
          p.sku,
          p.name,
          p.brand,
          p.currentStock,
          p.minStockLevel,
          p.purchaseValue,
          p.sellingValue,
          p.damagedQty,
          p.expiredQty,
        ]),
      );
    } else if (tab === 'orders') {
      downloadCsv(
        `orders-report-${from}-to-${to}`,
        ['Order #', 'Date', 'Source', 'Status', 'Dealer', 'Booked By', 'Qty', 'Total'],
        (payload.orders ?? []).map((o: any) => [
          o.orderNumber,
          new Date(o.orderDate).toLocaleDateString('en-IN'),
          o.orderSource,
          o.status,
          o.dealerShop,
          o.bookedBy,
          o.totalQty,
          o.totalAmount,
        ]),
      );
    } else if (tab === 'collections') {
      downloadCsv(
        `collections-report-${from}-to-${to}`,
        ['Receipt #', 'Date', 'Mode', 'Cheque Status', 'Dealer', 'Collected By', 'Amount'],
        (payload.payments ?? []).map((p: any) => [
          p.receiptNumber,
          new Date(p.paymentDate).toLocaleDateString('en-IN'),
          p.paymentMode,
          p.chequeStatus ?? '',
          p.dealerShop,
          p.collectedBy,
          p.amount,
        ]),
      );
    } else if (tab === 'staff') {
      downloadCsv(
        `staff-performance-${from}-to-${to}`,
        ['Name', 'Mobile', 'Role', 'Present Days', 'Late Days', 'Visits', 'Orders', 'Order Val', 'Collected'],
        (payload ?? []).map((s: any) => [
          s.fullName,
          s.mobile,
          s.role,
          s.presentDays,
          s.lateDays,
          s.visitsCount,
          s.ordersCount,
          s.orderValue,
          s.collectedAmount,
        ]),
      );
    }
  }

  return (
    <ErpShell
      title="Business Reports & CSV / Print Exports"
      subtitle="Sales, GST, Inventory & Expiry, Orders, Collections, and Staff Performance reports"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 print:hidden">
        <div className="flex flex-wrap gap-1.5">
          {availableTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setPayload(null);
                setTab(t.key);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === t.key ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {tab !== 'inventory' && (
            <>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1"
              />
              <span>to</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1"
              />
            </>
          )}
          <button
            type="button"
            onClick={exportActiveCsv}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
          >
            Download Excel (CSV)
          </button>
          {perms.includes(PERMISSIONS.REPORTS_FINANCIAL) && (
            <button
              type="button"
              disabled={caBusy}
              onClick={() => void handleDownloadCaAuditPack()}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {caBusy ? 'Exporting...' : 'CA Audit Pack (.xls)'}
            </button>
          )}
          <button
            type="button"
            onClick={() => triggerCleanPrint()}
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
          >
            Print / PDF
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {loading && <div className="text-sm text-slate-500">Generating report...</div>}

      {!loading && payload && tab === 'sales' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Kpi label="Invoices" value={String(payload.summary?.invoiceCount ?? 0)} />
            <Kpi label="Gross Sales" value={`₹${(payload.summary?.grossSales ?? 0).toFixed(2)}`} />
            <Kpi label="Total GST" value={`₹${(payload.summary?.totalTax ?? 0).toFixed(2)}`} />
            <Kpi label="Returns" value={`₹${(payload.summary?.totalReturns ?? 0).toFixed(2)}`} />
            <Kpi label="Net Sales" value={`₹${(payload.summary?.netSales ?? 0).toFixed(2)}`} />
          </div>
          <SimpleTable
            headers={['Invoice #', 'Date', 'Dealer', 'GST?', 'Taxable', 'GST', 'Total', 'Status']}
            rows={(payload.invoices ?? []).map((i: any) => [
              i.invoiceNumber,
              new Date(i.invoiceDate).toLocaleDateString('en-IN'),
              i.dealerShop,
              i.isGstInvoice ? 'GST' : 'Non-GST',
              `₹${i.subtotal.toFixed(2)}`,
              `₹${i.taxAmount.toFixed(2)}`,
              `₹${i.totalAmount.toFixed(2)}`,
              i.status,
            ])}
          />
        </div>
      )}

      {!loading && payload && tab === 'gst' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-3">
            <div>
              <div className="text-xs font-bold text-indigo-950">
                GST Portal &amp; E-Way Compliance Export
              </div>
              <div className="text-[11px] text-indigo-700">
                Export GSTR-1 JSON (B2B, B2CS &amp; HSN summary) or E-Way Bill eligible invoices (₹50,000+).
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={downloadingJson}
                onClick={() => void downloadGstComplianceJson('gstr1')}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {downloadingJson ? 'Preparing...' : 'Download GSTR-1 JSON'}
              </button>
              <button
                type="button"
                disabled={downloadingJson}
                onClick={() => void downloadGstComplianceJson('eway')}
                className="rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
              >
                Download E-Way Bill JSON
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Output GST (Net)" value={`₹${(payload.summary?.outputGst ?? 0).toFixed(2)}`} />
            <Kpi label="Input GST (Net)" value={`₹${(payload.summary?.inputGst ?? 0).toFixed(2)}`} />
            <Kpi label="Sales Tax Reduced (CN)" value={`₹${(payload.summary?.salesReturnGstReduced ?? 0).toFixed(2)}`} />
            <Kpi label="Net GST Liability" value={`₹${(payload.summary?.netGstPayable ?? 0).toFixed(2)}`} />
          </div>
          <SimpleTable
            headers={['Sales Inv #', 'Date', 'Dealer', 'GSTIN', 'Taxable', 'Output GST', 'Total']}
            rows={(payload.salesInvoices ?? []).map((s: any) => [
              s.invoiceNumber,
              new Date(s.invoiceDate).toLocaleDateString('en-IN'),
              s.party,
              s.gstin,
              `₹${s.taxable.toFixed(2)}`,
              `₹${s.gstAmount.toFixed(2)}`,
              `₹${s.totalAmount.toFixed(2)}`,
            ])}
          />
        </div>
      )}

      {!loading && payload && tab === 'inventory' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Kpi label="Active SKUs" value={String(payload.summary?.skuCount ?? 0)} />
            <Kpi label="Total Units" value={String(payload.summary?.totalUnits ?? 0)} />
            <Kpi label="Stock Purchase Val" value={`₹${(payload.summary?.totalPurchaseValue ?? 0).toFixed(2)}`} />
            <Kpi label="Low Stock SKUs" value={String(payload.summary?.lowStockCount ?? 0)} />
            <Kpi label="Expiry Alerts" value={String(payload.summary?.expiryAlertsCount ?? 0)} />
          </div>
          <SimpleTable
            headers={['SKU', 'Product', 'Brand', 'Stock', 'Min', 'Purchase Val', 'Damaged', 'Expired']}
            rows={(payload.products ?? []).map((p: any) => [
              p.sku,
              p.name,
              p.brand,
              String(p.currentStock),
              String(p.minStockLevel),
              `₹${p.purchaseValue.toFixed(2)}`,
              String(p.damagedQty),
              String(p.expiredQty),
            ])}
          />
        </div>
      )}

      {!loading && payload && tab === 'orders' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Total Orders" value={String(payload.totalOrders ?? 0)} />
            <Kpi label="Orders Value" value={`₹${(payload.totalAmount ?? 0).toFixed(2)}`} />
            <Kpi label="Phone Orders" value={String(payload.bySource?.PHONE?.count ?? 0)} />
            <Kpi label="Market Orders" value={String(payload.bySource?.MARKET_VISIT?.count ?? 0)} />
          </div>
          <SimpleTable
            headers={['Order #', 'Date', 'Source', 'Dealer', 'Booked By', 'Qty', 'Amount', 'Status']}
            rows={(payload.orders ?? []).map((o: any) => [
              o.orderNumber,
              new Date(o.orderDate).toLocaleDateString('en-IN'),
              o.orderSource,
              o.dealerShop,
              o.bookedBy,
              String(o.totalQty),
              `₹${o.totalAmount.toFixed(2)}`,
              o.status,
            ])}
          />
        </div>
      )}

      {!loading && payload && tab === 'collections' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Collected (Range)" value={`₹${(payload.totalCollected ?? 0).toFixed(2)}`} />
            <Kpi label="Total Dealer Dues" value={`₹${(payload.totalOutstanding ?? 0).toFixed(2)}`} />
            <Kpi label="Pending Cheques" value={String(payload.chequeCounts?.PENDING ?? 0)} />
            <Kpi label="Cleared Cheques" value={String(payload.chequeCounts?.CLEARED ?? 0)} />
          </div>
          <SimpleTable
            headers={['Receipt #', 'Date', 'Dealer', 'Mode', 'Cheque Status', 'Collected By', 'Amount']}
            rows={(payload.payments ?? []).map((p: any) => [
              p.receiptNumber,
              new Date(p.paymentDate).toLocaleDateString('en-IN'),
              p.dealerShop,
              p.paymentMode,
              p.chequeStatus ?? '—',
              p.collectedBy,
              `₹${p.amount.toFixed(2)}`,
            ])}
          />
        </div>
      )}

      {!loading && Array.isArray(payload) && tab === 'staff' && (
        <SimpleTable
          headers={['Staff Name', 'Mobile', 'Role', 'Present', 'Late', 'Visits', 'Orders', 'Order Val', 'Collected']}
          rows={payload.map((s: any) => [
            s.fullName,
            s.mobile,
            s.role,
            String(s.presentDays),
            String(s.lateDays),
            String(s.visitsCount),
            String(s.ordersCount),
            `₹${s.orderValue.toFixed(2)}`,
            `₹${s.collectedAmount.toFixed(2)}`,
          ])}
        />
      )}

      {!loading && payload && tab === 'gstr3b' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
            <div>
              <div className="text-xs font-bold text-indigo-950">
                GSTR-3B Monthly Return Summary • Scheme: {payload.gstScheme || 'REGULAR'}
              </div>
              <div className="text-[11px] text-indigo-700">
                GSTIN: {payload.gstin || 'Unregistered'} • Reverse Charge (RCM) &amp; Composition CMP-08 included
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `GSTR-3B-${from || 'all'}-to-${to || 'today'}.json`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Download GSTR-3B JSON
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Outward Taxable (3.1)" value={`₹${(payload.table3_1?.outwardTaxableSupplies ?? 0).toFixed(2)}`} />
            <Kpi label="Outward Output GST" value={`₹${(payload.table3_1?.outwardTaxTotal ?? 0).toFixed(2)}`} />
            <Kpi label="Eligible ITC (Table 4)" value={`₹${(payload.table4_itc?.netEligibleItc ?? 0).toFixed(2)}`} />
            <Kpi label="Net Cash GST Payable" value={`₹${(payload.taxPayable?.netCashGstPayable ?? 0).toFixed(2)}`} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SimpleTable
              headers={['GSTR-3B Section', 'Taxable / Base', 'CGST', 'SGST / Total']}
              rows={[
                [
                  '3.1(a) Outward Taxable Supplies',
                  `₹${(payload.table3_1?.outwardTaxableSupplies ?? 0).toFixed(2)}`,
                  `₹${(payload.table3_1?.outwardCgst ?? 0).toFixed(2)}`,
                  `₹${(payload.table3_1?.outwardSgst ?? 0).toFixed(2)}`,
                ],
                [
                  '3.1(c) Exempt / Nil-Rated',
                  `₹${(payload.table3_1?.exemptZeroRatedSupplies ?? 0).toFixed(2)}`,
                  '₹0.00',
                  '₹0.00',
                ],
                [
                  '3.1(d) Inward Reverse Charge (RCM)',
                  '-',
                  '-',
                  `₹${(payload.table3_1?.inwardRcmLiability ?? 0).toFixed(2)}`,
                ],
              ]}
            />
            <SimpleTable
              headers={['ITC / Composition Breakdown', 'Amount (₹)']}
              rows={[
                ['Purchase Bills Input Tax', `₹${(payload.table4_itc?.purchaseInputTax ?? 0).toFixed(2)}`],
                ['Expense Bills Input Tax', `₹${(payload.table4_itc?.expenseInputTax ?? 0).toFixed(2)}`],
                ['Less: Purchase Return Reversal', `-₹${(payload.table4_itc?.itcReversedReturns ?? 0).toFixed(2)}`],
                ['ITC Balance Carry Forward', `₹${(payload.taxPayable?.itcCarryForward ?? 0).toFixed(2)}`],
                [
                  `Composition Tax (${payload.compositionRatePercent ?? 1}% CMP-08)`,
                  `₹${(payload.taxPayable?.compositionTaxPayable ?? 0).toFixed(2)}`,
                ],
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'gstr2b' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">GSTR-2B vs Purchase Books Reconciliation</h3>
                <p className="text-xs text-slate-500">
                  Paste GST Portal GSTR-2B JSON or CSV lines (<code>GSTIN, InvoiceNumber, TaxableAmount, TaxAmount</code>) or upload a <code>.json</code> file.
                </p>
              </div>
              <label className="cursor-pointer rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
                Upload GSTR-2B JSON / CSV
                <input
                  type="file"
                  accept=".json,.csv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => setGstr2bInput(String(reader.result || ''));
                    reader.readAsText(file);
                  }}
                />
              </label>
            </div>
            <textarea
              rows={5}
              value={gstr2bInput}
              onChange={(e) => setGstr2bInput(e.target.value)}
              placeholder={`27AABCU9603R1ZM, INV-2026-01, 10000, 1800\n27AADCB2230M1Z2, PB-55, 5000, 900`}
              className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs"
            />
            <button
              type="button"
              disabled={gstr2bBusy}
              onClick={() => void handleRunGstr2bReconcile()}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {gstr2bBusy ? 'Matching...' : 'Run GSTR-2B Auto Match'}
            </button>
          </div>

          {gstr2bResult && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Kpi label="Matched Invoices" value={String(gstr2bResult.summary?.matched ?? 0)} />
                <Kpi label="Amount Mismatch" value={String(gstr2bResult.summary?.mismatched ?? 0)} />
                <Kpi label="Missing in Books" value={String(gstr2bResult.summary?.missingInBooks ?? 0)} />
                <Kpi label="Missing in 2B (Risk)" value={String(gstr2bResult.summary?.missingIn2B ?? 0)} />
              </div>
              <SimpleTable
                headers={['Match Status', 'Supplier', 'GSTIN', 'Invoice #', '2B Tax', 'Books Tax', 'Diff']}
                rows={(gstr2bResult.rows ?? []).map((r: any) => [
                  r.status,
                  r.supplierName,
                  r.gstin,
                  r.invoiceNumber,
                  `₹${Number(r.portalTax).toFixed(2)}`,
                  `₹${Number(r.bookTax).toFixed(2)}`,
                  `₹${Number(r.diffTax).toFixed(2)}`,
                ])}
              />
            </div>
          )}
        </div>
      )}

      {!loading && payload && tab === 'margins' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Kpi label="Net Revenue" value={`₹${(payload.summary?.totalRevenue ?? 0).toFixed(2)}`} />
            <Kpi label="Purchase COGS" value={`₹${(payload.summary?.totalCost ?? 0).toFixed(2)}`} />
            <Kpi label="Gross Profit" value={`₹${(payload.summary?.totalGrossProfit ?? 0).toFixed(2)}`} />
            <Kpi label="Overall Margin %" value={`${payload.summary?.overallMarginPct ?? 0}%`} />
            <Kpi label="FIFO Stock Value" value={`₹${(payload.summary?.totalStockCostValue ?? 0).toFixed(2)}`} />
          </div>
          <SimpleTable
            headers={['Product', 'SKU', 'Sold Qty', 'Net Revenue', 'Est. Cost', 'Gross Profit', 'Margin %']}
            rows={(payload.itemMargins ?? []).map((it: any) => [
              it.name,
              it.sku,
              String(it.qtySold),
              `₹${it.revenue.toFixed(2)}`,
              `₹${it.cost.toFixed(2)}`,
              `₹${it.profit.toFixed(2)}`,
              `${it.marginPct}%`,
            ])}
          />
          <SimpleTable
            headers={['Party / Customer', 'Invoices', 'Net Revenue', 'Est. Cost', 'Gross Profit', 'Margin %']}
            rows={(payload.partyMargins ?? []).map((p: any) => [
              p.shopName,
              String(p.invoices),
              `₹${p.revenue.toFixed(2)}`,
              `₹${p.cost.toFixed(2)}`,
              `₹${p.profit.toFixed(2)}`,
              `${p.marginPct}%`,
            ])}
          />
          <SimpleTable
            headers={['Stock Valuation (FIFO Batch Cost)', 'SKU', 'On Hand', 'Cost Value', 'Retail Value']}
            rows={(payload.stockValuation ?? []).map((s: any) => [
              s.name,
              s.sku,
              String(s.currentStock),
              `₹${s.costValuation.toFixed(2)}`,
              `₹${s.retailValuation.toFixed(2)}`,
            ])}
          />
        </div>
      )}
    </ErpShell>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-lg font-bold text-slate-900">{value}</div>
    </div>
  );
}

function SimpleTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full divide-y divide-slate-200 text-xs">
        <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
          <tr>
            {headers.map((h) => (
              <th key={h} className="px-3 py-2.5">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row, idx) => (
            <tr key={idx} className="hover:bg-slate-50">
              {row.map((cell, cIdx) => (
                <td key={cIdx} className="px-3 py-2 text-slate-800">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={headers.length} className="px-4 py-6 text-center text-slate-500">
                No records found for selected period.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
