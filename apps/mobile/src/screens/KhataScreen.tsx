import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { PAYMENT_MODES, PERMISSIONS, hasAnyPermission, type PaymentMode } from '@dgyard/shared';
import { EmptyNotice, IosSearchBar, SegmentedControl, StatusPill } from '../components/IosUi';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { QuickPartyModal, QuickSupplierModal } from '../components/QuickMasterModals';
import { mobileApiFetch } from '../lib/api';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';

type KhataTab = 'receivable' | 'payable' | 'entries';

interface KhataDealerRow {
  id: string;
  name: string;
  shopName: string;
  mobile: string;
  netBalance: number;
  overdueAmount: number;
  maxOverdueDays: number;
}

interface KhataSupplierRow {
  id: string;
  name: string;
  mobile: string;
  netPayable: number;
}

interface KhataEntryRow {
  id: string;
  partyType: 'DEALER' | 'SUPPLIER';
  entryType: 'GAVE' | 'GOT';
  amount: number;
  entryDate: string;
  paymentMode: PaymentMode;
  note: string | null;
  dealer?: { shopName: string; name: string } | null;
  supplier?: { name: string } | null;
}

interface KhataSummaryRes {
  totals: { youWillGet: number; youWillGive: number };
  dealers: KhataDealerRow[];
  suppliers: KhataSupplierRow[];
  entries: KhataEntryRow[];
}

