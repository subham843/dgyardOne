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
import { PAYMENT_MODES, type PaymentMode } from '@dgyard/shared';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { mobileApiFetch } from '../lib/api';
import {
  enqueueOfflineAction,
  generateClientRequestId,
  getCachedDealers,
} from '../lib/offline-db';
import { isDeviceOnline } from '../lib/sync-engine';
import { COLORS, commonStyles } from '../lib/theme';
import type { CachedDealer } from '../lib/types';

interface CollectionRow {
  id: string;
  receiptNumber: string;
  paymentMode: PaymentMode;
  amount: number;
  paymentDate: string;
  status: string;
  dealer: { shopName: string };
}

export function CollectionsScreen({
  preselectedDealerId,
  onClearPreselect,
  onQueueUpdated,
}: {
  preselectedDealerId?: string | null;
  onClearPreselect?: () => void;
  onQueueUpdated: () => Promise<void>;
}) {
  const [dealers, setDealers] = useState<CachedDealer[]>([]);
  const [receipts, setReceipts] = useState<CollectionRow[]>([]);
  const [dealerId, setDealerId] = useState('');
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>('UPI');
  const [utrOrTxnId, setUtrOrTxnId] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [remarks, setRemarks] = useState('');

  const [pickerOpen, setPickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setDealers(await getCachedDealers());
    try {
      const online = await isDeviceOnline();
      if (!online) return;
      const rows = await mobileApiFetch<CollectionRow[]>('/collections');
      setReceipts(rows);
    } catch {
      // offline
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
        subtitle: `Due ₹${d.outstanding.toFixed(0)} • ${d.mobile}`,
        keywords: `${d.name} ${d.city ?? ''}`,
      })),
    [dealers],
  );

  const selectedDealer = dealers.find((d) => d.id === dealerId) ?? null;

  async function submitReceipt() {
    setError(null);
    setSuccess(null);
    const numAmt = Number(amount);
    if (!dealerId || !(numAmt > 0)) {
      setError('Select a Dealer and enter positive Amount.');
      return;
    }

    setSubmitting(true);
    const clientRequestId = generateClientRequestId('col');
    const payload = {
      dealerId,
      amount: numAmt,
      paymentMode: mode,
      utrOrTxnId: mode === 'UPI' || mode === 'BANK_TRANSFER' ? utrOrTxnId.trim() || undefined : undefined,
      chequeNumber: mode === 'CHEQUE' ? chequeNumber.trim() || undefined : undefined,
      bankName: mode === 'CHEQUE' ? bankName.trim() || undefined : undefined,
      remarks: remarks.trim() || undefined,
      clientRequestId,
    };

    try {
      const online = await isDeviceOnline();
      if (online) {
        try {
          const res = await mobileApiFetch<{ receiptNumber: string }>('/collections', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSuccess(`Receipt ${res.receiptNumber} recorded!`);
          await loadData();
        } catch {
          await enqueueOfflineAction('CREATE_COLLECTION', payload, clientRequestId);
          setSuccess('Saved collection receipt to Offline Queue.');
        }
      } else {
        await enqueueOfflineAction('CREATE_COLLECTION', payload, clientRequestId);
        setSuccess('Device offline: Collection saved in Sync Queue.');
      }
      setAmount('');
      setUtrOrTxnId('');
      setChequeNumber('');
      setBankName('');
      setRemarks('');
      await onQueueUpdated();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content} keyboardShouldPersistTaps="handled">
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

      <View style={commonStyles.card}>
        <Text style={commonStyles.cardTitle}>Record Dealer Collection</Text>

        <Text style={commonStyles.label}>Dealer / Shop *</Text>
        <TouchableOpacity onPress={() => setPickerOpen(true)} style={styles.pickerBtn}>
          <Text style={selectedDealer ? styles.pickerVal : styles.pickerPh}>
            {selectedDealer
              ? `${selectedDealer.shopName} (Due ₹${selectedDealer.outstanding.toFixed(0)})`
              : 'Tap to search Dealer...'}
          </Text>
        </TouchableOpacity>

        <Text style={[commonStyles.label, { marginTop: 10 }]}>Payment Mode</Text>
        <View style={styles.modes}>
          {PAYMENT_MODES.map((m) => (
            <TouchableOpacity
              key={m}
              onPress={() => setMode(m)}
              style={[styles.chip, mode === m && styles.chipActive]}
            >
              <Text style={[styles.chipText, mode === m && styles.chipTextActive]}>{m}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[commonStyles.label, { marginTop: 10 }]}>Amount ₹ *</Text>
        <TextInput
          keyboardType="numeric"
          value={amount}
          onChangeText={setAmount}
          placeholder="0.00"
          style={commonStyles.input}
        />

        {mode === 'UPI' || mode === 'BANK_TRANSFER' ? (
          <View style={{ marginTop: 10 }}>
            <Text style={commonStyles.label}>UTR / Transaction ID</Text>
            <TextInput
              value={utrOrTxnId}
              onChangeText={setUtrOrTxnId}
              placeholder="e.g. UTR123456"
              style={commonStyles.input}
            />
          </View>
        ) : null}

        {mode === 'CHEQUE' ? (
          <View style={{ marginTop: 10, gap: 8 }}>
            <TextInput
              value={chequeNumber}
              onChangeText={setChequeNumber}
              placeholder="Cheque Number"
              style={commonStyles.input}
            />
            <TextInput
              value={bankName}
              onChangeText={setBankName}
              placeholder="Bank Name"
              style={commonStyles.input}
            />
          </View>
        ) : null}

        <Text style={[commonStyles.label, { marginTop: 10 }]}>Remarks</Text>
        <TextInput
          value={remarks}
          onChangeText={setRemarks}
          placeholder="Optional note..."
          style={commonStyles.input}
        />

        <TouchableOpacity
          onPress={() => void submitReceipt()}
          disabled={submitting}
          style={[commonStyles.primaryBtn, { marginTop: 14, opacity: submitting ? 0.6 : 1 }]}
        >
          {submitting ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={commonStyles.primaryBtnText}>Save Collection Receipt</Text>
          )}
        </TouchableOpacity>
      </View>

      <View style={commonStyles.card}>
        <Text style={commonStyles.cardTitle}>Recent Collections</Text>
        {receipts.length === 0 ? (
          <Text style={styles.meta}>No receipts fetched (or offline).</Text>
        ) : (
          receipts.slice(0, 15).map((r) => (
            <View key={r.id} style={styles.row}>
              <View style={styles.rowBetween}>
                <Text style={{ fontWeight: '700', color: COLORS.text }}>{r.receiptNumber}</Text>
                <Text style={{ fontWeight: '800', color: COLORS.emerald }}>
                  ₹{r.amount.toFixed(2)}
                </Text>
              </View>
              <Text style={styles.meta}>
                {r.dealer.shopName} • {r.paymentMode} • {new Date(r.paymentDate).toLocaleDateString('en-IN')}
              </Text>
            </View>
          ))
        )}
      </View>

      <SearchPickerModal
        visible={pickerOpen}
        title="Select Dealer"
        placeholder="Search shop or mobile..."
        items={dealerItems}
        onClose={() => setPickerOpen(false)}
        onSelect={(it) => {
          setDealerId(it.id);
          setPickerOpen(false);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pickerBtn: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
  },
  pickerVal: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  pickerPh: { fontSize: 13, color: COLORS.muted },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: COLORS.bg,
  },
  chipActive: { backgroundColor: COLORS.emeraldSoft, borderColor: COLORS.emerald },
  chipText: { fontSize: 11, fontWeight: '600', color: COLORS.muted },
  chipTextActive: { color: COLORS.emerald },
  row: { borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingTop: 8, marginTop: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  meta: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
});
