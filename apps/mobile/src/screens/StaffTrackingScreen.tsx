import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { EmptyNotice, SegmentedControl, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { enqueueOfflineAction } from '../lib/offline-db';
import { COLORS, commonStyles, formatShortDate } from '../lib/theme';

interface StaffRow {
  id: string;
  isActive: boolean;
  profile: { fullName: string; mobile: string; email: string | null };
  role: { name: string; code: string };
}

interface TeamTrackingRow {
  memberId: string;
  fullName: string;
  roleName: string;
  lastPingAt: string | null;
  latitude: number | null;
  longitude: number | null;
  isInsideWorkingHours?: boolean;
}

export function StaffTrackingScreen({
  online,
  initialTab = 'staff',
  onQueueUpdated,
}: {
  online: boolean;
  initialTab?: 'staff' | 'tracking';
  onQueueUpdated: () => Promise<void>;
}) {
  const [tab, setTab] = useState<'staff' | 'tracking'>(initialTab);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [teamLocations, setTeamLocations] = useState<TeamTrackingRow[]>([]);
  const [pingBusy, setPingBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!online) return;
    const today = new Date().toISOString().slice(0, 10);
    const [st, tr] = await Promise.allSettled([
      mobileApiFetch<StaffRow[]>('/staff'),
      mobileApiFetch<TeamTrackingRow[]>(`/tracking/team?date=${today}`),
    ]);
    if (st.status === 'fulfilled') setStaff(st.value);
    if (tr.status === 'fulfilled') setTeamLocations(tr.value);
  }, [online]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSendPing() {
    setPingBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setErrorMsg('Location permission is required for duty GPS ping.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const payload = {
        pings: [
          {
            capturedAt: new Date().toISOString(),
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy ?? undefined,
          },
        ],
      };

      if (online) {
        try {
          await mobileApiFetch('/tracking/pings', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setStatusMsg('Duty GPS location logged to cloud.');
          await loadData();
          return;
        } catch {
          // fallback below
        }
      }
      await enqueueOfflineAction('LOCATION_PINGS', payload);
      await onQueueUpdated();
      setStatusMsg('GPS location ping queued offline.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to capture GPS');
    } finally {
      setPingBusy(false);
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { key: 'staff', label: `Staff Team (${staff.length})` },
          { key: 'tracking', label: `Live Tracking (${teamLocations.length})` },
        ]}
      />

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
        <Text style={commonStyles.cardTitle}>My Duty GPS Check</Text>
        <TouchableOpacity
          onPress={() => void handleSendPing()}
          disabled={pingBusy}
          style={commonStyles.primaryBtn}
        >
          {pingBusy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={commonStyles.primaryBtnText}>Send Live GPS Ping</Text>}
        </TouchableOpacity>
      </View>

      {tab === 'staff' ? (
        staff.length === 0 ? (
          <EmptyNotice title="No staff directory loaded" />
        ) : (
          staff.map((m) => (
            <View key={m.id} style={commonStyles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{m.profile.fullName}</Text>
                  <Text style={styles.sub}>
                    {m.role.name} • {m.profile.mobile}
                  </Text>
                </View>
                <StatusPill label={m.isActive ? 'ACTIVE' : 'INACTIVE'} tone={m.isActive ? 'emerald' : 'slate'} />
              </View>
            </View>
          ))
        )
      ) : teamLocations.length === 0 ? (
        <EmptyNotice title="No team GPS logs today" />
      ) : (
        teamLocations.map((t) => (
          <View key={t.memberId} style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{t.fullName}</Text>
                <Text style={styles.sub}>
                  {t.roleName} • {t.lastPingAt ? formatShortDate(t.lastPingAt) : 'No ping today'}
                </Text>
                {t.latitude !== null && t.longitude !== null && (
                  <Text style={styles.sub}>
                    GPS: {t.latitude.toFixed(5)}, {t.longitude.toFixed(5)}
                  </Text>
                )}
              </View>
              <StatusPill label={t.latitude ? 'LOCATED' : 'OFF DUTY'} tone={t.latitude ? 'sky' : 'slate'} />
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  name: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
});
