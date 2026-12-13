'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface PayslipRow {
  id: string;
  memberId: string;
  daysInMonth: number;
  presentDays: number;
  lateDays: number;
  halfDays: number;
  weekOffDays: number;
  holidayDays: number;
  absentDays: number;
  payableDays: number;
  baseMonthlySalary: number;
  earnedBaseSalary: number;
  overtimeMinutes: number;
  overtimePay: number;
  bonusAmount: number;
  deductionAmount: number;
  netSalary: number;
  paymentStatus: string;
  paymentMode: string | null;
  paymentRef: string | null;
  paidAt: string | null;
  remarks: string | null;
  isManuallyAdjusted?: boolean;
  payrollRun?: { month: number; year: number; status: string };
  staff?: {
    memberId: string;
    fullName: string;
    mobile: string;
    roleName: string;
    shiftStart: string;
    shiftEnd: string;
    weekOffDays: string[];
    bankAccountNumber: string | null;
    bankIfsc: string | null;
    bankName: string | null;
    upiId: string | null;
  };
}

interface PayrollRunResponse {
  id: string;
  month: number;
  year: number;
  status: string;
  totalNetPay: number;
  notes: string | null;
  generatedAt: string;
  payslips: PayslipRow[];
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export default function PayrollPage() {
  const { user } = useAuth();
  const canManage = user?.permissions.includes(PERMISSIONS.STAFF_MANAGE) ?? false;
  const canViewTeam =
    canManage ||
    (user?.permissions.includes(PERMISSIONS.STAFF_VIEW) ?? false) ||
    (user?.permissions.includes(PERMISSIONS.ACCOUNTING_VIEW) ?? false);

  const now = new Date();
  const [tab, setTab] = useState<'TEAM' | 'MY'>(canViewTeam ? 'TEAM' : 'MY');
  const [year, setYear] = useState(now.getUTCFullYear());
  const [month, setMonth] = useState(now.getUTCMonth() + 1);

  const [run, setRun] = useState<PayrollRunResponse | null>(null);
  const [myPayslips, setMyPayslips] = useState<PayslipRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editingRow, setEditingRow] = useState<PayslipRow | null>(null);
  const [editPayableDays, setEditPayableDays] = useState('0');
  const [editEarnedBase, setEditEarnedBase] = useState('0');
  const [editBonus, setEditBonus] = useState('0');
  const [editOtPay, setEditOtPay] = useState('0');
  const [editDeduction, setEditDeduction] = useState('0');
  const [editRemarks, setEditRemarks] = useState('');

  const [payingRow, setPayingRow] = useState<PayslipRow | null>(null);
  const [payMode, setPayMode] = useState<'CASH' | 'UPI' | 'NEFT_RTGS' | 'CHEQUE'>('UPI');
  const [payRef, setPayRef] = useState('');

