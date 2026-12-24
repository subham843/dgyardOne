import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { PERMISSIONS } from '@dgyard/shared';
import { EmptyNotice, SegmentedControl, StatusPill } from '../components/IosUi';
import { SearchPickerModal, type PickerItem } from '../components/SearchPickerModal';
import { QuickPartyModal, QuickProductModal } from '../components/QuickMasterModals';
import { mobileApiFetch } from '../lib/api';
import { formatMobileCompanySignature } from '../lib/email-share';
import {
  MOBILE_PRINT_FORMAT_OPTIONS,
  buildMobileVoucherPdfHtml,
  emailMobilePdfFile,
  resolveMobilePrintFormat,
  setMobileSessionPrintFormat,
  shareMobilePdfFile,
  type MobilePrintFormat,
} from '../lib/pdf-share';
import {
  getCachedBusinessProfile,
  getCachedDealers,
  getCachedProducts,
  saveCachedBusinessProfile,
} from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';
import type { CachedDealer, CachedProduct, MobileBusinessProfile } from '../lib/types';

type ChallanTab = 'list' | 'create';
type ChallanType = 'DISPATCH' | 'JOB_WORK' | 'APPROVAL_SAMPLE' | 'RETURNABLE';

interface ChallanRow {
  id: string;
  challanNumber: string;
  challanDate: string;
  challanType: ChallanType;
  status: string;
  transporterName: string | null;
  vehicleNumber: string | null;
  lrNumber: string | null;
  dealer: { shopName: string; name: string };
  items: Array<{ product: { name: string }; quantity: number; unitPrice: number }>;
}

const CHALLAN_TYPES: ChallanType[] = ['DISPATCH', 'JOB_WORK', 'APPROVAL_SAMPLE', 'RETURNABLE'];

