'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import { UpiQrBadge } from '@/components/upi-qr';
import { triggerCleanPrint } from '@/lib/invoice-print';
import { getWebApiBaseUrl } from '@/lib/offline-sync';

interface PublicStatementData {
  business: {
    name: string;
    legalName?: string | null;
    tagline?: string | null;
    phone?: string | null;
    email?: string | null;
    gstin?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pinCode?: string | null;
    logoDataUrl?: string | null;
    upiId?: string | null;
    upiPayeeName?: string | null;
  };
  dealer: {
    name: string;
    shopName: string;
    mobile: string;
    gstin?: string | null;
    loyaltyPoints: number;
  };
  summary: {
    openingBalance: number;
    totalBilled: number;
    totalReturns: number;
    totalPaid: number;
    khataNet: number;
    netBalance: number;
    upiUri?: string | null;
  };
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    invoiceDate: string;
    dueDate?: string | null;
    totalAmount: number;
    paidAmount: number;
    balanceAmount: number;
    status: string;
  }>;
  payments: Array<{
    id: string;
    receiptNumber: string;
    paymentDate: string;
    amount: number;
    paymentMode: string;
  }>;
  khataEntries: Array<{
    id: string;
    entryType: string;
    amount: number;
    entryDate: string;
    note?: string | null;
  }>;
}

function StatementContent() {
  const params = useSearchParams();
  const token = params.get('token') || '';
  const [data, setData] = useState<PublicStatementData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setError('Missing statement token in URL.');
      setLoading(false);
      return;
    }
    const base = getWebApiBaseUrl().replace(/\/$/, '');
    fetch(`${base}/public/statement/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!res.ok) {
          const txt = await res.text();
          throw new Error(txt || 'Unable to load customer statement');
        }
        return res.json() as Promise<PublicStatementData>;
      })
      .then((json) => setData(json))
      .catch((err) => setError(err instanceof Error ? err.message : 'Statement link unavailable'))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-sm text-slate-600">
        Loading customer statement...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-base font-bold text-slate-900">Statement Link Unavailable</h1>
          <p className="mt-2 text-xs text-red-600">{error || 'Invalid or expired link'}</p>
        </div>
      </div>
    );
  }

  const addr = [
    data.business.address,
    data.business.city,
    data.business.state,
    data.business.pinCode,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="min-h-screen bg-slate-100 p-4 sm:p-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex items-center justify-between print:hidden">
          <div className="text-xs font-semibold text-slate-500">Customer Live Account Portal</div>
          <button
            type="button"
            onClick={() => triggerCleanPrint()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save Statement
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm print:border-0 print:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="flex items-start gap-3">
              {data.business.logoDataUrl && (
                <img
                  src={data.business.logoDataUrl}
                  alt={data.business.name}
                  className="h-14 w-14 rounded-xl border border-slate-200 object-contain p-1"
                />
              )}
              <div>
                <h1 className="text-lg font-extrabold text-slate-900">{data.business.name}</h1>
                {addr && <p className="text-xs text-slate-500">{addr}</p>}
                <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-600">
                  {data.business.gstin && <span>GSTIN: {data.business.gstin}</span>}
                  {data.business.phone && <span>Ph: {data.business.phone}</span>}
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                Customer Statement
              </div>
              <div className="text-base font-bold text-slate-900">{data.dealer.shopName}</div>
              <div className="text-xs text-slate-600">
                {data.dealer.name} • {data.dealer.mobile}
              </div>
              {data.dealer.loyaltyPoints > 0 && (
                <div className="mt-1 inline-block rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  Loyalty Points: {data.dealer.loyaltyPoints}
                </div>
              )}
            </div>
          </div>

          <div className="my-5 grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="grid grid-cols-2 gap-3 sm:col-span-8">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-semibold text-slate-500">Total Billed</div>
                <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  ₹{data.summary.totalBilled.toFixed(2)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-semibold text-slate-500">Total Paid</div>
                <div className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
                  ₹{data.summary.totalPaid.toFixed(2)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-semibold text-slate-500">Returns / Khata Adj</div>
                <div className="mt-0.5 text-base font-bold text-slate-700 tabular-nums">
                  ₹{(data.summary.khataNet - data.summary.totalReturns).toFixed(2)}
                </div>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3">
                <div className="text-[11px] font-bold text-indigo-700">Net Balance Payable</div>
                <div className="mt-0.5 text-lg font-black text-indigo-950 tabular-nums">
                  ₹{data.summary.netBalance.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 p-3 sm:col-span-4">
              {data.business.upiId && data.summary.netBalance > 0 ? (
                <>
                  <UpiQrBadge
                    upiId={data.business.upiId}
                    payeeName={data.business.upiPayeeName || data.business.name}
                    amount={data.summary.netBalance}
                    reference={`STMT-${data.dealer.shopName}`}
                    size={96}
                  />
                  {data.summary.upiUri && (
                    <a
                      href={data.summary.upiUri}
                      className="mt-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 print:hidden"
                    >
                      Pay ₹{data.summary.netBalance.toFixed(0)} via UPI App
                    </a>
                  )}
                </>
              ) : (
                <div className="text-center text-xs text-slate-500">
                  {data.summary.netBalance <= 0
                    ? 'All dues settled!'
                    : 'Contact seller for bank / UPI payment details.'}
                </div>
              )}
            </div>
          </div>

          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-700">
            Invoices ({data.invoices.length})
          </h2>
          <div className="mb-6 overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Invoice #</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5 text-right">Bill Amount</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-3 py-2 font-semibold text-slate-900">{inv.invoiceNumber}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {new Date(inv.invoiceDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      ₹{inv.totalAmount.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-right text-emerald-700 tabular-nums">
                      ₹{inv.paidAmount.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-amber-700 tabular-nums">
                      ₹{inv.balanceAmount.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-700">
            Recent Receipts ({data.payments.length})
          </h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Receipt #</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Mode</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 font-semibold text-slate-900">{p.receiptNumber}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {new Date(p.paymentDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{p.paymentMode}</td>
                    <td className="px-3 py-2 text-right font-bold text-emerald-700 tabular-nums">
                      ₹{p.amount.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PublicStatementPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-sm text-slate-600">
          Loading statement...
        </div>
      }
    >
      <StatementContent />
    </Suspense>
  );
}
