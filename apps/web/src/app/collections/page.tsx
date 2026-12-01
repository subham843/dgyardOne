'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PAYMENT_MODES, PERMISSIONS, type PaymentMode } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { QuickDealerModal, type QuickDealerInitial } from '@/components/quick-master-modals';
import { TallyLedgerView } from '@/components/TallyLedgerView';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch, apiFetchWithOfflineQueue } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { downloadCsv } from '@/lib/export-utils';
import { deriveTallyParticulars, formatTallyVoucherType } from '@/lib/ledger-print';
import { handleTallyEnter } from '@/lib/tally-keyboard';

interface Dealer {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  gstin?: string | null;
  outstanding: number;
}

interface UnpaidInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  status: string;
}

interface CollectionRow {
  id: string;
  receiptNumber: string;
  paymentDate: string;
  paymentMode: PaymentMode;
  amount: number;
  status: 'POSTED' | 'REVERSED';
  collectedByName: string;
  remarks: string | null;
  dealer: { id: string; shopName: string; mobile: string };
  instrument: {
    utrOrTxnId: string | null;
    chequeNumber: string | null;
    bankName: string | null;
    chequeStatus: string;
    bounceReason: string | null;
  } | null;
  allocations: Array<{
    allocatedAmount: number;
    salesInvoice: { invoiceNumber: string };
  }>;
}

interface DealerLedgerResponse {
  dealer: { id: string; shopName: string; mobile: string };
  openingBalance: number;
  closingBalance: number;
  entries: Array<{
    id: string;
    date: string;
    docType: string;
    docNumber: string;
    reference: string | null;
    debit: number;
    credit: number;
    runningBalance: number;
  }>;
}

type ColTab = 'receipts' | 'ledger';
const todayStr = () => new Date().toISOString().slice(0, 10);

