import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  PERMISSIONS,
  SUPPORTED_CURRENCIES,
  calculateLineTotals,
} from '@dgyard/shared';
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

type QuoteTab = 'list' | 'create';

interface QuotationRow {
  id: string;
  quotationNumber: string;
  quotationDate: string;
  validUntil: string | null;
  status: string;
  convertedInvId?: string | null;
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  totalAmount: number;
  termsAndNotes?: string | null;
  currencyCode?: string;
  exchangeRate?: number;
  dealer: { shopName: string; name: string; mobile: string; gstin?: string | null; email?: string | null };
  items: Array<{
    product: { name: string; sku?: string; hsnCode?: string | null };
    quantity: number;
    unitPrice?: number;
    discountPercent?: number;
    taxPercent?: number;
    totalAmount: number;
  }>;
}

interface QuoteLine {
  productId: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
}

export function QuotationsScreen({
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
  const [tab, setTab] = useState<QuoteTab>('list');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [quotations, setQuotations] = useState<QuotationRow[]>([]);
  const [dealers, setDealers] = useState<CachedDealer[]>([]);
  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [businessProfile, setBusinessProfile] = useState<MobileBusinessProfile | null>(null);
  const [printFormat, setPrintFormat] = useState<MobilePrintFormat>('CLASSIC');

  const [dealerId, setDealerId] = useState('');
  const [dealerPickerOpen, setDealerPickerOpen] = useState(false);
  const [prodPickerIdx, setProdPickerIdx] = useState<number | null>(null);
  const [validUntil, setValidUntil] = useState('');
  const [currencyCode, setCurrencyCode] = useState('INR');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [termsAndNotes, setTermsAndNotes] = useState('Prices valid for 15 days. Taxes extra as applicable.');
  const [lines, setLines] = useState<QuoteLine[]>([
    { productId: '', quantity: '1', unitPrice: '0', discountPercent: '0' },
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
      setError('Quotations require internet connection to fetch/create cloud estimates.');
      return;
    }
    setLoading(true);
    try {
      const [qRows, livePrefs] = await Promise.all([
        mobileApiFetch<QuotationRow[]>('/quotations'),
        mobileApiFetch<MobileBusinessProfile>('/business/preferences').catch(() => null),
      ]);
      setQuotations(Array.isArray(qRows) ? qRows : []);
      if (livePrefs) {
        const mergedBiz = { ...biz, ...livePrefs };
        setBusinessProfile(mergedBiz);
        setPrintFormat(resolveMobilePrintFormat(mergedBiz));
        await saveCachedBusinessProfile(mergedBiz);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quotations');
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
        subtitle: `${p.sku} • ${formatInr(p.dealerPrice > 0 ? p.dealerPrice : p.sellingPrice)}`,
      })),
    [products],
  );

  const estimateTotal = useMemo(() => {
    return lines.reduce((sum, l) => {
      const p = productMap.get(l.productId);
      const qty = Number(l.quantity) || 0;
      if (!p || qty <= 0) return sum;
      const calc = calculateLineTotals({
        quantity: qty,
        unitPrice: Number(l.unitPrice) || 0,
        discountPercent: Number(l.discountPercent) || 0,
        taxPercent: p.taxPercent || 0,
        isGstApplicable: true,
      });
      return sum + calc.netAmount;
    }, 0);
  }, [lines, productMap]);

  async function handleCreate() {
    setError(null);
    setSuccess(null);
    const valid = lines.filter((l) => l.productId && Number(l.quantity) > 0);
    if (!dealerId || valid.length === 0) {
      setError('Select customer/dealer and at least one product.');
      return;
    }
    setBusyId('create');
    try {
      const created = await mobileApiFetch<QuotationRow>('/quotations', {
        method: 'POST',
        body: JSON.stringify({
          dealerId,
          validUntil: validUntil.trim() || undefined,
          currencyCode,
          exchangeRate: Number(exchangeRate) > 0 ? Number(exchangeRate) : 1,
          termsAndNotes: termsAndNotes.trim() || undefined,
          items: valid.map((l) => ({
            productId: l.productId,
            quantity: Number(l.quantity),
            unitPrice: Number(l.unitPrice) || 0,
            discountPercent: Number(l.discountPercent) || 0,
          })),
        }),
      });
      setSuccess(`Quotation ${created.quotationNumber} created.`);
      setLines([{ productId: '', quantity: '1', unitPrice: '0', discountPercent: '0' }]);
      setTab('list');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create quotation');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConvert(q: QuotationRow) {
    setBusyId(q.id);
    setError(null);
    setSuccess(null);
    try {
      const res = await mobileApiFetch<{ invoice: { invoiceNumber: string } }>(
        `/quotations/${q.id}/convert-to-invoice`,
        { method: 'POST' },
      );
      setSuccess(`Converted ${q.quotationNumber} to Invoice ${res.invoice?.invoiceNumber ?? ''}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert quotation');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConvertToChallan(q: QuotationRow) {
    setBusyId(q.id);
    setError(null);
    setSuccess(null);
    try {
      const res = await mobileApiFetch<{ challan: { challanNumber: string } }>(
        `/quotations/${q.id}/convert-to-challan`,
        { method: 'POST' },
      );
      setSuccess(`Converted ${q.quotationNumber} to Challan ${res.challan?.challanNumber ?? ''}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert quotation to challan');
    } finally {
      setBusyId(null);
    }
  }

  function getQuoteHtml(q: QuotationRow) {
    return buildMobileVoucherPdfHtml({
      docHeading: 'Quotation / Estimate',
      docNumber: q.quotationNumber,
      docDate: q.quotationDate,
      validUntil: q.validUntil,
      partyLabel: 'Prepared For',
      partyName: q.dealer.shopName || q.dealer.name,
      partyMeta: [
        q.dealer.name !== q.dealer.shopName ? q.dealer.name : null,
        q.dealer.mobile ? `Ph: ${q.dealer.mobile}` : null,
      ]
        .filter(Boolean)
        .join(' • '),
      partyGstin: q.dealer.gstin,
      items: q.items.map((it) => ({
        name: it.product.name,
        sublabel: it.product.sku ? `SKU: ${it.product.sku}` : null,
        hsnCode: it.product.hsnCode,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice ?? (it.quantity > 0 ? it.totalAmount / it.quantity : 0)),
        discountPercent: Number(it.discountPercent || 0),
        taxPercent: Number(it.taxPercent || 0),
        totalAmount: it.totalAmount,
      })),
      subtotal: q.subtotal,
      discountAmount: q.discountAmount,
      taxAmount: q.taxAmount,
      totalAmount: q.totalAmount,
      notesText: q.termsAndNotes || businessProfile?.invoiceFooterNote,
      business: businessProfile,
      template: printFormat,
      pageSize: businessProfile?.invoicePageSize,
      showHsn: q.items.some((it) => Boolean(it.product.hsnCode)),
      showGstSplit: true,
    });
  }

  function shareQuoteWhatsApp(q: QuotationRow) {
    void shareMobilePdfFile({
      html: getQuoteHtml(q),
      filename: `Quotation-${q.quotationNumber}`,
      dialogTitle: `Send Quotation ${q.quotationNumber} PDF`,
      pageSize: businessProfile?.invoicePageSize,
    });
  }

  function emailQuotePdf(q: QuotationRow) {
    const company = businessProfile?.name?.trim() || 'Authorized Company';
    void emailMobilePdfFile({
      html: getQuoteHtml(q),
      filename: `Quotation-${q.quotationNumber}`,
      toEmail: q.dealer.email,
      subject: `Quotation ${q.quotationNumber} - ${company}`,
      body: [
        `Dear ${q.dealer.shopName || q.dealer.name},`,
        `Please find attached PDF of Quotation ${q.quotationNumber} dated ${formatShortDate(q.quotationDate)} for ${formatInr(q.totalAmount)}.`,
        formatMobileCompanySignature(businessProfile),
      ].join('\n\n'),
      pageSize: businessProfile?.invoicePageSize,
    });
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
            { key: 'list', label: `Quotations (${quotations.length})` },
            { key: 'create', label: '+ New Estimate' },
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

      {tab === 'list' && quotations.length > 0 && (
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
        (quotations.length === 0 ? (
          <EmptyNotice title="No quotations yet" subtitle="Create estimates and convert them to delivery challans or invoices in one tap." />
        ) : (
          quotations.map((q) => (
            <View key={q.id} style={commonStyles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.quoteNo}>{q.quotationNumber}</Text>
                  <Text style={styles.partyName}>{q.dealer.shopName || q.dealer.name}</Text>
                  <Text style={styles.meta}>
                    {formatShortDate(q.quotationDate)}
                    {q.validUntil ? ` • Valid till ${formatShortDate(q.validUntil)}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={styles.amountTxt}>{formatInr(q.totalAmount)}</Text>
                  {q.currencyCode && q.currencyCode !== 'INR' && (
                    <Text style={styles.fxTxt}>
                      {q.currencyCode} {(q.totalAmount / (q.exchangeRate || 1)).toFixed(2)}
                    </Text>
                  )}
                  <StatusPill
                    label={q.status}
                    tone={
                      q.status === 'CONVERTED' || q.status === 'CHALLAN_ISSUED'
                        ? 'emerald'
                        : q.status === 'REJECTED'
                          ? 'rose'
                          : 'indigo'
                    }
                  />
                </View>
              </View>

              <View style={[styles.rowBetween, { marginTop: 12, gap: 6, flexWrap: 'wrap' }]}>
                <TouchableOpacity onPress={() => shareQuoteWhatsApp(q)} style={styles.waBtn}>
                  <Text style={styles.waBtnTxt}>WhatsApp PDF</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => emailQuotePdf(q)}
                  style={styles.emailBtn}
                >
                  <Text style={styles.emailBtnTxt}>Email PDF</Text>
                </TouchableOpacity>
                {canCreate && online && q.status !== 'CONVERTED' && q.status !== 'REJECTED' && (
                  <>
                    {q.status !== 'CHALLAN_ISSUED' && (
                      <TouchableOpacity
                        onPress={() => void handleConvertToChallan(q)}
                        disabled={busyId === q.id}
                        style={[styles.challanBtn, { flex: 1 }]}
                      >
                        {busyId === q.id ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
                            To Challan
                          </Text>
                        )}
                      </TouchableOpacity>
                    )}
                    {!q.convertedInvId && (
                      <TouchableOpacity
                        onPress={() => void handleConvert(q)}
                        disabled={busyId === q.id}
                        style={[commonStyles.primaryBtn, { flex: 1, paddingVertical: 8 }]}
                      >
                        {busyId === q.id ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
                            To Invoice
                          </Text>
                        )}
                      </TouchableOpacity>
                    )}
                  </>
                )}
              </View>
            </View>
          ))
        ))}

      {tab === 'create' && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>New Quotation / Estimate</Text>

          <View style={styles.rowBetween}>
            <Text style={commonStyles.label}>Customer / Dealer *</Text>
            {canAddParty && (
              <TouchableOpacity onPress={() => setQuickPartyInitial('')}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.primary }}>+ New Party</Text>
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity onPress={() => setDealerPickerOpen(true)} style={[commonStyles.input, { marginBottom: 10 }]}>
            <Text style={{ color: dealerId ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
              {dealers.find((d) => d.id === dealerId)?.shopName || 'Select Customer / Dealer...'}
            </Text>
          </TouchableOpacity>

          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={commonStyles.label}>Valid Until (YYYY-MM-DD)</Text>
              <TextInput
                value={validUntil}
                onChangeText={setValidUntil}
                placeholder="Optional"
                style={commonStyles.input}
              />
            </View>
            <View style={{ flex: 0.7 }}>
              <Text style={commonStyles.label}>Rate (₹)</Text>
              <TextInput
                value={exchangeRate}
                onChangeText={setExchangeRate}
                editable={currencyCode !== 'INR'}
                keyboardType="numeric"
                style={commonStyles.input}
              />
            </View>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 10 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {SUPPORTED_CURRENCIES.map((c) => (
                <TouchableOpacity
                  key={c.code}
                  onPress={() => {
                    setCurrencyCode(c.code);
                    if (c.code === 'INR') setExchangeRate('1');
                  }}
                  style={[
                    styles.currChip,
                    currencyCode === c.code && { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: currencyCode === c.code ? COLORS.primary : COLORS.muted,
                    }}
                  >
                    {c.code} ({c.symbol})
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          {lines.map((line, idx) => {
            const p = productMap.get(line.productId);
            return (
              <View key={idx} style={styles.lineBox}>
                <TouchableOpacity onPress={() => setProdPickerIdx(idx)} style={commonStyles.input}>
                  <Text style={{ color: p ? COLORS.text : COLORS.muted, fontWeight: '600' }}>
                    {p ? p.name : `Select Product #${idx + 1}...`}
                  </Text>
                </TouchableOpacity>
                <View style={[styles.rowBetween, { marginTop: 8 }]}>
                  <TextInput
                    value={line.quantity}
                    onChangeText={(v) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: v } : r)))}
                    keyboardType="numeric"
                    placeholder="Qty"
                    style={[commonStyles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={line.unitPrice}
                    onChangeText={(v) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unitPrice: v } : r)))}
                    keyboardType="numeric"
                    placeholder="Rate ₹"
                    style={[commonStyles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={line.discountPercent}
                    onChangeText={(v) =>
                      setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, discountPercent: v } : r)))
                    }
                    keyboardType="numeric"
                    placeholder="Disc%"
                    style={[commonStyles.input, { flex: 0.8 }]}
                  />
                </View>
              </View>
            );
          })}

          <TouchableOpacity
            onPress={() =>
              setLines((prev) => [...prev, { productId: '', quantity: '1', unitPrice: '0', discountPercent: '0' }])
            }
            style={[commonStyles.outlineBtn, { marginTop: 8 }]}
          >
            <Text style={commonStyles.outlineBtnText}>+ Add Line Item</Text>
          </TouchableOpacity>

          <TextInput
            value={termsAndNotes}
            onChangeText={setTermsAndNotes}
            multiline
            placeholder="Terms & Notes"
            style={[commonStyles.input, { marginTop: 10 }]}
          />

          <View style={[styles.rowBetween, { marginTop: 12 }]}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.muted }}>Estimate Total</Text>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: COLORS.text }}>{formatInr(estimateTotal)}</Text>
              {currencyCode !== 'INR' && Number(exchangeRate) > 0 && (
                <Text style={styles.fxTxt}>
                  ≈ {currencyCode} {(estimateTotal / Number(exchangeRate)).toFixed(2)}
                </Text>
              )}
            </View>
          </View>

          <TouchableOpacity
            onPress={() => void handleCreate()}
            disabled={busyId === 'create' || !online}
            style={[commonStyles.primaryBtn, { marginTop: 14, opacity: online ? 1 : 0.5 }]}
          >
            {busyId === 'create' ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>Save Quotation</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      <SearchPickerModal
        visible={dealerPickerOpen}
        title="Select Customer / Dealer"
        placeholder="Search customer or dealer..."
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
  quoteNo: { fontSize: 15, fontWeight: '800', color: COLORS.primary },
  partyName: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  meta: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  amountTxt: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  fxTxt: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  waBtn: {
    backgroundColor: COLORS.emeraldSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
  },
  waBtnTxt: { fontSize: 12, fontWeight: '700', color: COLORS.emerald },
  emailBtn: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
  },
  emailBtnTxt: { fontSize: 12, fontWeight: '700', color: '#0369A1' },
  challanBtn: {
    backgroundColor: '#0D9488',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  currChip: {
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
