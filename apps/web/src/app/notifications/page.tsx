'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  hasAnyPermission,
  PERMISSIONS,
  USER_ROLES,
  type UserRoleCode,
} from '@dgyard/shared';
import { Bell, Send, Users } from 'lucide-react';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface NotificationRow {
  id: string;
  eventType: string;
  title: string;
  body: string;
  targetScreen?: string | null;
  readAt: string | null;
  createdAt: string;
}

interface StaffMemberOption {
  id: string;
  roleCode: UserRoleCode;
  roleName: string;
  profile: { fullName: string; mobile: string };
}

const ROUTE_MAP: Record<string, string> = {
  orders: '/orders',
  deliveries: '/deliveries',
  sales: '/sales',
  collections: '/collections',
  purchases: '/purchases',
  inventory: '/inventory',
  attendance: '/attendance',
  staff: '/staff',
  settings: '/settings',
};

export default function NotificationsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const canSendCustom = hasAnyPermission(user?.permissions ?? [], [
    PERMISSIONS.SETTINGS_MANAGE,
    PERMISSIONS.STAFF_MANAGE,
    PERMISSIONS.ORDERS_APPROVE,
  ]);

  const [items, setItems] = useState<NotificationRow[]>([]);
  const [staff, setStaff] = useState<StaffMemberOption[]>([]);
  const [composerOpen, setComposerOpen] = useState(false);
  const [audience, setAudience] = useState<'MEMBERS' | 'ROLES' | 'ALL'>('MEMBERS');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [selectedRoles, setSelectedRoles] = useState<UserRoleCode[]>(['SALES_REP']);
  const [staffSearch, setStaffSearch] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targetScreen, setTargetScreen] = useState('');
  const [sending, setSending] = useState(false);
  const [sendSuccess, setSendSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await apiFetch<NotificationRow[]>('/notifications');
      setItems(data);
      if (canSendCustom && user?.permissions.includes(PERMISSIONS.STAFF_VIEW)) {
        const st = await apiFetch<StaffMemberOption[]>('/staff').catch(() => []);
        setStaff(Array.isArray(st) ? st : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    }
  }, [canSendCustom, user]);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id: string) {
    await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
    await load();
  }

  async function markAll() {
    await apiFetch('/notifications/mark-all-read', { method: 'POST' });
    await load();
  }

  async function handleSendCustom(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSendSuccess(null);
    if (!title.trim() || !body.trim()) {
      setError('Enter both notification title and message.');
      return;
    }
    if (audience === 'MEMBERS' && selectedMembers.length === 0) {
      setError('Select at least one specific staff member.');
      return;
    }
    if (audience === 'ROLES' && selectedRoles.length === 0) {
      setError('Select at least one role.');
      return;
    }
    setSending(true);
    try {
      const res = await apiFetch<{ sentCount: number }>('/notifications/send', {
        method: 'POST',
        body: JSON.stringify({
          audience,
          memberIds: audience === 'MEMBERS' ? selectedMembers : undefined,
          roleCodes: audience === 'ROLES' ? selectedRoles : undefined,
          title: title.trim(),
          body: body.trim(),
          targetScreen: targetScreen || null,
        }),
      });
      setSendSuccess(`Notification & Push sent to ${res.sentCount} team member(s).`);
      setTitle('');
      setBody('');
      setTargetScreen('');
      setComposerOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send custom notification');
    } finally {
      setSending(false);
    }
  }

  const filteredStaff = staff.filter((s) => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.profile.fullName.toLowerCase().includes(q) ||
      s.profile.mobile.includes(q) ||
      s.roleName.toLowerCase().includes(q)
    );
  });

  return (
    <ErpShell
      title="Notifications & Broadcasts"
      subtitle="Business alerts and targeted team push notifications"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        {canSendCustom ? (
          <button
            type="button"
            onClick={() => {
              setComposerOpen((p) => !p);
              setSendSuccess(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{composerOpen ? 'Close Composer' : 'Send Custom Notification'}</span>
          </button>
        ) : (
          <div />
        )}

        <button
          type="button"
          onClick={() => void markAll()}
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Mark All Read
        </button>
      </div>

      {sendSuccess && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {sendSuccess}
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {canSendCustom && composerOpen && (
        <form
          onSubmit={(e) => void handleSendCustom(e)}
          className="mb-5 space-y-4 rounded-2xl border border-indigo-200/80 bg-white/95 p-5 shadow-sm"
        >
          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
            <Users className="h-4 w-4 text-indigo-600" />
            <span>Send Targeted Alert / Push Notification</span>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Recipient Audience
            </label>
            <div className="flex flex-wrap gap-2">
              {[
                { key: 'MEMBERS' as const, label: 'Specific Staff User(s)' },
                { key: 'ROLES' as const, label: 'By Role (Sales / Store / etc.)' },
                { key: 'ALL' as const, label: 'Entire Team (All Staff)' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setAudience(opt.key)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                    audience === opt.key
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {audience === 'MEMBERS' && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Selected: {selectedMembers.length} staff member(s)
                </span>
                <input
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                  placeholder="Search staff name or mobile..."
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                />
              </div>
              <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2 md:grid-cols-3">
                {filteredStaff.map((st) => {
                  const checked = selectedMembers.includes(st.id);
                  return (
                    <label
                      key={st.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                        checked
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedMembers((prev) =>
                            checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                          )
                        }
                      />
                      <span className="truncate font-medium">
                        {st.profile.fullName}{' '}
                        <span className="text-[10px] text-slate-500">({st.roleName})</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {audience === 'ROLES' && (
            <div className="flex flex-wrap gap-2">
              {USER_ROLES.map((role) => {
                const active = selectedRoles.includes(role);
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() =>
                      setSelectedRoles((prev) =>
                        active ? prev.filter((r) => r !== role) : [...prev, role],
                      )
                    }
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      active
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {role.replaceAll('_', ' ')}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Notification Title
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Urgent Dispatch / Meeting Today"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Open Screen When Tapped (Optional)
              </label>
              <select
                value={targetScreen}
                onChange={(e) => setTargetScreen(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Just show message (Notifications)</option>
                <option value="orders">Orders</option>
                <option value="deliveries">Deliveries</option>
                <option value="sales">Sales Billing</option>
                <option value="collections">Collections</option>
                <option value="inventory">Stock &amp; Inventory</option>
                <option value="attendance">Attendance</option>
                <option value="settings">Settings &amp; App Update</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Message</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={2}
              placeholder="Write custom instructions or message for selected staff..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              <Bell className="h-3.5 w-3.5" />
              <span>{sending ? 'Sending...' : 'Send Notification & Push'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="space-y-2">
        {items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No notifications yet.
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`flex items-center justify-between rounded-xl border p-4 ${
                n.readAt ? 'border-slate-200 bg-white' : 'border-blue-200 bg-blue-50/50'
              }`}
            >
              <div>
                <div className="text-sm font-semibold text-slate-900">{n.title}</div>
                <div className="text-xs text-slate-600">{n.body}</div>
                <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-400">
                  <span>{new Date(n.createdAt).toLocaleString('en-IN')}</span>
                  {n.targetScreen && ROUTE_MAP[n.targetScreen] && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.readAt) void markRead(n.id);
                        router.push(ROUTE_MAP[n.targetScreen!]);
                      }}
                      className="font-semibold text-indigo-600 hover:underline"
                    >
                      Open {n.targetScreen} →
                    </button>
                  )}
                </div>
              </div>
              {!n.readAt && (
                <button
                  type="button"
                  onClick={() => void markRead(n.id)}
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </ErpShell>
  );
}
