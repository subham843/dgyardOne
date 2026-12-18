import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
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
import { SegmentedControl, StatusPill } from './IosUi';
import { COLORS, RADIUS, SHADOWS, formatInr, formatShortDate } from '../lib/theme';
import type { MobileBusinessProfile } from '../lib/types';

export interface MobileInvoiceDetail {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  isGstInvoice: boolean;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  status: string;
  dealer: {
    id: string;
    name: string;
    shopName: string;
    mobile: string;
    gstin: string | null;
    addresses?: Array<{
      addressLine?: string | null;
      city?: string | null;
      state?: string | null;
      pinCode?: string | null;
    }>;
  };
  items: Array<{
    id: string;
    productId: string;
    quantity: number;
    freeQuantity: number;
    unitPrice: number;
    discountPercent?: number;
    discountAmount: number;
    taxPercent?: number;
    taxAmount: number;
    totalAmount: number;
    product: { name: string; sku: string; hsnCode: string | null };
  }>;
}

type PagePreset = 'A4' | 'A5' | 'THERMAL_80' | 'THERMAL_58' | 'CUSTOM';

export function buildMobileInvoiceShareText(
  inv: MobileInvoiceDetail,
  business?: MobileBusinessProfile | null,
): string {
  const company = business?.name?.trim() || 'D.G.Yard One';
  const lines: string[] = [
    `*${company}*`,
    ...(business?.gstin ? [`GSTIN: ${business.gstin}`] : []),
    ...(business?.phone ? [`Phone: ${business.phone}`] : []),
    '--------------------------------',
    `*${inv.isGstInvoice ? 'TAX INVOICE (GST)' : 'BILL OF SUPPLY'}*`,
    `Invoice No: *${inv.invoiceNumber}*`,
    `Date: ${formatShortDate(inv.invoiceDate)}`,
    `Billed To: *${inv.dealer.shopName}* (${inv.dealer.name})`,
    ...(inv.dealer.gstin ? [`Party GSTIN: ${inv.dealer.gstin}`] : []),
    '--------------------------------',
    '*Items:*',
  ];

  inv.items.forEach((it, idx) => {
    const freeTxt = it.freeQuantity > 0 ? ` + ${it.freeQuantity} Free` : '';
    lines.push(
      `${idx + 1}. ${it.product.name} — ${it.quantity}${freeTxt} × ₹${Number(it.unitPrice).toFixed(2)} = *₹${Number(it.totalAmount).toFixed(2)}*`,
    );
  });

  lines.push('--------------------------------');
  lines.push(`Subtotal: ${formatInr(inv.subtotal)}`);
  if (Number(inv.discountAmount) > 0) lines.push(`Discount: -${formatInr(inv.discountAmount)}`);
  if (inv.isGstInvoice || Number(inv.taxAmount) > 0) lines.push(`GST Tax: ${formatInr(inv.taxAmount)}`);
  lines.push(`*Grand Total: ${formatInr(inv.totalAmount)}*`);
  lines.push(`Paid: ${formatInr(inv.paidAmount)} | *Balance Due: ${formatInr(inv.balanceAmount)}*`);
  if (business?.invoiceFooterNote?.trim()) {
    lines.push('--------------------------------');
    lines.push(business.invoiceFooterNote.trim());
  }
  lines.push('Thank you for your business!');
  return lines.join('\n');
}

