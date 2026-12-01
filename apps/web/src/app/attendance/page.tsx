'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ATTENDANCE_STATUSES,
  HOLIDAY_TYPES,
  PERMISSIONS,
  type AttendanceStatus,
  type HolidayType,
} from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch, getStoredTokens } from '@/lib/api-client';
import { getWebApiBaseUrl } from '@/lib/offline-sync';
import { useAuth } from '@/lib/auth-context';

interface AttendancePhoto {
  id: string;
  photoType: 'CHECK_IN' | 'CHECK_OUT';
  photoDataUrl: string | null;
  fileSizeBytes: number | null;
  capturedAt: string;
  expiresAt: string;
  holdForAudit: boolean;
  isPurged: boolean;
}

interface AttendanceRecord {
  id: string;
  memberId: string;
  status: AttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  checkInLat: number | null;
  checkInLng: number | null;
  checkOutLat: number | null;
  checkOutLng: number | null;
  checkInAccuracy: number | null;
  workedMinutes: number;
  overtimeMinutes: number;
  pingCount?: number;
  latestLocation?: {
    latitude: number;
    longitude: number;
    recordedAt: string;
    accuracy: number | null;
  } | null;
  correctionReason: string | null;
  member: {
    profile: { fullName: string; mobile: string };
    role: { name: string };
  };
  photos: AttendancePhoto[];
}

interface AbsentMemberRow {
  memberId: string;
  fullName: string;
  mobile: string;
  roleName: string;
  shiftStart: string;
  shiftEnd: string;
  weekOffDays: string[];
  autoStatus: AttendanceStatus;
}

interface AttendanceDashboardResponse {
  date: string;
  weekday: string;
  holiday: {
    id: string;
    name: string;
    holidayType: HolidayType;
    isPaid: boolean;
  } | null;
  summary: {
    totalStaff: number;
    present: number;
    late: number;
    halfDay: number;
    weekOff: number;
    holiday: number;
    absent: number;
    onDuty: number;
    missingCheckouts: number;
  };
  records: AttendanceRecord[];
  absentStaff: AbsentMemberRow[];
}

interface CompanyHolidayRow {
  id: string;
  holidayDate: string;
  name: string;
  holidayType: HolidayType;
  isPaid: boolean;
}

interface MemberTrailResponse {
  member: { fullName: string; mobile: string; roleName: string };
  date: string;
  points: Array<{ latitude: number; longitude: number; accuracy: number | null; recordedAt: string }>;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

function formatMinutes(mins: number): string {
  if (!mins || mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function SelfieThumbnail({
  photo,
  onClick,
}: {
  photo: AttendancePhoto;
  onClick: (src: string | null) => void;
}) {
  const [src, setSrc] = useState<string | null>(photo.photoDataUrl);

  useEffect(() => {
    if (photo.photoDataUrl || photo.isPurged) {
      setSrc(photo.photoDataUrl);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    const { accessToken } = getStoredTokens();
    if (!accessToken || accessToken === 'OFFLINE_MODE') return;
    fetch(`${getWebApiBaseUrl()}/attendance/photos/${photo.id}/file`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob || cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photo.id, photo.photoDataUrl, photo.isPurged]);

  if (photo.isPurged) {
    return (
      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
        {photo.photoType}: Purged
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onClick(src)}
      className="group flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1 hover:border-blue-400"
      title={`View ${photo.photoType} selfie`}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={photo.photoType}
          className="h-10 w-10 rounded object-cover"
        />
      ) : (
        <div className="flex h-10 w-10 items-center justify-center rounded bg-slate-200 text-[10px] font-bold text-slate-600">
          CAM
        </div>
      )}
      <span className="pr-1 text-[11px] font-semibold text-slate-700 group-hover:text-blue-700">
        {photo.photoType === 'CHECK_IN' ? 'In' : 'Out'}
      </span>
    </button>
  );
}

export default function AttendancePage() {
  const { user } = useAuth();
  const canCorrect = user?.permissions.includes(PERMISSIONS.ATTENDANCE_CORRECT) ?? false;
  const canManageHolidays = user?.permissions.includes(PERMISSIONS.SETTINGS_MANAGE) ?? false;

  const [tab, setTab] = useState<'DAILY' | 'HOLIDAYS'>('DAILY');
  const [date, setDate] = useState(todayStr());
  const [data, setData] = useState<AttendanceDashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [photoModal, setPhotoModal] = useState<{
    photo: AttendancePhoto;
    src: string | null;
    staffName: string;
  } | null>(null);

  const [trailModal, setTrailModal] = useState<MemberTrailResponse | null>(null);

  const [holidayYear, setHolidayYear] = useState(new Date().getUTCFullYear());
  const [holidays, setHolidays] = useState<CompanyHolidayRow[]>([]);
  const [holidayDate, setHolidayDate] = useState(todayStr());
  const [holidayName, setHolidayName] = useState('');
  const [holidayType, setHolidayType] = useState<HolidayType>('FESTIVAL');
  const [holidayPaid, setHolidayPaid] = useState(true);
  const [savingHoliday, setSavingHoliday] = useState(false);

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

  const loadHolidays = useCallback(async () => {
    try {
      const list = await apiFetch<CompanyHolidayRow[]>(
        `/attendance/holidays?year=${holidayYear}`,
      );
      setHolidays(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load holidays');
    }
  }, [holidayYear]);

  useEffect(() => {
    void loadAttendance();
  }, [loadAttendance]);

  useEffect(() => {
    if (tab === 'HOLIDAYS') {
      void loadHolidays();
    }
  }, [tab, loadHolidays]);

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

  async function handleMarkAbsentStaff(
    staff: AbsentMemberRow,
    status: AttendanceStatus,
    defaultReason: string,
  ) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/attendance/mark', {
        method: 'POST',
        body: JSON.stringify({
          memberId: staff.memberId,
          date,
          status,
          reason: defaultReason,
        }),
      });
      setNotice(`${staff.fullName} marked as ${status} (${date}) for paid calculation.`);
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update attendance status');
    }
  }

