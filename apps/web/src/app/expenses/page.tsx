'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PAYMENT_MODES, PERMISSIONS, type PaymentMode } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { TallyCombobox, type TallyOption } from '@/components/tally-combobox';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { downloadCsv } from '@/lib/export-utils';
import { handleTallyEnter } from '@/lib/tally-keyboard';

interface CostCentreOption {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

interface BusinessExpense {
  id: string;
  expenseDate: string;
  category: string;
  vendorName?: string | null;
  billNumber?: string | null;
  taxPercent?: number;
  taxAmount?: number;
  amount: number;
  paymentMode: PaymentMode;
  remarks: string | null;
  costCentreId?: string | null;
  costCentre?: { id: string; code: string; name: string } | null;
  branch: { id: string; name: string };
}

interface StaffExpenseRow {
  id: string;
  expenseDate: string;
  category: string;
  amount: number;
  description: string | null;
  status: string;
  staffName: string;
  staffMobile: string;
}

const EXPENSE_CATEGORIES: TallyOption[] = [
  'Fuel & Conveyance',
  'Godown Rent',
  'Electricity & Utility',
  'Packaging & Tape',
  'Transport / Freight',
  'Staff Salary & Allowance',
  'Tea & Office Refreshment',
  'Phone & Internet',
  'Repair & Maintenance',
].map((c) => ({ value: c, label: c }));

const todayStr = () => new Date().toISOString().slice(0, 10);

export default function ExpensesPage() {
  const { user } = useAuth();
  const canManage = user?.permissions.includes(PERMISSIONS.EXPENSES_MANAGE) ?? false;

  const [tab, setTab] = useState<'business' | 'staff'>('business');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayStr());
  const [expenses, setExpenses] = useState<BusinessExpense[]>([]);
  const [totalAmount, setTotalAmount] = useState(0);
  const [totalTaxAmount, setTotalTaxAmount] = useState(0);
  const [staffClaims, setStaffClaims] = useState<StaffExpenseRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Business expense form
  const [expDate, setExpDate] = useState(todayStr());
  const [expCategory, setExpCategory] = useState('Fuel & Conveyance');
  const [expMode, setExpMode] = useState<PaymentMode>('CASH');
  const [expAmount, setExpAmount] = useState('');
  const [expVendorName, setExpVendorName] = useState('');
  const [expBillNumber, setExpBillNumber] = useState('');
  const [expTaxPercent, setExpTaxPercent] = useState('0');
  const [expCostCentreId, setExpCostCentreId] = useState('');
  const [expRemarks, setExpRemarks] = useState('');
  const [costCentres, setCostCentres] = useState<CostCentreOption[]>([]);

