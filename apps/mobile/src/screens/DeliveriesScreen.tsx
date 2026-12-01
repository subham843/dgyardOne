import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  DELIVERY_MODES,
  DELIVERY_STATUSES,
  PERMISSIONS,
  type DeliveryMode,
  type DeliveryStatus,
} from '@dgyard/shared';
import { EmptyNotice, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { COLORS, RADIUS, SHADOWS, commonStyles, formatInr } from '../lib/theme';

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
  remarks: string | null;
  dealer: {
    id: string;
    shopName: string;
    mobile: string;
  };
}

interface StaffOption {
  id: string;
  profile: { fullName: string };
}

const MODE_LABELS: Record<DeliveryMode, string> = {
  STAFF_DELIVERY: 'Staff Delivery',
  SELF_PICKUP: 'Self Pickup',
  TRANSPORT: 'Transport / LR',
};

export function DeliveriesScreen({
  online,
  permissions = [],
}: {
  online: boolean;
  permissions?: string[];
}) {
  const canManage = permissions.includes(PERMISSIONS.DELIVERY_MANAGE);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [loading, setLoading] = useState(true);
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

  const loadDeliveries = useCallback(async () => {
    if (!online) {
      setLoading(false);
      setError('Connect to internet to view live dispatch & delivery status.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [rows, stRows] = await Promise.all([
        mobileApiFetch<DeliveryRow[]>('/deliveries'),
        mobileApiFetch<StaffOption[]>('/staff').catch(() => []),
      ]);
      setDeliveries(Array.isArray(rows) ? rows : []);
      setStaff(Array.isArray(stRows) ? stRows : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load deliveries');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDeliveries();
  }, [loadDeliveries]);

  async function patchDelivery(
    id: string,
    patch: {
      deliveryMode?: DeliveryMode;
      assignedStaffId?: string | null;
      status?: DeliveryStatus;
      transportName?: string | null;
      trackingNumber?: string | null;
      receiverName?: string | null;
      remarks?: string | null;
    },
  ) {
    setError(null);
    try {
      await mobileApiFetch(`/deliveries/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadDeliveries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update delivery');
    }
  }

  function openAssignModal(d: DeliveryRow) {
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
      await patchDelivery(editing.id, {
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
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void loadDeliveries()} />
      }
    >
      {error && (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      )}

      {deliveries.length === 0 && !loading ? (
        <EmptyNotice
          title="No deliveries scheduled"
          subtitle="Sales invoice dispatches appear here."
        />
      ) : (
        deliveries.map((d) => {
          const mode = d.deliveryMode || 'STAFF_DELIVERY';
          const statusTone =
            d.status === 'DELIVERED'
              ? 'emerald'
              : d.status === 'FAILED' || d.status === 'RETURNED'
                ? 'rose'
                : d.status === 'OUT_FOR_DELIVERY' || d.status === 'DISPATCHED'
                  ? 'sky'
                  : 'amber';

          return (
            <View key={d.id} style={commonStyles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.dlvNo}>
                    {d.invoiceNumber} • {MODE_LABELS[mode]}
                  </Text>
                  <Text style={styles.shop}>{d.dealer.shopName}</Text>
                  <Text style={styles.sub}>
                    {formatInr(d.invoiceAmount)} •{' '}
                    {mode === 'STAFF_DELIVERY'
                      ? `Staff: ${d.assignedStaffName || 'Unassigned'}`
                      : mode === 'SELF_PICKUP'
                        ? `Pickup: ${d.receiverName || 'Customer Counter'}`
                        : `Transport: ${d.transportName || 'Courier'}${
                            d.trackingNumber ? ` (${d.trackingNumber})` : ''
                          }`}
                  </Text>
                  {d.remarks ? <Text style={styles.remarks}>{d.remarks}</Text> : null}
                </View>
                <StatusPill label={d.status.replaceAll('_', ' ')} tone={statusTone} />
              </View>

              {canManage && (
                <View style={styles.actions}>
                  <TouchableOpacity
                    onPress={() => openAssignModal(d)}
                    style={[styles.btn, { backgroundColor: COLORS.primarySoft }]}
                  >
                    <Text style={[styles.btnTxt, { color: COLORS.primary }]}>Assign / Mode</Text>
                  </TouchableOpacity>
                  {d.status !== 'OUT_FOR_DELIVERY' && d.status !== 'DELIVERED' && (
                    <TouchableOpacity
                      onPress={() => void patchDelivery(d.id, { status: 'OUT_FOR_DELIVERY' })}
                      style={[styles.btn, { backgroundColor: COLORS.skySoft }]}
                    >
                      <Text style={[styles.btnTxt, { color: COLORS.sky }]}>Out for Delivery</Text>
                    </TouchableOpacity>
                  )}
                  {d.status !== 'DELIVERED' && (
                    <TouchableOpacity
                      onPress={() => void patchDelivery(d.id, { status: 'DELIVERED' })}
                      style={[styles.btn, { backgroundColor: COLORS.emeraldSoft }]}
                    >
                      <Text style={[styles.btnTxt, { color: COLORS.emerald }]}>Delivered</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          );
        })
      )}

      <Modal
        visible={editing !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setEditing(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.modalTitle}>
                Dispatch Options • {editing?.invoiceNumber}
              </Text>
              <Text style={styles.modalSub}>
                {editing?.dealer.shopName} • {formatInr(editing?.invoiceAmount ?? 0)}
              </Text>

              <Text style={commonStyles.label}>Delivery Option</Text>
              <View style={styles.chipRow}>
                {DELIVERY_MODES.map((m) => (
                  <TouchableOpacity
                    key={m}
                    onPress={() => {
                      setModeDraft(m);
                      if (m === 'SELF_PICKUP') setStatusDraft('DELIVERED');
                      else if (m === 'TRANSPORT' && statusDraft === 'PENDING_DELIVERY') {
                        setStatusDraft('DISPATCHED');
                      }
                    }}
                    style={[styles.chip, modeDraft === m && styles.chipActive]}
                  >
                    <Text style={[styles.chipTxt, modeDraft === m && styles.chipTxtActive]}>
                      {MODE_LABELS[m]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {modeDraft === 'STAFF_DELIVERY' && (
                <>
                  <Text style={[commonStyles.label, { marginTop: 10 }]}>Assign Delivery Staff</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.chipRow}>
                      <TouchableOpacity
                        onPress={() => setStaffDraft('')}
                        style={[styles.chip, !staffDraft && styles.chipActive]}
                      >
                        <Text style={[styles.chipTxt, !staffDraft && styles.chipTxtActive]}>
                          Unassigned
                        </Text>
                      </TouchableOpacity>
                      {staff.map((st) => (
                        <TouchableOpacity
                          key={st.id}
                          onPress={() => {
                            setStaffDraft(st.id);
                            if (statusDraft === 'PENDING_DELIVERY') setStatusDraft('ASSIGNED');
                          }}
                          style={[styles.chip, staffDraft === st.id && styles.chipActive]}
                        >
                          <Text
                            style={[
                              styles.chipTxt,
                              staffDraft === st.id && styles.chipTxtActive,
                            ]}
                          >
                            {st.profile.fullName}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                </>
              )}

              {modeDraft === 'SELF_PICKUP' && (
                <>
                  <Text style={[commonStyles.label, { marginTop: 10 }]}>
                    Receiver / Customer Name
                  </Text>
                  <TextInput
                    value={receiverDraft}
                    onChangeText={setReceiverDraft}
                    placeholder="Customer pickup name"
                    style={commonStyles.input}
                  />
                </>
              )}

              {modeDraft === 'TRANSPORT' && (
                <View style={{ marginTop: 10, gap: 8 }}>
                  <View>
                    <Text style={commonStyles.label}>Transporter / Courier</Text>
                    <TextInput
                      value={transportDraft}
                      onChangeText={setTransportDraft}
                      placeholder="e.g. VRL / DTDC / Auto"
                      style={commonStyles.input}
                    />
                  </View>
                  <View>
                    <Text style={commonStyles.label}>LR / Tracking Number</Text>
                    <TextInput
                      value={trackingDraft}
                      onChangeText={setTrackingDraft}
                      placeholder="Optional tracking number"
                      style={commonStyles.input}
                    />
                  </View>
                </View>
              )}

              <Text style={[commonStyles.label, { marginTop: 10 }]}>Delivery Status</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.chipRow}>
                  {DELIVERY_STATUSES.map((s) => (
                    <TouchableOpacity
                      key={s}
                      onPress={() => setStatusDraft(s)}
                      style={[styles.chip, statusDraft === s && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, statusDraft === s && styles.chipTxtActive]}>
                        {s.replaceAll('_', ' ')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>

              <Text style={[commonStyles.label, { marginTop: 10 }]}>Remarks</Text>
              <TextInput
                value={remarksDraft}
                onChangeText={setRemarksDraft}
                placeholder="Optional dispatch note..."
                style={commonStyles.input}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  onPress={() => setEditing(null)}
                  style={[commonStyles.outlineBtn, { flex: 1 }]}
                >
                  <Text style={commonStyles.outlineBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void saveModal()}
                  disabled={saving}
                  style={[commonStyles.primaryBtn, { flex: 1 }]}
                >
                  {saving ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={commonStyles.primaryBtnText}>Save Dispatch</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  dlvNo: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  shop: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  remarks: { fontSize: 11, color: COLORS.textSecondary, fontStyle: 'italic', marginTop: 3 },
  actions: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    flexDirection: 'row',
    gap: 8,
  },
  btn: { flex: 1, borderRadius: RADIUS.md, paddingVertical: 8, alignItems: 'center' },
  btnTxt: { fontSize: 11, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    maxHeight: '86%',
    ...SHADOWS.floating,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  modalSub: { fontSize: 12, color: COLORS.muted, marginTop: 2, marginBottom: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: COLORS.bg,
  },
  chipActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  chipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.muted },
  chipTxtActive: { color: COLORS.primary },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 16, paddingBottom: 8 },
});
