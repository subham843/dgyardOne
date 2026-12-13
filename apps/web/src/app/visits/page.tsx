'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';

interface VisitRow {
  id: string;
  checkInAt: string;
  checkOutAt: string | null;
  checkInLat?: number | null;
  checkInLng?: number | null;
  nextFollowUpAt: string | null;
  status: string;
  salespersonName: string;
  dealer: {
    id: string;
    shopName: string;
    mobile: string;
    primaryAddress?: {
      latitude: number | null;
      longitude: number | null;
      isLocationLocked: boolean;
    } | null;
  };
  notes: Array<{ id: string; note: string }>;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

export default function VisitsPage() {
  const [date, setDate] = useState(todayStr());
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadVisits = useCallback(async () => {
    setError(null);
    try {
      const qs = date ? `?date=${date}` : '';
      const data = await apiFetch<VisitRow[]>(`/visits${qs}`);
      setVisits(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load visits');
    }
  }, [date]);

  useEffect(() => {
    void loadVisits();
  }, [loadVisits]);

  return (
    <ErpShell
      title="Field Visit Management"
      subtitle="Dealer check-in/out history, visit notes, and follow-up schedules"
    >
      <div className="mb-4 flex items-center gap-2">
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
        <button
          type="button"
          onClick={() => setDate('')}
          className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700"
        >
          All Dates
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Salesperson</th>
              <th className="px-4 py-3">Dealer</th>
              <th className="px-4 py-3">Check-In / Out</th>
              <th className="px-4 py-3">Notes</th>
              <th className="px-4 py-3">Next Follow-Up</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visits.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  No dealer visits recorded.
                </td>
              </tr>
            ) : (
              visits.map((v) => (
                <tr key={v.id}>
                  <td className="px-4 py-3 font-medium">{v.salespersonName}</td>
                  <td className="px-4 py-3">
                    <div>{v.dealer.shopName}</div>
                    <div className="text-xs text-slate-500">{v.dealer.mobile}</div>
                    {v.dealer.primaryAddress?.latitude != null &&
                      v.dealer.primaryAddress?.longitude != null && (
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                          <span
                            className={`rounded px-1.5 py-0.5 font-semibold ${
                              v.dealer.primaryAddress.isLocationLocked
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {v.dealer.primaryAddress.isLocationLocked ? 'Shop GPS Locked' : 'Shop GPS'}
                          </span>
                          <a
                            href={`https://maps.google.com/?q=${v.dealer.primaryAddress.latitude},${v.dealer.primaryAddress.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-indigo-600 hover:underline"
                          >
                            Map
                          </a>
                        </div>
                      )}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div>In: {new Date(v.checkInAt).toLocaleString('en-IN')}</div>
                    {v.checkOutAt && (
                      <div>Out: {new Date(v.checkOutAt).toLocaleTimeString('en-IN')}</div>
                    )}
                    {v.checkInLat != null && v.checkInLng != null && (
                      <a
                        href={`https://maps.google.com/?q=${v.checkInLat},${v.checkInLng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 hover:underline"
                      >
                        Visit Pin
                      </a>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {v.notes.map((n) => n.note).join(' | ') || '—'}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {v.nextFollowUpAt
                      ? new Date(v.nextFollowUpAt).toLocaleDateString('en-IN')
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold">{v.status}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </ErpShell>
  );
}
