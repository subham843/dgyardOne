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
import { PERMISSIONS } from '@dgyard/shared';
import {
  EmptyNotice,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { QuickPartyModal } from '../components/QuickMasterModals';
import { mobileApiFetch } from '../lib/api';
import {
  enqueueOfflineAction,
  generateClientRequestId,
  getCachedDealers,
} from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';
import type { CachedDealer } from '../lib/types';

type ModeType = 'CASH' | 'UPI' | 'CHEQUE' | 'NEFT_RTGS';

interface UnpaidInvoice {
  id: string;
  invoiceNumber: string;
  balanceAmount: number;
}

interface CollectionRow {
  id: string;
  receiptNumber: string;
  paymentDate: string;
  paymentMode: string;
  amount: number;
  dealer: { shopName: string };
}

export function CollectionsScreen({
  online,
  permissions = [],
  onQueueUpdated,
}: {
  online: boolean;
  permissions?: string[];
  onQueueUpdated: () => Promise<void>;
}) {
  const canCreate = permissions.includes(PERMISSIONS.COLLECTIONS_CREATE);
  const canAddParty = permissions.includes(PERMISSIONS.DEALERS_MANAGE);
  const [quickPartyInitial, setQuickPartyInitial] = useState<string | null>(null);
  const [tab, setTab] = useState<'create' | 'list'>(canCreate ? 'create' : 'list');
  const [dealers, setDealers] = useState<CachedDealer[]>([]);
  const [receipts, setReceipts] = useState<CollectionRow[]>([]);
  const [unpaidInvoices, setUnpaidInvoices] = useState<UnpaidInvoice[]>([]);

  const [dealerId, setDealerId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [mode, setMode] = useState<ModeType>('CASH');
  const [amount, setAmount] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [chequeBank, setChequeBank] = useState('');
  const [chequeDate, setChequeDate] = useState(new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const cached = await getCachedDealers();
    setDealers(cached);
    if (!online) return;
    try {
      const rows = await mobileApiFetch<CollectionRow[]>('/collections');
      setReceipts(rows);
    } catch {
      // ignore if offline
    }
  }, [online]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!dealerId || !online) {
      setUnpaidInvoices([]);
      return;
    }
    void mobileApiFetch<Array<UnpaidInvoice & { balanceAmount: number }>>(
      `/sales/invoices?dealerId=${dealerId}`,
    )
      .then((list) => setUnpaidInvoices(list.filter((i) => i.balanceAmount > 0)))
      .catch(() => setUnpaidInvoices([]));
  }, [dealerId, online]);

  const selectedDealer = dealers.find((d) => d.id === dealerId);

  const pickerItems: PickerItem[] = useMemo(
    () =>
      dealers.map((d) => ({
        id: d.id,
        title: d.shopName,
        subtitle: `${d.name} • Due: ${formatInr(d.outstanding)}`,
        keywords: `${d.mobile} ${d.city ?? ''}`,
      })),
    [dealers],
  );

  async function handleSubmit() {
    setError(null);
    setSuccess(null);
    if (!dealerId) {
      setError('Select a dealer first.');
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid collection amount.');
      return;
    }
    if (mode === 'CHEQUE' && (!chequeNumber.trim() || !chequeBank.trim())) {
      setError('Enter Cheque number and Bank name.');
      return;
    }

    const clientRequestId = generateClientRequestId('col');
    const payload = {
      dealerId,
      paymentDate: new Date().toISOString().slice(0, 10),
      paymentMode: mode,
      amount: amt,
      referenceNo: referenceNumber.trim() || undefined,
      remarks: remarks.trim() || undefined,
      allocations: invoiceId ? [{ invoiceId, allocatedAmount: amt }] : undefined,
      ...(mode === 'CHEQUE'
        ? {
            chequeNumber: chequeNumber.trim(),
            chequeBankName: chequeBank.trim(),
            chequeDate,
          }
        : {}),
      clientRequestId,
    };

    setSubmitting(true);
    try {
      if (online) {
        try {
          const res = await mobileApiFetch<{ receiptNumber: string }>('/collections', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSuccess(`Receipt ${res.receiptNumber} recorded and dealer balance updated.`);
          await loadAll();
        } catch (err) {
          await enqueueOfflineAction('CREATE_COLLECTION', payload, clientRequestId);
          setSuccess(
            `Collection queued offline (${err instanceof Error ? err.message : 'Network error'}).`,
          );
        }
      } else {
        await enqueueOfflineAction('CREATE_COLLECTION', payload, clientRequestId);
        setSuccess('Device offline: Collection saved in SQLite Sync Queue.');
      }
      setAmount('');
      setReferenceNumber('');
      setChequeNumber('');
      setChequeBank('');
      setRemarks('');
      setInvoiceId('');
      await onQueueUpdated();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {canCreate && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'create', label: '+ Collect Payment' },
            { key: 'list', label: `Receipts (${receipts.length})` },
          ]}
        />
      )}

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

      {canCreate && tab === 'create' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Record Customer / Dealer Payment</Text>

          <View style={styles.rowBetween}>
            <Text style={commonStyles.label}>Customer / Dealer *</Text>
            {canAddParty && (
              <TouchableOpacity onPress={() => setQuickPartyInitial('')}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.primary }}>+ New Party</Text>
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            onPress={() => setPickerOpen(true)}
            style={[commonStyles.input, { marginBottom: 12 }]}
          >
            <Text style={{ color: selectedDealer ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
              {selectedDealer
                ? `${selectedDealer.shopName} (Due: ${formatInr(selectedDealer.outstanding)})`
                : 'Select Customer / Dealer...'}
            </Text>
          </TouchableOpacity>

          {unpaidInvoices.length > 0 && (
            <View style={{ marginBottom: 12 }}>
              <Text style={commonStyles.label}>Allocate to Unpaid Invoice (Optional)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {unpaidInvoices.map((inv) => {
                    const active = invoiceId === inv.id;
                    return (
                      <TouchableOpacity
                        key={inv.id}
                        onPress={() => {
                          setInvoiceId(active ? '' : inv.id);
                          if (!active && !amount) setAmount(String(inv.balanceAmount));
                        }}
                        style={[styles.invChip, active && styles.invChipActive]}
                      >
                        <Text style={[styles.invChipTxt, active && styles.invChipTxtActive]}>
                          {inv.invoiceNumber} ({formatInr(inv.balanceAmount)})
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          )}

          <Text style={commonStyles.label}>Payment Mode</Text>
          <SegmentedControl
            value={mode}
            onChange={setMode}
            options={[
              { key: 'CASH', label: 'Cash' },
              { key: 'UPI', label: 'UPI' },
              { key: 'CHEQUE', label: 'Cheque' },
              { key: 'NEFT_RTGS', label: 'NEFT/Bank' },
            ]}
          />

          <Text style={[commonStyles.label, { marginTop: 12 }]}>Amount Received (₹) *</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="numeric"
            placeholder="0.00"
            style={[commonStyles.input, { marginBottom: 10 }]}
          />

          {(mode === 'UPI' || mode === 'NEFT_RTGS') && (
            <View style={{ marginBottom: 10 }}>
              <Text style={commonStyles.label}>UTR / Reference No.</Text>
              <TextInput
                value={referenceNumber}
                onChangeText={setReferenceNumber}
                placeholder="Transaction reference ID..."
                style={commonStyles.input}
              />
            </View>
          )}

          {mode === 'CHEQUE' && (
            <View style={{ gap: 10, marginBottom: 10 }}>
              <TextInput
                value={chequeNumber}
                onChangeText={setChequeNumber}
                placeholder="Cheque Number"
                style={commonStyles.input}
              />
              <TextInput
                value={chequeBank}
                onChangeText={setChequeBank}
                placeholder="Bank Name"
                style={commonStyles.input}
              />
              <TextInput
                value={chequeDate}
                onChangeText={setChequeDate}
                placeholder="Cheque Date (YYYY-MM-DD)"
                style={commonStyles.input}
              />
            </View>
          )}

          <Text style={commonStyles.label}>Remarks</Text>
          <TextInput
            value={remarks}
            onChangeText={setRemarks}
            placeholder="Payment note..."
            style={commonStyles.input}
          />

          <TouchableOpacity
            onPress={() => void handleSubmit()}
            disabled={submitting}
            style={[commonStyles.primaryBtn, { marginTop: 14 }]}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>
                {online ? 'Record Receipt' : 'Save Receipt Offline'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {tab === 'list' && (
        <View style={{ gap: 10 }}>
          {receipts.length === 0 ? (
            <EmptyNotice title="No payment receipts loaded" />
          ) : (
            receipts.map((r) => (
              <View key={r.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.recNo}>{r.receiptNumber}</Text>
                    <Text style={styles.shop}>{r.dealer.shopName}</Text>
                    <Text style={styles.sub}>{formatShortDate(r.paymentDate)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.amt}>{formatInr(r.amount)}</Text>
                    <StatusPill label={r.paymentMode} tone="emerald" />
                  </View>
                </View>
              </View>
            ))
          )}
        </View>
      )}

      <SearchPickerModal
        visible={pickerOpen}
        title="Select Customer / Dealer"
        placeholder="Search shop name or mobile..."
        items={pickerItems}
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
          setInvoiceId('');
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
          setInvoiceId('');
          setQuickPartyInitial(null);
          setSuccess(`Party "${created.shopName}" created & selected.`);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  invChip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
    backgroundColor: COLORS.card,
  },
  invChipActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  invChipTxt: { fontSize: 11, fontWeight: '600', color: COLORS.muted },
  invChipTxtActive: { color: COLORS.primary, fontWeight: '700' },
  recNo: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  shop: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  amt: { fontSize: 15, fontWeight: '800', color: COLORS.emerald },
});