export function KhataScreen({
  online,
  permissions = [],
}: {
  online: boolean;
  permissions?: string[];
}) {
  const canCreate = hasAnyPermission(permissions, [
    PERMISSIONS.COLLECTIONS_CREATE,
    PERMISSIONS.ACCOUNTING_MANAGE,
  ]);
  const canViewPayablesOrJournal = hasAnyPermission(permissions, [
    PERMISSIONS.SUPPLIERS_VIEW,
    PERMISSIONS.ACCOUNTING_VIEW,
  ]);
  const canAddDealer = permissions.includes(PERMISSIONS.DEALERS_MANAGE);
  const canAddSupplier = permissions.includes(PERMISSIONS.SUPPLIERS_MANAGE);
  const [quickDealerInitial, setQuickDealerInitial] = useState<string | null>(null);
  const [quickSupInitial, setQuickSupInitial] = useState<string | null>(null);

  const [tab, setTab] = useState<KhataTab>('receivable');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [summary, setSummary] = useState<KhataSummaryRes | null>(null);

  const [entryModal, setEntryModal] = useState(false);
  const [partyType, setPartyType] = useState<'DEALER' | 'SUPPLIER'>('DEALER');
  const [partyId, setPartyId] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [entryType, setEntryType] = useState<'GAVE' | 'GOT'>('GOT');
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [note, setNote] = useState('');

  const loadData = useCallback(async () => {
    if (!online) {
      setError('Connect to internet to refresh live party ledger balances.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await mobileApiFetch<KhataSummaryRes>('/khata/summary');
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Khata Book');
    } finally {
      setLoading(false);
    }
  }, [online]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const dealersFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = summary?.dealers ?? [];
    if (!q) return list;
    return list.filter((d) =>
      `${d.shopName} ${d.name} ${d.mobile}`.toLowerCase().includes(q),
    );
  }, [summary?.dealers, search]);

  const suppliersFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = summary?.suppliers ?? [];
    if (!q) return list;
    return list.filter((s) => `${s.name} ${s.mobile}`.toLowerCase().includes(q));
  }, [summary?.suppliers, search]);

  const pickerItems: PickerItem[] = useMemo(() => {
    if (partyType === 'DEALER') {
      return (summary?.dealers ?? []).map((d) => ({
        id: d.id,
        title: d.shopName || d.name,
        subtitle: `${d.mobile} • Bal: ${formatInr(d.netBalance)}`,
      }));
    }
    return (summary?.suppliers ?? []).map((s) => ({
      id: s.id,
      title: s.name,
      subtitle: `${s.mobile} • Payable: ${formatInr(s.netPayable)}`,
    }));
  }, [partyType, summary]);

  const selectedPartyLabel = useMemo(() => {
    if (!partyId) return partyType === 'DEALER' ? 'Select Customer / Dealer...' : 'Select Supplier...';
    if (partyType === 'DEALER') {
      const d = summary?.dealers.find((x) => x.id === partyId);
      return d ? d.shopName || d.name : 'Selected Party';
    }
    const s = summary?.suppliers.find((x) => x.id === partyId);
    return s ? s.name : 'Selected Supplier';
  }, [partyId, partyType, summary]);

  async function handleSaveEntry() {
    setError(null);
    setSuccess(null);
    const numAmt = Number(amount);
    if (!partyId || !(numAmt > 0)) {
      setError('Select a party and enter a positive amount.');
      return;
    }
    setBusyId('save');
    try {
      await mobileApiFetch('/khata/entries', {
        method: 'POST',
        body: JSON.stringify({
          partyType,
          dealerId: partyType === 'DEALER' ? partyId : undefined,
          supplierId: partyType === 'SUPPLIER' ? partyId : undefined,
          entryType,
          amount: numAmt,
          paymentMode,
          note: note.trim() || undefined,
        }),
      });
      setEntryModal(false);
      setAmount('');
      setNote('');
      setSuccess(`Ledger ${entryType === 'GAVE' ? 'You Gave' : 'You Got'} entry recorded.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save entry');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSendReminder(dealer: KhataDealerRow) {
    setBusyId(dealer.id);
    setError(null);
    try {
      const res = await mobileApiFetch<{
        whatsappUrl: string;
        cloudApiSent?: boolean;
      }>('/khata/reminders/send', {
        method: 'POST',
        body: JSON.stringify({
          dealerId: dealer.id,
          channel: 'WHATSAPP',
        }),
      });
      if (res.cloudApiSent) {
        setSuccess(`WhatsApp Cloud reminder sent to ${dealer.shopName}.`);
      } else if (res.whatsappUrl) {
        await Linking.openURL(res.whatsappUrl);
        setSuccess(`Reminder logged for ${dealer.shopName}.`);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reminder');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void loadData()} />}
    >
      <View style={styles.heroRow}>
        <View style={[styles.heroCard, { backgroundColor: COLORS.emeraldSoft, borderColor: '#A7F3D0' }]}>
          <Text style={styles.heroLbl}>You Will Get</Text>
          <Text style={[styles.heroVal, { color: COLORS.emerald }]}>
            {formatInr(summary?.totals.youWillGet ?? 0)}
          </Text>
        </View>
        {canViewPayablesOrJournal && (
          <View style={[styles.heroCard, { backgroundColor: COLORS.roseSoft, borderColor: '#FECDD3' }]}>
            <Text style={styles.heroLbl}>You Will Give</Text>
            <Text style={[styles.heroVal, { color: COLORS.rose }]}>
              {formatInr(summary?.totals.youWillGive ?? 0)}
            </Text>
          </View>
        )}
      </View>

      {canCreate && online && (
        <TouchableOpacity
          onPress={() => setEntryModal(true)}
          style={commonStyles.primaryBtn}
        >
          <Text style={commonStyles.primaryBtnText}>+ Record You Gave / You Got</Text>
        </TouchableOpacity>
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

      {canViewPayablesOrJournal && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'receivable', label: `Customers (${dealersFiltered.length})` },
            { key: 'payable', label: `Suppliers (${suppliersFiltered.length})` },
            { key: 'entries', label: `Journal (${summary?.entries.length ?? 0})` },
          ]}
        />
      )}

      {tab !== 'entries' && (
        <IosSearchBar
          value={search}
          onChangeText={setSearch}
          placeholder="Search party name or mobile..."
        />
      )}

      {tab === 'receivable' &&
        (dealersFiltered.length === 0 ? (
          <EmptyNotice title="No customers in ledger" subtitle="Sync online or add a customer." />
        ) : (
          dealersFiltered.map((d) => (
            <View key={d.id} style={commonStyles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.partyName}>{d.shopName || d.name}</Text>
                  <Text style={styles.partySub}>{d.mobile}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    style={[
                      styles.balText,
                      { color: d.netBalance >= 0 ? COLORS.emerald : COLORS.rose },
                    ]}
                  >
                    {formatInr(Math.abs(d.netBalance))}
                  </Text>
                  <Text style={styles.balSub}>
                    {d.netBalance >= 0 ? 'To Receive' : 'Advance Credit'}
                  </Text>
                </View>
              </View>
              {d.overdueAmount > 0 && (
                <View style={[styles.rowBetween, { marginTop: 10 }]}>
                  <StatusPill
                    label={`Overdue ${formatInr(d.overdueAmount)} (${d.maxOverdueDays}d)`}
                    tone="rose"
                  />
                  {online && (
                    <TouchableOpacity
                      onPress={() => void handleSendReminder(d)}
                      disabled={busyId === d.id}
                      style={styles.waBtn}
                    >
                      {busyId === d.id ? (
                        <ActivityIndicator size="small" color={COLORS.emerald} />
                      ) : (
                        <Text style={styles.waBtnText}>Remind on WhatsApp</Text>
                      )}
                    </TouchableOpacity>
                  )}
                </View>
              )}
              {d.overdueAmount <= 0 && d.netBalance > 0 && online && (
                <View style={{ marginTop: 10, alignItems: 'flex-end' }}>
                  <TouchableOpacity
                    onPress={() => void handleSendReminder(d)}
                    disabled={busyId === d.id}
                    style={styles.waBtn}
                  >
                    <Text style={styles.waBtnText}>Send Payment Link</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))
        ))}

      {tab === 'payable' &&
        (suppliersFiltered.length === 0 ? (
          <EmptyNotice title="No suppliers in ledger" subtitle="Add suppliers or refresh." />
        ) : (
          suppliersFiltered.map((s) => (
            <View key={s.id} style={commonStyles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.partyName}>{s.name}</Text>
                  <Text style={styles.partySub}>{s.mobile}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.balText, { color: COLORS.rose }]}>
                    {formatInr(Math.abs(s.netPayable))}
                  </Text>
                  <Text style={styles.balSub}>
                    {s.netPayable >= 0 ? 'You Will Give' : 'Advance Paid'}
                  </Text>
                </View>
              </View>
            </View>
          ))
        ))}

      {tab === 'entries' &&
        ((summary?.entries ?? []).length === 0 ? (
          <EmptyNotice title="No ledger entries" subtitle="Record money given or received." />
        ) : (
          (summary?.entries ?? []).map((e) => (
            <View key={e.id} style={commonStyles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.partyName}>
                    {e.dealer?.shopName || e.dealer?.name || e.supplier?.name || 'Party'}
                  </Text>
                  <Text style={styles.partySub}>
                    {formatShortDate(e.entryDate)} • {e.paymentMode}
                    {e.note ? ` • ${e.note}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text
                    style={[
                      styles.balText,
                      { color: e.entryType === 'GOT' ? COLORS.emerald : COLORS.rose },
                    ]}
                  >
                    {formatInr(e.amount)}
                  </Text>
                  <StatusPill
                    label={e.entryType === 'GOT' ? 'YOU GOT' : 'YOU GAVE'}
                    tone={e.entryType === 'GOT' ? 'emerald' : 'rose'}
                  />
                </View>
              </View>
            </View>
          ))
        ))}

      <Modal visible={entryModal} transparent animationType="none" onRequestClose={() => setEntryModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={[styles.rowBetween, { marginBottom: 12 }]}>
              <Text style={commonStyles.cardTitle}>New Ledger Entry</Text>
              <TouchableOpacity onPress={() => setEntryModal(false)}>
                <Text style={{ color: COLORS.muted, fontWeight: '700' }}>Close</Text>
              </TouchableOpacity>
            </View>

            <SegmentedControl
              value={partyType}
              onChange={(v) => {
                setPartyType(v);
                setPartyId('');
              }}
              options={[
                { key: 'DEALER', label: 'Customer / Dealer' },
                { key: 'SUPPLIER', label: 'Supplier' },
              ]}
            />

            <TouchableOpacity onPress={() => setPickerOpen(true)} style={[commonStyles.input, { marginTop: 10 }]}>
              <Text style={{ color: partyId ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
                {selectedPartyLabel}
              </Text>
            </TouchableOpacity>

            <View style={[styles.heroRow, { marginTop: 12 }]}>
              <TouchableOpacity
                onPress={() => setEntryType('GAVE')}
                style={[
                  styles.typeChip,
                  entryType === 'GAVE' && { backgroundColor: COLORS.roseSoft, borderColor: COLORS.rose },
                ]}
              >
                <Text style={[styles.typeChipTxt, entryType === 'GAVE' && { color: COLORS.rose }]}>
                  You Gave (-)
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setEntryType('GOT')}
                style={[
                  styles.typeChip,
                  entryType === 'GOT' && { backgroundColor: COLORS.emeraldSoft, borderColor: COLORS.emerald },
                ]}
              >
                <Text style={[styles.typeChipTxt, entryType === 'GOT' && { color: COLORS.emerald }]}>
                  You Got (+)
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={[commonStyles.label, { marginTop: 12 }]}>Amount (₹)</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              keyboardType="numeric"
              placeholder="0.00"
              style={commonStyles.input}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {PAYMENT_MODES.map((m) => (
                  <TouchableOpacity
                    key={m}
                    onPress={() => setPaymentMode(m)}
                    style={[
                      styles.modeChip,
                      paymentMode === m && { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: paymentMode === m ? COLORS.primary : COLORS.muted,
                      }}
                    >
                      {m}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Remarks / Note (Optional)"
              style={[commonStyles.input, { marginTop: 10 }]}
            />

            <TouchableOpacity
              onPress={() => void handleSaveEntry()}
              disabled={busyId === 'save'}
              style={[commonStyles.primaryBtn, { marginTop: 14 }]}
            >
              {busyId === 'save' ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={commonStyles.primaryBtnText}>Save Entry</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <SearchPickerModal
        visible={pickerOpen}
        title={partyType === 'DEALER' ? 'Select Customer / Dealer' : 'Select Supplier'}
        placeholder="Search party name or mobile..."
        items={pickerItems}
        addNewLabel={
          partyType === 'DEALER'
            ? canAddDealer
              ? '+ New Party'
              : undefined
            : canAddSupplier
              ? '+ New Supplier'
              : undefined
        }
        onAddNew={
          partyType === 'DEALER' && canAddDealer
            ? (q) => {
                setPickerOpen(false);
                setQuickDealerInitial(q);
              }
            : partyType === 'SUPPLIER' && canAddSupplier
              ? (q) => {
                  setPickerOpen(false);
                  setQuickSupInitial(q);
                }
              : undefined
        }
        onSelect={(item) => {
          setPartyId(item.id);
          setPickerOpen(false);
        }}
        onClose={() => setPickerOpen(false)}
      />

      <QuickPartyModal
        visible={quickDealerInitial !== null}
        online={online}
        initialName={quickDealerInitial ?? ''}
        onClose={() => setQuickDealerInitial(null)}
        onCreated={(created) => {
          setSummary((prev) =>
            prev
              ? {
                  ...prev,
                  dealers: [
                    {
                      id: created.id,
                      name: created.name,
                      shopName: created.shopName,
                      mobile: created.mobile,
                      netBalance: created.outstanding,
                      overdueAmount: 0,
                      maxOverdueDays: 0,
                    },
                    ...prev.dealers.filter((d) => d.id !== created.id),
                  ],
                }
              : prev,
          );
          setPartyId(created.id);
          setQuickDealerInitial(null);
          setSuccess(`Party "${created.shopName}" created & selected.`);
        }}
      />

      <QuickSupplierModal
        visible={quickSupInitial !== null}
        online={online}
        initialName={quickSupInitial ?? ''}
        onClose={() => setQuickSupInitial(null)}
        onCreated={(created) => {
          setSummary((prev) =>
            prev
              ? {
                  ...prev,
                  suppliers: [
                    {
                      id: created.id,
                      name: created.name,
                      mobile: created.mobile,
                      netPayable: created.openingBalance,
                    },
                    ...prev.suppliers.filter((s) => s.id !== created.id),
                  ],
                }
              : prev,
          );
          setPartyId(created.id);
          setQuickSupInitial(null);
          setSuccess(`Supplier "${created.name}" created & selected.`);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  heroRow: { flexDirection: 'row', gap: 10 },
  heroCard: {
    flex: 1,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    padding: 14,
  },
  heroLbl: { fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  heroVal: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  partyName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  partySub: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  balText: { fontSize: 15, fontWeight: '800' },
  balSub: { fontSize: 10, fontWeight: '600', color: COLORS.muted },
  waBtn: {
    backgroundColor: COLORS.emeraldSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  waBtnText: { fontSize: 11, fontWeight: '700', color: COLORS.emerald },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    padding: 18,
  },
  typeChip: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    alignItems: 'center',
  },
  typeChipTxt: { fontSize: 13, fontWeight: '700', color: COLORS.textSecondary },
  modeChip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
});