export function InvoiceSheetModal({
  visible,
  invoice,
  business,
  onClose,
  onGoodsReturn,
}: {
  visible: boolean;
  invoice: MobileInvoiceDetail | null;
  business: MobileBusinessProfile | null;
  onClose: () => void;
  onGoodsReturn?: (inv: MobileInvoiceDetail) => void;
}) {
  const [printFormat, setPrintFormat] = useState<MobilePrintFormat>(() =>
    resolveMobilePrintFormat(business),
  );
  const [pageSize, setPageSize] = useState<PagePreset>('A4');
  const [customWidthMm, setCustomWidthMm] = useState('210');
  const [customHeightMm, setCustomHeightMm] = useState('297');
  const [showLogo, setShowLogo] = useState(true);
  const [showGstSplit, setShowGstSplit] = useState(true);

  useEffect(() => {
    setPrintFormat(resolveMobilePrintFormat(business));
    const stored = (business?.invoicePageSize || '').trim().toUpperCase();
    if (stored.startsWith('CUSTOM:')) {
      const dims = stored.slice(7).split('X');
      setPageSize('CUSTOM');
      if (dims[0]) setCustomWidthMm(dims[0]);
      if (dims[1]) setCustomHeightMm(dims[1]);
    } else if (
      stored === 'A4' ||
      stored === 'A5' ||
      stored === 'THERMAL_80' ||
      stored === 'THERMAL_58'
    ) {
      setPageSize(stored);
    }
  }, [business]);

  const isThermal = useMemo(() => {
    if (pageSize === 'THERMAL_80' || pageSize === 'THERMAL_58') return true;
    if (pageSize === 'CUSTOM') return Number(customWidthMm) > 0 && Number(customWidthMm) < 120;
    return false;
  }, [pageSize, customWidthMm]);

  if (!invoice) return null;

  const sellerAddress = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter(Boolean)
    .join(', ');
  const dealerAddr = invoice.dealer.addresses?.[0];
  const dealerAddress = dealerAddr
    ? [dealerAddr.addressLine, dealerAddr.city, dealerAddr.state, dealerAddr.pinCode]
        .filter(Boolean)
        .join(', ')
    : '';
  const totalQty = invoice.items.reduce((s, it) => s + it.quantity, 0);
  const totalFree = invoice.items.reduce((s, it) => s + (it.freeQuantity || 0), 0);
  const halfTax = Number(invoice.taxAmount || 0) / 2;

  function getInvoicePdfHtml() {
    if (!invoice) return '';
    return buildMobileVoucherPdfHtml({
      docHeading: invoice.isGstInvoice ? 'Tax Invoice' : 'Bill of Supply',
      docNumber: invoice.invoiceNumber,
      docDate: invoice.invoiceDate,
      copyLabel: 'Original for Recipient',
      partyLabel: 'Billed To / Buyer',
      partyName: invoice.dealer.shopName || invoice.dealer.name,
      partyMeta: [
        invoice.dealer.name !== invoice.dealer.shopName ? invoice.dealer.name : null,
        invoice.dealer.mobile ? `Ph: ${invoice.dealer.mobile}` : null,
      ]
        .filter(Boolean)
        .join(' • '),
      partyGstin: invoice.dealer.gstin,
      partyAddress: dealerAddress || null,
      items: invoice.items.map((it) => {
        const gross = Number(it.quantity || 0) * Number(it.unitPrice || 0);
        const computedDiscPct =
          gross > 0 && Number(it.discountAmount || 0) > 0
            ? Math.round((Number(it.discountAmount) / gross) * 10000) / 100
            : 0;
        const taxable = Math.max(0, Number(it.totalAmount || 0) - Number(it.taxAmount || 0));
        const computedTaxPct =
          taxable > 0 && Number(it.taxAmount || 0) > 0
            ? Math.round((Number(it.taxAmount) / taxable) * 10000) / 100
            : 0;
        return {
          name: it.product.name,
          sublabel: [
            it.product.sku ? `SKU: ${it.product.sku}` : null,
            it.freeQuantity > 0 ? `+${it.freeQuantity} Free` : null,
          ]
            .filter(Boolean)
            .join(' • '),
          hsnCode: it.product.hsnCode,
          quantity: it.quantity,
          freeQuantity: it.freeQuantity,
          unitPrice: Number(it.unitPrice || 0),
          discountPercent: it.discountPercent ?? computedDiscPct,
          taxPercent: it.taxPercent ?? computedTaxPct,
          totalAmount: Number(it.totalAmount || 0),
        };
      }),
      subtotal: Number(invoice.subtotal || 0),
      discountAmount: Number(invoice.discountAmount || 0),
      taxAmount: Number(invoice.taxAmount || 0),
      totalAmount: Number(invoice.totalAmount || 0),
      paidAmount: Number(invoice.paidAmount || 0),
      balanceAmount: Number(invoice.balanceAmount || 0),
      notesText: business?.invoiceFooterNote,
      business,
      template: printFormat,
      pageSize,
      customWidthMm: Number(customWidthMm) || 210,
      customHeightMm: Number(customHeightMm) || 297,
      showLogo,
      showHsn: invoice.isGstInvoice,
      showGstSplit,
    });
  }

  async function handleSharePdf() {
    if (!invoice) return;
    await shareMobilePdfFile({
      html: getInvoicePdfHtml(),
      filename: `Invoice-${invoice.invoiceNumber}`,
      dialogTitle: `Send ${invoice.invoiceNumber} PDF`,
      pageSize,
      customWidthMm: Number(customWidthMm) || 210,
      customHeightMm: Number(customHeightMm) || 297,
    });
  }

  async function handleWhatsApp() {
    await handleSharePdf();
  }

  async function handleEmail() {
    if (!invoice) return;
    const company = business?.name?.trim() || 'Authorized Company';
    const subject = `${invoice.isGstInvoice ? 'Tax Invoice' : 'Bill of Supply'} ${invoice.invoiceNumber} - ${company}`;
    const body = [
      `Dear ${invoice.dealer.shopName || invoice.dealer.name},`,
      `Please find attached PDF of ${invoice.isGstInvoice ? 'Tax Invoice' : 'Bill of Supply'} (${invoice.invoiceNumber}) dated ${formatShortDate(invoice.invoiceDate)} for ${formatInr(invoice.totalAmount)}.`,
      formatMobileCompanySignature(business),
    ].join('\n\n');
    await emailMobilePdfFile({
      html: getInvoicePdfHtml(),
      filename: `Invoice-${invoice.invoiceNumber}`,
      subject,
      body,
      pageSize,
      customWidthMm: Number(customWidthMm) || 210,
      customHeightMm: Number(customHeightMm) || 297,
    });
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <View>
            <Text style={styles.topTitle}>Invoice Format &amp; Share</Text>
            <Text style={styles.topSub}>
              {invoice.invoiceNumber} • {pageSize === 'CUSTOM' ? `${customWidthMm}×${customHeightMm}mm` : pageSize.replace('_', ' ')}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.doneBtn}>
            <Text style={styles.doneText}>Done</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scroll}>
          {/* Page Setup Configurator */}
          <View style={styles.setupCard}>
            <Text style={styles.setupTitle}>Bill Format (01 / 02 / 03)</Text>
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
            <Text style={[styles.setupTitle, { marginTop: 10 }]}>Page Size &amp; Layout</Text>
            <SegmentedControl
              value={pageSize}
              onChange={setPageSize}
              options={[
                { key: 'A4', label: 'A4' },
                { key: 'A5', label: 'A5' },
                { key: 'THERMAL_80', label: '80mm POS' },
                { key: 'THERMAL_58', label: '58mm POS' },
                { key: 'CUSTOM', label: 'Custom mm' },
              ]}
            />
            {pageSize === 'CUSTOM' && (
              <View style={styles.customRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.miniLbl}>Width (mm)</Text>
                  <TextInput
                    value={customWidthMm}
                    onChangeText={setCustomWidthMm}
                    keyboardType="numeric"
                    style={styles.miniInput}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.miniLbl}>Height (mm)</Text>
                  <TextInput
                    value={customHeightMm}
                    onChangeText={setCustomHeightMm}
                    keyboardType="numeric"
                    style={styles.miniInput}
                  />
                </View>
              </View>
            )}
            <View style={styles.toggleRow}>
              <TouchableOpacity
                onPress={() => setShowLogo((v) => !v)}
                style={[styles.chipToggle, showLogo && styles.chipToggleOn]}
              >
                <Text style={[styles.chipTxt, showLogo && styles.chipTxtOn]}>
                  {showLogo ? '✓ Show Logo' : 'Show Logo'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowGstSplit((v) => !v)}
                style={[styles.chipToggle, showGstSplit && styles.chipToggleOn]}
              >
                <Text style={[styles.chipTxt, showGstSplit && styles.chipTxtOn]}>
                  {showGstSplit ? '✓ CGST/SGST' : 'CGST/SGST'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Invoice Sheet Preview */}
          <View
            style={[
              styles.sheet,
              isThermal && {
                maxWidth: pageSize === 'THERMAL_58' ? 255 : 320,
                alignSelf: 'center',
                width: '100%',
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              {showLogo && business?.logoDataUrl ? (
                <Image
                  source={{ uri: business.logoDataUrl }}
                  style={styles.logo}
                  resizeMode="contain"
                />
              ) : null}
              <View style={{ flex: 1 }}>
                <Text style={styles.bizName}>{business?.name || 'D.G.Yard One'}</Text>
                {business?.tagline ? <Text style={styles.metaTxt}>{business.tagline}</Text> : null}
                {sellerAddress ? <Text style={styles.metaTxt}>{sellerAddress}</Text> : null}
                {business?.gstin ? (
                  <Text style={[styles.metaTxt, { fontWeight: '700' }]}>GSTIN: {business.gstin}</Text>
                ) : null}
                {business?.phone ? <Text style={styles.metaTxt}>Ph: {business.phone}</Text> : null}
              </View>
              <StatusPill
                label={invoice.isGstInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY'}
                tone={invoice.isGstInvoice ? 'indigo' : 'slate'}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.metaGrid}>
              <View style={{ flex: 1 }}>
                <Text style={styles.miniLbl}>Billed To</Text>
                <Text style={styles.buyerShop}>{invoice.dealer.shopName}</Text>
                <Text style={styles.metaTxt}>
                  {invoice.dealer.name} • {invoice.dealer.mobile}
                </Text>
                {dealerAddress ? <Text style={styles.metaTxt}>{dealerAddress}</Text> : null}
                {invoice.dealer.gstin ? (
                  <Text style={styles.metaTxt}>GSTIN: {invoice.dealer.gstin}</Text>
                ) : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.invNo}>{invoice.invoiceNumber}</Text>
                <Text style={styles.metaTxt}>{formatShortDate(invoice.invoiceDate)}</Text>
                <Text style={[styles.metaTxt, { fontWeight: '700' }]}>{invoice.status}</Text>
              </View>
            </View>

            <View style={styles.divider} />

            {/* Line Items */}
            <View style={styles.tblHead}>
              <Text style={[styles.thTxt, { flex: 1 }]}>Item</Text>
              <Text style={[styles.thTxt, { width: 48, textAlign: 'right' }]}>Qty</Text>
              <Text style={[styles.thTxt, { width: 76, textAlign: 'right' }]}>Amount</Text>
            </View>
            {invoice.items.map((it, idx) => (
              <View key={it.id} style={styles.itemRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemName}>
                    {idx + 1}. {it.product.name}
                  </Text>
                  <Text style={styles.itemSub}>
                    Rate: {formatInr(it.unitPrice)}
                    {it.product.hsnCode ? ` • HSN ${it.product.hsnCode}` : ''}
                    {Number(it.taxAmount) > 0 ? ` • Tax ${formatInr(it.taxAmount)}` : ''}
                  </Text>
                </View>
                <Text style={styles.itemQty}>
                  {it.quantity}
                  {it.freeQuantity > 0 ? `+${it.freeQuantity}F` : ''}
                </Text>
                <Text style={styles.itemAmt}>{formatInr(it.totalAmount)}</Text>
              </View>
            ))}

            <View style={styles.divider} />

            <View style={styles.totalsBox}>
              <View style={styles.totRow}>
                <Text style={styles.metaTxt}>
                  Qty: {totalQty}
                  {totalFree > 0 ? ` (+${totalFree} Free)` : ''}
                </Text>
                <Text style={styles.totVal}>Subtotal: {formatInr(invoice.subtotal)}</Text>
              </View>
              {Number(invoice.discountAmount) > 0 && (
                <View style={styles.totRow}>
                  <Text style={styles.metaTxt}>Discount</Text>
                  <Text style={[styles.totVal, { color: COLORS.rose }]}>
                    -{formatInr(invoice.discountAmount)}
                  </Text>
                </View>
              )}
              {(invoice.isGstInvoice || Number(invoice.taxAmount) > 0) &&
                (showGstSplit && invoice.isGstInvoice ? (
                  <>
                    <View style={styles.totRow}>
                      <Text style={styles.metaTxt}>CGST (50%)</Text>
                      <Text style={styles.totVal}>{formatInr(halfTax)}</Text>
                    </View>
                    <View style={styles.totRow}>
                      <Text style={styles.metaTxt}>SGST (50%)</Text>
                      <Text style={styles.totVal}>{formatInr(halfTax)}</Text>
                    </View>
                  </>
                ) : (
                  <View style={styles.totRow}>
                    <Text style={styles.metaTxt}>GST Tax</Text>
                    <Text style={styles.totVal}>{formatInr(invoice.taxAmount)}</Text>
                  </View>
                ))}
              <View style={[styles.totRow, styles.grandRow]}>
                <Text style={styles.grandLbl}>Grand Total</Text>
                <Text style={styles.grandVal}>{formatInr(invoice.totalAmount)}</Text>
              </View>
              <View style={styles.totRow}>
                <Text style={[styles.metaTxt, { color: COLORS.emerald }]}>
                  Paid: {formatInr(invoice.paidAmount)}
                </Text>
                <Text style={[styles.metaTxt, { color: COLORS.amber, fontWeight: '800' }]}>
                  Balance Due: {formatInr(invoice.balanceAmount)}
                </Text>
              </View>
            </View>

            {business?.invoiceFooterNote ? (
              <View style={styles.footerBox}>
                <Text style={styles.footerTxt}>{business.invoiceFooterNote}</Text>
              </View>
            ) : null}
          </View>

          {/* Action Buttons */}
          <View style={styles.actionRow}>
            <TouchableOpacity onPress={() => void handleWhatsApp()} style={[styles.actBtn, styles.waBtn]}>
              <Text style={styles.actBtnTxt}>WhatsApp PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => void handleEmail()} style={[styles.actBtn, styles.emailBtn]}>
              <Text style={styles.actBtnTxt}>Gmail / Email PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => void handleSharePdf()} style={[styles.actBtn, styles.shareBtn]}>
              <Text style={styles.actBtnTxt}>Share PDF</Text>
            </TouchableOpacity>
          </View>
          {onGoodsReturn && invoice.status !== 'CANCELLED' ? (
            <TouchableOpacity
              onPress={() => {
                onClose();
                onGoodsReturn(invoice);
              }}
              style={styles.retBtn}
            >
              <Text style={styles.retBtnTxt}>Create Goods Return / Credit Note</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 28, 24) : 0,
    paddingBottom: Platform.OS === 'android' ? 42 : 0,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  topTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  topSub: { fontSize: 11, color: COLORS.muted, marginTop: 1 },
  doneBtn: {
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  doneText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  scroll: { padding: 14, gap: 14, paddingBottom: 40 },
  setupCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
  },
  setupTitle: { fontSize: 12, fontWeight: '800', color: COLORS.muted, textTransform: 'uppercase' },
  customRow: { flexDirection: 'row', gap: 10 },
  miniLbl: { fontSize: 10, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  miniInput: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 10,
    backgroundColor: COLORS.inputBg,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
  },
  toggleRow: { flexDirection: 'row', gap: 8 },
  chipToggle: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipToggleOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  chipTxt: { fontSize: 11, fontWeight: '600', color: COLORS.muted },
  chipTxtOn: { color: COLORS.primary, fontWeight: '700' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: 16,
    gap: 10,
    ...SHADOWS.card,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  logo: { width: 54, height: 42, borderRadius: 6 },
  bizName: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  metaTxt: { fontSize: 11, color: COLORS.muted, marginTop: 1 },
  divider: { height: 1, backgroundColor: COLORS.border },
  metaGrid: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  buyerShop: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginTop: 2 },
  invNo: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  tblHead: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  thTxt: { fontSize: 10, fontWeight: '800', color: COLORS.muted, textTransform: 'uppercase' },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
  },
  itemName: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  itemSub: { fontSize: 10, color: COLORS.muted, marginTop: 1 },
  itemQty: { width: 48, textAlign: 'right', fontSize: 12, fontWeight: '600', color: COLORS.text },
  itemAmt: { width: 76, textAlign: 'right', fontSize: 12, fontWeight: '800', color: COLORS.text },
  totalsBox: { gap: 4 },
  totRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totVal: { fontSize: 12, fontWeight: '600', color: COLORS.text },
  grandRow: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStrong,
  },
  grandLbl: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  grandVal: { fontSize: 15, fontWeight: '800', color: COLORS.primary },
  footerBox: {
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  footerTxt: { fontSize: 10, color: COLORS.muted, lineHeight: 14 },
  actionRow: { flexDirection: 'row', gap: 10 },
  actBtn: {
    flex: 1,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  waBtn: { backgroundColor: '#059669' },
  emailBtn: { backgroundColor: '#0284C7' },
  shareBtn: { backgroundColor: COLORS.primary },
  actBtnTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  retBtn: {
    borderWidth: 1,
    borderColor: '#FECDD3',
    backgroundColor: COLORS.roseSoft,
    borderRadius: RADIUS.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  retBtnTxt: { color: COLORS.rose, fontSize: 12, fontWeight: '700' },
});
