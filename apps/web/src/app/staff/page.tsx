'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  hasAnyPermission,
  PERMISSIONS,
  ROLE_METADATA,
  USER_ROLES,
  WEEK_DAYS,
  type UserRoleCode,
  type WeekDay,
} from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import {
  runBulkDeleteRequest,
  toggleSelectAllIds,
  toggleSelectedId,
} from '@/lib/bulk-delete';

interface StaffMemberRow {
  id: string;
  employeeCode: string | null;
  designation: string | null;
  isActive: boolean;
  shiftStart: string;
  shiftEnd: string;
  weekOffDays: string[];
  monthlySalary: number;
  overtimeHourlyRate: number;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  bankName: string | null;
  upiId: string | null;
  locationConsent: boolean;
  profile: {
    id: string;
    fullName: string;
    mobile: string;
    email: string | null;
    lastLoginAt: string | null;
  };
  role: { id: string; code: UserRoleCode; name: string };
  branch: { id: string; code: string; name: string } | null;
  godown: { id: string; code: string; name: string } | null;
}

const WEEKDAY_SHORT: Record<WeekDay, string> = {
  SUNDAY: 'Sun',
  MONDAY: 'Mon',
  TUESDAY: 'Tue',
  WEDNESDAY: 'Wed',
  THURSDAY: 'Thu',
  FRIDAY: 'Fri',
  SATURDAY: 'Sat',
};