  // Staff claim form
  const [stDate, setStDate] = useState(todayStr());
  const [stCategory, setStCategory] = useState('Fuel & Conveyance');
  const [stAmount, setStAmount] = useState('');
  const [stDesc, setStDesc] = useState('');

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      const [busRes, stRows, ccRows] = await Promise.all([
        apiFetch<{ totalAmount: number; totalTaxAmount?: number; expenses: BusinessExpense[] }>(`/expenses${qStr}`),
        apiFetch<StaffExpenseRow[]>('/expenses/staff'),
        apiFetch<CostCentreOption[]>('/accounting/cost-centres').catch(() => []),
      ]);
      setTotalAmount(busRes.totalAmount);
      setTotalTaxAmount(busRes.totalTaxAmount ?? 0);
      setExpenses(busRes.expenses);
      setStaffClaims(stRows);
      setCostCentres((ccRows || []).filter((c) => c.isActive));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load expenses');
    }
  }, [from, to]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const submitBusinessExpense = useCallback(async () => {
    setError(null);
    setSuccess(null);
    const amt = Number(expAmount);
    if (!expCategory.trim() || !(amt > 0)) {
      setError('Select category and enter amount > 0.');
      return;
    }
    try {
      await apiFetch('/expenses', {
        method: 'POST',
        body: JSON.stringify({
          expenseDate: expDate,
          category: expCategory.trim(),
          amount: amt,
          paymentMode: expMode,
          vendorName: expVendorName.trim() || undefined,
          billNumber: expBillNumber.trim() || undefined,
          taxPercent: Number(expTaxPercent) > 0 ? Number(expTaxPercent) : 0,
          costCentreId: expCostCentreId || undefined,
          remarks: expRemarks.trim() || undefined,
        }),
      });
      setExpAmount('');
      setExpVendorName('');
      setExpBillNumber('');
      setExpTaxPercent('0');
      setExpCostCentreId('');
      setExpRemarks('');
      setSuccess('Business expense recorded & posted to Operating Expenses ledger.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record expense');
    }
  }, [expAmount, expBillNumber, expCategory, expCostCentreId, expDate, expMode, expRemarks, expTaxPercent, expVendorName, loadAll]);

  useEffect(() => {
    if (tab !== 'business' || !canManage) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void submitBusinessExpense();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, canManage, submitBusinessExpense]);

  async function submitStaffClaim(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/expenses/staff', {
        method: 'POST',
        body: JSON.stringify({
          expenseDate: stDate,
          category: stCategory,
          amount: Number(stAmount),
          description: stDesc || undefined,
        }),
      });
      setStAmount('');
      setStDesc('');
      setSuccess('Staff expense claim submitted.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit claim');
    }
  }

  async function updateClaimStatus(id: string, status: 'APPROVED' | 'REJECTED' | 'PAID') {
    setError(null);
    try {
      await apiFetch(`/expenses/staff/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update claim status');
    }
  }

  return (
    <ErpShell
      title="Expenses & Field Staff Claims"
      subtitle="Daily operating expenses (auto-posted to Accounts 5100) & staff reimbursement approvals"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setTab('business')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'business' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Business Expenses ({expenses.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('staff')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'staff' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Staff Expense Claims ({staffClaims.length})
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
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
          <span className="ml-2 font-bold text-rose-700">Total: ₹{totalAmount.toFixed(2)}</span>
          {totalTaxAmount > 0 && (
            <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
              GST ITC: ₹{totalTaxAmount.toFixed(2)}
            </span>
          )}
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'business-expenses',
                ['Date', 'Category', 'Vendor', 'Bill No', 'GST %', 'GST ITC', 'Mode', 'Branch', 'Amount', 'Remarks'],
                expenses.map((x) => [
                  new Date(x.expenseDate).toLocaleDateString('en-IN'),
                  x.category,
                  x.vendorName ?? '',
                  x.billNumber ?? '',
                  x.taxPercent ?? 0,
                  x.taxAmount ?? 0,
                  x.paymentMode,
                  x.branch.name,
                  x.amount,
                  x.remarks,
                ]),
              )
            }
            className="ml-2 font-semibold text-blue-600 hover:underline"
          >
            Export CSV
          </button>
        </div>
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

      {tab === 'business' && (
        <div className="space-y-6">
          {canManage && (
            <form
              onKeyDown={handleTallyEnter}
              onSubmit={(e) => {
                e.preventDefault();
                void submitBusinessExpense();
              }}
              className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-6 overflow-visible"
            >
              <div className="sm:col-span-2">
                <TallyCombobox
                  required
                  options={EXPENSE_CATEGORIES}
                  value={expCategory}
                  onChange={setExpCategory}
                  placeholder="Type Expense Category..."
                />
              </div>
              <input
                type="date"
                required
                data-tally-field="true"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <select
                data-tally-field="true"
                value={expMode}
                onChange={(e) => setExpMode(e.target.value as PaymentMode)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                required
                data-tally-field="true"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="Total Amount ₹ *"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <input
                data-tally-field="true"
                value={expVendorName}
                onChange={(e) => setExpVendorName(e.target.value)}
                placeholder="Vendor / Payee"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <input
                data-tally-field="true"
                value={expBillNumber}
                onChange={(e) => setExpBillNumber(e.target.value)}
                placeholder="Vendor Bill #"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <select
                data-tally-field="true"
                value={expTaxPercent}
                onChange={(e) => setExpTaxPercent(e.target.value)}
                title="GST Input Tax Rate"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="0">GST 0% (Exempt)</option>
                <option value="5">GST 5% ITC</option>
                <option value="12">GST 12% ITC</option>
                <option value="18">GST 18% ITC</option>
                <option value="28">GST 28% ITC</option>
              </select>
              <select
                data-tally-field="true"
                value={expCostCentreId}
                onChange={(e) => setExpCostCentreId(e.target.value)}
                title="Cost Centre / Department"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="">Cost Centre (Optional)</option>
                {costCentres.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name}
                  </option>
                ))}
              </select>
              <div className="sm:col-span-2 flex gap-2">
                <input
                  data-tally-field="true"
                  value={expRemarks}
                  onChange={(e) => setExpRemarks(e.target.value)}
                  placeholder="Remarks"
                  className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white"
                >
                  Save Expense
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Vendor / Bill #</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Remarks</th>
                  <th className="px-4 py-3 text-right">GST ITC</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      {new Date(ex.expenseDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-2.5 font-medium">
                      <div>{ex.category}</div>
                      {ex.costCentre && (
                        <span className="mt-0.5 inline-block rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {ex.costCentre.code} • {ex.costCentre.name}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      {ex.vendorName ? (
                        <div>
                          <div className="font-medium text-slate-800">{ex.vendorName}</div>
                          {ex.billNumber && <div className="text-[11px] text-slate-500">Bill: {ex.billNumber}</div>}
                        </div>
                      ) : (
                        ex.billNumber ?? '—'
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs">{ex.paymentMode}</td>
                    <td className="px-4 py-2.5 text-xs">{ex.branch.name}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{ex.remarks ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right text-xs text-emerald-700">
                      {(ex.taxAmount ?? 0) > 0 ? `₹${(ex.taxAmount ?? 0).toFixed(2)}` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-rose-700">
                      ₹{ex.amount.toFixed(2)}
                    </td>
                  </tr>
                ))}
                {expenses.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                      No expenses recorded for this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'staff' && (
        <div className="space-y-6">
          <form
            onKeyDown={handleTallyEnter}
            onSubmit={submitStaffClaim}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-5 overflow-visible"
          >
            <TallyCombobox
              required
              options={EXPENSE_CATEGORIES}
              value={stCategory}
              onChange={setStCategory}
              placeholder="Category..."
            />
            <input
              type="date"
              required
              data-tally-field="true"
              value={stDate}
              onChange={(e) => setStDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              type="number"
              step="0.01"
              required
              data-tally-field="true"
              value={stAmount}
              onChange={(e) => setStAmount(e.target.value)}
              placeholder="Claim Amount ₹ *"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              data-tally-field="true"
              value={stDesc}
              onChange={(e) => setStDesc(e.target.value)}
              placeholder="Details / Route"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white"
            >
              Submit Claim
            </button>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Staff</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Details</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffClaims.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      {new Date(c.expenseDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-2.5 font-medium">{c.staffName}</td>
                    <td className="px-4 py-2.5">{c.category}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{c.description ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">
                      ₹{c.amount.toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-semibold">{c.status}</td>
                    <td className="px-4 py-2.5 text-right space-x-2 text-xs">
                      {canManage && c.status === 'PENDING' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void updateClaimStatus(c.id, 'APPROVED')}
                            className="font-semibold text-emerald-700 hover:underline"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void updateClaimStatus(c.id, 'REJECTED')}
                            className="text-rose-700 hover:underline"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {canManage && c.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() => void updateClaimStatus(c.id, 'PAID')}
                          className="font-semibold text-blue-700 hover:underline"
                        >
                          Mark Paid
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
    </ErpShell>
  );
}
