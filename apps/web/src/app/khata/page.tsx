'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, Copy, ExternalLink, MessageCircle, Search, Share2 } from 'lucide-react';
import { PAYMENT_MODES, type PaymentMode } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch } from '@/lib/api-client';
import { withBasePath } from '@/lib/base-path';

interface DealerBal {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  creditLimit: number;
  portalToken: string | null;
  loyaltyPoints: number;
  netBalance: number;
  overdueAmount: number;
  maxOverdueDays: number;
}

interface SupplierBal {
  id: string;
  name: string;
  mobile: string;
  netPayable: number;
}

interface KhataEntryRow {
  id: string;
  partyType: 'DEALER' | 'SUPPLIER';
  entryType: 'GAVE' | 'GOT';
  amount: number;
  entryDate: string;
  paymentMode: PaymentMode;
  note: string | null;
  dealer?: { shopName: string; name: string } | null;
  supplier?: { name: string } | null;
}

interface ReminderLogRow {
  id: string;
  channel: string;
  overdueAmount: number;
  message: string;
  sentAt: string;
  dealer: { shopName: string; mobile: string };
}

interface KhataSummaryRes {
  business: { id: string; name: string; upiId?: string | null; defaultDueDays: number } | null;
  totals: { youWillGet: number; youWillGive: number };
  dealers: DealerBal[];
  suppliers: SupplierBal[];
  entries: KhataEntryRow[];
  reminderLogs: ReminderLogRow[];
}

