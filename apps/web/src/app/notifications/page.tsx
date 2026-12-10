'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  hasAnyPermission,
  PERMISSIONS,
  USER_ROLES,
  type UserRoleCode,
} from '@dgyard/shared';
import { Bell, ImagePlus, Link2, Send, Trash2, Users } from 'lucide-react';
import { ErpShell } from '@/components/erp-shell';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface NotificationRow {
  id: string;
  eventType: string;
  title: string;
  body: string;
  imageUrl?: string | null;
  targetScreen?: string | null;
  readAt: string | null;
  createdAt: string;
}

async function compressNotificationImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  // If already <= 850 KB and JPG/PNG/WebP, return directly; otherwise resize cleanly via canvas
  if (
    file.size <= 850 * 1024 &&
    /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(dataUrl)
  ) {
    return dataUrl;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported or corrupt image file'));
    el.src = dataUrl;
  });

  const maxWidth = 1024;
  const maxHeight = 640;
  const ratio = Math.min(1, maxWidth / Math.max(1, img.width), maxHeight / Math.max(1, img.height));
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);

  return canvas.toDataURL('image/jpeg', 0.84);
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
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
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

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      setError('Please upload a JPG, PNG, or WebP image file.');
      return;
    }
    setError(null);
    setUploadingImage(true);
    try {
      const compressedDataUrl = await compressNotificationImageFile(file);
      const uploaded = await apiFetch<{ url: string }>('/notifications/upload-image', {
        method: 'POST',
        body: JSON.stringify({ dataUrl: compressedDataUrl }),
      });
      setImageUrl(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSendCustom(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSendSuccess(null);
    if (!title.trim() || !body.trim()) {
      setError('Enter both notification title and message.');
      return;
    }
    if (imageUrl.trim() && !/^https?:\/\//i.test(imageUrl.trim())) {
      setError('Notification Image URL must start with https:// or http://');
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
          imageUrl: imageUrl.trim() || null,
          targetScreen: targetScreen || null,
        }),
      });
      setSendSuccess(`Notification & Push sent to ${res.sentCount} team member(s).`);
      setTitle('');
      setBody('');
      setImageUrl('');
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

          {/* Rich Notification Image Upload / URL + Instructions */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <label className="block text-xs font-bold text-slate-800">
              Notification Banner Image (Optional — Displayed inside Mobile Push Notifications)
            </label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100">
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{uploadingImage ? 'Uploading...' : 'Upload Photo'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploadingImage}
                  onChange={(e) => void handleImageUpload(e)}
                  className="hidden"
                />
              </label>

              <div className="relative flex-1">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="Or paste a direct public https:// image URL (.jpg / .png / .webp)"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs"
                />
              </div>

              {imageUrl && (
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>

            {imageUrl && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2">
                <img
                  src={imageUrl}
                  alt="Notification banner preview"
                  className="max-h-40 w-full rounded-lg object-cover"
                />
              </div>
            )}

            <div className="rounded-lg border border-indigo-100 bg-white/90 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
              <div className="font-bold text-slate-800">Image Upload &amp; URL Guidelines:</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                <li>
                  <strong>Recommended Size:</strong> <strong>1024 × 512 px</strong> (or{' '}
                  <strong>800 × 400 px</strong>, <strong>2:1</strong> wide banner ratio) — keep at
                  least 300 px wide so images are not cropped in mobile notifications.
                </li>
                <li>
                  <strong>Supported Formats &amp; Limit:</strong> Only{' '}
                  <strong>JPG, PNG, or WebP</strong> up to <strong>1 MB</strong> (Android push
                  limit). Larger uploads are automatically resized and compressed.
                </li>
                <li>
                  <strong>URL Format:</strong> Enter a direct <strong>public{' '}
                  <code className="rounded bg-slate-100 px-1">https://</code> image link</strong>{' '}
                  ending in an image asset (e.g. <code className="rounded bg-slate-100 px-1">https://.../banner.jpg</code>).
                  Drive/WhatsApp share pages or <code className="rounded bg-slate-100 px-1">http://localhost</code> links
                  do not render on phones — using Upload Photo automatically generates a valid HTTPS URL.
                </li>
              </ul>
            </div>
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
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900">{n.title}</div>
                <div className="text-xs text-slate-600">{n.body}</div>
                {n.imageUrl && (
                  <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white max-w-sm">
                    <img
                      src={n.imageUrl}
                      alt={n.title}
                      className="max-h-40 w-full object-cover"
                    />
                  </div>
                )}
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
