import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { PERMISSIONS } from '@dgyard/shared';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { QuickPartyModal } from '../components/QuickMasterModals';
import { mobileApiFetch } from '../lib/api';
import { requestForegroundLocationWithDisclosure } from '../lib/location-permission';
import { enqueueOfflineAction, getCachedDealers } from '../lib/offline-db';
import { isDeviceOnline } from '../lib/sync-engine';
import { COLORS, commonStyles } from '../lib/theme';
import type { CachedDealer } from '../lib/types';

interface VisitRow {
  id: string;
  status: string;
  checkInAt: string;
  checkOutAt: string | null;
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

export function VisitsScreen({
  online = true,
  permissions = [],
  preselectedDealerId,
  onClearPreselect,
  onQueueUpdated,
}: {
  online?: boolean;
  permissions?: string[];
  preselectedDealerId?: string | null;
  onClearPreselect?: () => void;
  onQueueUpdated: () => Promise<void>;
}) {
  const canAddParty = permissions.includes(PERMISSIONS.DEALERS_MANAGE);
  const [quickPartyInitial, setQuickPartyInitial] = useState<string | null>(null);
  const [dealers, setDealers] = useState<CachedDealer[]>([]);
  const [dealerId, setDealerId] = useState('');
  const [note, setNote] = useState('');
  const [endNote, setEndNote] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lockingLocation, setLockingLocation] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const d = await getCachedDealers();
    setDealers(d);
    try {
      const online = await isDeviceOnline();
      if (!online) return;
      const rows = await mobileApiFetch<VisitRow[]>('/visits');
      setVisits(rows);
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (preselectedDealerId) {
      setDealerId(preselectedDealerId);
      onClearPreselect?.();
    }
  }, [preselectedDealerId, onClearPreselect]);

  const dealerItems: PickerItem[] = useMemo(
    () =>
      dealers.map((d) => ({
        id: d.id,
        title: d.shopName,
        subtitle: `${d.mobile} • Due ₹${d.outstanding.toFixed(0)}`,
        keywords: `${d.name} ${d.city ?? ''}`,
      })),
    [dealers],
  );

  const selectedDealer = dealers.find((d) => d.id === dealerId) ?? null;
  const activeVisit = visits.find((v) => v.status === 'IN_PROGRESS') ?? null;
  const activeVisitLocked = Boolean(
    activeVisit?.dealer.primaryAddress?.isLocationLocked ||
      dealers.find((d) => d.id === activeVisit?.dealer.id)?.isLocationLocked,
  );

  async function handleLockDealerLocation(targetDealerId: string, shopName: string) {
    setError(null);
    setSuccess(null);
    setLockingLocation(true);
    try {
      const online = await isDeviceOnline();
      if (!online) {
        setError('Connect to internet to lock dealer shop location.');
        return;
      }
      const coords = await captureCoords();
      if (coords.latitude == null || coords.longitude == null) {
        setError('Unable to read GPS location. Check phone location settings.');
        return;
      }
      await mobileApiFetch(`/dealers/${targetDealerId}/lock-location`, {
        method: 'POST',
        body: JSON.stringify({
          latitude: Number(coords.latitude.toFixed(6)),
          longitude: Number(coords.longitude.toFixed(6)),
        }),
      });
      setSuccess(`Shop GPS location locked for "${shopName}".`);
      setDealers((prev) =>
        prev.map((d) =>
          d.id === targetDealerId
            ? {
                ...d,
                latitude: Number(coords.latitude!.toFixed(6)),
                longitude: Number(coords.longitude!.toFixed(6)),
                isLocationLocked: true,
              }
            : d,
        ),
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to lock dealer location');
    } finally {
      setLockingLocation(false);
    }
  }

  async function captureCoords(): Promise<{ latitude?: number; longitude?: number }> {
    try {
      const granted = await requestForegroundLocationWithDisclosure(
        'to verify field visit Check-In and Check-Out coordinates at customer locations',
      );
      if (!granted) return {};
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
    } catch {
      return {};
    }
  }

  async function handleStartVisit() {
    if (!dealerId) {
      setError('Select a Dealer first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const coords = await captureCoords();
      const payload = {
        dealerId,
        ...coords,
        note: note.trim() || undefined,
      };
      const online = await isDeviceOnline();
      if (online) {
        try {
          await mobileApiFetch('/visits/start', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSuccess('Dealer visit checked in.');
          await loadData();
        } catch {
          await enqueueOfflineAction('START_VISIT', payload);
          setSuccess('Visit check-in queued offline.');
        }
      } else {
        await enqueueOfflineAction('START_VISIT', payload);
        setSuccess('Device offline: Visit check-in queued.');
      }
      setNote('');
      await onQueueUpdated();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEndVisit(visitId: string) {
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const payload = {
        visitId,
        note: endNote.trim() || undefined,
        nextFollowUpAt: followUpDate.trim() || undefined,
      };
      const online = await isDeviceOnline();
      if (online) {
        await mobileApiFetch(`/visits/${visitId}/end`, {
          method: 'POST',
          body: JSON.stringify({
            note: payload.note,
            nextFollowUpAt: payload.nextFollowUpAt,
          }),
        });
        setSuccess('Visit completed.');
        await loadData();
      } else {
        await enqueueOfflineAction('END_VISIT', payload);
        setSuccess('Visit completion queued offline.');
      }
      setEndNote('');
      setFollowUpDate('');
      await onQueueUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to end visit');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {error ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      ) : null}
      {success ? (
        <View style={commonStyles.successBanner}>
          <Text style={commonStyles.successText}>{success}</Text>
        </View>
      ) : null}

      {activeVisit ? (
        <View style={[commonStyles.card, styles.activeCard]}>
          <Text style={[commonStyles.label, { color: COLORS.amber }]}>ACTIVE SHOP VISIT</Text>
          <Text style={styles.activeShop}>{activeVisit.dealer.shopName}</Text>
          <Text style={styles.meta}>
            Checked in: {new Date(activeVisit.checkInAt).toLocaleTimeString('en-IN')}
          </Text>
          {activeVisitLocked ? (
            <View style={{ marginTop: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#DCFCE7', alignSelf: 'flex-start' }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#166534' }}>
                Shop GPS Location Locked
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              onPress={() =>
                void handleLockDealerLocation(
                  activeVisit.dealer.id,
                  activeVisit.dealer.shopName,
                )
              }
              disabled={lockingLocation}
              style={[
                commonStyles.outlineBtn,
                { marginTop: 10, borderColor: '#0F766E', backgroundColor: '#F0FDFA' },
              ]}
            >
              {lockingLocation ? (
                <ActivityIndicator color="#0F766E" />
              ) : (
                <Text style={[commonStyles.outlineBtnText, { color: '#0F766E' }]}>
                  Lock Dealer Shop Location (GPS)
                </Text>
              )}
            </TouchableOpacity>
          )}
          <Text style={[commonStyles.label, { marginTop: 10 }]}>Closing Remarks</Text>
          <TextInput
            value={endNote}
            onChangeText={setEndNote}
            placeholder="Outcome / feedback..."
            style={commonStyles.input}
          />
          <Text style={[commonStyles.label, { marginTop: 8 }]}>Next Follow-Up (YYYY-MM-DD)</Text>
          <TextInput
            value={followUpDate}
            onChangeText={setFollowUpDate}
            placeholder="Optional e.g. 2026-12-05"
            style={commonStyles.input}
          />
          <TouchableOpacity
            onPress={() => void handleEndVisit(activeVisit.id)}
            disabled={submitting}
            style={[commonStyles.primaryBtn, { marginTop: 12, backgroundColor: COLORS.emerald }]}
          >
            <Text style={commonStyles.primaryBtnText}>End Visit</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Start New Shop Visit</Text>
          <Text style={commonStyles.label}>Dealer / Shop *</Text>
          <TouchableOpacity onPress={() => setPickerOpen(true)} style={styles.pickerBtn}>
            <Text style={selectedDealer ? styles.pickerValue : styles.pickerPlaceholder}>
              {selectedDealer ? selectedDealer.shopName : 'Tap to search Dealer...'}
            </Text>
          </TouchableOpacity>
          {selectedDealer && (
            <View style={{ marginTop: 8 }}>
              {selectedDealer.isLocationLocked ? (
                <View style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#DCFCE7', alignSelf: 'flex-start' }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#166534' }}>
                    Shop GPS Locked
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={() =>
                    void handleLockDealerLocation(selectedDealer.id, selectedDealer.shopName)
                  }
                  disabled={lockingLocation}
                  style={[
                    commonStyles.outlineBtn,
                    { borderColor: '#0F766E', backgroundColor: '#F0FDFA' },
                  ]}
                >
                  <Text style={[commonStyles.outlineBtnText, { color: '#0F766E' }]}>
                    {lockingLocation ? 'Locking GPS...' : 'Lock Dealer Shop Location (GPS)'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          <Text style={[commonStyles.label, { marginTop: 10 }]}>Visit Note</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Stock pitch, collection follow-up..."
            style={commonStyles.input}
          />

          <TouchableOpacity
            onPress={() => void handleStartVisit()}
            disabled={submitting}
            style={[commonStyles.primaryBtn, { marginTop: 12 }]}
          >
            {submitting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>Check-In Visit (GPS)</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      <View style={commonStyles.card}>
        <Text style={commonStyles.cardTitle}>Recent Dealer Visits</Text>
        {visits.length === 0 ? (
          <Text style={styles.meta}>No online visits loaded yet.</Text>
        ) : (
          visits.slice(0, 15).map((v) => (
            <View key={v.id} style={styles.visitRow}>
              <View style={styles.rowBetween}>
                <Text style={{ fontWeight: '700', color: COLORS.text }}>{v.dealer.shopName}</Text>
                <Text style={styles.status}>{v.status}</Text>
              </View>
              <Text style={styles.meta}>
                In: {new Date(v.checkInAt).toLocaleString('en-IN')}
                {v.checkOutAt
                  ? ` • Out: ${new Date(v.checkOutAt).toLocaleTimeString('en-IN')}`
                  : ''}
              </Text>
              {v.notes[0] ? (
                <Text style={{ fontSize: 12, color: COLORS.text, marginTop: 3 }}>
                  Note: {v.notes[0].note}
                </Text>
              ) : null}
            </View>
          ))
        )}
      </View>

      <SearchPickerModal
        visible={pickerOpen}
        title="Select Dealer for Visit"
        placeholder="Search shop or mobile..."
        items={dealerItems}
        addNewLabel={canAddParty ? '+ New Party' : undefined}
        onAddNew={
          canAddParty
            ? (q) => {
                setPickerOpen(false);
                setQuickPartyInitial(q);
              }
            : undefined
        }
        onClose={() => setPickerOpen(false)}
        onSelect={(item) => {
          setDealerId(item.id);
          setPickerOpen(false);
        }}
      />

      <QuickPartyModal
        visible={quickPartyInitial !== null}
        online={online}
        initialName={quickPartyInitial ?? ''}
        onClose={() => setQuickPartyInitial(null)}
        onCreated={(created) => {
          setDealers((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
          setDealerId(created.id);
          setQuickPartyInitial(null);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  activeCard: { backgroundColor: COLORS.amberSoft, borderColor: '#fde68a' },
  activeShop: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  pickerBtn: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
  },
  pickerValue: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  pickerPlaceholder: { fontSize: 13, color: COLORS.muted },
  visitRow: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 8,
    marginTop: 8,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  meta: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  status: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
});
