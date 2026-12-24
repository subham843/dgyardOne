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
  storageKey?: string | null;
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

  if (!src && photo.storageKey?.startsWith('pending-r2://')) {
    return (
      <span
        className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800"
        title="Checked in before inline photo storage update"
      >
        {photo.photoType === 'CHECK_IN' ? 'In' : 'Out'}: Old Check-In (No File)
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
  const canViewTeamAttendance = user?.permissions.includes(PERMISSIONS.ATTENDANCE_VIEW_ALL) ?? false;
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
  const [trailActiveIdx, setTrailActiveIdx] = useState(0);
  const [correctModal, setCorrectModal] = useState<{
    record: AttendanceRecord;
    status: AttendanceStatus;
    reason: string;
  } | null>(null);
  const [reopenModal, setReopenModal] = useState<{
    record: AttendanceRecord;
    reason: string;
    saving: boolean;
  } | null>(null);
  const [requestingSelfReopen, setRequestingSelfReopen] = useState(false);
  const [mapFocus, setMapFocus] = useState<{
    staffName: string;
    label: string;
    lat: number;
    lng: number;
    timeLabel?: string;
  } | null>(null);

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
      const firstGps = res.records.find(
        (r) =>
          (r.latestLocation?.latitude != null && r.latestLocation?.longitude != null) ||
          (r.checkInLat != null && r.checkInLng != null),
      );
      if (firstGps) {
        const lat = firstGps.latestLocation?.latitude ?? firstGps.checkInLat!;
        const lng = firstGps.latestLocation?.longitude ?? firstGps.checkInLng!;
        setMapFocus({
          staffName: firstGps.member.profile.fullName,
          label: firstGps.latestLocation ? 'Latest Live GPS' : 'Check-In Location',
          lat,
          lng,
          timeLabel: firstGps.latestLocation
            ? new Date(firstGps.latestLocation.recordedAt).toLocaleTimeString('en-IN')
            : firstGps.checkInAt
              ? new Date(firstGps.checkInAt).toLocaleTimeString('en-IN')
              : undefined,
        });
      } else {
        setMapFocus(null);
      }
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

  function handleCorrect(record: AttendanceRecord) {
    setCorrectModal({
      record,
      status: record.status,
      reason: record.correctionReason ?? '',
    });
  }

  async function submitCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!correctModal || !correctModal.reason.trim()) return;
    setError(null);
    try {
      await apiFetch(`/attendance/${correctModal.record.id}/correct`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: correctModal.status,
          correctionReason: correctModal.reason.trim(),
        }),
      });
      setCorrectModal(null);
      setNotice('Attendance status updated.');
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to correct attendance');
    }
  }

  async function submitReopenDuty(e: React.FormEvent) {
    e.preventDefault();
    if (!reopenModal || reopenModal.reason.trim().length < 3) return;
    setError(null);
    setNotice(null);
    setReopenModal({ ...reopenModal, saving: true });
    try {
      await apiFetch(`/attendance/${reopenModal.record.id}/reopen`, {
        method: 'POST',
        body: JSON.stringify({ reason: reopenModal.reason.trim() }),
      });
      const staffName = reopenModal.record.member.profile.fullName;
      setReopenModal(null);
      setNotice(
        `Check-Out reopened for ${staffName}. They are back On Duty and can check out again at shift end.`,
      );
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reopen check-out');
      setReopenModal((prev) => (prev ? { ...prev, saving: false } : null));
    }
  }

  async function handleSelfRequestReopen() {
    setError(null);
    setNotice(null);
    setRequestingSelfReopen(true);
    try {
      const res = await apiFetch<{ message?: string }>('/attendance/request-reopen', {
        method: 'POST',
        body: JSON.stringify({
          reason: 'Checked out accidentally before completing shift',
        }),
      });
      setNotice(res?.message || 'Reopen request sent to your Administrator.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reopen request');
    } finally {
      setRequestingSelfReopen(false);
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

  async function openRouteTrail(memberId: string, fallbackRecord?: AttendanceRecord) {
    setError(null);
    try {
      const trail = await apiFetch<MemberTrailResponse>(
        `/tracking/member-trail?memberId=${memberId}&date=${date}`,
      );
      if (trail.points.length === 0 && fallbackRecord?.checkInLat != null && fallbackRecord.checkInLng != null) {
        trail.points = [
          {
            latitude: fallbackRecord.checkInLat,
            longitude: fallbackRecord.checkInLng,
            accuracy: fallbackRecord.checkInAccuracy ?? null,
            recordedAt: fallbackRecord.checkInAt ?? new Date().toISOString(),
          },
          ...(fallbackRecord.checkOutLat != null && fallbackRecord.checkOutLng != null
            ? [
                {
                  latitude: fallbackRecord.checkOutLat,
                  longitude: fallbackRecord.checkOutLng,
                  accuracy: null,
                  recordedAt: fallbackRecord.checkOutAt ?? new Date().toISOString(),
                },
              ]
            : []),
        ];
      }
      setTrailActiveIdx(Math.max(0, trail.points.length - 1));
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

  if (!canViewTeamAttendance) {
    return (
      <ErpShell title="My Attendance" subtitle="Your daily check-in and check-out history">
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
        <div className="mb-4 flex items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            Use the Home dashboard Check-In / Check-Out banner to mark today&apos;s attendance.
          </p>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          />
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Check-In</th>
                <th className="px-4 py-3">Check-Out</th>
                <th className="px-4 py-3">Worked</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.records ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No attendance record for {date}.
                  </td>
                </tr>
              ) : (
                data?.records.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 text-slate-700">{date}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {r.checkInAt ? new Date(r.checkInAt).toLocaleTimeString('en-IN') : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {r.checkOutAt ? new Date(r.checkOutAt).toLocaleTimeString('en-IN') : 'On Duty'}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{formatMinutes(r.workedMinutes)}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      <div>{r.status}</div>
                      {date === todayStr() && r.checkInAt && r.checkOutAt && (
                        <button
                          type="button"
                          disabled={requestingSelfReopen}
                          onClick={() => void handleSelfRequestReopen()}
                          className="mt-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                        >
                          {requestingSelfReopen ? 'Sending...' : 'Accidental Check-Out? Request Reopen'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </ErpShell>
    );
  }

  return (
    <ErpShell
      title="Attendance & Holidays"
      subtitle="Daily check-in selfies, live maps, week-offs & festival calendar"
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
                      <td className="px-4 py-3 text-xs text-slate-600 space-y-1.5">
                        <div className="flex flex-wrap gap-1.5">
                          {r.checkInLat != null && r.checkInLng != null && (
                            <button
                              type="button"
                              onClick={() =>
                                setMapFocus({
                                  staffName: r.member.profile.fullName,
                                  label: 'Check-In Location',
                                  lat: r.checkInLat!,
                                  lng: r.checkInLng!,
                                  timeLabel: r.checkInAt
                                    ? new Date(r.checkInAt).toLocaleTimeString('en-IN')
                                    : undefined,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                            >
                              📍 Check-In Map
                            </button>
                          )}
                          {r.checkOutLat != null && r.checkOutLng != null && (
                            <button
                              type="button"
                              onClick={() =>
                                setMapFocus({
                                  staffName: r.member.profile.fullName,
                                  label: 'Check-Out Location',
                                  lat: r.checkOutLat!,
                                  lng: r.checkOutLng!,
                                  timeLabel: r.checkOutAt
                                    ? new Date(r.checkOutAt).toLocaleTimeString('en-IN')
                                    : undefined,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              📍 Check-Out Map
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void openRouteTrail(r.memberId, r)}
                          className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                        >
                          🗺️ Live Route Map ({r.pingCount ?? 0} GPS pings)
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
                        <td className="px-4 py-3 text-right space-y-1">
                          <button
                            type="button"
                            onClick={() => handleCorrect(r)}
                            className="block w-full text-right text-xs font-medium text-indigo-600 hover:underline"
                          >
                            Edit Status
                          </button>
                          {r.checkInAt && r.checkOutAt && (
                            <button
                              type="button"
                              onClick={() =>
                                setReopenModal({
                                  record: r,
                                  reason: 'Staff checked out accidentally before shift end',
                                  saving: false,
                                })
                              }
                              className="block w-full text-right text-xs font-semibold text-amber-700 hover:underline"
                            >
                              Reopen Duty
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {mapFocus && (
            <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    📍 Map Preview — {mapFocus.staffName} ({mapFocus.label})
                  </h2>
                  <p className="text-xs text-slate-500">
                    {mapFocus.timeLabel ? `Time: ${mapFocus.timeLabel} · ` : ''}
                    {mapFocus.lat.toFixed(5)}, {mapFocus.lng.toFixed(5)}
                  </p>
                </div>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${mapFocus.lat},${mapFocus.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Open in Google Maps ↗
                </a>
              </div>
              <iframe
                title={`Map ${mapFocus.staffName}`}
                className="h-72 w-full rounded-xl border border-slate-200"
                src={`https://www.openstreetmap.org/export/embed.html?bbox=${mapFocus.lng - 0.012}%2C${
                  mapFocus.lat - 0.012
                }%2C${mapFocus.lng + 0.012}%2C${mapFocus.lat + 0.012}&layer=mapnik&marker=${
                  mapFocus.lat
                }%2C${mapFocus.lng}`}
              />
            </div>
          )}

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
            className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  GPS Movement Map & Trail — {trailModal.member.fullName}
                </h3>
                <p className="text-xs text-slate-500">
                  {trailModal.date} · {trailModal.points.length} location point(s)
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
            {trailModal.points[trailActiveIdx] && (
              <div>
                <iframe
                  title="GPS Route Map"
                  className="h-64 w-full rounded-xl border border-slate-200"
                  src={`https://www.openstreetmap.org/export/embed.html?bbox=${
                    trailModal.points[trailActiveIdx].longitude - 0.012
                  }%2C${trailModal.points[trailActiveIdx].latitude - 0.012}%2C${
                    trailModal.points[trailActiveIdx].longitude + 0.012
                  }%2C${
                    trailModal.points[trailActiveIdx].latitude + 0.012
                  }&layer=mapnik&marker=${trailModal.points[trailActiveIdx].latitude}%2C${
                    trailModal.points[trailActiveIdx].longitude
                  }`}
                />
              </div>
            )}
            <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {trailModal.points.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  No GPS points logged yet for this date.
                </div>
              ) : (
                trailModal.points.map((pt, idx) => (
                  <button
                    key={`${pt.recordedAt}-${idx}`}
                    type="button"
                    onClick={() => setTrailActiveIdx(idx)}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs ${
                      idx === trailActiveIdx ? 'bg-blue-50 font-semibold text-blue-900' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span>
                      Point #{idx + 1} · {new Date(pt.recordedAt).toLocaleTimeString('en-IN')}
                      {pt.accuracy ? ` (±${Math.round(pt.accuracy)}m)` : ''}
                    </span>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${pt.latitude},${pt.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-blue-600 hover:underline"
                    >
                      Google Maps ↗
                    </a>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {correctModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          onClick={() => setCorrectModal(null)}
        >
          <form
            onSubmit={submitCorrection}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Update Attendance — {correctModal.record.member.profile.fullName}
                </h3>
                <p className="text-xs text-slate-500">{date}</p>
              </div>
              <button
                type="button"
                onClick={() => setCorrectModal(null)}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Attendance Status</label>
              <select
                value={correctModal.status}
                onChange={(e) =>
                  setCorrectModal({ ...correctModal, status: e.target.value as AttendanceStatus })
                }
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {ATTENDANCE_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Reason *</label>
              <input
                required
                value={correctModal.reason}
                onChange={(e) => setCorrectModal({ ...correctModal, reason: e.target.value })}
                placeholder="e.g. Approved leave / Forgot check-out"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Save Update
              </button>
            </div>
          </form>
        </div>
      )}

      {reopenModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <form
            onSubmit={submitReopenDuty}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Reopen Duty — {reopenModal.record.member.profile.fullName}
                </h3>
                <p className="text-xs text-slate-500">{date}</p>
              </div>
              <button
                type="button"
                disabled={reopenModal.saving}
                onClick={() => setReopenModal(null)}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              This will clear the accidental Check-Out time, restore the staff member back to{' '}
              <strong>On Duty</strong> ({reopenModal.record.status === 'HALF_DAY' ? 'PRESENT / LATE' : reopenModal.record.status}),
              resume location tracking, and allow them to check out again later.
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Reason *</label>
              <input
                required
                minLength={3}
                value={reopenModal.reason}
                onChange={(e) => setReopenModal({ ...reopenModal, reason: e.target.value })}
                placeholder="e.g. Accidental check-out before finishing shift"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="submit"
                disabled={reopenModal.saving}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {reopenModal.saving ? 'Reopening...' : 'Reset Check-Out & Reopen Duty'}
              </button>
            </div>
          </form>
        </div>
      )}
    </ErpShell>
  );
}
