'use client';

import React, { useEffect, useState } from 'react';
import { Printer, Download, X } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import type { InvoiceBusinessProfile } from '@/lib/invoice-print';
import {
  type TallyLedgerData,
  computeTallyTotals,
  formatTallyAmount,
  formatTallyBalance,
  formatTallyDate,
  printTallyLedger,
} from '@/lib/ledger-print';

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

  useEffect(() => {
    if (cachedBusinessProfile) return;
    let active = true;
    void apiFetch<InvoiceBusinessProfile>('/settings/business')
      .then((res) => {
        cachedBusinessProfile = res;
        if (active) setBusiness(res);
      })
      .catch(() => {
        // Optional header fallback
      });
    return () => {
      active = false;
    };
  }, []);

  const totals = computeTallyTotals(ledger);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Tally Ledger Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-slate-50 via-indigo-50/40 to-white px-5 py-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-indigo-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-800">
              {ledger.title}
            </span>
            {ledger.periodLabel && (
              <span className="text-xs font-medium text-slate-500">Period: {ledger.periodLabel}</span>
            )}
          </div>
          <h3 className="mt-1 text-base font-extrabold text-slate-900">{ledger.accountName}</h3>
          {ledger.accountMeta && <p className="text-xs text-slate-600">{ledger.accountMeta}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {onExportCsv && (
            <button
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => printTallyLedger(ledger, business)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Tally Ledger
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" />
              Close
            </button>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-2 border-b border-slate-200 bg-slate-50/60 px-5 py-2.5 text-xs sm:grid-cols-4">
        <div>
          <span className="text-slate-500">Opening Balance: </span>
          <strong className="text-slate-900">
            {formatTallyBalance(ledger.openingBalance, ledger.normalSide)}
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
            {formatTallyBalance(ledger.closingBalance, ledger.normalSide)}
          </strong>
        </div>
      </div>

      {/* TallyPrime Standard Ledger Grid */}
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
                {formatTallyBalance(ledger.openingBalance, ledger.normalSide)}
              </td>
            </tr>

            {ledger.entries.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                  No voucher entries recorded in this ledger for the selected period.
                </td>
              </tr>
            ) : (
              ledger.entries.map((row) => (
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
                    {formatTallyBalance(row.runningBalance, ledger.normalSide)}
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
                {formatTallyBalance(ledger.closingBalance, ledger.normalSide)}
              </td>
            </tr>
            <tr className="border-t-2 border-b-2 border-slate-800 bg-indigo-50/60 font-extrabold text-slate-900">
              <td className="border-r border-slate-200 px-3 py-2.5" />
              <td className="border-r border-slate-200 px-3 py-2.5">Grand Total (Tallied)</td>
              <td className="border-r border-slate-200 px-3 py-2.5" />
              <td className="border-r border-slate-200 px-3 py-2.5" />
              <td className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums">
                {formatTallyAmount(totals.grandTotal)}
              </td>
              <td className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums">
                {formatTallyAmount(totals.grandTotal)}
              </td>
              <td className="px-3 py-2.5 text-right text-indigo-800 tabular-nums">
                {formatTallyBalance(ledger.closingBalance, ledger.normalSide)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
