import React, { useCallback, useEffect, useState } from 'react';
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
  IosSearchBar,
  SegmentedControl,
  StatusPill,
} from '../components/IosUi';
import {
  TallyLedgerModal,
  deriveMobileParticulars,
  formatMobileVoucherType,
  type MobileTallyLedger,
} from '../components/TallyLedgerModal';
import { mobileApiFetch } from '../lib/api';
import { enqueueOfflineAction, generateClientRequestId } from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';

interface SupplierRow {
  id: string;
  name: string;
  contactPerson: string | null;
  mobile: string;
  gstin: string | null;
  city: string | null;
  openingBalance: number;
  outstanding?: number;
}

interface SupplierLedgerRes {
  supplier?: { id: string; name: string; mobile?: string; gstin?: string | null };
  openingBalance?: number;
  closingBalance?: number;
  entries?: Array<{
    id?: string;
    date: string;
    docNumber: string;
    docType: string;
    reference?: string | null;
    debit: number;
    credit: number;
    runningBalance: number;
  }>;
}

export function SuppliersScreen({
  online,
  permissions = [],
  onQueueUpdated,
}: {
  online: boolean;
  permissions?: string[];
  onQueueUpdated?: () => Promise<void>;
}) {
  const canManage = permissions.includes(PERMISSIONS.SUPPLIERS_MANAGE);
  const [tab, setTab] = useState<'list' | 'form'>('list');
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [search, setSearch] = useState('');

  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [mobile, setMobile] = useState('');
  const [gstin, setGstin] = useState('');
  const [city, setCity] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');

  const [ledgerSup, setLedgerSup] = useState<SupplierRow | null>(null);
  const [ledger, setLedger] = useState<SupplierLedgerRes | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadSuppliers = useCallback(async () => {
    if (!online) return;
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const rows = await mobileApiFetch<SupplierRow[]>(`/suppliers${qs}`);
      setSuppliers(rows);
    } catch {
      // ignore if offline
    }
  }, [online, search]);

  useEffect(() => {
    void loadSuppliers();
  }, [loadSuppliers]);

  async function handleAddSupplier() {
    setError(null);
    setSuccess(null);
    if (!name.trim() || !/^[0-9]{10,15}$/.test(mobile.trim())) {
      setError('Supplier Name and 10-15 digit Mobile are required.');
      return;
    }
    const payload = {
      name: name.trim(),
      contactPerson: contactPerson.trim() || undefined,
      mobile: mobile.trim(),
      gstin: gstin.trim() || undefined,
      city: city.trim() || undefined,
      openingBalance: Number(openingBalance) || 0,
    };

    setBusy(true);
    try {
      if (online) {
        try {
          await mobileApiFetch('/suppliers', { method: 'POST', body: JSON.stringify(payload) });
          setSuccess(`Supplier "${payload.name}" added.`);
          await loadSuppliers();
        } catch {
          await enqueueOfflineAction('CREATE_SUPPLIER', payload, generateClientRequestId('sup'));
          await onQueueUpdated?.();
          setSuccess('Queued supplier offline for sync.');
        }
      } else {
        await enqueueOfflineAction('CREATE_SUPPLIER', payload, generateClientRequestId('sup'));
        await onQueueUpdated?.();
        setSuccess('Offline mode: Supplier saved to SQLite Sync Queue.');
      }
      setName('');
      setContactPerson('');
      setMobile('');
      setGstin('');
      setCity('');
      setOpeningBalance('0');
      setTab('list');
    } finally {
      setBusy(false);
    }
  }

  async function openLedger(s: SupplierRow) {
    setLedgerSup(s);
    setLedger(null);
    if (!online) return;
    try {
      const res = await mobileApiFetch<SupplierLedgerRes>(`/suppliers/${s.id}/ledger`);
      setLedger(res);
    } catch {
      // ignore
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {canManage && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'list', label: `Suppliers (${suppliers.length})` },
            { key: 'form', label: '+ Add Supplier' },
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

      {tab === 'list' && (
        <View style={{ gap: 10 }}>
          <IosSearchBar value={search} onChangeText={setSearch} placeholder="Search supplier..." />
          {suppliers.length === 0 ? (
            <EmptyNotice title="No suppliers loaded" subtitle={online ? 'Tap + Add Supplier to create one.' : 'Requires internet connection.'} />
          ) : (
            suppliers.map((s) => (
              <View key={s.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title}>{s.name}</Text>
                    <Text style={styles.sub}>
                      {s.contactPerson ? `${s.contactPerson} • ` : ''}
                      {s.mobile}
                      {s.city ? ` • ${s.city}` : ''}
                    </Text>
                    {s.gstin ? <Text style={styles.sub}>GSTIN: {s.gstin}</Text> : null}
                  </View>
                  <TouchableOpacity onPress={() => void openLedger(s)}>
                    <StatusPill
                      label={`Payable ${formatInr(s.outstanding ?? s.openingBalance)}`}
                      tone="amber"
                    />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {tab === 'form' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Add Supplier / Vendor</Text>
          <View style={{ gap: 10 }}>
            <View>
              <Text style={commonStyles.label}>Company / Supplier Name *</Text>
              <TextInput value={name} onChangeText={setName} style={commonStyles.input} />
            </View>
            <View>
              <Text style={commonStyles.label}>Contact Person</Text>
              <TextInput value={contactPerson} onChangeText={setContactPerson} style={commonStyles.input} />
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Mobile *</Text>
                <TextInput value={mobile} onChangeText={setMobile} keyboardType="phone-pad" style={commonStyles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>GSTIN</Text>
                <TextInput value={gstin} onChangeText={setGstin} style={commonStyles.input} />
              </View>
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>City</Text>
                <TextInput value={city} onChangeText={setCity} style={commonStyles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Opening Balance (₹)</Text>
                <TextInput value={openingBalance} onChangeText={setOpeningBalance} keyboardType="numeric" style={commonStyles.input} />
              </View>
            </View>
            <TouchableOpacity
              onPress={() => void handleAddSupplier()}
              disabled={busy}
              style={[commonStyles.primaryBtn, { marginTop: 6 }]}
            >
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={commonStyles.primaryBtnText}>Save Supplier</Text>}
            </TouchableOpacity>
          </View>
        </View>
      )}

      <TallyLedgerModal
        visible={ledgerSup !== null}
        onClose={() => setLedgerSup(null)}
        ledger={
          ledgerSup
            ? ({
                title: 'SUPPLIER PAYABLE LEDGER',
                accountName: ledgerSup.name,
                accountMeta: [
                  ledgerSup.mobile ? `Mobile: ${ledgerSup.mobile}` : '',
                  ledgerSup.city ? `City: ${ledgerSup.city}` : '',
                  ledgerSup.gstin ? `GSTIN: ${ledgerSup.gstin}` : '',
                ]
                  .filter(Boolean)
                  .join(' • '),
                partyPhone: ledgerSup.mobile,
                normalSide: 'CR',
                openingBalance: Number(ledger?.openingBalance ?? ledgerSup.openingBalance ?? 0),
                closingBalance: Number(ledger?.closingBalance ?? ledgerSup.outstanding ?? ledgerSup.openingBalance ?? 0),
                entries: (ledger?.entries ?? []).map((e, i) => {
                  const part = deriveMobileParticulars(e.docType, e.debit, e.reference);
                  return {
                    id: e.id || `${e.docNumber}-${i}`,
                    date: e.date,
                    particulars: part.label,
                    vchType: formatMobileVoucherType(e.docType),
                    vchNo: e.docNumber,
                    narration: part.sub,
                    debit: Number(e.debit || 0),
                    credit: Number(e.credit || 0),
                    runningBalance: Number(e.runningBalance ?? 0),
                  };
                }),
              } satisfies MobileTallyLedger)
            : null
        }
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  rowGap: { flexDirection: 'row', gap: 10 },
  title: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  ledgerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
  },
});
