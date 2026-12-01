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
import { EmptyNotice, SegmentedControl, StatusPill } from '../components/IosUi';
import { getApiBaseUrl, mobileApiFetch, setApiBaseUrl } from '../lib/api';
import {
  applyOtaReload,
  checkMobileUpdates,
  getCurrentMobileVersion,
} from '../lib/app-updater';
import {
  getPushRegistrationStatus,
  presentLocalAlertNotification,
  registerDevicePushToken,
  type PushRegistrationStatus,
} from '../lib/push-notifications';
import {
  deleteQueueItem,
  getCachedBusinessProfile,
  listSyncQueue,
  saveCachedBusinessProfile,
} from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles } from '../lib/theme';
import type {
  MobileBusinessProfile,
  MobileSessionUser,
  SyncQueueRow,
  SyncSettings,
} from '../lib/types';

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

  const [tab, setTab] = useState<'sync' | 'branding'>(canView ? 'branding' : 'sync');
  const [profile, setProfile] = useState<MobileBusinessProfile>({
    name: user.business.name,
    tagline: user.business.tagline ?? '',
    invoicePageSize: 'A4',
  });
  const [customW, setCustomW] = useState('210');
  const [customH, setCustomH] = useState('297');
  const [queue, setQueue] = useState<SyncQueueRow[]>([]);
  const [apiUrl, setApiUrl] = useState('');

  const [saving, setSaving] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [checkingPush, setCheckingPush] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushRegistrationStatus>(() =>
    getPushRegistrationStatus(),
  );
  const [availableApkUrl, setAvailableApkUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [q, savedUrl, cachedBiz] = await Promise.all([
      listSyncQueue(),
      getApiBaseUrl(),
      getCachedBusinessProfile(),
    ]);
    setQueue(q);
    setApiUrl(savedUrl);
    if (cachedBiz) setProfile((prev) => ({ ...prev, ...cachedBiz }));

    if (online) {
      try {
        const endpoint = canView ? '/business/settings' : '/business/preferences';
        const live = await mobileApiFetch<MobileBusinessProfile>(endpoint);
        if (live) {
          setProfile(live);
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

  async function handlePickLogo() {
    setErr(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setErr('Gallery permission is required to pick your company logo.');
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
        setProfile((p) => ({ ...p, logoDataUrl: `data:image/png;base64,${resized.base64}` }));
        setMsg('Logo loaded! Tap "Save Company Settings" to store & sync across all devices.');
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
          invoicePageSize: pageSizeValue,
          invoiceFooterNote: profile.invoiceFooterNote || null,
          enableBatchNumber: profile.enableBatchNumber,
          enableMfgDate: profile.enableMfgDate,
          enableExpiryDate: profile.enableExpiryDate,
          allowNegativeStock: profile.allowNegativeStock,
        }),
      });
      setProfile((prev) => ({ ...prev, ...updated }));
      await saveCachedBusinessProfile({ ...profile, ...updated });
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

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {canView && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'branding', label: 'Logo & Business' },
            { key: 'sync', label: `Sync Queue (${queue.length})` },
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
                  <TouchableOpacity onPress={() => void handlePickLogo()} style={styles.uploadBtn}>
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

              <Text style={commonStyles.label}>Default Invoice Page Size</Text>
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

      {tab === 'sync' && (
        <View style={{ gap: 12 }}>
          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={commonStyles.cardTitle}>Two-Way Offline Sync Center</Text>
              <StatusPill label={online ? 'ONLINE' : 'OFFLINE'} tone={online ? 'emerald' : 'amber'} />
            </View>
            <Text style={styles.sub}>
              Last Sync:{' '}
              {syncSettings.lastSyncAt
                ? new Date(syncSettings.lastSyncAt).toLocaleString('en-IN')
                : 'Not yet synced'}
            </Text>
            <View style={styles.switchRow}>
              <Text style={styles.switchLbl}>Auto Sync When Connected</Text>
              <Switch value={syncSettings.autoSync} onValueChange={(v) => void onToggleAutoSync(v)} />
            </View>
            <View style={[styles.rowGap, { marginTop: 12 }]}>
              <TouchableOpacity
                onPress={() => void onSyncNow(false)}
                disabled={syncing || !online}
                style={[commonStyles.primaryBtn, { flex: 1 }]}
              >
                <Text style={commonStyles.primaryBtnText}>{syncing ? 'Syncing...' : 'Sync Now'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void onSyncNow(true)}
                disabled={syncing || !online}
                style={[commonStyles.outlineBtn, { flex: 1 }]}
              >
                <Text style={commonStyles.outlineBtnText}>Retry Failed</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Pending Offline Queue ({queue.length})</Text>
            {queue.length === 0 ? (
              <EmptyNotice title="All local entries synced" subtitle="No pending records waiting on this phone." />
            ) : (
              queue.map((item) => (
                <View key={item.id} style={styles.qRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.qTitle}>
                      {item.actionType} • {item.status}
                    </Text>
                    {item.errorMessage ? (
                      <Text style={{ fontSize: 11, color: COLORS.rose }}>{item.errorMessage}</Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      void deleteQueueItem(item.id).then(async () => {
                        await onQueueUpdated();
                        await loadAll();
                      })
                    }
                  >
                    <Text style={{ color: COLORS.rose, fontWeight: '700', fontSize: 12 }}>Delete</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>

          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={commonStyles.cardTitle}>Push Notifications &amp; Closed-App Alerts</Text>
              <StatusPill
                label={pushStatus.state === 'ACTIVE' ? 'FCM ACTIVE' : pushStatus.state === 'PERMISSION_DENIED' ? 'DENIED' : 'IN-APP'}
                tone={pushStatus.state === 'ACTIVE' ? 'emerald' : pushStatus.state === 'PERMISSION_DENIED' ? 'rose' : 'amber'}
              />
            </View>
            <Text style={styles.sub}>{pushStatus.detail}</Text>
            {pushStatus.tokenPreview ? (
              <Text style={[styles.sub, { marginTop: 4, fontSize: 11 }]}>
                Token: {pushStatus.tokenPreview}
              </Text>
            ) : null}
            <View style={[styles.rowGap, { marginTop: 12 }]}>
              <TouchableOpacity
                disabled={checkingPush || !online}
                onPress={async () => {
                  setCheckingPush(true);
                  try {
                    await registerDevicePushToken();
                    setPushStatus(getPushRegistrationStatus());
                  } finally {
                    setCheckingPush(false);
                  }
                }}
                style={[commonStyles.primaryBtn, { flex: 1 }]}
              >
                <Text style={commonStyles.primaryBtnText}>
                  {checkingPush ? 'Checking...' : 'Refresh Push'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  void presentLocalAlertNotification({
                    title: 'CosmoTrack ERP Test Alert',
                    body: 'Notification sound & heads-up alerts are working on this phone.',
                    eventType: 'TEST_ALERT',
                    targetScreen: 'notifications',
                  })
                }
                style={[commonStyles.outlineBtn, { flex: 1 }]}
              >
                <Text style={commonStyles.outlineBtnText}>Test Alert</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={commonStyles.cardTitle}>App Version &amp; Updates</Text>
              <StatusPill label={`v${getCurrentMobileVersion()}`} tone="indigo" />
            </View>
            <Text style={styles.sub}>
              OTA instant updates and direct APK release checks are enabled.
            </Text>
            <View style={[styles.rowGap, { marginTop: 12 }]}>
              <TouchableOpacity
                disabled={checkingUpdate || !online}
                onPress={async () => {
                  setCheckingUpdate(true);
                  setErr(null);
                  setMsg(null);
                  setAvailableApkUrl(null);
                  try {
                    const res = await checkMobileUpdates();
                    if (res.otaReady) {
                      setMsg('Instant update downloaded. Restarting app...');
                      await applyOtaReload();
                    } else if (res.apkUpdate) {
                      setAvailableApkUrl(res.apkUpdate.apkUrl);
                      setMsg(
                        `New v${res.apkUpdate.latestVersion} available! ${res.apkUpdate.releaseNotes ?? ''}`.trim(),
                      );
                    } else {
                      setMsg(`You are on the latest version (v${res.currentVersion}).`);
                    }
                  } finally {
                    setCheckingUpdate(false);
                  }
                }}
                style={[commonStyles.primaryBtn, { flex: 1 }]}
              >
                <Text style={commonStyles.primaryBtnText}>
                  {checkingUpdate ? 'Checking...' : 'Check for Update'}
                </Text>
              </TouchableOpacity>
              {availableApkUrl && (
                <TouchableOpacity
                  onPress={() => void Linking.openURL(availableApkUrl)}
                  style={[commonStyles.outlineBtn, { flex: 1 }]}
                >
                  <Text style={commonStyles.outlineBtnText}>Download APK</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          <View style={commonStyles.card}>
            <Text style={commonStyles.cardTitle}>Backend Server Endpoint</Text>
            <TextInput value={apiUrl} onChangeText={setApiUrl} autoCapitalize="none" style={commonStyles.input} />
            <TouchableOpacity
              onPress={() =>
                void setApiBaseUrl(apiUrl).then(() => setMsg('API Server URL updated locally.'))
              }
              style={[commonStyles.outlineBtn, { marginTop: 10 }]}
            >
              <Text style={commonStyles.outlineBtnText}>Save Endpoint URL</Text>
            </TouchableOpacity>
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
  sub: { fontSize: 12, color: COLORS.muted },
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
  qRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  qTitle: { fontSize: 12, fontWeight: '700', color: COLORS.text },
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