export function DeliveryChallansScreen({
  online,
  permissions = [],
}: {
  online: boolean;
  permissions?: string[];
}) {
  const canCreate = permissions.includes(PERMISSIONS.SALES_CREATE);
  const canAddParty = permissions.includes(PERMISSIONS.DEALERS_MANAGE);
  const canAddItem = permissions.includes(PERMISSIONS.PRODUCTS_MANAGE);
  const [quickPartyInitial, setQuickPartyInitial] = useState<string | null>(null);
  const [quickItemFor, setQuickItemFor] = useState<{ lineIdx: number; initial: string } | null>(null);
  const [tab, setTab] = useState<ChallanTab>('list');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [challans, setChallans] = useState<ChallanRow[]>([]);
  const [dealers, setDealers] = useState<CachedDealer[]>([]);
  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [businessProfile, setBusinessProfile] = useState<MobileBusinessProfile | null>(null);
  const [printFormat, setPrintFormat] = useState<MobilePrintFormat>('CLASSIC');

  const [dealerId, setDealerId] = useState('');
  const [challanType, setChallanType] = useState<ChallanType>('DISPATCH');
  const [transporterName, setTransporterName] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [lrNumber, setLrNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [dealerPickerOpen, setDealerPickerOpen] = useState(false);
  const [prodPickerIdx, setProdPickerIdx] = useState<number | null>(null);
  const [lines, setLines] = useState<Array<{ productId: string; quantity: string; unitPrice: string }>>([
    { productId: '', quantity: '1', unitPrice: '0' },
  ]);

  const loadData = useCallback(async () => {
    setError(null);
    const [dRows, pRows, biz] = await Promise.all([
      getCachedDealers(),
      getCachedProducts(),
      getCachedBusinessProfile(),
    ]);
    setDealers(dRows);
    setProducts(pRows);
    setBusinessProfile(biz);
    setPrintFormat(resolveMobilePrintFormat(biz));
    if (!online) {
      setError('Delivery Challans require internet connection.');
      return;
    }
    setLoading(true);
    try {
      const [rows, livePrefs] = await Promise.all([
        mobileApiFetch<ChallanRow[]>('/delivery-challans'),
        mobileApiFetch<MobileBusinessProfile>('/business/preferences').catch(() => null),
      ]);
      setChallans(Array.isArray(rows) ? rows : []);
      if (livePrefs) {
        const mergedBiz = { ...biz, ...livePrefs };
        setBusinessProfile(mergedBiz);
        setPrintFormat(resolveMobilePrintFormat(mergedBiz));
        await saveCachedBusinessProfile(mergedBiz);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load delivery challans');
    } finally {
      setLoading(false);
    }
  }, [online]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const dealerPickerItems: PickerItem[] = useMemo(
    () =>
      dealers.map((d) => ({
        id: d.id,
        title: d.shopName || d.name,
        subtitle: `${d.name} • ${d.mobile}`,
      })),
    [dealers],
  );
  const productPickerItems: PickerItem[] = useMemo(
    () =>
      products.map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `${p.sku} • Stock: ${p.currentStock}`,
      })),
    [products],
  );

  async function handleCreate() {
    setError(null);
    setSuccess(null);
    const valid = lines.filter((l) => l.productId && Number(l.quantity) > 0);
    if (!dealerId || valid.length === 0) {
      setError('Select customer/dealer and add at least one product.');
      return;
    }
    setBusyId('create');
    try {
      const created = await mobileApiFetch<ChallanRow>('/delivery-challans', {
        method: 'POST',
        body: JSON.stringify({
          dealerId,
          challanType,
          transporterName: transporterName.trim() || undefined,
          vehicleNumber: vehicleNumber.trim() || undefined,
          lrNumber: lrNumber.trim() || undefined,
          remarks: remarks.trim() || undefined,
          items: valid.map((l) => ({
            productId: l.productId,
            quantity: Number(l.quantity),
            unitPrice: Number(l.unitPrice) || 0,
          })),
        }),
      });
      setSuccess(`Delivery Challan ${created.challanNumber} issued.`);
      setLines([{ productId: '', quantity: '1', unitPrice: '0' }]);
      setTab('list');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue challan');
    } finally {
      setBusyId(null);
    }
  }

  async function handleStatus(id: string, status: 'DISPATCHED' | 'DELIVERED') {
    setBusyId(id);
    setError(null);
    try {
      await mobileApiFetch(`/delivery-challans/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConvert(ch: ChallanRow) {
    setBusyId(ch.id);
    setError(null);
    setSuccess(null);
    try {
      const res = await mobileApiFetch<{ invoice: { invoiceNumber: string } }>(
        `/delivery-challans/${ch.id}/convert-to-invoice`,
        { method: 'POST' },
      );
      setSuccess(`Challan ${ch.challanNumber} converted to Invoice ${res.invoice?.invoiceNumber ?? ''}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert challan');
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
      {canCreate && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'list', label: `Challans (${challans.length})` },
            { key: 'create', label: '+ New Challan' },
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

      {tab === 'list' && challans.length > 0 && (
        <View style={{ marginBottom: 4 }}>
          <Text style={commonStyles.label}>PDF / Share Format (01 / 02 / 03)</Text>
          <SegmentedControl
            value={printFormat}
            onChange={(v) => {
              setPrintFormat(v);
              setMobileSessionPrintFormat(v);
            }}
            options={MOBILE_PRINT_FORMAT_OPTIONS.map((opt) => ({
              key: opt.value,
              label: opt.shortLabel,
            }))}
          />
        </View>
      )}

      {tab === 'list' &&
        (challans.length === 0 ? (
          <EmptyNotice title="No delivery challans" subtitle="Issue dispatch, job-work, or returnable challans." />
        ) : (
          challans.map((ch) => {
            const estValue = ch.items.reduce((s, it) => s + Number(it.unitPrice) * it.quantity, 0);
            return (
              <View key={ch.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.chNo}>{ch.challanNumber}</Text>
                    <Text style={styles.partyName}>{ch.dealer.shopName || ch.dealer.name}</Text>
                    <Text style={styles.meta}>
                      {formatShortDate(ch.challanDate)} • {ch.challanType}
                    </Text>
                    {(ch.transporterName || ch.vehicleNumber || ch.lrNumber) && (
                      <Text style={styles.meta}>
                        {[ch.transporterName, ch.vehicleNumber, ch.lrNumber ? `LR: ${ch.lrNumber}` : null]
                          .filter(Boolean)
                          .join(' • ')}
                      </Text>
                    )}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.valTxt}>{formatInr(estValue)}</Text>
                    <StatusPill
                      label={ch.status}
                      tone={ch.status === 'DELIVERED' ? 'emerald' : ch.status === 'CANCELLED' ? 'rose' : 'sky'}
                    />
                  </View>
                </View>

                {online && ch.status !== 'CANCELLED' && (
                  <View style={[styles.rowBetween, { marginTop: 10, gap: 8 }]}>
                    <TouchableOpacity
                      onPress={() =>
                        void shareMobilePdfFile({
                          html: buildMobileVoucherPdfHtml({
                            docHeading: `Delivery Challan (${ch.challanType.replace(/_/g, ' ')})`,
                            docNumber: ch.challanNumber,
                            docDate: ch.challanDate,
                            extraMeta: [
                              ...(ch.transporterName ? [{ label: 'Transporter', value: ch.transporterName }] : []),
                              ...(ch.vehicleNumber ? [{ label: 'Vehicle #', value: ch.vehicleNumber }] : []),
                              ...(ch.lrNumber ? [{ label: 'LR / GR #', value: ch.lrNumber }] : []),
                            ],
                            partyLabel: 'Consignee / Party',
                            partyName: ch.dealer.shopName || ch.dealer.name,
                            items: ch.items.map((it) => ({
                              name: it.product.name,
                              quantity: it.quantity,
                              unitPrice: Number(it.unitPrice),
                              totalAmount: Number(it.unitPrice) * it.quantity,
                            })),
                            totalAmount: estValue,
                            showReceiverSignature: true,
                            notesText: businessProfile?.invoiceFooterNote || 'Goods dispatched under Delivery Challan.',
                            business: businessProfile,
                            template: printFormat,
                            pageSize: businessProfile?.invoicePageSize,
                          }),
                          filename: `Challan-${ch.challanNumber}`,
                          dialogTitle: `Send ${ch.challanNumber} PDF`,
                          pageSize: businessProfile?.invoicePageSize,
                        })
                      }
                      style={[commonStyles.outlineBtn, { paddingVertical: 7, borderColor: '#A7F3D0', backgroundColor: '#ECFDF5' }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#047857' }}>WhatsApp PDF</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        const company = businessProfile?.name?.trim() || 'Authorized Company';
                        void emailMobilePdfFile({
                          html: buildMobileVoucherPdfHtml({
                            docHeading: `Delivery Challan (${ch.challanType.replace(/_/g, ' ')})`,
                            docNumber: ch.challanNumber,
                            docDate: ch.challanDate,
                            extraMeta: [
                              ...(ch.transporterName ? [{ label: 'Transporter', value: ch.transporterName }] : []),
                              ...(ch.vehicleNumber ? [{ label: 'Vehicle #', value: ch.vehicleNumber }] : []),
                              ...(ch.lrNumber ? [{ label: 'LR / GR #', value: ch.lrNumber }] : []),
                            ],
                            partyLabel: 'Consignee / Party',
                            partyName: ch.dealer.shopName || ch.dealer.name,
                            items: ch.items.map((it) => ({
                              name: it.product.name,
                              quantity: it.quantity,
                              unitPrice: Number(it.unitPrice),
                              totalAmount: Number(it.unitPrice) * it.quantity,
                            })),
                            totalAmount: estValue,
                            showReceiverSignature: true,
                            notesText: businessProfile?.invoiceFooterNote || 'Goods dispatched under Delivery Challan.',
                            business: businessProfile,
                            template: printFormat,
                            pageSize: businessProfile?.invoicePageSize,
                          }),
                          filename: `Challan-${ch.challanNumber}`,
                          subject: `Delivery Challan ${ch.challanNumber} - ${company}`,
                          body: [
                            `Dear ${ch.dealer.shopName || ch.dealer.name},`,
                            `Please find attached PDF of Delivery Challan ${ch.challanNumber} dated ${formatShortDate(ch.challanDate)}.`,
                            formatMobileCompanySignature(businessProfile),
                          ].join('\n\n'),
                          pageSize: businessProfile?.invoicePageSize,
                        });
                      }}
                      style={[commonStyles.outlineBtn, { paddingVertical: 7, borderColor: '#BAE6FD', backgroundColor: '#F0F9FF' }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#0369A1' }}>Email PDF</Text>
                    </TouchableOpacity>
                    {canCreate && ch.status === 'OPEN' && (
                      <TouchableOpacity
                        onPress={() => void handleStatus(ch.id, 'DISPATCHED')}
                        disabled={busyId === ch.id}
                        style={[commonStyles.outlineBtn, { paddingVertical: 7 }]}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.sky }}>Mark Dispatched</Text>
                      </TouchableOpacity>
                    )}
                    {canCreate && ch.status === 'DISPATCHED' && (
                      <TouchableOpacity
                        onPress={() => void handleStatus(ch.id, 'DELIVERED')}
                        disabled={busyId === ch.id}
                        style={[commonStyles.outlineBtn, { paddingVertical: 7 }]}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.emerald }}>Mark Delivered</Text>
                      </TouchableOpacity>
                    )}
                    {canCreate && (
                      <TouchableOpacity
                        onPress={() => void handleConvert(ch)}
                        disabled={busyId === ch.id}
                        style={[commonStyles.primaryBtn, { flex: 1, paddingVertical: 8 }]}
                      >
                        {busyId === ch.id ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                            Convert to Invoice
                          </Text>
                        )}
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })
        ))}

      {tab === 'create' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>Issue Delivery Challan</Text>

          <View style={styles.rowBetween}>
            <Text style={commonStyles.label}>Customer / Consignee *</Text>
            {canAddParty && (
              <TouchableOpacity onPress={() => setQuickPartyInitial('')}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.primary }}>+ New Party</Text>
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity onPress={() => setDealerPickerOpen(true)} style={[commonStyles.input, { marginBottom: 10 }]}>
            <Text style={{ color: dealerId ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
              {dealers.find((d) => d.id === dealerId)?.shopName || 'Select Customer / Consignee...'}
            </Text>
          </TouchableOpacity>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {CHALLAN_TYPES.map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setChallanType(t)}
                  style={[
                    styles.typeChip,
                    challanType === t && { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: challanType === t ? COLORS.primary : COLORS.muted,
                    }}
                  >
                    {t.replace('_', ' ')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          <View style={styles.rowBetween}>
            <TextInput
              value={transporterName}
              onChangeText={setTransporterName}
              placeholder="Transporter Name"
              style={[commonStyles.input, { flex: 1 }]}
            />
            <TextInput
              value={vehicleNumber}
              onChangeText={setVehicleNumber}
              placeholder="Vehicle No."
              style={[commonStyles.input, { flex: 1 }]}
            />
          </View>
          <View style={[styles.rowBetween, { marginTop: 8 }]}>
            <TextInput
              value={lrNumber}
              onChangeText={setLrNumber}
              placeholder="LR / GR No."
              style={[commonStyles.input, { flex: 1 }]}
            />
            <TextInput
              value={remarks}
              onChangeText={setRemarks}
              placeholder="Remarks"
              style={[commonStyles.input, { flex: 1 }]}
            />
          </View>

          {lines.map((l, idx) => {
            const p = productMap.get(l.productId);
            return (
              <View key={idx} style={styles.lineBox}>
                <TouchableOpacity onPress={() => setProdPickerIdx(idx)} style={commonStyles.input}>
                  <Text style={{ color: p ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
                    {p ? p.name : `Select Product #${idx + 1}...`}
                  </Text>
                </TouchableOpacity>
                <View style={[styles.rowBetween, { marginTop: 8 }]}>
                  <TextInput
                    value={l.quantity}
                    onChangeText={(v) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: v } : r)))}
                    keyboardType="numeric"
                    placeholder="Qty"
                    style={[commonStyles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={l.unitPrice}
                    onChangeText={(v) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unitPrice: v } : r)))}
                    keyboardType="numeric"
                    placeholder="Est Rate ₹"
                    style={[commonStyles.input, { flex: 1 }]}
                  />
                </View>
              </View>
            );
          })}

          <TouchableOpacity
            onPress={() => setLines((prev) => [...prev, { productId: '', quantity: '1', unitPrice: '0' }])}
            style={[commonStyles.outlineBtn, { marginTop: 8 }]}
          >
            <Text style={commonStyles.outlineBtnText}>+ Add Item</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => void handleCreate()}
            disabled={busyId === 'create' || !online}
            style={[commonStyles.primaryBtn, { marginTop: 14, opacity: online ? 1 : 0.5 }]}
          >
            {busyId === 'create' ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>Issue Delivery Challan</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      <SearchPickerModal
        visible={dealerPickerOpen}
        title="Select Customer / Consignee"
        placeholder="Search customer or consignee..."
        items={dealerPickerItems}
        addNewLabel={canAddParty ? '+ New Party' : undefined}
        onAddNew={
          canAddParty
            ? (q) => {
                setDealerPickerOpen(false);
                setQuickPartyInitial(q);
              }
            : undefined
        }
        onSelect={(item) => {
          setDealerId(item.id);
          setDealerPickerOpen(false);
        }}
        onClose={() => setDealerPickerOpen(false)}
      />

      <SearchPickerModal
        visible={prodPickerIdx !== null}
        title="Select Product"
        placeholder="Search product name or SKU..."
        items={productPickerItems}
        addNewLabel={canAddItem ? '+ New Item' : undefined}
        onAddNew={
          canAddItem
            ? (q) => {
                const idx = prodPickerIdx ?? 0;
                setProdPickerIdx(null);
                setQuickItemFor({ lineIdx: idx, initial: q });
              }
            : undefined
        }
        onSelect={(item) => {
          if (prodPickerIdx === null) return;
          const p = productMap.get(item.id);
          const rate = p ? (p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice) : 0;
          setLines((prev) =>
            prev.map((r, i) => (i === prodPickerIdx ? { ...r, productId: item.id, unitPrice: String(rate) } : r)),
          );
          setProdPickerIdx(null);
        }}
        onClose={() => setProdPickerIdx(null)}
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
          setSuccess(`Party "${created.shopName}" created & selected.`);
        }}
      />

      <QuickProductModal
        visible={quickItemFor !== null}
        online={online}
        initialName={quickItemFor?.initial ?? ''}
        onClose={() => setQuickItemFor(null)}
        onCreated={(created) => {
          setProducts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
          const rate = String(created.dealerPrice > 0 ? created.dealerPrice : created.sellingPrice);
          const idx = quickItemFor?.lineIdx ?? 0;
          setLines((prev) =>
            prev.map((r, i) => (i === idx ? { ...r, productId: created.id, unitPrice: rate } : r)),
          );
          setQuickItemFor(null);
          setSuccess(`Item "${created.name}" created & added.`);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chNo: { fontSize: 15, fontWeight: '800', color: COLORS.sky },
  partyName: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  meta: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  valTxt: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  typeChip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  lineBox: {
    backgroundColor: COLORS.cardMuted,
    padding: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 8,
  },
});