export default function CollectionsPage() {
  const { user } = useAuth();
  const canCheque = user?.permissions.includes(PERMISSIONS.CHEQUE_CLEARANCE) ?? false;
  const canReverse = user?.permissions.includes(PERMISSIONS.COLLECTIONS_REVERSE) ?? false;

  const [tab, setTab] = useState<ColTab>('receipts');
  const [dealerModal, setDealerModal] = useState<QuickDealerInitial | null>(null);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [collections, setCollections] = useState<CollectionRow[]>([]);
  const [unpaidInvoices, setUnpaidInvoices] = useState<UnpaidInvoice[]>([]);
  const [allocMap, setAllocMap] = useState<Record<string, string>>({});
  const [ledgerDealerId, setLedgerDealerId] = useState('');
  const [ledger, setLedger] = useState<DealerLedgerResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [dealerId, setDealerId] = useState('');
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>('UPI');
  const [paymentDate, setPaymentDate] = useState(todayStr());
  const [utr, setUtr] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [bankName, setBankName] = useState('');
  const [chequeDate, setChequeDate] = useState(todayStr());
  const [remarks, setRemarks] = useState('');

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [dlrs, cols] = await Promise.all([
        apiFetch<Dealer[]>('/dealers'),
        apiFetch<CollectionRow[]>('/collections'),
      ]);
      setDealers(dlrs);
      setCollections(cols);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load collections');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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

  async function onSelectDealer(nextDealerId: string) {
    setDealerId(nextDealerId);
    setAllocMap({});
    if (!nextDealerId) {
      setUnpaidInvoices([]);
      return;
    }
    try {
      const invs = await apiFetch<UnpaidInvoice[]>(`/sales/invoices?dealerId=${nextDealerId}`);
      setUnpaidInvoices(invs.filter((i) => i.balanceAmount > 0 && i.status !== 'CANCELLED'));
    } catch {
      setUnpaidInvoices([]);
    }
  }

  async function handleCollect(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const allocations = Object.entries(allocMap)
      .map(([salesInvoiceId, val]) => ({
        salesInvoiceId,
        allocatedAmount: Number(val) || 0,
      }))
      .filter((a) => a.allocatedAmount > 0);

    try {
      const dName = dealers.find((d) => d.id === dealerId)?.shopName ?? 'Dealer';
      const res = await apiFetchWithOfflineQueue<{ receiptNumber: string }>(
        '/collections',
        'POST',
        {
          dealerId,
          amount: Number(amount),
          paymentMode: mode,
          paymentDate,
          utrOrTxnId: utr || undefined,
          chequeNumber: mode === 'CHEQUE' ? chequeNo : undefined,
          bankName: mode === 'CHEQUE' ? bankName : undefined,
          chequeDate: mode === 'CHEQUE' ? chequeDate : undefined,
          remarks: remarks || undefined,
          allocations,
        },
        `Collection ₹${amount} (${dName})`,
      );
      setAmount('');
      setUtr('');
      setChequeNo('');
      setBankName('');
      setRemarks('');
      setAllocMap({});
      if (res.queuedOffline) {
        setSuccess('Device offline: Collection receipt queued for Auto/Manual Sync.');
      } else {
        setSuccess(`Receipt ${res.data.receiptNumber} generated.`);
        await onSelectDealer(dealerId);
        await loadAll();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment');
    }
  }

  async function handleChequeStatus(
    paymentId: string,
    chequeStatus: 'DEPOSITED' | 'CLEARED' | 'BOUNCED',
  ) {
    let bounceReason: string | undefined;
    if (chequeStatus === 'BOUNCED') {
      bounceReason = window.prompt('Enter cheque bounce reason:') ?? undefined;
      if (!bounceReason) return;
    }
    setError(null);
    try {
      await apiFetch(`/collections/${paymentId}/cheque-status`, {
        method: 'PATCH',
        body: JSON.stringify({ chequeStatus, bounceReason }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update cheque status');
    }
  }

  async function handleReverse(paymentId: string) {
    const reason = window.prompt('Enter reversal reason (audit logged):');
    if (!reason) return;
    setError(null);
    try {
      await apiFetch(`/collections/${paymentId}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reverse payment');
    }
  }

  async function loadDealerLedger(id: string) {
    setLedgerDealerId(id);
    if (!id) {
      setLedger(null);
      return;
    }
    try {
      const data = await apiFetch<DealerLedgerResponse>(`/dealers/${id}/ledger`);
      setLedger(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dealer ledger');
    }
  }

  return (
    <ErpShell
      title="Payment Collection & Dealer Ledger"
      subtitle="Cash, UPI, Cheque & Bank Transfer collections, invoice allocation, cheque clearance & bounce audit"
    >
      <div className="mb-4 flex gap-1.5 rounded-lg border border-slate-200 bg-white p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab('receipts')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'receipts' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          Collections & Cheques ({collections.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('ledger')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'ledger' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          Dealer Ledger
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {success}
        </div>
      )}

      {tab === 'receipts' && (
        <div className="space-y-6">
          <form
            onKeyDown={handleTallyEnter}
            onSubmit={handleCollect}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Dealer (Type / Alt+C New) *
                </label>
                <div className="mt-1">
                  <TallyCombobox
                    required
                    options={dealerOptions}
                    value={dealerId}
                    onChange={(val) => void onSelectDealer(val)}
                    placeholder="Type dealer shop or mobile..."
                    createLabel="New Dealer"
                    onQuickCreate={(q) => setDealerModal({ shopName: q, name: q })}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Amount ₹ *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  data-tally-field="true"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Payment Mode *</label>
                <select
                  data-tally-field="true"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as PaymentMode)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  {PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Date *</label>
                <input
                  type="date"
                  required
                  data-tally-field="true"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              {(mode === 'UPI' || mode === 'BANK_TRANSFER') && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">
                    UPI Transaction ID / UTR
                  </label>
                  <input
                    value={utr}
                    onChange={(e) => setUtr(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              )}

              {mode === 'CHEQUE' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Cheque Number *
                    </label>
                    <input
                      required
                      value={chequeNo}
                      onChange={(e) => setChequeNo(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Bank Name *</label>
                    <input
                      required
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Cheque Date</label>
                    <input
                      type="date"
                      value={chequeDate}
                      onChange={(e) => setChequeDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                </>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Remarks</label>
                <input
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            </div>

            {unpaidInvoices.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="mb-2 text-xs font-semibold text-slate-700">
                  Invoice Allocation (optional — leave 0 for unallocated advance)
                </div>
                <div className="space-y-1.5 text-xs">
                  {unpaidInvoices.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between gap-3">
                      <span>
                        {inv.invoiceNumber} • {new Date(inv.invoiceDate).toLocaleDateString('en-IN')}{' '}
                        • Balance: <strong>₹{inv.balanceAmount.toFixed(2)}</strong>
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        max={inv.balanceAmount}
                        value={allocMap[inv.id] ?? ''}
                        onChange={(e) =>
                          setAllocMap((prev) => ({ ...prev, [inv.id]: e.target.value }))
                        }
                        placeholder="Allocate ₹"
                        className="w-32 rounded border border-slate-300 bg-white px-2 py-1"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Generate Receipt
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Receipt #</th>
                  <th className="px-4 py-3">Dealer</th>
                  <th className="px-4 py-3">Mode / Instrument</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {collections.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">
                      {c.receiptNumber}
                      {c.allocations.length > 0 && (
                        <div className="text-[11px] text-slate-500">
                          {c.allocations.map((a) => a.salesInvoice.invoiceNumber).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">{c.dealer.shopName}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <div className="font-medium">{c.paymentMode}</div>
                      {c.instrument?.chequeNumber && (
                        <div>
                          Chq {c.instrument.chequeNumber} ({c.instrument.bankName}) —{' '}
                          <strong>{c.instrument.chequeStatus}</strong>
                        </div>
                      )}
                      {c.instrument?.utrOrTxnId && <div>UTR: {c.instrument.utrOrTxnId}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {new Date(c.paymentDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">₹{c.amount.toFixed(2)}</td>
                    <td className="px-4 py-3 text-xs font-medium">{c.status}</td>
                    <td className="px-4 py-3 text-right space-x-2 text-xs">
                      {canCheque &&
                        c.status === 'POSTED' &&
                        c.paymentMode === 'CHEQUE' &&
                        c.instrument &&
                        ['PENDING', 'DEPOSITED'].includes(c.instrument.chequeStatus) && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleChequeStatus(c.id, 'CLEARED')}
                              className="text-emerald-700 font-semibold hover:underline"
                            >
                              Clear
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleChequeStatus(c.id, 'BOUNCED')}
                              className="text-rose-700 hover:underline"
                            >
                              Bounce
                            </button>
                          </>
                        )}
                      {canReverse && c.status === 'POSTED' && (
                        <button
                          type="button"
                          onClick={() => void handleReverse(c.id)}
                          className="text-slate-600 hover:underline"
                        >
                          Reverse
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="w-80">
              <TallyCombobox
                options={dealerOptions}
                value={ledgerDealerId}
                onChange={(val) => void loadDealerLedger(val)}
                placeholder="Type dealer name for ledger..."
              />
            </div>
            {ledger && (
              <div className="text-xs text-slate-600">
                Opening: <strong>₹{ledger.openingBalance.toFixed(2)}</strong> • Closing Receivable:{' '}
                <strong className="text-amber-700">₹{ledger.closingBalance.toFixed(2)}</strong>
              </div>
            )}
          </div>

          {ledger && (
            <TallyLedgerView
              ledger={{
                title: 'CUSTOMER / DEALER LEDGER',
                accountName: ledger.dealer.shopName,
                accountMeta: `Mobile: ${ledger.dealer.mobile}`,
                normalSide: 'DR',
                openingBalance: ledger.openingBalance,
                closingBalance: ledger.closingBalance,
                entries: ledger.entries.map((row) => {
                  const part = deriveTallyParticulars(row.docType, row.debit, row.credit, row.reference);
                  return {
                    id: row.id,
                    date: row.date,
                    particulars: part.label,
                    vchType: formatTallyVoucherType(row.docType),
                    vchNo: row.docNumber,
                    narration: part.sub,
                    debit: row.debit,
                    credit: row.credit,
                    runningBalance: row.runningBalance,
                  };
                }),
              }}
              onExportCsv={() =>
                downloadCsv(
                  `dealer-ledger-${ledger.dealer.shopName.replace(/\s+/g, '-').toLowerCase()}`,
                  ['Date', 'Vch Type', 'Vch No', 'Particulars', 'Debit', 'Credit', 'Balance'],
                  ledger.entries.map((row) => [
                    new Date(row.date).toLocaleDateString('en-IN'),
                    formatTallyVoucherType(row.docType),
                    row.docNumber,
                    row.reference ?? '',
                    row.debit,
                    row.credit,
                    row.runningBalance,
                  ]),
                )
              }
            />
          )}
        </div>
      )}

      {dealerModal && (
        <QuickDealerModal
          initial={dealerModal}
          onClose={() => setDealerModal(null)}
          onSaved={(saved) => {
            setDealerModal(null);
            void onSelectDealer(saved.id);
            void loadAll();
          }}
        />
      )}
    </ErpShell>
  );
}