  const [viewPayslip, setViewPayslip] = useState<PayslipRow | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'TEAM' && canViewTeam) {
        const res = await apiFetch<PayrollRunResponse | null>(
          `/payroll?year=${year}&month=${month}`,
        );
        setRun(res);
      } else {
        const list = await apiFetch<PayslipRow[]>('/payroll/my');
        setMyPayslips(list);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payroll data');
    } finally {
      setLoading(false);
    }
  }, [tab, canViewTeam, year, month]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleGeneratePayroll() {
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<PayrollRunResponse>('/payroll/generate', {
        method: 'POST',
        body: JSON.stringify({ year, month }),
      });
      setRun(res);
      setNotice(
        `Calculated ${MONTH_NAMES[month - 1]} ${year} payroll from live attendance, shift hours, week-offs, and company holidays.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate payroll');
    } finally {
      setGenerating(false);
    }
  }

  function openEditModal(p: PayslipRow) {
    setEditingRow(p);
    setEditPayableDays(String(p.payableDays));
    setEditEarnedBase(String(p.earnedBaseSalary));
    setEditBonus(String(p.bonusAmount));
    setEditOtPay(String(p.overtimePay));
    setEditDeduction(String(p.deductionAmount));
    setEditRemarks(p.remarks ?? '');
  }

  function handlePayableDaysChange(val: string) {
    setEditPayableDays(val);
    if (!editingRow || editingRow.daysInMonth <= 0) return;
    const days = Number(val);
    if (Number.isFinite(days) && days >= 0) {
      const clamped = Math.min(editingRow.daysInMonth, days);
      const calcBase =
        Math.round(editingRow.baseMonthlySalary * (clamped / editingRow.daysInMonth) * 100) /
        100;
      setEditEarnedBase(String(calcBase));
    }
  }

  function applyFullSalaryWaiveCuts() {
    if (!editingRow) return;
    setEditPayableDays(String(editingRow.daysInMonth));
    setEditEarnedBase(String(editingRow.baseMonthlySalary));
    setEditDeduction('0');
    if (!editRemarks.trim()) {
      setEditRemarks('Approved full salary (extended evening hours offset late arrival)');
    }
  }

  async function saveAdjustments(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRow) return;
    setError(null);
    try {
      await apiFetch(`/payroll/payslips/${editingRow.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          payableDays: Math.min(
            editingRow.daysInMonth,
            Math.max(0, Number(editPayableDays || 0)),
          ),
          earnedBaseSalary: Math.max(0, Number(editEarnedBase || 0)),
          bonusAmount: Math.max(0, Number(editBonus || 0)),
          overtimePay: Math.max(0, Number(editOtPay || 0)),
          deductionAmount: Math.max(0, Number(editDeduction || 0)),
          remarks: editRemarks,
        }),
      });
      setEditingRow(null);
      setNotice('Staff salary updated and Net Salary recalculated.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update payslip');
    }
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payingRow) return;
    setError(null);
    try {
      await apiFetch(`/payroll/payslips/${payingRow.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMode: payMode,
          paymentRef: payRef.trim() || undefined,
        }),
      });
      setPayingRow(null);
      setPayRef('');
      setNotice(`Marked ${payingRow.staff?.fullName ?? 'Staff'} salary as PAID.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record salary payment');
    }
  }

  function sharePayslipWhatsApp(p: PayslipRow) {
    const label = p.payrollRun
      ? `${MONTH_NAMES[p.payrollRun.month - 1]} ${p.payrollRun.year}`
      : `${MONTH_NAMES[month - 1]} ${year}`;
    const text = [
      `*Salary Slip — ${user?.business.name ?? 'D.G.Yard One'}*`,
      `Period: ${label}`,
      `Staff: ${p.staff?.fullName ?? user?.fullName} (${p.staff?.roleName ?? user?.roleName})`,
      `Attendance: ${p.presentDays}P / ${p.halfDays}H / ${p.weekOffDays}WO / ${p.holidayDays}Hol / ${p.absentDays}Abs`,
      `Payable Days: ${p.payableDays}/${p.daysInMonth}`,
      `Base Earned: ₹${p.earnedBaseSalary.toLocaleString('en-IN')}`,
      `Overtime Pay: ₹${p.overtimePay.toLocaleString('en-IN')}`,
      `Bonus / Incentive: ₹${p.bonusAmount.toLocaleString('en-IN')}`,
      `Deductions: -₹${p.deductionAmount.toLocaleString('en-IN')}`,
      `*Net Salary: ₹${p.netSalary.toLocaleString('en-IN')}* (${p.paymentStatus})`,
      p.staff?.upiId ? `UPI: ${p.staff.upiId}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  }

  const paidTotal =
    run?.payslips
      .filter((p) => p.paymentStatus === 'PAID')
      .reduce((s, p) => s + p.netSalary, 0) ?? 0;

  return (
    <ErpShell
      title="Salary & Payroll"
      subtitle="Monthly salary, attendance, bonus & payslips"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-1">
          {canViewTeam && (
            <button
              type="button"
              onClick={() => setTab('TEAM')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'TEAM' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Team Payroll Register
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('MY')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              tab === 'MY' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            My Payslips
          </button>
        </div>

        {tab === 'TEAM' && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx + 1}>
                  {m}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value) || now.getUTCFullYear())}
              className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
            {canManage && (
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGeneratePayroll()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {generating ? 'Calculating...' : run ? 'Recalculate Payroll' : 'Generate Payroll'}
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      {tab === 'TEAM' ? (
        <>
          {run && (
            <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Total Net Payroll</div>
                <div className="mt-1 text-xl font-bold text-slate-900">
                  ₹{run.totalNetPay.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Staff Count</div>
                <div className="mt-1 text-xl font-bold text-blue-700">{run.payslips.length}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Paid So Far</div>
                <div className="mt-1 text-xl font-bold text-emerald-700">
                  ₹{paidTotal.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Run Status</div>
                <div className="mt-1 text-lg font-bold text-indigo-700">{run.status}</div>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Staff</th>
                  <th className="px-4 py-3">Attendance Summary</th>
                  <th className="px-4 py-3">Earned Base</th>
                  <th className="px-4 py-3">OT & Bonus / Ded</th>
                  <th className="px-4 py-3">Net Salary</th>
                  <th className="px-4 py-3">Bank / UPI</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Loading payroll...
                    </td>
                  </tr>
                ) : !run || run.payslips.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No payroll generated for {MONTH_NAMES[month - 1]} {year} yet. Click{' '}
                      <strong>Generate Payroll</strong> to calculate automatically from attendance & holidays.
                    </td>
                  </tr>
                ) : (
                  run.payslips.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{p.staff?.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {p.staff?.roleName} · Base ₹{p.baseMonthlySalary.toLocaleString('en-IN')}/mo
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <div>
                          Payable: <strong>{p.payableDays}</strong>/{p.daysInMonth}d
                        </div>
                        <div className="text-slate-500">
                          {p.presentDays}P · {p.lateDays}L · {p.halfDays}H · {p.weekOffDays}WO ·{' '}
                          {p.holidayDays}Hol · {p.absentDays}Abs
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-slate-800">
                        ₹{p.earnedBaseSalary.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <div>OT ({Math.round(p.overtimeMinutes)}m): ₹{p.overtimePay.toLocaleString('en-IN')}</div>
                        <div className="text-emerald-700">+Bonus: ₹{p.bonusAmount.toLocaleString('en-IN')}</div>
                        {p.deductionAmount > 0 && (
                          <div className="text-rose-600">-Ded: ₹{p.deductionAmount.toLocaleString('en-IN')}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">
                          ₹{p.netSalary.toLocaleString('en-IN')}
                        </div>
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            p.paymentStatus === 'PAID'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {p.paymentStatus}
                        </span>
                        {p.isManuallyAdjusted && (
                          <span className="ml-1 inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            Edited
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {p.staff?.upiId && <div>UPI: {p.staff.upiId}</div>}
                        {p.staff?.bankAccountNumber && (
                          <div>
                            {p.staff.bankName || 'Bank'} ••••{p.staff.bankAccountNumber.slice(-4)} (
                            {p.staff.bankIfsc || ''})
                          </div>
                        )}
                        {!p.staff?.upiId && !p.staff?.bankAccountNumber && 'Not configured'}
                      </td>
                      <td className="px-4 py-3 text-right text-xs whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setViewPayslip(p)}
                          className="font-medium text-slate-700 hover:underline"
                        >
                          Slip
                        </button>
                        {canManage && p.paymentStatus !== 'PAID' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="font-medium text-amber-700 hover:underline"
                            >
                              Edit Salary
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayingRow(p)}
                              className="font-semibold text-blue-600 hover:underline"
                            >
                              Mark Paid
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {myPayslips.length === 0 ? (
            <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No payslips generated yet for your account.
            </div>
          ) : (
            myPayslips.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold text-slate-900">
                    {p.payrollRun
                      ? `${MONTH_NAMES[p.payrollRun.month - 1]} ${p.payrollRun.year}`
                      : 'Monthly Payslip'}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      p.paymentStatus === 'PAID'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {p.paymentStatus}
                  </span>
                </div>
                <div className="mt-2 text-2xl font-extrabold text-slate-900">
                  ₹{p.netSalary.toLocaleString('en-IN')}
                </div>
                <div className="mt-2 text-xs text-slate-600">
                  Payable Days: {p.payableDays}/{p.daysInMonth} ({p.presentDays}P, {p.weekOffDays}WO,{' '}
                  {p.holidayDays}Hol, {p.absentDays}Abs)
                </div>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setViewPayslip(p)}
                    className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    View Breakdown
                  </button>
                  <button
                    type="button"
                    onClick={() => sharePayslipWhatsApp(p)}
                    className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"
                  >
                    Share WhatsApp
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {editingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={saveAdjustments}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Edit Staff Salary — {editingRow.staff?.fullName}
            </h3>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600">
              <div>
                Monthly Base: <strong>₹{editingRow.baseMonthlySalary.toLocaleString('en-IN')}</strong> ·{' '}
                {editingRow.presentDays}P · {editingRow.lateDays}L · {editingRow.halfDays}H ·{' '}
                {editingRow.absentDays}Abs
              </div>
              <button
                type="button"
                onClick={applyFullSalaryWaiveCuts}
                className="rounded-md bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-200"
              >
                Full Salary (No Cut)
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Payable Days (of {editingRow.daysInMonth})
                </label>
                <input
                  type="number"
                  min="0"
                  max={editingRow.daysInMonth}
                  step="0.5"
                  value={editPayableDays}
                  onChange={(e) => handlePayableDaysChange(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Earned Base Salary (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editEarnedBase}
                  onChange={(e) => setEditEarnedBase(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Overtime Pay (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editOtPay}
                  onChange={(e) => setEditOtPay(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Bonus (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editBonus}
                  onChange={(e) => setEditBonus(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Deduction (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editDeduction}
                  onChange={(e) => setEditDeduction(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Remarks</label>
              <input
                value={editRemarks}
                onChange={(e) => setEditRemarks(e.target.value)}
                placeholder="e.g. Late morning compensated by extra evening hours"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-center justify-between rounded-lg bg-blue-50 px-3 py-2 text-xs">
              <span className="font-medium text-blue-800">Updated Net Salary</span>
              <span className="text-sm font-extrabold text-blue-900">
                ₹
                {Math.max(
                  0,
                  Math.round(
                    ((Number(editEarnedBase) || 0) +
                      (Number(editOtPay) || 0) +
                      (Number(editBonus) || 0) -
                      (Number(editDeduction) || 0)) *
                      100,
                  ) / 100,
                ).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Save & Recalculate
              </button>
            </div>
          </form>
        </div>
      )}

      {payingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={submitPayment}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Record Salary Payout — {payingRow.staff?.fullName}
            </h3>
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <div className="text-base font-bold text-slate-900">
                Net Payable: ₹{payingRow.netSalary.toLocaleString('en-IN')}
              </div>
              {payingRow.staff?.upiId && <div>UPI ID: {payingRow.staff.upiId}</div>}
              {payingRow.staff?.bankAccountNumber && (
                <div>
                  Bank: {payingRow.staff.bankName} · A/C {payingRow.staff.bankAccountNumber} · IFSC{' '}
                  {payingRow.staff.bankIfsc}
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Payment Mode *</label>
              <select
                value={payMode}
                onChange={(e) => setPayMode(e.target.value as any)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="UPI">UPI Transfer</option>
                <option value="NEFT_RTGS">Bank Transfer (NEFT / RTGS / IMPS)</option>
                <option value="CASH">Cash</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">UTR / Transaction Reference</label>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="UTR / UPI Ref / Voucher No."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayingRow(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Confirm Paid
              </button>
            </div>
          </form>
        </div>
      )}

      {viewPayslip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setViewPayslip(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {user?.business.name ?? 'D.G.Yard One'} — Payslip
                </h3>
                <p className="text-xs text-slate-500">
                  {viewPayslip.staff?.fullName ?? user?.fullName} ·{' '}
                  {viewPayslip.payrollRun
                    ? `${MONTH_NAMES[viewPayslip.payrollRun.month - 1]} ${viewPayslip.payrollRun.year}`
                    : `${MONTH_NAMES[month - 1]} ${year}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewPayslip(null)}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Monthly Base Salary</span>
                <span>₹{viewPayslip.baseMonthlySalary.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">
                  Payable Days ({viewPayslip.payableDays}/{viewPayslip.daysInMonth})
                </span>
                <span>
                  {viewPayslip.presentDays}P · {viewPayslip.halfDays}H · {viewPayslip.weekOffDays}WO ·{' '}
                  {viewPayslip.holidayDays}Hol · {viewPayslip.absentDays}Abs
                </span>
              </div>
              <div className="flex justify-between font-medium">
                <span>Earned Base Salary</span>
                <span>₹{viewPayslip.earnedBaseSalary.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Overtime Pay ({viewPayslip.overtimeMinutes} mins)</span>
                <span>+₹{viewPayslip.overtimePay.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Bonus / Extra</span>
                <span>+₹{viewPayslip.bonusAmount.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-rose-600">
                <span>Deductions</span>
                <span>-₹{viewPayslip.deductionAmount.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                <span>Net Salary ({viewPayslip.paymentStatus})</span>
                <span>₹{viewPayslip.netSalary.toLocaleString('en-IN')}</span>
              </div>
              {viewPayslip.remarks && (
                <div className="text-slate-500">Remarks: {viewPayslip.remarks}</div>
              )}
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                Print Payslip
              </button>
              <button
                type="button"
                onClick={() => sharePayslipWhatsApp(viewPayslip)}
                className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"
              >
                Share WhatsApp
              </button>
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