export default function KhataPage() {
  const [data, setData] = useState<KhataSummaryRes | null>(null);
  const [partyTab, setPartyTab] = useState<'DEALER' | 'SUPPLIER'>('DEALER');
  const [viewTab, setViewTab] = useState<'parties' | 'entries' | 'reminders'>('parties');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Quick Entry State
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [entryType, setEntryType] = useState<'GAVE' | 'GOT'>('GOT');
  const [amount, setAmount] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [note, setNote] = useState('');

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<KhataSummaryRes>('/khata/summary');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Khata ledger');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const partyOptions: TallyOption[] = useMemo(() => {
    if (!data) return [];
    if (partyTab === 'DEALER') {
      return data.dealers.map((d) => ({
        value: d.id,
        label: d.shopName || d.name,
        sublabel: `Due ₹${d.netBalance.toFixed(0)} • ${d.mobile}`,
      }));
    }
    return data.suppliers.map((s) => ({
      value: s.id,
      label: s.name,
      sublabel: `Payable ₹${s.netPayable.toFixed(0)} • ${s.mobile}`,
    }));
  }, [data, partyTab]);

  async function handleSaveEntry(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const numAmt = Number(amount);
    if (!selectedPartyId || !Number.isFinite(numAmt) || numAmt <= 0) {
      setError('Select a party and enter a valid positive amount.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/khata/entries', {
        method: 'POST',
        body: JSON.stringify({
          partyType: partyTab,
          dealerId: partyTab === 'DEALER' ? selectedPartyId : undefined,
          supplierId: partyTab === 'SUPPLIER' ? selectedPartyId : undefined,
          entryType,
          amount: numAmt,
          entryDate,
          paymentMode,
          note: note.trim() || undefined,
        }),
      });
      setSuccess(
        `Khata entry saved: ${entryType === 'GAVE' ? 'You Gave' : 'You Got'} ₹${numAmt.toFixed(2)}.`,
      );
      setAmount('');
      setNote('');
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record Khata entry');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendReminder(dealer: DealerBal, channel: 'WHATSAPP' | 'PUSH') {
    setError(null);
    setSuccess(null);
    try {
      const origin = typeof window !== 'undefined' ? `${window.location.origin}${withBasePath('/')}`.replace(/\/+$/, '') : '';
      const res = await apiFetch<{ whatsappUrl: string; message: string }>('/khata/reminders/send', {
        method: 'POST',
        body: JSON.stringify({
          dealerId: dealer.id,
          channel,
          portalOrigin: origin,
        }),
      });
      if (channel === 'WHATSAPP' && res.whatsappUrl && typeof window !== 'undefined') {
        window.open(res.whatsappUrl, '_blank', 'noopener,noreferrer');
      }
      setSuccess(`${channel} payment reminder recorded for ${dealer.shopName}.`);
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reminder');
    }
  }

  async function handleCopyPortalLink(dealer: DealerBal) {
    setError(null);
    try {
      const res = await apiFetch<{ path: string }>(`/khata/portal-link/${dealer.id}`, {
        method: 'POST',
      });
      const fullUrl =
        typeof window !== 'undefined' ? `${window.location.origin}${withBasePath(res.path)}` : withBasePath(res.path);
      await navigator.clipboard.writeText(fullUrl);
      setSuccess(`Customer Statement link copied for ${dealer.shopName}!`);
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create portal link');
    }
  }

  const filteredDealers = useMemo(() => {
    const list = data?.dealers ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (d) =>
        d.shopName.toLowerCase().includes(q) ||
        d.name.toLowerCase().includes(q) ||
        d.mobile.includes(q),
    );
  }, [data, search]);

  const filteredSuppliers = useMemo(() => {
    const list = data?.suppliers ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) => s.name.toLowerCase().includes(q) || s.mobile.includes(q));
  }, [data, search]);

  return (
    <ErpShell
      title="Party Ledger & Reminders"
      subtitle="Track money given or received and send payment links"
    >
      {/* Top KPIs */}
      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
            Total You Will Get (Receivable)
          </div>
          <div className="mt-1 text-2xl font-black text-emerald-900 tabular-nums">
            ₹{(data?.totals.youWillGet ?? 0).toFixed(2)}
          </div>
          <div className="mt-0.5 text-[11px] text-emerald-700">
            Across {data?.dealers.filter((d) => d.netBalance > 0).length ?? 0} customers
          </div>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-4 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wider text-rose-700">
            Total You Will Give (Payable)
          </div>
          <div className="mt-1 text-2xl font-black text-rose-900 tabular-nums">
            ₹{(data?.totals.youWillGive ?? 0).toFixed(2)}
          </div>
          <div className="mt-0.5 text-[11px] text-rose-700">
            Across {data?.suppliers.filter((s) => s.netPayable > 0).length ?? 0} suppliers
          </div>
        </div>
        <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-4 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wider text-indigo-700">
            Overdue Customers
          </div>
          <div className="mt-1 text-2xl font-black text-indigo-950 tabular-nums">
            {data?.dealers.filter((d) => d.overdueAmount > 0).length ?? 0} Parties
          </div>
          <div className="mt-0.5 text-[11px] text-indigo-700">
            UPI ID: {data?.business?.upiId || 'Configure in Settings'}
          </div>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Quick Khata 2-Button Entry */}
        <form
          onSubmit={handleSaveEntry}
          className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-4 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Quick Ledger Entry</h2>
            <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setPartyTab('DEALER');
                  setSelectedPartyId('');
                }}
                className={`rounded-md px-2.5 py-1 ${
                  partyTab === 'DEALER' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                Customers
              </button>
              <button
                type="button"
                onClick={() => {
                  setPartyTab('SUPPLIER');
                  setSelectedPartyId('');
                }}
                className={`rounded-md px-2.5 py-1 ${
                  partyTab === 'SUPPLIER' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                Suppliers
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setEntryType('GAVE')}
              className={`rounded-xl border py-2.5 text-xs font-bold transition-all ${
                entryType === 'GAVE'
                  ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
                  : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
              }`}
            >
              ↑ You Gave ₹
            </button>
            <button
              type="button"
              onClick={() => setEntryType('GOT')}
              className={`rounded-xl border py-2.5 text-xs font-bold transition-all ${
                entryType === 'GOT'
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              }`}
            >
              ↓ You Got ₹
            </button>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {partyTab === 'DEALER' ? 'Customer / Dealer *' : 'Supplier *'}
            </label>
            <TallyCombobox
              options={partyOptions}
              value={selectedPartyId}
              onChange={setSelectedPartyId}
              placeholder="Select party..."
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Amount (₹) *</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Date</label>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Mode</label>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {m.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Remarks / Details</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Cash received on visit"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className={`w-full rounded-xl py-2.5 text-xs font-bold text-white shadow-sm disabled:opacity-50 ${
              entryType === 'GAVE' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {saving
              ? 'Saving...'
              : entryType === 'GAVE'
                ? 'Save You Gave Entry'
                : 'Save You Got Entry'}
          </button>
        </form>

        {/* Party Balances, Entries & Reminder Logs */}
        <div className="space-y-4 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="flex gap-1.5">
              {[
                { key: 'parties' as const, label: 'Party Balances & Reminders' },
                { key: 'entries' as const, label: `Khata Entries (${data?.entries.length ?? 0})` },
                { key: 'reminders' as const, label: `Reminder Logs (${data?.reminderLogs.length ?? 0})` },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setViewTab(t.key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    viewTab === t.key ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search party / mobile..."
                className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
          </div>

          {viewTab === 'parties' && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              {partyTab === 'DEALER' ? (
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Customer / Shop</th>
                      <th className="px-4 py-3 text-right">Net Balance</th>
                      <th className="px-4 py-3 text-right">Overdue</th>
                      <th className="px-4 py-3 text-right">Actions (Remind &amp; Portal)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading && (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                          Loading Khata balances...
                        </td>
                      </tr>
                    )}
                    {!loading &&
                      filteredDealers.map((d) => (
                        <tr key={d.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900">{d.shopName}</div>
                            <div className="text-[11px] text-slate-500">
                              {d.name} • {d.mobile}
                              {d.loyaltyPoints > 0 ? ` • ${d.loyaltyPoints} pts` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-bold tabular-nums">
                            <span className={d.netBalance > 0 ? 'text-emerald-700' : 'text-slate-600'}>
                              ₹{d.netBalance.toFixed(2)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {d.overdueAmount > 0 ? (
                              <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                                ₹{d.overdueAmount.toFixed(0)} ({d.maxOverdueDays}d)
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => void handleSendReminder(d, 'WHATSAPP')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                              title="Send WhatsApp Reminder with UPI & Portal Link"
                            >
                              <MessageCircle className="h-3 w-3" />
                              WhatsApp
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSendReminder(d, 'PUSH')}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-100"
                              title="Log Internal Push Reminder"
                            >
                              <BellRing className="h-3 w-3" />
                              Log Alert
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCopyPortalLink(d)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                              title="Copy Shareable Customer Statement Link"
                            >
                              {d.portalToken ? <Copy className="h-3 w-3" /> : <Share2 className="h-3 w-3" />}
                              Portal Link
                            </button>
                            {d.portalToken && (
                              <a
                                href={`/statement?token=${d.portalToken}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center rounded-lg border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
                                title="Preview Customer Portal"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              ) : (
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Supplier</th>
                      <th className="px-4 py-3">Mobile</th>
                      <th className="px-4 py-3 text-right">Net Payable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSuppliers.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-bold text-slate-900">{s.name}</td>
                        <td className="px-4 py-3 text-slate-600">{s.mobile}</td>
                        <td className="px-4 py-3 text-right font-bold text-rose-700 tabular-nums">
                          ₹{s.netPayable.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {viewTab === 'entries' && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Party</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Note / Mode</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.entries ?? []).map((en) => (
                    <tr key={en.id}>
                      <td className="px-4 py-2.5 text-slate-600">
                        {new Date(en.entryDate).toLocaleDateString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {en.dealer?.shopName || en.supplier?.name || '-'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            en.entryType === 'GAVE'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {en.entryType === 'GAVE' ? 'You Gave' : 'You Got'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {en.paymentMode} {en.note ? `• ${en.note}` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                        ₹{en.amount.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {viewTab === 'reminders' && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Sent At</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Channel</th>
                    <th className="px-4 py-3 text-right">Pending Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.reminderLogs ?? []).map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 text-slate-600">
                        {new Date(r.sentAt).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {r.dealer.shopName} ({r.dealer.mobile})
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-indigo-700">{r.channel}</td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                        ₹{r.overdueAmount.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </ErpShell>
  );
}
