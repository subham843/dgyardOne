'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface TeamMemberLocation {
  memberId: string;
  fullName: string;
  mobile: string;
  roleName: string;
  locationConsent: boolean;
  attendanceStatus: string;
  onDuty: boolean;
  latestLocation: {
    latitude: number;
    longitude: number;
    accuracy: number | null;
    recordedAt: string;
  } | null;
  routePoints: Array<{ latitude: number; longitude: number; recordedAt: string }>;
  visitsToday: Array<{
    id: string;
    dealerShop: string;
    checkInAt: string;
    checkOutAt: string | null;
    status: string;
  }>;
  ordersBookedToday: number;
  ordersAmountToday: number;
  collectionsToday: number;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

export default function TrackingPage() {
  const { user } = useAuth();
  const canViewTeam = user?.permissions.includes(PERMISSIONS.LOCATION_VIEW_TEAM) ?? false;
  const [date, setDate] = useState(todayStr());
  const [team, setTeam] = useState<TeamMemberLocation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTeam = useCallback(async () => {
    if (!canViewTeam) return;
    setError(null);
    try {
      const data = await apiFetch<TeamMemberLocation[]>(`/tracking/team?date=${date}`);
      setTeam(data);
      if (!selectedId && data[0]) setSelectedId(data[0].memberId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load staff locations');
    }
  }, [canViewTeam, date, selectedId]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  if (!canViewTeam) {
    return (
      <ErpShell title="Live Staff Tracking" subtitle="Restricted to authorized administrators">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Team live GPS tracking is available only to the Company Owner / authorized managers.
        </div>
      </ErpShell>
    );
  }

  const selected = team.find((t) => t.memberId === selectedId) ?? null;
  const loc = selected?.latestLocation;
  const osmUrl = loc
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${loc.longitude - 0.015}%2C${
        loc.latitude - 0.015
      }%2C${loc.longitude + 0.015}%2C${loc.latitude + 0.015}&layer=mapnik&marker=${
        loc.latitude
      }%2C${loc.longitude}`
    : null;

  return (
    <ErpShell
      title="Live Staff Tracking"
      subtitle="Consent-based working-hours field staff locations, visits, orders & collections"
    >
      <div className="mb-4 flex items-center justify-between">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        />
        <button
          type="button"
          onClick={() => void loadTeam()}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
        >
          Refresh Locations
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          {team.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
              No field sales staff found. Add Sales Representatives in Staff Management.
            </div>
          ) : (
            team.map((m) => (
              <button
                key={m.memberId}
                type="button"
                onClick={() => setSelectedId(m.memberId)}
                className={`w-full rounded-xl border p-4 text-left transition-colors ${
                  selectedId === m.memberId
                    ? 'border-blue-500 bg-blue-50/40'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">{m.fullName}</div>
                    <div className="text-xs text-slate-500">
                      {m.roleName} • {m.mobile}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      m.onDuty
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {m.onDuty ? 'On Duty' : m.attendanceStatus}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-600">
                  <span>Visits: {m.visitsToday.length}</span>
                  <span>
                    Orders: {m.ordersBookedToday} (₹{m.ordersAmountToday.toFixed(0)})
                  </span>
                  <span>Collected: ₹{m.collectionsToday.toFixed(0)}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {m.latestLocation
                    ? `Last ping: ${new Date(m.latestLocation.recordedAt).toLocaleTimeString(
                        'en-IN',
                      )} (${m.latestLocation.latitude.toFixed(4)}, ${m.latestLocation.longitude.toFixed(
                        4,
                      )})`
                    : m.locationConsent
                      ? 'No GPS pings recorded yet for this date'
                      : 'Location sharing consent disabled by staff'}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
          {selected ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {selected.fullName} — Activity & Map
                  </h2>
                  <p className="text-xs text-slate-500">
                    GPS Points Recorded: {selected.routePoints.length} • Consent:{' '}
                    {selected.locationConsent ? 'Granted' : 'Not Granted'}
                  </p>
                </div>
              </div>

              {osmUrl ? (
                <iframe
                  title="Staff Location Map"
                  src={osmUrl}
                  className="h-72 w-full rounded-lg border border-slate-200"
                />
              ) : (
                <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500">
                  No GPS coordinate available for {selected.fullName} on {date}.
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold uppercase text-slate-500">
                  Today&apos;s Dealer Visits ({selected.visitsToday.length})
                </h3>
                <ul className="mt-2 divide-y divide-slate-100 text-xs">
                  {selected.visitsToday.length === 0 ? (
                    <li className="py-2 text-slate-500">No visits logged.</li>
                  ) : (
                    selected.visitsToday.map((v) => (
                      <li key={v.id} className="flex justify-between py-2">
                        <span className="font-medium text-slate-800">{v.dealerShop}</span>
                        <span className="text-slate-500">
                          {new Date(v.checkInAt).toLocaleTimeString('en-IN')} ({v.status})
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            </div>
          ) : (
            <div className="text-sm text-slate-500">Select a staff member to inspect map.</div>
          )}
        </div>
      </div>
    </ErpShell>
  );
}
