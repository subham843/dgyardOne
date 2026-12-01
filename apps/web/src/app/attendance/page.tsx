'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ATTENDANCE_STATUSES, PERMISSIONS, type AttendanceStatus } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface AttendancePhoto {
  id: string;
  photoType: 'CHECK_IN' | 'CHECK_OUT';
  fileSizeBytes: number | null;
  expiresAt: string;
  holdForAudit: boolean;
  isPurged: boolean;
}

interface AttendanceRecord {
  id: string;
  status: AttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  checkInLat: number | null;
  checkInLng: number | null;
  checkInAccuracy: number | null;
  correctionReason: string | null;
  member: {
    profile: { fullName: string; mobile: string };
    role: { name: string };
  };
  photos: AttendancePhoto[];
}

interface AttendanceDashboardResponse {
  date: string;
  summary: {
    totalStaff: number;
    present: number;
    late: number;
    halfDay: number;
    absent: number;
    onDuty: number;
    missingCheckouts: number;
  };
  records: AttendanceRecord[];
  absentStaff: Array<{
    memberId: string;
    fullName: string;
    mobile: string;
    roleName: string;
  }>;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

export default function AttendancePage() {
  const { user } = useAuth();
  const canCorrect = user?.permissions.includes(PERMISSIONS.ATTENDANCE_CORRECT) ?? false;

  const [date, setDate] = useState(todayStr());
  const [data, setData] = useState<AttendanceDashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAttendance = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<AttendanceDashboardResponse>(
        `/attendance/dashboard?date=${date}`,
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load attendance');
    }
  }, [date]);

  useEffect(() => {
    void loadAttendance();
  }, [loadAttendance]);

  async function handleCorrect(record: AttendanceRecord) {
    const nextStatus = window.prompt(
      `Enter new status (${ATTENDANCE_STATUSES.join(', ')}):`,
      record.status,
    ) as AttendanceStatus | null;
    if (!nextStatus || !ATTENDANCE_STATUSES.includes(nextStatus)) return;
    const reason = window.prompt('Enter mandatory audit reason for correction:');
    if (!reason) return;
    try {
      await apiFetch(`/attendance/${record.id}/correct`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, correctionReason: reason }),
      });
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to correct attendance');
    }
  }

  async function toggleAuditHold(photo: AttendancePhoto) {
    try {
      await apiFetch(`/attendance/photos/${photo.id}/hold`, {
        method: 'PATCH',
        body: JSON.stringify({ holdForAudit: !photo.holdForAudit }),
      });
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update photo hold');
    }
  }

  const s = data?.summary;

  return (
    <ErpShell
      title="Staff Attendance & 45-Day Photo Retention"
      subtitle="Live photo + GPS attendance records with automatic 45-day photo purge"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          />
          <button
            type="button"
            onClick={() => setDate(todayStr())}
            className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            Today
          </button>
        </div>
        <div className="text-xs text-slate-500">
          Photos auto-delete after 45 days; attendance logs remain permanently.
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {s && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-6">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Total Staff</div>
            <div className="mt-1 text-xl font-bold">{s.totalStaff}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Present</div>
            <div className="mt-1 text-xl font-bold text-emerald-700">{s.present}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Late</div>
            <div className="mt-1 text-xl font-bold text-amber-700">{s.late}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Absent</div>
            <div className="mt-1 text-xl font-bold text-rose-700">{s.absent}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">On Duty</div>
            <div className="mt-1 text-xl font-bold text-blue-700">{s.onDuty}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Missing Check-Out</div>
            <div className="mt-1 text-xl font-bold text-amber-700">{s.missingCheckouts}</div>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Staff</th>
              <th className="px-4 py-3">Check-In</th>
              <th className="px-4 py-3">Check-Out</th>
              <th className="px-4 py-3">GPS</th>
              <th className="px-4 py-3">Photo Retention</th>
              <th className="px-4 py-3">Status</th>
              {canCorrect && <th className="px-4 py-3 text-right">Correction</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.records ?? []).length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                  No check-ins recorded for {date}.
                </td>
              </tr>
            ) : (
              data?.records.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.member.profile.fullName}</div>
                    <div className="text-xs text-slate-500">{r.member.role.name}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {r.checkInAt ? new Date(r.checkInAt).toLocaleTimeString('en-IN') : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {r.checkOutAt ? new Date(r.checkOutAt).toLocaleTimeString('en-IN') : 'On Duty'}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {r.checkInLat && r.checkInLng
                      ? `${r.checkInLat.toFixed(4)}, ${r.checkInLng.toFixed(4)}`
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {r.photos.length === 0
                      ? 'No photo'
                      : r.photos.map((p) => (
                          <div key={p.id} className="flex items-center gap-2">
                            <span>
                              {p.photoType}:{' '}
                              {p.isPurged
                                ? 'Auto-Deleted (45d)'
                                : `${Math.round((p.fileSizeBytes ?? 0) / 1024)} KB (Exp ${new Date(
                                    p.expiresAt,
                                  ).toLocaleDateString('en-IN')})`}
                            </span>
                            {canCorrect && !p.isPurged && (
                              <button
                                type="button"
                                onClick={() => void toggleAuditHold(p)}
                                className="text-blue-600 hover:underline"
                              >
                                {p.holdForAudit ? 'Unhold' : 'Hold'}
                              </button>
                            )}
                          </div>
                        ))}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold">
                    {r.status}
                    {r.correctionReason && (
                      <div className="text-[11px] font-normal text-slate-500">
                        Edited: {r.correctionReason}
                      </div>
                    )}
                  </td>
                  {canCorrect && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleCorrect(r)}
                        className="text-xs font-medium text-blue-600 hover:underline"
                      >
                        Correct
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {(data?.absentStaff.length ?? 0) > 0 && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-xs font-semibold uppercase text-slate-500">
            Not Checked In ({data?.absentStaff.length})
          </h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {data?.absentStaff.map((a) => (
              <span
                key={a.memberId}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs text-slate-700"
              >
                {a.fullName} ({a.roleName})
              </span>
            ))}
          </div>
        </div>
      )}
    </ErpShell>
  );
}
