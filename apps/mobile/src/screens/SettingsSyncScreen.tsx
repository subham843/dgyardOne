import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { PERMISSIONS } from '@dgyard/shared';
import { SegmentedControl, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { setMobileSessionPrintFormat } from '../lib/pdf-share';
import {
  ACCOUNT_DELETION_URL,
  PRIVACY_POLICY_URL,
  applyOtaReload,
  checkMobileUpdates,
  getCurrentMobileVersion,
} from '../lib/app-updater';
import {
  getCachedBusinessProfile,
  listSyncQueue,
  saveCachedBusinessProfile,
} from '../lib/offline-db';
import {
  getPushRegistrationStatus,
  type PushRegistrationStatus,
} from '../lib/push-notifications';
import { COLORS, RADIUS, commonStyles } from '../lib/theme';
import type {
  MobileBusinessProfile,
  MobileSessionUser,
  SyncQueueRow,
  SyncSettings,
} from '../lib/types';

function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function SettingsSyncScreen({
  user,
  online,
  syncSettings,
  syncing,
  onSyncNow,
  onToggleAutoSync,
  onQueueUpdated,
  onLogout,
}: {
  user: MobileSessionUser;
  online: boolean;
  syncSettings: SyncSettings;
  syncing: boolean;
  onSyncNow: (retryFailed?: boolean) => Promise<void>;
  onToggleAutoSync: (enabled: boolean) => Promise<void>;
  onQueueUpdated: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const canManage = user.permissions.includes(PERMISSIONS.SETTINGS_MANAGE);
  const canView = user.permissions.includes(PERMISSIONS.SETTINGS_VIEW) || canManage;

  const [tab, setTab] = useState<'profile' | 'branding'>('profile');
  const [profile, setProfile] = useState<MobileBusinessProfile>({
    name: user.business.name,
    tagline: user.business.tagline ?? '',
    invoicePageSize: 'A4',
  });
  const [customW, setCustomW] = useState('210');
  const [customH, setCustomH] = useState('297');
  const [queue, setQueue] = useState<SyncQueueRow[]>([]);

  const [saving, setSaving] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushRegistrationStatus>(() =>
    getPushRegistrationStatus(),
  );
  const [availableStoreUrl, setAvailableStoreUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [q, cachedBiz] = await Promise.all([listSyncQueue(), getCachedBusinessProfile()]);
    setQueue(q);
    setPushStatus(getPushRegistrationStatus());
    if (cachedBiz) setProfile((prev) => ({ ...prev, ...cachedBiz }));

    if (online) {
      try {
        const endpoint = canView ? '/business/settings' : '/business/preferences';
        const live = await mobileApiFetch<MobileBusinessProfile>(endpoint);
        if (live) {
          setProfile((prev) => ({ ...prev, ...live }));
          await saveCachedBusinessProfile(live);
          if (live.invoicePageSize?.toUpperCase().startsWith('CUSTOM:')) {
            const parts = live.invoicePageSize.slice(7).split('x');
            if (parts[0]) setCustomW(parts[0]);
            if (parts[1]) setCustomH(parts[1]);
          }
        }
      } catch {
        // fallback cleanly
      }
    }
  }, [online, canView]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, syncSettings.lastSyncAt]);

  async function handlePickAsset(field: 'logoDataUrl' | 'paymentQrDataUrl', label: string) {
    setErr(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setErr(`Gallery permission is required to pick your ${label}.`);
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.9,
    });
    if (picked.canceled || !picked.assets[0]?.uri) return;

    try {
      const resized = await ImageManipulator.manipulateAsync(
        picked.assets[0].uri,
        [{ resize: { width: 420 } }],
        {
          compress: 0.85,
          format: ImageManipulator.SaveFormat.PNG,
          base64: true,
        },
      );
      if (resized.base64) {
        setProfile((p) => ({ ...p, [field]: `data:image/png;base64,${resized.base64}` }));
        setMsg(`${label} loaded! Tap "Save Company Settings" to store & sync across all devices.`);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to process image');
    }
  }

  async function handleSaveSettings() {
    setErr(null);
    setMsg(null);
    setSaving(true);
    try {
      const pageSizeValue =
        profile.invoicePageSize?.startsWith('CUSTOM') || profile.invoicePageSize === 'CUSTOM'
          ? `CUSTOM:${Math.max(48, Number(customW) || 210)}x${Math.max(80, Number(customH) || 297)}`
          : profile.invoicePageSize || 'A4';

      const updated = await mobileApiFetch<MobileBusinessProfile>('/business/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profile.name,
          legalName: profile.legalName || null,
          tagline: profile.tagline || null,
          gstin: profile.gstin || null,
          phone: profile.phone || null,
          email: profile.email || null,
          address: profile.address || null,
          city: profile.city || null,
          state: profile.state || null,
          pinCode: profile.pinCode || null,
          logoDataUrl: profile.logoDataUrl ?? null,
          paymentQrDataUrl: profile.paymentQrDataUrl ?? null,
          invoicePageSize: pageSizeValue,
          invoiceFooterNote: profile.invoiceFooterNote || null,
          defaultPrintFormat: profile.defaultPrintFormat || 'CLASSIC',
          enableBatchNumber: profile.enableBatchNumber,
          enableMfgDate: profile.enableMfgDate,
          enableExpiryDate: profile.enableExpiryDate,
          allowNegativeStock: profile.allowNegativeStock,
        }),
      });
      const merged = { ...profile, ...updated };
      setProfile(merged);
      await saveCachedBusinessProfile(merged);
      if (merged.defaultPrintFormat) {
        setMobileSessionPrintFormat(merged.defaultPrintFormat);
      }
      setMsg('Company logo, branding & invoice setup saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  }

  const activePreset = profile.invoicePageSize?.toUpperCase().startsWith('CUSTOM')
    ? 'CUSTOM'
    : profile.invoicePageSize || 'A4';

  const hasFailedUploads = queue.some((q) => q.status === 'FAILED');
  const notificationsBlocked = pushStatus.state === 'PERMISSION_DENIED';

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {canView && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'profile', label: 'My Profile & App' },
            { key: 'branding', label: 'Business Setup' },
          ]}
        />
      )}

      {err ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{err}</Text>
        </View>
      ) : null}
      {msg ? (
        <View style={commonStyles.successBanner}>
          <Text style={commonStyles.successText}>{msg}</Text>
        </View>
      ) : null}

      {tab === 'profile' && (
        <View style={{ gap: 12 }}>
          {/* Employee / User Profile Card */}
          <View style={commonStyles.card}>
            <View style={styles.profileHeader}>
              <View style={styles.avatar}>
                <Text style={styles.avatarTxt}>{getUserInitials(user.fullName)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.profileName}>{user.fullName}</Text>
                <Text style={styles.profileBiz}>{user.business.name}</Text>
              </View>
              <StatusPill label={user.roleName} tone="indigo" />
            </View>

            <View style={styles.infoList}>
              <View style={styles.infoRow}>
                <Text style={styles.infoLbl}>Mobile</Text>
                <Text style={styles.infoVal}>{user.mobile}</Text>
              </View>
              {user.email ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLbl}>Email</Text>
                  <Text style={styles.infoVal}>{user.email}</Text>
                </View>
              ) : null}
              <View style={styles.infoRow}>
                <Text style={styles.infoLbl}>Branch</Text>
                <Text style={styles.infoVal}>
                  {user.branch ? `${user.branch.name} (${user.branch.code})` : 'Head Office'}
                </Text>
              </View>
              {user.godown ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLbl}>Warehouse</Text>
                  <Text style={styles.infoVal}>
                    {user.godown.name} ({user.godown.code})
                  </Text>
                </View>
              ) : null}
              <View style={[styles.infoRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
                <Text style={styles.infoLbl}>Shift Hours</Text>
                <Text style={styles.infoVal}>
                  {profile.workingHoursStart || '09:00'} – {profile.workingHoursEnd || '20:00'} IST
                </Text>
              </View>
            </View>
          </View>

          {/* Notification Preferences Card */}
          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={commonStyles.cardTitle}>Alerts &amp; Notifications</Text>
              <StatusPill
                label={notificationsBlocked ? 'OFF' : 'ON'}
                tone={notificationsBlocked ? 'rose' : 'emerald'}
              />
            </View>
            <Text style={styles.sub}>
              {notificationsBlocked
                ? 'Notifications are turned off on this phone. Enable them in phone settings to receive order and attendance alerts.'
                : 'Order updates, attendance reminders, and important company notices are enabled.'}
            </Text>
            {notificationsBlocked && (
              <TouchableOpacity
                onPress={() => void Linking.openSettings()}
                style={[commonStyles.outlineBtn, { marginTop: 10 }]}
              >
                <Text style={commonStyles.outlineBtnText}>Open Phone Notification Settings</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Cloud Backup & Sync Card */}
          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={commonStyles.cardTitle}>Cloud Data Sync</Text>
              <StatusPill
                label={queue.length === 0 ? 'SYNCED' : `${queue.length} PENDING`}
                tone={queue.length === 0 ? 'emerald' : 'amber'}
              />
            </View>
            <Text style={styles.sub}>
              {queue.length === 0
                ? 'All your work is safely synced with the company workspace.'
                : `${queue.length} offline entry(s) waiting to upload automatically when internet is available.`}
            </Text>
            <Text style={[styles.sub, { marginTop: 4 }]}>
              Last Updated:{' '}
              {syncSettings.lastSyncAt
                ? new Date(syncSettings.lastSyncAt).toLocaleString('en-IN')
                : 'Just now'}
            </Text>
            <View style={styles.switchRow}>
              <Text style={styles.switchLbl}>Auto Sync Over Internet</Text>
              <Switch value={syncSettings.autoSync} onValueChange={(v) => void onToggleAutoSync(v)} />
            </View>
            {queue.length > 0 && (
              <TouchableOpacity
                onPress={async () => {
                  await onSyncNow(hasFailedUploads);
                  await onQueueUpdated();
                  await loadAll();
                }}
                disabled={syncing || !online}
                style={[commonStyles.primaryBtn, { marginTop: 12, opacity: syncing || !online ? 0.6 : 1 }]}
              >
                <Text style={commonStyles.primaryBtnText}>
                  {syncing ? 'Syncing...' : hasFailedUploads ? 'Upload Pending Entries' : 'Sync Now'}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* App Version & Updates Card */}
          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={commonStyles.cardTitle}>App Version &amp; Updates</Text>
              <StatusPill label={`v${getCurrentMobileVersion()}`} tone="indigo" />
            </View>
            <Text style={styles.sub}>
              D.G.Yard One • Universal Business ERP
            </Text>
            <View style={[styles.rowGap, { marginTop: 12 }]}>
              <TouchableOpacity
                disabled={checkingUpdate || !online}
                onPress={async () => {
                  setCheckingUpdate(true);
                  setErr(null);
                  setMsg(null);
                  setAvailableStoreUrl(null);
                  try {
                    const res = await checkMobileUpdates();
                    if (res.otaReady) {
                      setMsg('New update downloaded. Restarting app...');
                      await applyOtaReload();
                    } else if (res.storeUpdate) {
                      setAvailableStoreUrl(res.storeUpdate.storeUrl);
                      setMsg(
                        `Version ${res.storeUpdate.latestVersion} is available on Google Play! ${res.storeUpdate.releaseNotes ?? ''}`.trim(),
                      );
                    } else {
                      setMsg(`You are using the latest version (v${res.currentVersion}).`);
                    }
                  } finally {
                    setCheckingUpdate(false);
                  }
                }}
                style={[commonStyles.primaryBtn, { flex: 1, opacity: checkingUpdate || !online ? 0.6 : 1 }]}
              >
                <Text style={commonStyles.primaryBtnText}>
                  {checkingUpdate ? 'Checking...' : 'Check for Update'}
                </Text>
              </TouchableOpacity>
              {availableStoreUrl && (
                <TouchableOpacity
                  onPress={() => void Linking.openURL(availableStoreUrl)}
                  style={[commonStyles.outlineBtn, { flex: 1 }]}
                >
                  <Text style={commonStyles.outlineBtnText}>Update on Play Store</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Privacy & Security Summary */}
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Security, Privacy &amp; Data Deletion</Text>
            <Text style={styles.sub}>
              Your account session, field attendance and business entries are encrypted in transit and
              stored securely within your organization workspace.
            </Text>
            <View style={[styles.rowGap, { marginTop: 12 }]}>
              <TouchableOpacity
                onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)}
                style={[commonStyles.outlineBtn, { flex: 1 }]}
              >
                <Text style={commonStyles.outlineBtnText}>Privacy Policy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void Linking.openURL(ACCOUNT_DELETION_URL)}
                style={[commonStyles.outlineBtn, { flex: 1, borderColor: '#FECDD3' }]}
              >
                <Text style={[commonStyles.outlineBtnText, { color: COLORS.rose }]}>
                  Delete Account / Data
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {tab === 'branding' && canView && (
        <View style={{ gap: 12 }}>
          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Company Logo (Shown on Print &amp; Header)</Text>
            <View style={styles.logoRow}>
              <View style={styles.logoBox}>
                {profile.logoDataUrl ? (
                  <Image
                    source={{ uri: profile.logoDataUrl }}
                    style={styles.logoImg}
                    resizeMode="contain"
                  />
                ) : (
                  <Text style={styles.noLogoTxt}>No Logo</Text>
                )}
              </View>
              <View style={{ flex: 1, gap: 8 }}>
                {canManage && (
                  <TouchableOpacity
                    onPress={() => void handlePickAsset('logoDataUrl', 'Company Logo')}
                    style={styles.uploadBtn}
                  >
                    <Text style={styles.uploadTxt}>
                      {profile.logoDataUrl ? 'Change Logo Image' : 'Upload Logo Image'}
                    </Text>
                  </TouchableOpacity>
                )}
                {canManage && profile.logoDataUrl && (
                  <TouchableOpacity
                    onPress={() => setProfile((p) => ({ ...p, logoDataUrl: null }))}
                    style={styles.rmLogoBtn}
                  >
                    <Text style={styles.rmLogoTxt}>Remove Logo</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Bank / UPI Payment QR Code (Shown on Bills)</Text>
            <View style={styles.logoRow}>
              <View style={styles.logoBox}>
                {profile.paymentQrDataUrl ? (
                  <Image
                    source={{ uri: profile.paymentQrDataUrl }}
                    style={styles.logoImg}
                    resizeMode="contain"
                  />
                ) : (
                  <Text style={styles.noLogoTxt}>No QR</Text>
                )}
              </View>
              <View style={{ flex: 1, gap: 8 }}>
                {canManage && (
                  <TouchableOpacity
                    onPress={() => void handlePickAsset('paymentQrDataUrl', 'Bank Payment QR')}
                    style={styles.uploadBtn}
                  >
                    <Text style={styles.uploadTxt}>
                      {profile.paymentQrDataUrl ? 'Change Bank QR' : 'Upload Bank QR'}
                    </Text>
                  </TouchableOpacity>
                )}
                {canManage && profile.paymentQrDataUrl && (
                  <TouchableOpacity
                    onPress={() => setProfile((p) => ({ ...p, paymentQrDataUrl: null }))}
                    style={styles.rmLogoBtn}
                  >
                    <Text style={styles.rmLogoTxt}>Remove Bank QR</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Company Details &amp; Invoice Setup</Text>
            <View style={{ gap: 10 }}>
              <View>
                <Text style={commonStyles.label}>Business Name</Text>
                <TextInput
                  editable={canManage}
                  value={profile.name}
                  onChangeText={(v) => setProfile((p) => ({ ...p, name: v }))}
                  style={commonStyles.input}
                />
              </View>
              <View>
                <Text style={commonStyles.label}>Tagline</Text>
                <TextInput
                  editable={canManage}
                  value={profile.tagline ?? ''}
                  onChangeText={(v) => setProfile((p) => ({ ...p, tagline: v }))}
                  style={commonStyles.input}
                />
              </View>
              <View style={styles.rowGap}>
                <View style={{ flex: 1 }}>
                  <Text style={commonStyles.label}>GSTIN</Text>
                  <TextInput
                    editable={canManage}
                    value={profile.gstin ?? ''}
                    onChangeText={(v) => setProfile((p) => ({ ...p, gstin: v }))}
                    style={commonStyles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={commonStyles.label}>Phone</Text>
                  <TextInput
                    editable={canManage}
                    value={profile.phone ?? ''}
                    onChangeText={(v) => setProfile((p) => ({ ...p, phone: v }))}
                    style={commonStyles.input}
                  />
                </View>
              </View>
              <View>
                <Text style={commonStyles.label}>Address</Text>
                <TextInput
                  editable={canManage}
                  value={profile.address ?? ''}
                  onChangeText={(v) => setProfile((p) => ({ ...p, address: v }))}
                  style={commonStyles.input}
                />
              </View>
              <View style={styles.rowGap}>
                <View style={{ flex: 1 }}>
                  <Text style={commonStyles.label}>City</Text>
                  <TextInput
                    editable={canManage}
                    value={profile.city ?? ''}
                    onChangeText={(v) => setProfile((p) => ({ ...p, city: v }))}
                    style={commonStyles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={commonStyles.label}>PIN</Text>
                  <TextInput
                    editable={canManage}
                    value={profile.pinCode ?? ''}
                    onChangeText={(v) => setProfile((p) => ({ ...p, pinCode: v }))}
                    style={commonStyles.input}
                  />
                </View>
              </View>

              <Text style={commonStyles.label}>Default Print Format (3 Styles)</Text>
              <SegmentedControl
                value={(profile.defaultPrintFormat || 'CLASSIC') as 'CLASSIC' | 'MODERN' | 'COMPACT'}
                onChange={(v) =>
                  setProfile((p) => ({
                    ...p,
                    defaultPrintFormat: v,
                  }))
                }
                options={[
                  { key: 'CLASSIC', label: '01 Classic' },
                  { key: 'MODERN', label: '02 Modern' },
                  { key: 'COMPACT', label: '03 Compact' },
                ]}
              />

              <Text style={[commonStyles.label, { marginTop: 10 }]}>Default Invoice Page Size</Text>
              <SegmentedControl
                value={activePreset}
                onChange={(v) =>
                  setProfile((p) => ({
                    ...p,
                    invoicePageSize: v === 'CUSTOM' ? `CUSTOM:${customW}x${customH}` : v,
                  }))
                }
                options={[
                  { key: 'A4', label: 'A4' },
                  { key: 'A5', label: 'A5' },
                  { key: 'THERMAL_80', label: '80mm' },
                  { key: 'THERMAL_58', label: '58mm' },
                  { key: 'CUSTOM', label: 'Custom' },
                ]}
              />

              {activePreset === 'CUSTOM' && (
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={commonStyles.label}>Width (mm)</Text>
                    <TextInput value={customW} onChangeText={setCustomW} keyboardType="numeric" style={commonStyles.input} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={commonStyles.label}>Height (mm)</Text>
                    <TextInput value={customH} onChangeText={setCustomH} keyboardType="numeric" style={commonStyles.input} />
                  </View>
                </View>
              )}

              <View>
                <Text style={commonStyles.label}>Invoice Footer / Bank / Terms</Text>
                <TextInput
                  editable={canManage}
                  value={profile.invoiceFooterNote ?? ''}
                  onChangeText={(v) => setProfile((p) => ({ ...p, invoiceFooterNote: v }))}
                  multiline
                  style={[commonStyles.input, { minHeight: 58 }]}
                />
              </View>

              {canManage && (
                <TouchableOpacity
                  onPress={() => void handleSaveSettings()}
                  disabled={saving || !online}
                  style={commonStyles.primaryBtn}
                >
                  {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={commonStyles.primaryBtnText}>Save Company Settings</Text>}
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      )}

      <TouchableOpacity onPress={() => void onLogout()} style={styles.logoutBtn}>
        <Text style={styles.logoutTxt}>Sign Out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarTxt: { fontSize: 16, fontWeight: '800', color: COLORS.primary },
  profileName: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  profileBiz: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  infoList: {
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  infoLbl: { fontSize: 12, color: COLORS.muted, fontWeight: '600' },
  infoVal: { fontSize: 12, color: COLORS.text, fontWeight: '700' },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoBox: {
    width: 96,
    height: 68,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  logoImg: { width: '100%', height: '100%' },
  noLogoTxt: { fontSize: 11, color: COLORS.muted },
  uploadBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    alignItems: 'center',
  },
  uploadTxt: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  rmLogoBtn: {
    borderWidth: 1,
    borderColor: '#FECDD3',
    backgroundColor: COLORS.roseSoft,
    borderRadius: RADIUS.md,
    paddingVertical: 8,
    alignItems: 'center',
  },
  rmLogoTxt: { color: COLORS.rose, fontSize: 12, fontWeight: '700' },
  rowGap: { flexDirection: 'row', gap: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sub: { fontSize: 12, color: COLORS.muted, lineHeight: 17 },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  switchLbl: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  logoutBtn: {
    backgroundColor: COLORS.roseSoft,
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: RADIUS.lg,
    paddingVertical: 14,
    alignItems: 'center',
  },
  logoutTxt: { color: COLORS.rose, fontSize: 14, fontWeight: '700' },
});
