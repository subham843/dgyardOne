import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { getApiBaseUrl, mobileApiFetch, setApiBaseUrl } from '../lib/api';
import {
  deleteQueueItem,
  enqueueOfflineAction,
  listSyncQueue,
} from '../lib/offline-db';
import { isDeviceOnline } from '../lib/sync-engine';
import { COLORS, commonStyles } from '../lib/theme';
import type { MobileSessionUser, SyncQueueRow, SyncSettings } from '../lib/types';

export function ActivityProfileScreen({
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
  const [queue, setQueue] = useState<SyncQueueRow[]>([]);
  const [gpsConsent, setGpsConsent] = useState(true);
  const [apiUrl, setApiUrl] = useState('');
  const [pingBusy, setPingBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setQueue(await listSyncQueue());
  }, []);

  useEffect(() => {
    void loadQueue();
    void getApiBaseUrl().then(setApiUrl);
  }, [loadQueue, syncSettings.lastSyncAt]);

  async function toggleGpsConsent(nextVal: boolean) {
    setGpsConsent(nextVal);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await mobileApiFetch('/tracking/consent', {
        method: 'PATCH',
        body: JSON.stringify({ locationConsent: nextVal }),
      });
      setStatusMsg(`GPS duty tracking ${nextVal ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update tracking consent');
    }
  }

  async function sendGpsPing() {
    setPingBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        throw new Error('Location permission denied.');
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const pingPayload = {
        pings: [
          {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy ?? undefined,
            recordedAt: new Date().toISOString(),
          },
        ],
      };

      const isUp = await isDeviceOnline();
      if (isUp) {
        const res = await mobileApiFetch<{ accepted: number; skippedOutsideHours: number }>(
          '/tracking/pings',
          {
            method: 'POST',
            body: JSON.stringify(pingPayload),
          },
        );
        setStatusMsg(
          res.accepted > 0
            ? 'Duty GPS ping sent to cloud.'
            : 'Skipped (outside 09:00-20:00 IST working hours or consent off).',
        );
      } else {
        await enqueueOfflineAction('LOCATION_PINGS', pingPayload);
        await onQueueUpdated();
        await loadQueue();
        setStatusMsg('GPS ping queued offline for next sync.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GPS ping failed');
    } finally {
      setPingBusy(false);
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {errorMsg ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}
      {statusMsg ? (
        <View style={commonStyles.successBanner}>
          <Text style={commonStyles.successText}>{statusMsg}</Text>
        </View>
      ) : null}

      <View style={commonStyles.card}>
        <Text style={commonStyles.cardTitle}>Sync Center ({online ? 'Online' : 'Offline'})</Text>
        <View style={styles.rowBetween}>
          <Text style={styles.labelText}>Auto Sync when Online</Text>
          <Switch value={syncSettings.autoSync} onValueChange={(v) => void onToggleAutoSync(v)} />
        </View>
        <View style={styles.btnRow}>
          <TouchableOpacity
            onPress={() => void onSyncNow(false).then(loadQueue)}
            disabled={syncing}
            style={[commonStyles.primaryBtn, { flex: 1 }]}
          >
            {syncing ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>Manual Sync Now</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => void onSyncNow(true).then(loadQueue)}
            disabled={syncing}
            style={[commonStyles.outlineBtn, { flex: 1 }]}
          >
            <Text style={commonStyles.outlineBtnText}>Retry Failed</Text>
          </TouchableOpacity>
        </View>

        <Text style={[commonStyles.label, { marginTop: 14 }]}>
          Pending Offline Queue ({queue.length})
        </Text>
        {queue.length === 0 ? (
          <Text style={styles.meta}>All local entries are synced with cloud database.</Text>
        ) : (
          queue.map((q) => (
            <View key={q.id} style={styles.queueRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 12, color: COLORS.text }}>
                  {q.actionType} ({q.status})
                </Text>
                {q.errorMessage ? (
                  <Text style={{ fontSize: 11, color: COLORS.rose }}>{q.errorMessage}</Text>
                ) : null}
              </View>
              <TouchableOpacity
                onPress={() =>
                  void deleteQueueItem(q.id).then(() => Promise.all([loadQueue(), onQueueUpdated()]))
                }
              >
                <Text style={{ color: COLORS.rose, fontSize: 12, fontWeight: '700' }}>Remove</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>

      <View style={commonStyles.card}>
        <Text style={commonStyles.cardTitle}>Duty GPS Tracking (09:00-20:00 IST)</Text>
        <View style={styles.rowBetween}>
          <Text style={styles.labelText}>Share Duty Location Consent</Text>
          <Switch value={gpsConsent} onValueChange={(v) => void toggleGpsConsent(v)} />
        </View>
        <TouchableOpacity
          onPress={() => void sendGpsPing()}
          disabled={pingBusy}
          style={[commonStyles.outlineBtn, { marginTop: 10 }]}
        >
          <Text style={commonStyles.outlineBtnText}>
            {pingBusy ? 'Capturing GPS...' : 'Send Live GPS Ping Now'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={commonStyles.card}>
        <Text style={commonStyles.cardTitle}>Staff Profile & Server</Text>
        <Text style={styles.meta}>Name: {user.fullName}</Text>
        <Text style={styles.meta}>Mobile: {user.mobile}</Text>
        <Text style={styles.meta}>Role: {user.roleName}</Text>
        <Text style={styles.meta}>
          Branch / Godown: {user.branch?.name ?? 'Main'} / {user.godown?.name ?? 'Main'}
        </Text>

        <Text style={[commonStyles.label, { marginTop: 12 }]}>API Server URL</Text>
        <View style={styles.btnRow}>
          <TextInput
            value={apiUrl}
            onChangeText={setApiUrl}
            autoCapitalize="none"
            style={[commonStyles.input, { flex: 1 }]}
          />
          <TouchableOpacity
            onPress={() =>
              void setApiBaseUrl(apiUrl).then((u) => setStatusMsg(`API URL updated to ${u}`))
            }
            style={commonStyles.outlineBtn}
          >
            <Text style={commonStyles.outlineBtnText}>Save</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          onPress={() => void onLogout()}
          style={[commonStyles.primaryBtn, { marginTop: 14, backgroundColor: COLORS.rose }]}
        >
          <Text style={commonStyles.primaryBtnText}>Sign Out</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  labelText: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  btnRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  meta: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
});