export default function StaffPage() {
  const { user } = useAuth();
  const canView = hasAnyPermission(user?.permissions ?? [], [
    PERMISSIONS.STAFF_VIEW,
    PERMISSIONS.STAFF_MANAGE,
  ]);
  const canManage = user?.permissions.includes(PERMISSIONS.STAFF_MANAGE) ?? false;

  const [staff, setStaff] = useState<StaffMemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyAction, setBusyAction] = useState(false);

  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleCode, setRoleCode] = useState<UserRoleCode>('SALES_REP');
  const [designation, setDesignation] = useState('');
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('20:00');
  const [weekOffDays, setWeekOffDays] = useState<WeekDay[]>(['SUNDAY']);
  const [monthlySalary, setMonthlySalary] = useState('15000');
  const [overtimeHourlyRate, setOvertimeHourlyRate] = useState('0');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankName, setBankName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const resetForm = useCallback(() => {
    setEditingMemberId(null);
    setFullName('');
    setMobile('');
    setEmail('');
    setPassword('');
    setRoleCode('SALES_REP');
    setDesignation('');
    setShiftStart('09:00');
    setShiftEnd('20:00');
    setWeekOffDays(['SUNDAY']);
    setMonthlySalary('15000');
    setOvertimeHourlyRate('0');
    setBankAccountNumber('');
    setBankIfsc('');
    setBankName('');
    setUpiId('');
    setIsActive(true);
  }, []);

  const loadStaff = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<StaffMemberRow[]>('/staff');
      setStaff(data);
      const validIds = new Set(data.map((m) => m.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load staff');
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  function startEditStaff(member: StaffMemberRow) {
    setError(null);
    setNotice(null);
    setEditingMemberId(member.id);
    setFullName(member.profile.fullName);
    setMobile(member.profile.mobile);
    setEmail(member.profile.email ?? '');
    setPassword('');
    setRoleCode(member.role.code);
    setDesignation(member.designation ?? '');
    setShiftStart(member.shiftStart || '09:00');
    setShiftEnd(member.shiftEnd || '20:00');
    setWeekOffDays(
      member.weekOffDays && member.weekOffDays.length > 0
        ? (member.weekOffDays as WeekDay[])
        : ['SUNDAY'],
    );
    setMonthlySalary(String(member.monthlySalary ?? 0));
    setOvertimeHourlyRate(String(member.overtimeHourlyRate ?? 0));
    setBankAccountNumber(member.bankAccountNumber ?? '');
    setBankIfsc(member.bankIfsc ?? '');
    setBankName(member.bankName ?? '');
    setUpiId(member.upiId ?? '');
    setIsActive(member.isActive);
    setShowForm(true);
  }

  function toggleWeekOffDay(day: WeekDay) {
    setWeekOffDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
    );
  }

  async function handleSaveStaff(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const salaryNum = Math.max(0, Number(monthlySalary || 0));
      const otRateNum = Math.max(0, Number(overtimeHourlyRate || 0));
      if (editingMemberId) {
        await apiFetch(`/staff/${editingMemberId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName,
            mobile,
            email: email.trim() || null,
            roleCode,
            designation: designation.trim() || null,
            shiftStart,
            shiftEnd,
            weekOffDays,
            monthlySalary: salaryNum,
            overtimeHourlyRate: otRateNum,
            bankAccountNumber: bankAccountNumber.trim() || null,
            bankIfsc: bankIfsc.trim().toUpperCase() || null,
            bankName: bankName.trim() || null,
            upiId: upiId.trim() || null,
            isActive,
            ...(password.trim() ? { newPassword: password.trim() } : {}),
          }),
        });
        setNotice(`Staff "${fullName}" updated with shift, week-off & salary profile.`);
      } else {
        await apiFetch('/staff', {
          method: 'POST',
          body: JSON.stringify({
            fullName,
            mobile,
            email: email || undefined,
            password,
            roleCode,
            designation: designation || undefined,
            shiftStart,
            shiftEnd,
            weekOffDays,
            monthlySalary: salaryNum,
            overtimeHourlyRate: otRateNum,
            bankAccountNumber: bankAccountNumber.trim() || undefined,
            bankIfsc: bankIfsc.trim().toUpperCase() || undefined,
            bankName: bankName.trim() || undefined,
            upiId: upiId.trim() || undefined,
            locationConsent: true,
          }),
        });
        setNotice(`Staff "${fullName}" created with shift, week-off & salary profile.`);
      }
      resetForm();
      setShowForm(false);
      await loadStaff();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editingMemberId
            ? 'Failed to update staff'
            : 'Failed to create staff',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(member: StaffMemberRow) {
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      await apiFetch(`/staff/${member.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !member.isActive }),
      });
      setNotice(`Staff "${member.profile.fullName}" marked ${member.isActive ? 'Inactive' : 'Active'}.`);
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update staff status');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteStaff(member: StaffMemberRow) {
    if (!window.confirm(`Delete staff member "${member.profile.fullName}"? This cannot be undone.`)) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      await apiFetch(`/staff/${member.id}`, { method: 'DELETE' });
      if (editingMemberId === member.id) {
        resetForm();
        setShowForm(false);
      }
      setNotice(`Staff "${member.profile.fullName}" deleted.`);
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete staff');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleBulkDeleteStaff() {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Delete ${selectedIds.length} selected staff member(s)?`)) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      const result = await runBulkDeleteRequest('/staff/bulk-delete', selectedIds, 'staff member');
      if (result.notice) setNotice(result.notice);
      if (result.warning) setError(result.warning);
      setSelectedIds([]);
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk delete failed');
    } finally {
      setBusyAction(false);
    }
  }

  const deletableIds = staff
    .filter((m) => m.role.code !== 'OWNER' && m.id !== user?.memberId)
    .map((m) => m.id);

  if (!canView) {
    return (
      <ErpShell
        title="Staff, Shifts & Salary Profiles"
        subtitle="Restricted to authorized administrators"
      >
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Staff directory and salary profiles are visible only to the Company Owner.
        </div>
      </ErpShell>
    );
  }

  return (
    <ErpShell
      title="Staff, Shifts & Salary Profiles"
      subtitle="Configure staff roles, working hours, individual week-offs, salary & bank/UPI payout details"
    >
      <div className="mb-4 flex items-center justify-between">
        <div className="text-sm text-slate-600">Total Staff: {staff.length}</div>
        {canManage && (
          <button
            type="button"
            onClick={() => {
              if (showForm) {
                resetForm();
                setShowForm(false);
              } else {
                resetForm();
                setShowForm(true);
              }
            }}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            {showForm ? 'Cancel' : '+ Add Staff Member'}
          </button>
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

      {canManage && selectedIds.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
          <span>
            Selected <strong>{selectedIds.length}</strong> staff member(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleBulkDeleteStaff()}
              className="rounded-md bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              Delete Selected ({selectedIds.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSaveStaff}
          className="mb-6 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3"
        >
          <div className="sm:col-span-3 flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">
              {editingMemberId ? 'Edit Staff Member' : 'Create Staff Account'}
            </h2>
            {editingMemberId && (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Active
              </label>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Full Name *</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Mobile Number *</label>
            <input
              required
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="10-digit mobile"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Role *</label>
            <select
              value={roleCode}
              onChange={(e) => setRoleCode(e.target.value as UserRoleCode)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {USER_ROLES.filter((code) => code !== 'OWNER').map((code) => (
                <option key={code} value={code}>
                  {ROLE_METADATA[code].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Designation</label>
            <input
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              placeholder="e.g. Territory Sales Officer"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              {editingMemberId ? 'New Password (optional)' : 'Initial Password *'}
            </label>
            <input
              type="password"
              required={!editingMemberId}
              minLength={editingMemberId ? undefined : 6}
              placeholder={editingMemberId ? 'Leave blank to keep existing' : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-3 border-t border-slate-100 pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Working Hours, Week-Off & Attendance Rules
            </h3>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Shift Start Time</label>
            <input
              type="time"
              value={shiftStart}
              onChange={(e) => setShiftStart(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Shift End Time</label>
            <input
              type="time"
              value={shiftEnd}
              onChange={(e) => setShiftEnd(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Weekly Off Day(s) — Auto Paid
            </label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {WEEK_DAYS.map((day) => {
                const selected = weekOffDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleWeekOffDay(day)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      selected
                        ? 'bg-blue-600 text-white'
                        : 'border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {WEEKDAY_SHORT[day]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sm:col-span-3 border-t border-slate-100 pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Salary & Bank / UPI Payout Details
            </h3>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Monthly Salary (₹)</label>
            <input
              type="number"
              min="0"
              step="100"
              value={monthlySalary}
              onChange={(e) => setMonthlySalary(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Overtime Rate (₹ / Hr)</label>
            <input
              type="number"
              min="0"
              step="10"
              value={overtimeHourlyRate}
              onChange={(e) => setOvertimeHourlyRate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">UPI ID (Optional)</label>
            <input
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="name@okicici / mobile@ybl"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Bank Account Number</label>
            <input
              value={bankAccountNumber}
              onChange={(e) => setBankAccountNumber(e.target.value)}
              placeholder="Account Number"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">IFSC Code</label>
            <input
              value={bankIfsc}
              onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
              placeholder="SBIN0001234"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Bank Name</label>
            <input
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="State Bank of India"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-3 flex justify-end gap-2 pt-2">
            {editingMemberId && (
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel Edit
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving
                ? editingMemberId
                  ? 'Updating...'
                  : 'Creating...'
                : editingMemberId
                  ? 'Update Staff Member'
                  : 'Create Staff Account'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
            <tr>
              {canManage && (
                <th className="w-10 px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    aria-label="Select all deletable staff"
                    checked={
                      deletableIds.length > 0 &&
                      deletableIds.every((id) => selectedIds.includes(id))
                    }
                    onChange={() =>
                      setSelectedIds((prev) => toggleSelectAllIds(prev, deletableIds))
                    }
                  />
                </th>
              )}
              <th className="px-4 py-3">Name & Role</th>
              <th className="px-4 py-3">Mobile</th>
              <th className="px-4 py-3">Shift & Week-Off</th>
              <th className="px-4 py-3">Salary & Payout</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={canManage ? 7 : 6} className="px-4 py-6 text-center text-slate-500">
                  Loading staff...
                </td>
              </tr>
            ) : staff.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 7 : 6} className="px-4 py-6 text-center text-slate-500">
                  No staff records found.
                </td>
              </tr>
            ) : (
              staff
                .filter((m) => m.role.code !== 'OWNER')
                .map((m) => {
                const canDeleteRow = m.role.code !== 'OWNER' && m.id !== user?.memberId;
                return (
                  <tr key={m.id} className="hover:bg-slate-50">
                    {canManage && (
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          disabled={!canDeleteRow}
                          aria-label={`Select ${m.profile.fullName}`}
                          checked={selectedIds.includes(m.id)}
                          onChange={() =>
                            setSelectedIds((prev) => toggleSelectedId(prev, m.id))
                          }
                        />
                      </td>
                    )}
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {m.profile.fullName}
                      <div className="text-xs font-normal text-slate-500">
                        {m.role.name}
                        {m.designation ? ` · ${m.designation}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{m.profile.mobile}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <div className="font-semibold">
                        {m.shiftStart || '09:00'} – {m.shiftEnd || '20:00'}
                      </div>
                      <div className="text-slate-500">
                        Off:{' '}
                        {(m.weekOffDays && m.weekOffDays.length > 0 ? m.weekOffDays : ['SUNDAY'])
                          .map((d) => WEEKDAY_SHORT[d as WeekDay] ?? d)
                          .join(', ')}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <div className="font-semibold text-slate-900">
                        ₹{Number(m.monthlySalary ?? 0).toLocaleString('en-IN')}/mo
                      </div>
                      <div className="text-slate-500">
                        {m.upiId
                          ? `UPI: ${m.upiId}`
                          : m.bankAccountNumber
                            ? `A/C: ••••${m.bankAccountNumber.slice(-4)} (${m.bankIfsc || ''})`
                            : 'Bank/UPI not set'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          m.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {m.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {canManage ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => startEditStaff(m)}
                            className="text-xs font-medium text-amber-700 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleToggleActive(m)}
                            className="text-xs font-medium text-blue-600 hover:underline disabled:opacity-50"
                          >
                            {m.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          {canDeleteRow && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleDeleteStaff(m)}
                              className="text-xs font-medium text-rose-600 hover:underline disabled:opacity-50"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
