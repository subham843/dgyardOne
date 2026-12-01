'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  DELIVERY_MODES,
  DELIVERY_STATUSES,
  PERMISSIONS,
  type DeliveryMode,
  type DeliveryStatus,
} from '@dgyard/shared';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface DeliveryRow {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  invoiceAmount: number;
  deliveryMode: DeliveryMode;
  status: DeliveryStatus;
  assignedStaffId: string | null;
  assignedStaffName: string | null;
  transportName: string | null;
  trackingNumber: string | null;
  receiverName: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  remarks: string | null;
  dealer: { shopName: string; mobile: string };
}

interface StaffOption {
  id: string;
  profile: { fullName: string };
}

const MODE_LABELS: Record<DeliveryMode, string> = {
  STAFF_DELIVERY: 'Staff Delivery',
  SELF_PICKUP: 'Self Pickup',
  TRANSPORT: 'Transport / Courier',
};

export default function DeliveriesPage() {
  const { user } = useAuth();
  const canManage = user?.permissions.includes(PERMISSIONS.DELIVERY_MANAGE) ?? false;

  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<DeliveryRow | null>(null);
  const [modeDraft, setModeDraft] = useState<DeliveryMode>('STAFF_DELIVERY');
  const [staffDraft, setStaffDraft] = useState('');
  const [statusDraft, setStatusDraft] = useState<DeliveryStatus>('PENDING_DELIVERY');
  const [transportDraft, setTransportDraft] = useState('');
  const [trackingDraft, setTrackingDraft] = useState('');
  const [receiverDraft, setReceiverDraft] = useState('');
  const [remarksDraft, setRemarksDraft] = useState('');
  const [saving, setSaving] = useState(false);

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
    patch: {
      deliveryMode?: DeliveryMode;
      status?: DeliveryStatus;
      assignedStaffId?: string | null;
      transportName?: string | null;
      trackingNumber?: string | null;
      receiverName?: string | null;
      remarks?: string | null;
    },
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

  function openEditModal(d: DeliveryRow) {
    setEditing(d);
    setModeDraft(d.deliveryMode || 'STAFF_DELIVERY');
    setStaffDraft(d.assignedStaffId || '');
    setStatusDraft(d.status);
    setTransportDraft(d.transportName || '');
    setTrackingDraft(d.trackingNumber || '');
    setReceiverDraft(d.receiverName || d.dealer.shopName || '');
    setRemarksDraft(d.remarks || '');
  }

  async function saveModal() {
    if (!editing) return;
    setSaving(true);
    try {
      await updateDelivery(editing.id, {
        deliveryMode: modeDraft,
        assignedStaffId: modeDraft === 'STAFF_DELIVERY' ? staffDraft || null : null,
        status: statusDraft,
        transportName: modeDraft === 'TRANSPORT' ? transportDraft || null : null,
        trackingNumber: modeDraft === 'TRANSPORT' ? trackingDraft || null : null,
        receiverName: modeDraft === 'SELF_PICKUP' ? receiverDraft || null : null,
        remarks: remarksDraft || null,
      });
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ErpShell
      title="Delivery Management"
      subtitle="Assign staff delivery, customer self-pickup or transport dispatch"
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
              {s.replaceAll('_', ' ')}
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
              <th className="px-4 py-3">Delivery Option</th>
              <th className="px-4 py-3">Assigned / Dispatch</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {deliveries.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 7 : 6} className="px-4 py-6 text-center text-slate-500">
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
                    ₹{Number(d.invoiceAmount || 0).toFixed(2)}
                  </td>
                  <td className="px-4 py-3">
                    {canManage ? (
                      <select
                        value={d.deliveryMode || 'STAFF_DELIVERY'}
                        onChange={(e) => {
                          const nextMode = e.target.value as DeliveryMode;
                          void updateDelivery(d.id, {
                            deliveryMode: nextMode,
                            assignedStaffId:
                              nextMode === 'STAFF_DELIVERY' ? d.assignedStaffId : null,
                          });
                        }}
                        className="rounded border border-slate-300 px-2 py-1 text-xs font-medium"
                      >
                        {DELIVERY_MODES.map((m) => (
                          <option key={m} value={m}>
                            {MODE_LABELS[m]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs font-medium">
                        {MODE_LABELS[d.deliveryMode || 'STAFF_DELIVERY']}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {(d.deliveryMode || 'STAFF_DELIVERY') === 'STAFF_DELIVERY' ? (
                      canManage && staff.length > 0 ? (
                        <select
                          value={d.assignedStaffId ?? ''}
                          onChange={(e) =>
                            void updateDelivery(d.id, {
                              deliveryMode: 'STAFF_DELIVERY',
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
                      )
                    ) : d.deliveryMode === 'SELF_PICKUP' ? (
                      <div className="text-xs text-slate-700">
                        {d.receiverName ? `Picked by: ${d.receiverName}` : 'Customer Counter Pickup'}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-700">
                        <div>{d.transportName || 'Transport Pending'}</div>
                        {d.trackingNumber && (
                          <div className="text-[11px] text-slate-500">LR: {d.trackingNumber}</div>
                        )}
                      </div>
                    )}
                    {d.remarks && (
                      <div className="mt-0.5 text-[11px] italic text-slate-500">{d.remarks}</div>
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
                            {s.replaceAll('_', ' ')}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs font-semibold">{d.status.replaceAll('_', ' ')}</span>
                    )}
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEditModal(d)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50"
                      >
                        Details
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm"
          onClick={() => setEditing(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-900">
              Dispatch Details • {editing.invoiceNumber}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {editing.dealer.shopName} • ₹{Number(editing.invoiceAmount || 0).toFixed(2)}
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Delivery Mode
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {DELIVERY_MODES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setModeDraft(m)}
                      className={`rounded-xl border px-2 py-2 text-xs font-semibold ${
                        modeDraft === m
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {MODE_LABELS[m]}
                    </button>
                  ))}
                </div>
              </div>

              {modeDraft === 'STAFF_DELIVERY' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Assign Delivery Staff
                  </label>
                  <select
                    value={staffDraft}
                    onChange={(e) => setStaffDraft(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">-- Select Staff --</option>
                    {staff.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.profile.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {modeDraft === 'SELF_PICKUP' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Receiver / Pickup Person Name
                  </label>
                  <input
                    value={receiverDraft}
                    onChange={(e) => setReceiverDraft(e.target.value)}
                    placeholder="Customer or representative name"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}

              {modeDraft === 'TRANSPORT' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Transporter / Courier
                    </label>
                    <input
                      value={transportDraft}
                      onChange={(e) => setTransportDraft(e.target.value)}
                      placeholder="e.g. VRL / DTDC"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      LR / Tracking No.
                    </label>
                    <input
                      value={trackingDraft}
                      onChange={(e) => setTrackingDraft(e.target.value)}
                      placeholder="Optional"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
                <select
                  value={statusDraft}
                  onChange={(e) => setStatusDraft(e.target.value as DeliveryStatus)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {DELIVERY_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s.replaceAll('_', ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Remarks</label>
                <input
                  value={remarksDraft}
                  onChange={(e) => setRemarksDraft(e.target.value)}
                  placeholder="Delivery note..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveModal()}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
