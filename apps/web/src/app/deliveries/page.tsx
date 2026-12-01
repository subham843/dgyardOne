'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { DELIVERY_STATUSES, PERMISSIONS, type DeliveryStatus } from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface DeliveryRow {
  id: string;
  invoiceNumber: string;
  invoiceAmount: number;
  status: DeliveryStatus;
  assignedStaffId: string | null;
  assignedStaffName: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  remarks: string | null;
  dealer: { shopName: string; mobile: string };
}

interface StaffOption {
  id: string;
  profile: { fullName: string };
}

export default function DeliveriesPage() {
  const { user } = useAuth();
  const canManage = user?.permissions.includes(PERMISSIONS.DELIVERY_MANAGE) ?? false;

  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const qs = statusFilter ? `?status=${statusFilter}` : '';
      const data = await apiFetch<DeliveryRow[]>(`/deliveries${qs}`);
      setDeliveries(data);
      if (user?.permissions.includes(PERMISSIONS.STAFF_VIEW)) {
        const st = await apiFetch<StaffOption[]>('/staff');
        setStaff(st);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load deliveries');
    }
  }, [statusFilter, user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function updateDelivery(
    id: string,
    patch: { status?: DeliveryStatus; assignedStaffId?: string | null },
  ) {
    try {
      await apiFetch(`/deliveries/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update delivery');
    }
  }

  return (
    <ErpShell
      title="Delivery Management"
      subtitle="Assign delivery staff, dispatch orders and track delivery confirmation"
    >
      <div className="mb-4 flex items-center gap-2">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All Delivery Statuses</option>
          {DELIVERY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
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
              <th className="px-4 py-3">Invoice #</th>
              <th className="px-4 py-3">Dealer</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3">Assigned Staff</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {deliveries.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No deliveries found.
                </td>
              </tr>
            ) : (
              deliveries.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3 font-medium">{d.invoiceNumber}</td>
                  <td className="px-4 py-3">
                    <div>{d.dealer.shopName}</div>
                    <div className="text-xs text-slate-500">{d.dealer.mobile}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">
                    ₹{d.invoiceAmount.toFixed(2)}
                  </td>
                  <td className="px-4 py-3">
                    {canManage && staff.length > 0 ? (
                      <select
                        value={d.assignedStaffId ?? ''}
                        onChange={(e) =>
                          void updateDelivery(d.id, {
                            assignedStaffId: e.target.value || null,
                            status:
                              e.target.value && d.status === 'PENDING_DELIVERY'
                                ? 'ASSIGNED'
                                : undefined,
                          })
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="">-- Unassigned --</option>
                        {staff.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.profile.fullName}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs">{d.assignedStaffName ?? 'Unassigned'}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {canManage ? (
                      <select
                        value={d.status}
                        onChange={(e) =>
                          void updateDelivery(d.id, {
                            status: e.target.value as DeliveryStatus,
                          })
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-xs font-medium"
                      >
                        {DELIVERY_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs font-semibold">{d.status}</span>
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
