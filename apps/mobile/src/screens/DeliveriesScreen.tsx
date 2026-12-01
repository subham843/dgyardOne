import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { EmptyNotice, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';

interface DeliveryRow {
  id: string;
  deliveryNumber: string;
  status: string;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  remarks: string | null;
  salesInvoice: {
    invoiceNumber: string;
    totalAmount: number;
    dealer: { shopName: string; mobile: string };
  };
  assignedTo?: { profile: { fullName: string } } | null;
}

export function DeliveriesScreen({ online }: { online: boolean }) {
  const [rows, setRows] = useState<DeliveryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadDeliveries = useCallback(async () => {
    if (!online) return;
    setLoading(true);
    try {
      const data = await mobileApiFetch<DeliveryRow[]>('/deliveries');
      setRows(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load deliveries');
    } finally {
      setLoading(false);
    }
  }, [online]);

  useEffect(() => {
    void loadDeliveries();
  }, [loadDeliveries]);

  async function updateStatus(id: string, status: 'DISPATCHED' | 'IN_TRANSIT' | 'DELIVERED') {
    setError(null);
    setSuccess(null);
    try {
      await mobileApiFetch(`/deliveries/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setSuccess(`Delivery status updated to ${status}.`);
      await loadDeliveries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update delivery');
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

      {loading ? (
        <ActivityIndicator color={COLORS.primary} />
      ) : rows.length === 0 ? (
        <EmptyNotice
          title="No deliveries queued"
          subtitle={online ? 'Deliveries appear here once sales invoices are posted.' : 'Connect online to sync deliveries.'}
        />
      ) : (
        rows.map((d) => (
          <View key={d.id} style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.dlvNo}>
                  {d.deliveryNumber} • {d.salesInvoice.invoiceNumber}
                </Text>
                <Text style={styles.shop}>{d.salesInvoice.dealer.shopName}</Text>
                <Text style={styles.sub}>
                  {formatInr(d.salesInvoice.totalAmount)} • {d.assignedTo?.profile.fullName || 'Unassigned'}
                </Text>
                {d.deliveredAt ? (
                  <Text style={styles.sub}>Delivered: {formatShortDate(d.deliveredAt)}</Text>
                ) : null}
              </View>
              <StatusPill
                label={d.status}
                tone={
                  d.status === 'DELIVERED'
                    ? 'emerald'
                    : d.status === 'IN_TRANSIT' || d.status === 'DISPATCHED'
                      ? 'sky'
                      : 'amber'
                }
              />
            </View>

            {online && d.status !== 'DELIVERED' && d.status !== 'CANCELLED' && (
              <View style={styles.actions}>
                {d.status !== 'IN_TRANSIT' && (
                  <TouchableOpacity
                    onPress={() => void updateStatus(d.id, 'IN_TRANSIT')}
                    style={[styles.btn, { backgroundColor: COLORS.skySoft }]}
                  >
                    <Text style={[styles.btnTxt, { color: COLORS.sky }]}>Mark In Transit</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={() => void updateStatus(d.id, 'DELIVERED')}
                  style={[styles.btn, { backgroundColor: COLORS.emeraldSoft }]}
                >
                  <Text style={[styles.btnTxt, { color: COLORS.emerald }]}>Mark Delivered</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  dlvNo: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  shop: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  actions: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    flexDirection: 'row',
    gap: 8,
  },
  btn: { flex: 1, borderRadius: RADIUS.md, paddingVertical: 8, alignItems: 'center' },
  btnTxt: { fontSize: 12, fontWeight: '700' },
});
