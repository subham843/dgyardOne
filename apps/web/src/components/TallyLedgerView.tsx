'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Mail, MessageCircle, Printer, Settings2, X } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { emailLedgerPdf, whatsappLedgerPdf } from '@/lib/email-share';
import {
  INVOICE_PAGE_SIZE_OPTIONS,
  type InvoiceBusinessProfile,
  type InvoiceMarginPreset,
  type InvoiceOrientation,
  type InvoicePagePreset,
  parseStoredPageSize,
  resolvePageCssDimensions,
} from '@/lib/invoice-print';
import {
  type LedgerPageSetup,
  type TallyLedgerData,
  computeTallyTotals,
  filterLedgerByDateRange,
  formatTallyAmount,
  formatTallyBalance,
  formatTallyDate,
  printTallyLedger,
} from '@/lib/ledger-print';

const LEDGER_PAGE_SETUP_KEY = 'dgyard_ledger_page_setup_v1';
let cachedBusinessProfile: InvoiceBusinessProfile | null = null;

export function TallyLedgerView({
  ledger,
  onExportCsv,
  onClose,
}: {
  ledger: TallyLedgerData;
  onExportCsv?: () => void;
  onClose?: () => void;
}) {
  const [business, setBusiness] = useState<InvoiceBusinessProfile | null>(cachedBusinessProfile);
  const [showPageSetup, setShowPageSetup] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [setup, setSetup] = useState<LedgerPageSetup>(() => {
    const base: LedgerPageSetup = {
      preset: 'A4',
      customWidthMm: 210,
      customHeightMm: 297,
      orientation: 'portrait',
      margin: 'normal',
      showLogo: true,
    };
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(LEDGER_PAGE_SETUP_KEY);
        if (saved) return { ...base, ...(JSON.parse(saved) as Partial<LedgerPageSetup>) };
      } catch {
        // ignore invalid stored config
      }
    }
    return base;
  });

  useEffect(() => {
    let active = true;
    if (cachedBusinessProfile) {
      setBusiness(cachedBusinessProfile);
      return;
    }
    void apiFetch<InvoiceBusinessProfile>('/settings/business')
      .then((res) => {
        cachedBusinessProfile = res;
        if (!active) return;
        setBusiness(res);
        if (typeof window !== 'undefined' && !localStorage.getItem(LEDGER_PAGE_SETUP_KEY) && res.invoicePageSize) {
          const parsed = parseStoredPageSize(res.invoicePageSize);
          setSetup((s) => ({ ...s, ...parsed }));
        }
      })
      .catch(() => {
        // Optional company header fallback
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(LEDGER_PAGE_SETUP_KEY, JSON.stringify(setup));
    } catch {
      // ignore
    }
  }, [setup]);

  const pageCss = useMemo(
    () =>
      resolvePageCssDimensions({
        ...setup,
        showHsn: false,
        showFreeQty: false,
        showGstSplit: false,
        showTerms: true,
        copyLabel: '',
      }),
    [setup],
  );

  const filteredLedger = useMemo(
    () => filterLedgerByDateRange(ledger, fromDate, toDate),
    [ledger, fromDate, toDate],
  );
  const totals = computeTallyTotals(filteredLedger);
  const sellerAddressLine = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter(Boolean)
    .join(', ');

  function applyQuickRange(kind: 'all' | 'today' | 'this_month' | 'last_month') {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    if (kind === 'all') {
      setFromDate('');
      setToDate('');
    } else if (kind === 'today') {
      const s = iso(now);
      setFromDate(s);
      setToDate(s);
    } else if (kind === 'this_month') {
      setFromDate(iso(new Date(y, m, 1)));
      setToDate(iso(now));
    } else {
      setFromDate(iso(new Date(y, m - 1, 1)));
      setToDate(iso(new Date(y, m, 0)));
    }
  }

  return (
    <div className="space-y-3">
      {/* Action, Date Range & Page Setup Toolbar */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-indigo-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-800">
              {filteredLedger.title}
            </span>
            <button
              type="button"
              onClick={() => setShowPageSetup((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                showPageSetup
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              Page Setup ({setup.preset === 'CUSTOM' ? `${setup.customWidthMm}×${setup.customHeightMm}mm` : setup.preset.replace('_', ' ')})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onExportCsv && (
              <button
                type="button"
                onClick={onExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                void whatsappLedgerPdf({
                  ledger: filteredLedger,
                  phone: filteredLedger.accountPhone,
                  business,
                  fromDate,
                  toDate,
                  setup,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp PDF
            </button>
            <button
              type="button"
              onClick={() =>
                void emailLedgerPdf({
                  ledger: filteredLedger,
                  business,
                  fromDate,
                  toDate,
                  setup,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Mail className="h-3.5 w-3.5" />
              Email PDF
            </button>
            <button
              type="button"
              onClick={() => printTallyLedger(filteredLedger, business, setup)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" />
                Close
              </button>
            )}
          </div>
        </div>

        {/* Date Range Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-600">Date Range:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="From Date"
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="To Date"
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            />
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => applyQuickRange('all')}
                className="rounded-lg px-2 py-1 font-semibold text-rose-600 hover:bg-rose-50"
              >
                Clear
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: 'all' as const, label: 'All Dates' },
              { key: 'today' as const, label: 'Today' },
              { key: 'this_month' as const, label: 'This Month' },
              { key: 'last_month' as const, label: 'Last Month' },
            ].map((q) => (
              <button
                key={q.key}
                type="button"
                onClick={() => applyQuickRange(q.key)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>

        {showPageSetup && (
          <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Page Size</label>
              <select
                value={setup.preset}
                onChange={(e) => setSetup((s) => ({ ...s, preset: e.target.value as InvoicePagePreset }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                {INVOICE_PAGE_SIZE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} ({opt.dimensions})
                  </option>
                ))}
              </select>
            </div>

            {setup.preset === 'CUSTOM' ? (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Width (mm)</label>
                  <input
                    type="number"
                    min={48}
                    max={450}
                    value={setup.customWidthMm}
                    onChange={(e) =>
                      setSetup((s) => ({ ...s, customWidthMm: Number(e.target.value) || 210 }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Height (mm)</label>
                  <input
                    type="number"
                    min={80}
                    max={600}
                    value={setup.customHeightMm}
                    onChange={(e) =>
                      setSetup((s) => ({ ...s, customHeightMm: Number(e.target.value) || 297 }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Orientation</label>
                <select
                  disabled={setup.preset === 'THERMAL_80' || setup.preset === 'THERMAL_58'}
                  value={setup.orientation}
                  onChange={(e) =>
                    setSetup((s) => ({ ...s, orientation: e.target.value as InvoiceOrientation }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-50"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block font-semibold text-slate-700">Page Margins</label>
              <select
                value={setup.margin}
                onChange={(e) =>
                  setSetup((s) => ({ ...s, margin: e.target.value as InvoiceMarginPreset }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="compact">Compact (6mm)</option>
                <option value="normal">Normal (12mm)</option>
                <option value="wide">Wide (18mm)</option>
              </select>
            </div>

            <div className="flex items-end pb-1.5">
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={setup.showLogo}
                  onChange={(e) => setSetup((s) => ({ ...s, showLogo: e.target.checked }))}
                />
                <span>Show Company Logo</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Printable Ledger Statement Sheet */}
      <div className="overflow-x-auto pb-2">
        <div
          style={pageCss.isThermal ? { width: pageCss.previewWidthCss, maxWidth: '100%' } : undefined}
          className={`overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm ${
            pageCss.isThermal ? 'mx-auto' : ''
          }`}
        >
          {/* Company Branding Header Matching Invoice Format */}
          <div className="grid grid-cols-1 border-b border-slate-300 sm:grid-cols-12">
            <div className="flex items-start gap-4 border-b border-slate-200 p-4 sm:col-span-7 sm:border-b-0 sm:border-r">
              {setup.showLogo && business?.logoDataUrl && (
                <div className="flex h-16 w-20 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5">
                  <img
                    src={business.logoDataUrl}
                    alt={business.name}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-extrabold tracking-tight text-slate-900 uppercase">
                  {business?.name || 'D.G.Yard One'}
                </h2>
                {business?.legalName && business.legalName !== business.name && (
                  <div className="text-[11px] font-medium text-slate-600">{business.legalName}</div>
                )}
                {business?.tagline && (
                  <div className="text-[11px] text-slate-500">{business.tagline}</div>
                )}
                {sellerAddressLine && (
                  <div className="mt-1 text-xs text-slate-700">{sellerAddressLine}</div>
                )}
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-700">
                  {business?.gstin && (
                    <span>
                      <strong>GSTIN:</strong> {business.gstin}
                    </span>
                  )}
                  {business?.phone && (
                    <span>
                      <strong>Phone:</strong> {business.phone}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-center bg-slate-50/70 p-4 text-xs sm:col-span-5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Ledger Account
              </div>
              <div className="mt-0.5 text-sm font-extrabold text-slate-900">{filteredLedger.accountName}</div>
              {filteredLedger.accountMeta && <div className="text-[11px] text-slate-600">{filteredLedger.accountMeta}</div>}
              {filteredLedger.periodLabel && (
                <div className="mt-1 text-[11px] font-medium text-slate-500">
                  Period: {filteredLedger.periodLabel}
                </div>
              )}
            </div>
          </div>

          {/* Summary Strip */}
          <div className="grid grid-cols-2 gap-2 border-b border-slate-200 bg-slate-50/60 px-5 py-2.5 text-xs sm:grid-cols-4">
            <div>
              <span className="text-slate-500">Opening Balance: </span>
              <strong className="text-slate-900">
                {formatTallyBalance(filteredLedger.openingBalance, filteredLedger.normalSide)}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Total Debit: </span>
              <strong className="text-slate-900">₹{formatTallyAmount(totals.totalDebit)}</strong>
            </div>
            <div>
              <span className="text-slate-500">Total Credit: </span>
              <strong className="text-slate-900">₹{formatTallyAmount(totals.totalCredit)}</strong>
            </div>
            <div>
              <span className="text-slate-500">Closing Balance: </span>
              <strong className="text-indigo-700">
                {formatTallyBalance(filteredLedger.closingBalance, filteredLedger.normalSide)}
              </strong>
            </div>
          </div>

          {/* Standard Ledger Statement Grid */}
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-100/80 text-left font-bold uppercase tracking-wide text-slate-600">
                  <th className="border-r border-slate-200 px-3 py-2.5">Date</th>
                  <th className="border-r border-slate-200 px-3 py-2.5">Particulars</th>
                  <th className="border-r border-slate-200 px-3 py-2.5">Vch Type</th>
                  <th className="border-r border-slate-200 px-3 py-2.5">Vch No.</th>
                  <th className="border-r border-slate-200 px-3 py-2.5 text-right">Debit (₹)</th>
                  <th className="border-r border-slate-200 px-3 py-2.5 text-right">Credit (₹)</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr className="bg-slate-50/70 font-semibold text-slate-800">
                  <td className="border-r border-slate-200 px-3 py-2">Opening</td>
                  <td className="border-r border-slate-200 px-3 py-2">
                    {totals.openingSide === 'Dr' ? 'To Opening Balance' : 'By Opening Balance'}
                  </td>
                  <td className="border-r border-slate-200 px-3 py-2 text-slate-400">—</td>
                  <td className="border-r border-slate-200 px-3 py-2 text-slate-400">—</td>
                  <td className="border-r border-slate-200 px-3 py-2 text-right tabular-nums">
                    {totals.openingSide === 'Dr' && totals.openingAbs > 0
                      ? formatTallyAmount(totals.openingAbs)
                      : ''}
                  </td>
                  <td className="border-r border-slate-200 px-3 py-2 text-right tabular-nums">
                    {totals.openingSide === 'Cr' && totals.openingAbs > 0
                      ? formatTallyAmount(totals.openingAbs)
                      : ''}
                  </td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">
                    {formatTallyBalance(filteredLedger.openingBalance, filteredLedger.normalSide)}
                  </td>
                </tr>

                {filteredLedger.entries.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      No voucher entries recorded in this ledger for the selected period.
                    </td>
                  </tr>
                ) : (
                  filteredLedger.entries.map((row) => (
                    <tr key={row.id} className="hover:bg-indigo-50/25">
                      <td className="border-r border-slate-200 px-3 py-2 whitespace-nowrap text-slate-600">
                        {formatTallyDate(row.date)}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-2">
                        <div className="font-semibold text-slate-900">{row.particulars}</div>
                        {row.narration && (
                          <div className="text-[11px] italic text-slate-500">{row.narration}</div>
                        )}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-2 whitespace-nowrap text-slate-700">
                        {row.vchType}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-2 whitespace-nowrap font-semibold text-slate-800">
                        {row.vchNo}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-2 text-right font-medium text-slate-900 tabular-nums">
                        {row.debit > 0 ? formatTallyAmount(row.debit) : ''}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-2 text-right font-medium text-slate-900 tabular-nums">
                        {row.credit > 0 ? formatTallyAmount(row.credit) : ''}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-slate-900 whitespace-nowrap tabular-nums">
                        {formatTallyBalance(row.runningBalance, filteredLedger.normalSide)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold text-slate-800">
                  <td className="border-r border-slate-200 px-3 py-2" />
                  <td className="border-r border-slate-200 px-3 py-2">Current Total</td>
                  <td className="border-r border-slate-200 px-3 py-2" />
                  <td className="border-r border-slate-200 px-3 py-2" />
                  <td className="border-r border-slate-200 px-3 py-2 text-right tabular-nums">
                    {formatTallyAmount(totals.totalDebit)}
                  </td>
                  <td className="border-r border-slate-200 px-3 py-2 text-right tabular-nums">
                    {formatTallyAmount(totals.totalCredit)}
                  </td>
                  <td className="px-3 py-2" />
                </tr>
                <tr className="border-t border-slate-200 bg-white font-semibold text-slate-800">
                  <td className="border-r border-slate-200 px-3 py-2">Closing</td>
                  <td className="border-r border-slate-200 px-3 py-2">
                    {totals.closingSide === 'Dr' ? 'By Closing Balance c/f' : 'To Closing Balance c/f'}
                  </td>
                  <td className="border-r border-slate-200 px-3 py-2" />
                  <td className="border-r border-slate-200 px-3 py-2" />
                  <td className="border-r border-slate-200 px-3 py-2 text-right tabular-nums">
                    {totals.closingOnDr > 0 ? formatTallyAmount(totals.closingOnDr) : ''}
                  </td>
                  <td className="border-r border-slate-200 px-3 py-2 text-right tabular-nums">
                    {totals.closingOnCr > 0 ? formatTallyAmount(totals.closingOnCr) : ''}
                  </td>
                  <td className="px-3 py-2 text-right font-extrabold text-indigo-700 tabular-nums">
                    {formatTallyBalance(filteredLedger.closingBalance, filteredLedger.normalSide)}
                  </td>
                </tr>
                <tr className="border-t-2 border-b-2 border-slate-800 bg-indigo-50/60 font-extrabold text-slate-900">
                  <td className="border-r border-slate-200 px-3 py-2.5" />
                  <td className="border-r border-slate-200 px-3 py-2.5">Grand Total</td>
                  <td className="border-r border-slate-200 px-3 py-2.5" />
                  <td className="border-r border-slate-200 px-3 py-2.5" />
                  <td className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums">
                    {formatTallyAmount(totals.grandTotal)}
                  </td>
                  <td className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums">
                    {formatTallyAmount(totals.grandTotal)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-indigo-800 tabular-nums">
                    {formatTallyBalance(filteredLedger.closingBalance, filteredLedger.normalSide)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
