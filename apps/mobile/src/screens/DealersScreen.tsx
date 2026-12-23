import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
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
import { requestForegroundLocationWithDisclosure } from '../lib/location-permission';
import {
  enqueueOfflineAction,
  generateClientRequestId,
  getCachedDealers,
} from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';
import type { CachedDealer } from '../lib/types';

type DealerTab = 'directory' | 'form';

interface DealerLedgerRes {
  dealer?: { id: string; shopName: string; name: string; mobile?: string };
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

export function DealersScreen({
  online,
  permissions = [],
  onNavigateToOrder,
  onQueueUpdated,
}: {
  online: boolean;
  permissions?: string[];
  onNavigateToOrder: (dealerId: string) => void;
  onQueueUpdated?: () => Promise<void>;
}) {
  const canManage = permissions.includes(PERMISSIONS.DEALERS_MANAGE);
  const canViewAll = permissions.includes(PERMISSIONS.DEALERS_VIEW);
  const canApproveCreditLimit = permissions.includes(PERMISSIONS.CREDIT_LIMIT_APPROVE);
  const partyNoun = canViewAll ? 'Customers / Dealers' : 'Customers';

  const [tab, setTab] = useState<DealerTab>('directory');
  const [search, setSearch] = useState('');
  const [dealers, setDealers] = useState<CachedDealer[]>([]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [mobile, setMobile] = useState('');
  const [gstin, setGstin] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [creditLimit, setCreditLimit] = useState('0');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [isLocationLocked, setIsLocationLocked] = useState(false);

  const [ledgerDealer, setLedgerDealer] = useState<CachedDealer | null>(null);
  const [ledgerData, setLedgerData] = useState<DealerLedgerRes | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadDealers = useCallback(async () => {
    const localRows = await getCachedDealers(search);
    setDealers(localRows);

    if (!online) return;
    try {
      const q = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const liveRows = await mobileApiFetch<
        Array<{
          id: string;
          name: string;
          shopName: string;
          mobile: string;
          gstin: string | null;
          category: string | null;
          creditLimit: number;
          outstanding?: number;
          openingBalance?: number;
          primaryAddress?: {
            city?: string | null;
            latitude?: number | null;
            longitude?: number | null;
            isLocationLocked?: boolean;
          } | null;
          addresses?: Array<{
            city?: string | null;
            latitude?: number | null;
            longitude?: number | null;
            isLocationLocked?: boolean;
          }>;
        }>
      >(`/dealers${q}`);
      setDealers(
        liveRows.map((d) => {
          const addr = d.primaryAddress ?? d.addresses?.[0] ?? null;
          return {
            id: d.id,
            name: d.name,
            shopName: d.shopName,
            mobile: d.mobile,
            gstin: d.gstin,
            category: d.category,
            creditLimit: Number(d.creditLimit ?? 0),
            outstanding: Number(d.outstanding ?? d.openingBalance ?? 0),
            city: addr?.city ?? null,
            latitude: addr?.latitude != null ? Number(addr.latitude) : null,
            longitude: addr?.longitude != null ? Number(addr.longitude) : null,
            isLocationLocked: Boolean(addr?.isLocationLocked),
          };
        }),
      );
    } catch {
      // keep cached
    }
  }, [search, online]);

  useEffect(() => {
    void loadDealers();
  }, [loadDealers]);

  function resetForm() {
    setEditingId(null);
    setName('');
    setShopName('');
    setMobile('');
    setGstin('');
    setCity('');
    setAddress('');
    setCreditLimit('0');
    setOpeningBalance('0');
    setLatitude('');
    setLongitude('');
    setIsLocationLocked(false);
  }

  function startEdit(d: CachedDealer) {
    setEditingId(d.id);
    setName(d.name);
    setShopName(d.shopName);
    setMobile(d.mobile);
    setGstin(d.gstin ?? '');
    setCity(d.city ?? '');
    setCreditLimit(String(d.creditLimit));
    setLatitude(d.latitude != null ? String(d.latitude) : '');
    setLongitude(d.longitude != null ? String(d.longitude) : '');
    setIsLocationLocked(Boolean(d.isLocationLocked));
    setTab('form');
  }

  async function captureGpsForForm() {
    setError(null);
    try {
      const granted = await requestForegroundLocationWithDisclosure(
        'to capture the customer or dealer shop GPS coordinates',
      );
      if (!granted) {
        setError('Location permission denied. Enable GPS to capture shop location.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      setLatitude(pos.coords.latitude.toFixed(6));
      setLongitude(pos.coords.longitude.toFixed(6));
      setSuccess('Current GPS coordinates captured.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to capture GPS location');
    }
  }

  async function handleLockLocation(d: CachedDealer) {
    if (!online) {
      setError('Connect to internet to lock dealer shop location.');
      return;
    }
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const granted = await requestForegroundLocationWithDisclosure(
        'to lock the verified customer or dealer shop GPS coordinates',
      );
      if (!granted) {
        setError('Location permission denied. Enable GPS to lock dealer location.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      await mobileApiFetch(`/dealers/${d.id}/lock-location`, {
        method: 'POST',
        body: JSON.stringify({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        }),
      });
      setSuccess(`Shop GPS location locked for "${d.shopName}".`);
      await loadDealers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to lock dealer location');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDealer() {
    setError(null);
    setSuccess(null);
    if (!name.trim() || !shopName.trim() || !/^[0-9]{10,15}$/.test(mobile.trim())) {
      setError('Owner Name, Shop Name, and valid 10-15 digit Mobile are required.');
      return;
    }

    const latVal = latitude.trim() ? Number(latitude) : undefined;
    const lngVal = longitude.trim() ? Number(longitude) : undefined;

    const payload = {
      name: name.trim(),
      shopName: shopName.trim(),
      mobile: mobile.trim(),
      gstin: gstin.trim() || undefined,
      city: city.trim() || undefined,
      address: address.trim() || undefined,
      ...(canApproveCreditLimit ? { creditLimit: Number(creditLimit) || 0 } : {}),
      ...(latVal !== undefined ? { latitude: latVal } : editingId ? { latitude: null } : {}),
      ...(lngVal !== undefined ? { longitude: lngVal } : editingId ? { longitude: null } : {}),
      isLocationLocked,
      ...(editingId ? {} : { openingBalance: Number(openingBalance) || 0 }),
    };

    setBusy(true);
    try {
      if (editingId) {
        await mobileApiFetch(`/dealers/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setSuccess(`Dealer "${payload.shopName}" updated.`);
      } else if (online) {
        try {
          await mobileApiFetch('/dealers', { method: 'POST', body: JSON.stringify(payload) });
          setSuccess(`Dealer "${payload.shopName}" added.`);
        } catch (err) {
          await enqueueOfflineAction('CREATE_DEALER', payload, generateClientRequestId('dlr'));
          await onQueueUpdated?.();
          setSuccess(
            `Dealer queued offline (${err instanceof Error ? err.message : 'Network error'}).`,
          );
        }
      } else {
        await enqueueOfflineAction('CREATE_DEALER', payload, generateClientRequestId('dlr'));
        await onQueueUpdated?.();
        setSuccess('Offline mode: Dealer saved to SQLite Sync Queue.');
      }
      resetForm();
      await loadDealers();
      setTab('directory');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function openLedger(d: CachedDealer) {
    setLedgerDealer(d);
    setLedgerData(null);
    if (!online) return;
    setLoadingLedger(true);
    try {
      const res = await mobileApiFetch<DealerLedgerRes>(`/dealers/${d.id}/ledger`);
      setLedgerData(res);
    } catch {
      // stay gracefully with basic info
    } finally {
      setLoadingLedger(false);
    }
  }

  function handleDeleteDealer(d: CachedDealer) {
    Alert.alert('Delete Dealer', `Remove "${d.shopName}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await mobileApiFetch(`/dealers/${d.id}`, { method: 'DELETE' });
              setSuccess(`Removed "${d.shopName}".`);
              await loadDealers();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Delete failed');
            }
          })();
        },
      },
    ]);
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {canManage && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'directory', label: `${partyNoun} (${dealers.length})` },
            { key: 'form', label: editingId ? 'Edit Party' : '+ Add Customer / Dealer' },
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

      {(tab === 'directory' || !canManage) && (
        <View style={{ gap: 10 }}>
          <IosSearchBar
            value={search}
            onChangeText={setSearch}
            placeholder="Search customer shop, owner, mobile or city..."
          />
          {dealers.length === 0 ? (
            <EmptyNotice
              title={canViewAll ? 'No customers found' : 'No assigned customers'}
              subtitle={
                canViewAll
                  ? 'Add a new customer or sync from cloud.'
                  : 'Ask your manager to assign customers to your route, or pull latest sync.'
              }
            />
          ) : (
            dealers.map((d) => (
              <View key={d.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.shop}>{d.shopName}</Text>
                    <Text style={styles.sub}>
                      {d.name} • {d.mobile}
                      {d.city ? ` • ${d.city}` : ''}
                    </Text>
                    {d.gstin ? <Text style={styles.sub}>GSTIN: {d.gstin}</Text> : null}
                    {d.latitude != null && d.longitude != null ? (
                      <Text
                        style={[
                          styles.sub,
                          { color: d.isLocationLocked ? COLORS.emerald : COLORS.primary },
                        ]}
                      >
                        {d.isLocationLocked ? 'GPS Locked' : 'GPS Saved'} • {d.latitude.toFixed(4)}, {d.longitude.toFixed(4)}
                      </Text>
                    ) : (
                      <Text style={styles.sub}>GPS: Not locked yet</Text>
                    )}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <StatusPill
                      label={`Due ${formatInr(d.outstanding)}`}
                      tone={d.outstanding > 0 ? 'amber' : 'emerald'}
                    />
                    <Text style={styles.limitTxt}>Limit: {formatInr(d.creditLimit)}</Text>
                  </View>
                </View>

                <View style={styles.actions}>
                  <TouchableOpacity
                    onPress={() => onNavigateToOrder(d.id)}
                    style={[styles.actBtn, { backgroundColor: COLORS.primarySoft }]}
                  >
                    <Text style={[styles.actTxt, { color: COLORS.primary }]}>+ Order</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => void openLedger(d)}
                    style={[styles.actBtn, { backgroundColor: COLORS.emeraldSoft }]}
                  >
                    <Text style={[styles.actTxt, { color: COLORS.emerald }]}>Ledger</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => void Linking.openURL(`tel:${d.mobile}`)}
                    style={[styles.actBtn, { backgroundColor: '#F1F5F9' }]}
                  >
                    <Text style={[styles.actTxt, { color: COLORS.text }]}>Call</Text>
                  </TouchableOpacity>
                  {d.latitude != null && d.longitude != null && (
                    <TouchableOpacity
                      onPress={() =>
                        void Linking.openURL(
                          `https://maps.google.com/?q=${d.latitude},${d.longitude}`,
                        )
                      }
                      style={[styles.actBtn, { backgroundColor: '#E8F1EE' }]}
                    >
                      <Text style={[styles.actTxt, { color: '#163A32' }]}>Map</Text>
                    </TouchableOpacity>
                  )}
                  {!d.isLocationLocked && online && (
                    <TouchableOpacity
                      disabled={busy}
                      onPress={() => void handleLockLocation(d)}
                      style={[styles.actBtn, { backgroundColor: '#CCFBF1' }]}
                    >
                      <Text style={[styles.actTxt, { color: '#0F766E' }]}>Lock GPS</Text>
                    </TouchableOpacity>
                  )}
                  {canManage && online && (
                    <TouchableOpacity
                      onPress={() => startEdit(d)}
                      style={[styles.actBtn, { backgroundColor: COLORS.amberSoft }]}
                    >
                      <Text style={[styles.actTxt, { color: COLORS.amber }]}>Edit</Text>
                    </TouchableOpacity>
                  )}
                  {canManage && online && (
                    <TouchableOpacity
                      onPress={() => handleDeleteDealer(d)}
                      style={[styles.actBtn, { backgroundColor: COLORS.roseSoft }]}
                    >
                      <Text style={[styles.actTxt, { color: COLORS.rose }]}>Del</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {canManage && tab === 'form' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>
            {editingId ? 'Edit Dealer Profile' : 'Add New Dealer / Customer'}
          </Text>
          <View style={{ gap: 10 }}>
            <View>
              <Text style={commonStyles.label}>Shop / Firm Name *</Text>
              <TextInput value={shopName} onChangeText={setShopName} placeholder="Beauty Corner" style={commonStyles.input} />
            </View>
            <View>
              <Text style={commonStyles.label}>Owner / Contact Person *</Text>
              <TextInput value={name} onChangeText={setName} placeholder="Rajesh Kumar" style={commonStyles.input} />
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Mobile *</Text>
                <TextInput value={mobile} onChangeText={setMobile} keyboardType="phone-pad" placeholder="9876543210" style={commonStyles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>GSTIN</Text>
                <TextInput value={gstin} onChangeText={setGstin} placeholder="Optional" style={commonStyles.input} />
              </View>
            </View>
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>City</Text>
                <TextInput value={city} onChangeText={setCity} placeholder="Patna" style={commonStyles.input} />
              </View>
              {canApproveCreditLimit && (
                <View style={{ flex: 1 }}>
                  <Text style={commonStyles.label}>Credit Limit (₹)</Text>
                  <TextInput value={creditLimit} onChangeText={setCreditLimit} keyboardType="numeric" style={commonStyles.input} />
                </View>
              )}
            </View>
            {!editingId && (
              <View>
                <Text style={commonStyles.label}>Opening Balance (₹)</Text>
                <TextInput value={openingBalance} onChangeText={setOpeningBalance} keyboardType="numeric" style={commonStyles.input} />
              </View>
            )}
            <View>
              <Text style={commonStyles.label}>Street Address</Text>
              <TextInput value={address} onChangeText={setAddress} placeholder="Market street address..." style={commonStyles.input} />
            </View>
            <View style={{ padding: 10, borderRadius: 10, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: COLORS.border, gap: 8 }}>
              <View style={styles.rowBetween}>
                <Text style={commonStyles.label}>Shop GPS Coordinates</Text>
                {!isLocationLocked && (
                  <TouchableOpacity onPress={() => void captureGpsForForm()}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.primary }}>Capture Current GPS</Text>
                  </TouchableOpacity>
                )}
              </View>
              <View style={styles.rowGap}>
                <TextInput
                  editable={!isLocationLocked}
                  value={latitude}
                  onChangeText={setLatitude}
                  keyboardType="numeric"
                  placeholder="Latitude"
                  style={[commonStyles.input, { flex: 1 }, isLocationLocked && { opacity: 0.6 }]}
                />
                <TextInput
                  editable={!isLocationLocked}
                  value={longitude}
                  onChangeText={setLongitude}
                  keyboardType="numeric"
                  placeholder="Longitude"
                  style={[commonStyles.input, { flex: 1 }, isLocationLocked && { opacity: 0.6 }]}
                />
              </View>
              <View style={[styles.rowBetween, { alignItems: 'center' }]}>
                <Text style={{ fontSize: 12, color: COLORS.text, fontWeight: '600' }}>
                  {isLocationLocked ? 'Location Locked (toggle off to unlock)' : 'Lock GPS Location'}
                </Text>
                <Switch value={isLocationLocked} onValueChange={setIsLocationLocked} />
              </View>
            </View>

            <View style={styles.rowGap}>
              {editingId && (
                <TouchableOpacity onPress={resetForm} style={[commonStyles.outlineBtn, { flex: 1 }]}>
                  <Text style={commonStyles.outlineBtnText}>Cancel</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => void handleSaveDealer()}
                disabled={busy}
                style={[commonStyles.primaryBtn, { flex: 2 }]}
              >
                {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={commonStyles.primaryBtnText}>{editingId ? 'Update Dealer' : 'Save Dealer'}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      <TallyLedgerModal
        visible={ledgerDealer !== null}
        loading={loadingLedger}
        onClose={() => setLedgerDealer(null)}
        ledger={
          ledgerDealer && ledgerData
            ? ({
                title: 'CUSTOMER / DEALER LEDGER',
                accountName: `${ledgerDealer.shopName} (${ledgerDealer.name})`,
                accountMeta: [
                  `Mobile: ${ledgerDealer.mobile}`,
                  ledgerDealer.city ? `City: ${ledgerDealer.city}` : '',
                  ledgerDealer.gstin ? `GSTIN: ${ledgerDealer.gstin}` : '',
                ]
                  .filter(Boolean)
                  .join(' • '),
                partyPhone: ledgerDealer.mobile,
                normalSide: 'DR',
                openingBalance: Number(ledgerData.openingBalance ?? 0),
                closingBalance: Number(ledgerData.closingBalance ?? ledgerDealer.outstanding ?? 0),
                entries: (ledgerData.entries ?? []).map((entry, idx) => {
                  const part = deriveMobileParticulars(
                    entry.docType,
                    entry.debit,
                    entry.reference,
                  );
                  return {
                    id: entry.id || `${entry.docNumber}-${idx}`,
                    date: entry.date,
                    particulars: part.label,
                    vchType: formatMobileVoucherType(entry.docType),
                    vchNo: entry.docNumber,
                    narration: part.sub,
                    debit: Number(entry.debit || 0),
                    credit: Number(entry.credit || 0),
                    runningBalance: Number(entry.runningBalance ?? 0),
                  };
                }),
              } satisfies MobileTallyLedger)
            : ledgerDealer
              ? ({
                  title: 'CUSTOMER / DEALER LEDGER',
                  accountName: `${ledgerDealer.shopName} (${ledgerDealer.name})`,
                  accountMeta: `Mobile: ${ledgerDealer.mobile}${!online ? ' • Offline cached balance' : ''}`,
                  partyPhone: ledgerDealer.mobile,
                  normalSide: 'DR',
                  openingBalance: Number(ledgerDealer.outstanding ?? 0),
                  closingBalance: Number(ledgerDealer.outstanding ?? 0),
                  entries: [],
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
  shop: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  limitTxt: { fontSize: 10, color: COLORS.muted },
  actions: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  actBtn: {
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  actTxt: { fontSize: 11, fontWeight: '700' },
  ledgerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
  },
  ledgerVch: { fontSize: 13, fontWeight: '700', color: COLORS.text },
});