  async function openRouteTrail(memberId: string) {
    setError(null);
    try {
      const trail = await apiFetch<MemberTrailResponse>(
        `/tracking/member-trail?memberId=${memberId}&date=${date}`,
      );
      setTrailModal(trail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load route trail');
    }
  }

  async function handleAddHoliday(e: React.FormEvent) {
    e.preventDefault();
    if (!holidayName.trim()) return;
    setSavingHoliday(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/attendance/holidays', {
        method: 'POST',
        body: JSON.stringify({
          holidayDate,
          name: holidayName.trim(),
          holidayType,
          isPaid: holidayPaid,
        }),
      });
      setHolidayName('');
      setNotice('Holiday saved to company calendar.');
      await loadHolidays();
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add holiday');
    } finally {
      setSavingHoliday(false);
    }
  }

  async function handleDeleteHoliday(id: string) {
    setError(null);
    try {
      await apiFetch(`/attendance/holidays/${id}`, { method: 'DELETE' });
      await loadHolidays();
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete holiday');
    }
  }

  const s = data?.summary;

  return (
    <ErpShell
      title="Staff Attendance, Live GPS Trail & Holidays"
      subtitle="Check-in/out selfies, Check-in to Check-out GPS movement trail, per-staff week-offs & festival calendar"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab('DAILY')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              tab === 'DAILY' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Daily Attendance & Selfies
          </button>
          <button
            type="button"
            onClick={() => setTab('HOLIDAYS')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              tab === 'HOLIDAYS' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Company & Festival Holidays
          </button>
        </div>

        {tab === 'DAILY' && (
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

      {tab === 'DAILY' ? (
        <>
          {data?.holiday && (
            <div className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-medium text-indigo-900">
              Company Holiday Today: <strong>{data.holiday.name}</strong> ({data.holiday.holidayType} ·{' '}
              {data.holiday.isPaid ? 'Paid Leave' : 'Unpaid'})
            </div>
          )}

          {s && (
            <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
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
                <div className="text-xs text-slate-500">Half Day</div>
                <div className="mt-1 text-xl font-bold text-orange-700">{s.halfDay}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Week Off</div>
                <div className="mt-1 text-xl font-bold text-sky-700">{s.weekOff}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Holiday</div>
                <div className="mt-1 text-xl font-bold text-indigo-700">{s.holiday}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Absent</div>
                <div className="mt-1 text-xl font-bold text-rose-700">{s.absent}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">On Duty</div>
                <div className="mt-1 text-xl font-bold text-blue-700">{s.onDuty}</div>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Staff</th>
                  <th className="px-4 py-3">Check-In & Check-Out</th>
                  <th className="px-4 py-3">Hours & OT</th>
                  <th className="px-4 py-3">Selfie Photos</th>
                  <th className="px-4 py-3">Location & Route</th>
                  <th className="px-4 py-3">Status</th>
                  {canCorrect && <th className="px-4 py-3 text-right">Actions</th>}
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
                        <div>
                          In: <strong>{r.checkInAt ? new Date(r.checkInAt).toLocaleTimeString('en-IN') : '—'}</strong>
                        </div>
                        <div className="mt-0.5 text-slate-600">
                          Out:{' '}
                          <strong className={r.checkOutAt ? 'text-slate-800' : 'text-blue-600'}>
                            {r.checkOutAt ? new Date(r.checkOutAt).toLocaleTimeString('en-IN') : 'On Duty'}
                          </strong>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div>Worked: <strong>{formatMinutes(r.workedMinutes)}</strong></div>
                        {r.overtimeMinutes > 0 && (
                          <div className="text-emerald-700">
                            OT: +{formatMinutes(r.overtimeMinutes)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {r.photos.length === 0 ? (
                            <span className="text-xs text-slate-400">No photo</span>
                          ) : (
                            r.photos.map((p) => (
                              <SelfieThumbnail
                                key={p.id}
                                photo={p}
                                onClick={(src) =>
                                  setPhotoModal({
                                    photo: p,
                                    src,
                                    staffName: r.member.profile.fullName,
                                  })
                                }
                              />
                            ))
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 space-y-1">
                        {r.checkInLat != null && r.checkInLng != null && (
                          <div>
                            <a
                              href={`https://maps.google.com/?q=${r.checkInLat},${r.checkInLng}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-blue-600 hover:underline"
                            >
                              In Map ({r.checkInLat.toFixed(4)}, {r.checkInLng.toFixed(4)})
                            </a>
                          </div>
                        )}
                        {r.checkOutLat != null && r.checkOutLng != null && (
                          <div>
                            <a
                              href={`https://maps.google.com/?q=${r.checkOutLat},${r.checkOutLng}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-indigo-600 hover:underline"
                            >
                              Out Map ({r.checkOutLat.toFixed(4)}, {r.checkOutLng.toFixed(4)})
                            </a>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => void openRouteTrail(r.memberId)}
                          className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                        >
                          Live Trail ({r.pingCount ?? 0} GPS pings)
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 ${
                            r.status === 'PRESENT'
                              ? 'bg-emerald-50 text-emerald-700'
                              : r.status === 'LATE'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {r.status}
                        </span>
                        {r.correctionReason && (
                          <div className="mt-1 text-[11px] font-normal text-slate-500">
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
                Auto-Classified Off / Holiday / Absent Staff ({data?.absentStaff.length})
              </h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {data?.absentStaff.map((a) => (
                  <div
                    key={a.memberId}
                    className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium ${
                      a.autoStatus === 'WEEK_OFF'
                        ? 'bg-sky-50 text-sky-800 border border-sky-200'
                        : a.autoStatus === 'HOLIDAY'
                          ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                          : 'bg-rose-50 text-rose-800 border border-rose-200'
                    }`}
                  >
                    <span>
                      {a.fullName} ({a.roleName}) · <strong>{a.autoStatus}</strong> · Shift {a.shiftStart}–{a.shiftEnd}
                    </span>
                    {canCorrect && a.autoStatus === 'ABSENT' && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleMarkAbsentStaff(a, 'HOLIDAY', 'Approved Paid Leave / Holiday')
                        }
                        className="rounded bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 border border-indigo-200 hover:bg-indigo-600 hover:text-white transition"
                      >
                        Mark Paid Holiday
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {canManageHolidays && (
            <form
              onSubmit={handleAddHoliday}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 h-fit"
            >
              <h2 className="text-sm font-semibold text-slate-900">Add Festival / Company Holiday</h2>
              <div>
                <label className="block text-xs font-medium text-slate-700">Holiday Date *</label>
                <input
                  type="date"
                  required
                  value={holidayDate}
                  onChange={(e) => setHolidayDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Festival / Holiday Name *</label>
                <input
                  required
                  value={holidayName}
                  onChange={(e) => setHolidayName(e.target.value)}
                  placeholder="e.g. Diwali, Holi, Independence Day"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Type</label>
                <select
                  value={holidayType}
                  onChange={(e) => setHolidayType(e.target.value as HolidayType)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {HOLIDAY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={holidayPaid}
                  onChange={(e) => setHolidayPaid(e.target.checked)}
                />
                Paid Holiday (counts as paid day in monthly salary)
              </label>
              <button
                type="submit"
                disabled={savingHoliday}
                className="w-full rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {savingHoliday ? 'Saving...' : 'Save Holiday'}
              </button>
            </form>
          )}

          <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Holiday Calendar ({holidayYear})</h2>
              <input
                type="number"
                value={holidayYear}
                onChange={(e) => setHolidayYear(Number(e.target.value) || new Date().getUTCFullYear())}
                className="w-24 rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
              />
            </div>
            <div className="divide-y divide-slate-100">
              {holidays.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  No holidays added for {holidayYear}. Staff week-offs (e.g. Sunday or Friday) are still auto-paid from each staff profile.
                </div>
              ) : (
                holidays.map((h) => (
                  <div key={h.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <div className="font-semibold text-slate-900">{h.name}</div>
                      <div className="text-xs text-slate-500">
                        {h.holidayDate} · {h.holidayType} ·{' '}
                        <span className={h.isPaid ? 'text-emerald-700 font-medium' : 'text-rose-600'}>
                          {h.isPaid ? 'Paid Leave' : 'Unpaid'}
                        </span>
                      </div>
                    </div>
                    {canManageHolidays && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteHoliday(h.id)}
                        className="text-xs font-medium text-rose-600 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {photoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setPhotoModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {photoModal.staffName} — {photoModal.photo.photoType}
                </h3>
                <p className="text-xs text-slate-500">
                  Captured {new Date(photoModal.photo.capturedAt).toLocaleString('en-IN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoModal(null)}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
            {photoModal.src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photoModal.src}
                alt={photoModal.photo.photoType}
                className="max-h-[65vh] w-full rounded-xl object-contain bg-slate-900"
              />
            ) : (
              <div className="flex h-48 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-500">
                Photo preview loading or unavailable
              </div>
            )}
            <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
              <span>
                Expires {new Date(photoModal.photo.expiresAt).toLocaleDateString('en-IN')}
              </span>
              {canCorrect && (
                <button
                  type="button"
                  onClick={() => {
                    void toggleAuditHold(photoModal.photo);
                    setPhotoModal(null);
                  }}
                  className="font-semibold text-blue-600 hover:underline"
                >
                  {photoModal.photo.holdForAudit ? 'Remove Audit Hold' : 'Hold for Audit'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {trailModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setTrailModal(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  GPS Movement Trail — {trailModal.member.fullName}
                </h3>
                <p className="text-xs text-slate-500">
                  {trailModal.date} · {trailModal.points.length} location pings logged
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrailModal(null)}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {trailModal.points.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  No continuous GPS pings logged yet for this date. Live tracking starts automatically from Check-In until Check-Out on Mobile.
                </div>
              ) : (
                trailModal.points.map((pt, idx) => (
                  <div key={`${pt.recordedAt}-${idx}`} className="flex items-center justify-between px-3 py-2 text-xs">
                    <div>
                      <span className="font-semibold text-slate-700">#{idx + 1}</span> ·{' '}
                      {new Date(pt.recordedAt).toLocaleTimeString('en-IN')}
                      {pt.accuracy ? ` (±${Math.round(pt.accuracy)}m)` : ''}
                    </div>
                    <a
                      href={`https://maps.google.com/?q=${pt.latitude},${pt.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-blue-600 hover:underline"
                    >
                      {pt.latitude.toFixed(5)}, {pt.longitude.toFixed(5)} ↗
                    </a>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
