import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { getCachedBusinessProfile } from '../lib/offline-db';
import { COLORS, RADIUS, SHADOWS, formatShortDate } from '../lib/theme';
import type { MobileBusinessProfile } from '../lib/types';

export type MobileTallySide = 'DR' | 'CR';

export interface MobileTallyLedgerEntry {
  id: string;
  date: string;
  particulars: string;
  vchType: string;
  vchNo: string;
  narration?: string | null;
  debit: number;
  credit: number;
  runningBalance: number;
}

export interface MobileTallyLedger {
  title: string;
  accountName: string;
  accountMeta?: string | null;
  periodLabel?: string | null;
  partyPhone?: string | null;
  normalSide: MobileTallySide;
  openingBalance: number;
  closingBalance: number;
  entries: MobileTallyLedgerEntry[];
}

export function formatMobileVoucherType(raw: string | null | undefined): string {
  const map: Record<string, string> = {
    SALES_INVOICE: 'Sales',
    PAYMENT: 'Receipt',
    CREDIT_NOTE: 'Credit Note',
    PURCHASE_BILL: 'Purchase',
    SUPPLIER_PAYMENT: 'Payment',
    PURCHASE_RETURN: 'Debit Note',
    MANUAL_JOURNAL: 'Journal',
    OPENING_BALANCE: 'Opening',
    EXPENSE: 'Payment',
    CONTRA: 'Contra',
  };
  if (!raw) return 'Journal';
  return map[raw] ?? raw.replace(/_/g, ' ');
}

export function deriveMobileParticulars(
  vchTypeRaw: string,
  debit: number,
  narration?: string | null,
): { label: string; sub: string | null } {
  const cleanType = formatMobileVoucherType(vchTypeRaw);
  const prefix = debit > 0 ? 'To' : 'By';
  let counter = cleanType;

  if (vchTypeRaw === 'SALES_INVOICE') counter = 'Sales Account';
  else if (vchTypeRaw === 'PAYMENT') counter = 'Cash / Bank A/c';
  else if (vchTypeRaw === 'CREDIT_NOTE') counter = 'Sales Return / Credit Note';
  else if (vchTypeRaw === 'PURCHASE_BILL') counter = 'Purchase Account';
  else if (vchTypeRaw === 'SUPPLIER_PAYMENT') counter = 'Cash / Bank A/c';
  else if (vchTypeRaw === 'PURCHASE_RETURN') counter = 'Purchase Return / Debit Note';
  else if (narration && narration.trim()) {
    counter = narration.trim();
  }

  return {
    label: `${prefix} ${counter}`,
    sub: narration && narration.trim() && counter !== narration.trim() ? narration.trim() : null,
  };
}

function getBalSide(val: number, normalSide: MobileTallySide): 'Dr' | 'Cr' {
  if (val === 0) return normalSide === 'DR' ? 'Dr' : 'Cr';
  if (normalSide === 'DR') return val >= 0 ? 'Dr' : 'Cr';
  return val >= 0 ? 'Cr' : 'Dr';
}

function fmtAmt(val: number): string {
  return Math.abs(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtBal(val: number, normalSide: MobileTallySide): string {
  return `₹${fmtAmt(val)} ${getBalSide(val, normalSide)}`;
}

function formatTallyTextStatement(
  ledger: MobileTallyLedger,
  business?: MobileBusinessProfile | null,
): string {
  const company = business?.name?.trim() || 'CosmoTrack ERP';
  const totalDebit = ledger.entries.reduce((s, e) => s + Number(e.debit || 0), 0);
  const totalCredit = ledger.entries.reduce((s, e) => s + Number(e.credit || 0), 0);

  const lines: string[] = [
    `*${company}*`,
    ...(business?.gstin ? [`GSTIN: ${business.gstin}`] : []),
    '================================',
    `*${ledger.title}*`,
    `Account: *${ledger.accountName}*`,
    ...(ledger.accountMeta ? [ledger.accountMeta] : []),
    `Period: ${ledger.periodLabel || 'All Transactions'}`,
    '--------------------------------',
    `Opening Balance: ${fmtBal(ledger.openingBalance, ledger.normalSide)}`,
    '--------------------------------',
  ];

  if (ledger.entries.length === 0) {
    lines.push('No voucher entries recorded.');
  } else {
    ledger.entries.forEach((e) => {
      const drCr = e.debit > 0 ? `Dr ₹${fmtAmt(e.debit)}` : `Cr ₹${fmtAmt(e.credit)}`;
      lines.push(
        `${formatShortDate(e.date)} | ${e.vchType} (${e.vchNo}) | ${e.particulars} | ${drCr} | Bal: ${fmtBal(e.runningBalance, ledger.normalSide)}`,
      );
    });
  }

  lines.push('--------------------------------');
  lines.push(`Total Debit: ₹${fmtAmt(totalDebit)}`);
  lines.push(`Total Credit: ₹${fmtAmt(totalCredit)}`);
  lines.push(`*Closing Balance: ${fmtBal(ledger.closingBalance, ledger.normalSide)}*`);
  lines.push('Generated via CosmoTrack ERP • Power By D.G.Yard');
  return lines.join('\n');
}

export function TallyLedgerModal({
  visible,
  loading,
  ledger,
  onClose,
}: {
  visible: boolean;
  loading?: boolean;
  ledger: MobileTallyLedger | null;
  onClose: () => void;
}) {
  const [business, setBusiness] = useState<MobileBusinessProfile | null>(null);

  useEffect(() => {
    if (!visible) return;
    void getCachedBusinessProfile()
      .then((b) => setBusiness(b))
      .catch(() => undefined);
  }, [visible]);

  const entries = ledger?.entries ?? [];
  const totalDebit = entries.reduce((s, e) => s + Number(e.debit || 0), 0);
  const totalCredit = entries.reduce((s, e) => s + Number(e.credit || 0), 0);
  const normalSide: MobileTallySide = ledger?.normalSide ?? 'DR';
  const openingBal = ledger?.openingBalance ?? 0;
  const closingBal = ledger?.closingBalance ?? openingBal;
  const openSide = getBalSide(openingBal, normalSide);
  const closeSide = getBalSide(closingBal, normalSide);

  const openingAbs = Math.abs(openingBal);
  const closingAbs = Math.abs(closingBal);
  const drWithOpen = totalDebit + (openSide === 'Dr' ? openingAbs : 0);
  const crWithOpen = totalCredit + (openSide === 'Cr' ? openingAbs : 0);
  const closingOnDr = closeSide === 'Cr' ? closingAbs : 0;
  const closingOnCr = closeSide === 'Dr' ? closingAbs : 0;
  const grandTotal = Math.max(drWithOpen + closingOnDr, crWithOpen + closingOnCr);

  async function handleSharePrint() {
    if (!ledger) return;
    try {
      const message = formatTallyTextStatement(ledger, business);
      await Share.share({
        title: `${ledger.accountName} - ${ledger.title}`,
        message,
      });
    } catch (err) {
      Alert.alert('Share Failed', err instanceof Error ? err.message : 'Unable to share ledger');
    }
  }

  async function handleWhatsApp() {
    if (!ledger) return;
    const raw = (ledger.partyPhone || '').replace(/[^0-9]/g, '');
    if (!raw) {
      Alert.alert('No Mobile Number', 'Use Share / Print Statement to send via any app.');
      return;
    }
    const phone = raw.length === 10 ? `91${raw}` : raw;
    const text = formatTallyTextStatement(ledger, business);
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      Alert.alert('WhatsApp Unavailable', 'Install WhatsApp or use Share / Print Statement.');
      return;
    }
    await Linking.openURL(url);
  }

  const companyAddr = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter((p) => Boolean(p && String(p).trim()))
    .join(', ');

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.topTitle}>Tally Ledger Statement</Text>
            <Text numberOfLines={1} style={styles.topSub}>
              {ledger?.accountName || 'Loading Ledger...'}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.doneBtn}>
            <Text style={styles.doneText}>Close</Text>
          </TouchableOpacity>
        </View>

        {loading || !ledger ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.loadingTxt}>Loading Tally Ledger Statement...</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.scroll}>
            {/* Paper Statement Sheet */}
            <View style={styles.sheet}>
              {/* Company Header */}
              <View style={styles.companyHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.bizName}>{business?.name || 'CosmoTrack ERP'}</Text>
                  {companyAddr ? <Text style={styles.metaTxt}>{companyAddr}</Text> : null}
                  {business?.gstin ? (
                    <Text style={styles.metaTxtBold}>GSTIN: {business.gstin}</Text>
                  ) : null}
                  {business?.phone ? <Text style={styles.metaTxt}>Ph: {business.phone}</Text> : null}
                </View>
                <View style={styles.docBadge}>
                  <Text style={styles.docBadgeTxt}>{ledger.title}</Text>
                </View>
              </View>

              {/* Party / Account Bar */}
              <View style={styles.partyBox}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.miniLbl}>Ledger Account</Text>
                  <Text style={styles.partyName}>{ledger.accountName}</Text>
                  {ledger.accountMeta ? <Text style={styles.metaTxt}>{ledger.accountMeta}</Text> : null}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.miniLbl}>Period</Text>
                  <Text style={styles.metaTxtBold}>{ledger.periodLabel || 'All Transactions'}</Text>
                </View>
              </View>

              {/* Summary Strip */}
              <View style={styles.summaryStrip}>
                <View style={styles.sumCell}>
                  <Text style={styles.sumLbl}>Opening</Text>
                  <Text style={styles.sumVal}>{fmtBal(openingBal, normalSide)}</Text>
                </View>
                <View style={styles.sumCell}>
                  <Text style={styles.sumLbl}>Debit</Text>
                  <Text style={styles.sumVal}>₹{fmtAmt(totalDebit)}</Text>
                </View>
                <View style={styles.sumCell}>
                  <Text style={styles.sumLbl}>Credit</Text>
                  <Text style={styles.sumVal}>₹{fmtAmt(totalCredit)}</Text>
                </View>
                <View style={[styles.sumCell, styles.sumCellHighlight]}>
                  <Text style={styles.sumLbl}>Closing</Text>
                  <Text style={[styles.sumVal, { color: COLORS.primary }]}>
                    {fmtBal(closingBal, normalSide)}
                  </Text>
                </View>
              </View>

              {/* Tally Tabular Ledger (Horizontally scrollable for crisp columns) */}
              <ScrollView horizontal showsHorizontalScrollIndicator style={styles.tblScroll}>
                <View style={styles.tableBox}>
                  <View style={[styles.tr, styles.thRow]}>
                    <Text style={[styles.th, styles.wDate]}>Date</Text>
                    <Text style={[styles.th, styles.wPart]}>Particulars</Text>
                    <Text style={[styles.th, styles.wType]}>Vch Type</Text>
                    <Text style={[styles.th, styles.wNo]}>Vch No.</Text>
                    <Text style={[styles.th, styles.wAmt, styles.num]}>Debit (₹)</Text>
                    <Text style={[styles.th, styles.wAmt, styles.num]}>Credit (₹)</Text>
                    <Text style={[styles.th, styles.wBal, styles.num]}>Balance</Text>
                  </View>

                  {/* Opening Balance Row */}
                  <View style={[styles.tr, styles.trMuted]}>
                    <Text style={[styles.td, styles.wDate]}>Opening</Text>
                    <Text style={[styles.tdBold, styles.wPart]}>
                      {openSide === 'Dr' ? 'To Opening Balance' : 'By Opening Balance'}
                    </Text>
                    <Text style={[styles.td, styles.wType]}>—</Text>
                    <Text style={[styles.td, styles.wNo]}>—</Text>
                    <Text style={[styles.td, styles.wAmt, styles.num]}>
                      {openSide === 'Dr' && openingAbs > 0 ? fmtAmt(openingAbs) : ''}
                    </Text>
                    <Text style={[styles.td, styles.wAmt, styles.num]}>
                      {openSide === 'Cr' && openingAbs > 0 ? fmtAmt(openingAbs) : ''}
                    </Text>
                    <Text style={[styles.tdBold, styles.wBal, styles.num]}>
                      {fmtBal(openingBal, normalSide)}
                    </Text>
                  </View>

                  {entries.length === 0 ? (
                    <View style={styles.emptyRow}>
                      <Text style={styles.metaTxt}>No voucher entries recorded in this period.</Text>
                    </View>
                  ) : (
                    entries.map((row) => (
                      <View key={row.id} style={styles.tr}>
                        <Text style={[styles.td, styles.wDate]}>{formatShortDate(row.date)}</Text>
                        <View style={[styles.tdCell, styles.wPart]}>
                          <Text style={styles.tdBold}>{row.particulars}</Text>
                          {row.narration ? <Text style={styles.tdNote}>{row.narration}</Text> : null}
                        </View>
                        <Text style={[styles.td, styles.wType]}>{row.vchType}</Text>
                        <Text style={[styles.tdBold, styles.wNo]}>{row.vchNo}</Text>
                        <Text style={[styles.td, styles.wAmt, styles.num]}>
                          {row.debit > 0 ? fmtAmt(row.debit) : ''}
                        </Text>
                        <Text style={[styles.td, styles.wAmt, styles.num]}>
                          {row.credit > 0 ? fmtAmt(row.credit) : ''}
                        </Text>
                        <Text style={[styles.tdBold, styles.wBal, styles.num]}>
                          {fmtBal(row.runningBalance, normalSide)}
                        </Text>
                      </View>
                    ))
                  )}

                  {/* Current Total */}
                  <View style={[styles.tr, styles.trTotal]}>
                    <Text style={[styles.td, styles.wDate]} />
                    <Text style={[styles.tdBold, styles.wPart]}>Current Total</Text>
                    <Text style={[styles.td, styles.wType]} />
                    <Text style={[styles.td, styles.wNo]} />
                    <Text style={[styles.tdBold, styles.wAmt, styles.num]}>{fmtAmt(totalDebit)}</Text>
                    <Text style={[styles.tdBold, styles.wAmt, styles.num]}>{fmtAmt(totalCredit)}</Text>
                    <Text style={[styles.td, styles.wBal]} />
                  </View>

                  {/* Closing Balance */}
                  <View style={[styles.tr, styles.trClosing]}>
                    <Text style={[styles.td, styles.wDate]}>Closing</Text>
                    <Text style={[styles.tdBold, styles.wPart]}>
                      {closeSide === 'Dr' ? 'By Closing Balance c/f' : 'To Closing Balance c/f'}
                    </Text>
                    <Text style={[styles.td, styles.wType]} />
                    <Text style={[styles.td, styles.wNo]} />
                    <Text style={[styles.td, styles.wAmt, styles.num]}>
                      {closingOnDr > 0 ? fmtAmt(closingOnDr) : ''}
                    </Text>
                    <Text style={[styles.td, styles.wAmt, styles.num]}>
                      {closingOnCr > 0 ? fmtAmt(closingOnCr) : ''}
                    </Text>
                    <Text style={[styles.tdBold, styles.wBal, styles.num, { color: COLORS.primary }]}>
                      {fmtBal(closingBal, normalSide)}
                    </Text>
                  </View>

                  {/* Grand Total */}
                  <View style={[styles.tr, styles.trGrand]}>
                    <Text style={[styles.td, styles.wDate]} />
                    <Text style={[styles.tdGrand, styles.wPart]}>Grand Total (Tallied)</Text>
                    <Text style={[styles.td, styles.wType]} />
                    <Text style={[styles.td, styles.wNo]} />
                    <Text style={[styles.tdGrand, styles.wAmt, styles.num]}>{fmtAmt(grandTotal)}</Text>
                    <Text style={[styles.tdGrand, styles.wAmt, styles.num]}>{fmtAmt(grandTotal)}</Text>
                    <Text style={[styles.tdGrand, styles.wBal, styles.num, { color: COLORS.primary }]}>
                      {fmtBal(closingBal, normalSide)}
                    </Text>
                  </View>
                </View>
              </ScrollView>

              <Text style={styles.sheetFooter}>
                Swipe table sideways to view full Dr/Cr columns • CosmoTrack ERP
              </Text>
            </View>

            {/* Share / Print / WhatsApp Actions */}
            <View style={styles.actionRow}>
              <TouchableOpacity
                onPress={() => void handleSharePrint()}
                style={[styles.actBtn, styles.printBtn]}
              >
                <Text style={styles.actTxt}>Print / Share Statement</Text>
              </TouchableOpacity>
              {ledger.partyPhone ? (
                <TouchableOpacity
                  onPress={() => void handleWhatsApp()}
                  style={[styles.actBtn, styles.waBtn]}
                >
                  <Text style={styles.actTxt}>WhatsApp Party</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </ScrollView>
        )}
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
    backgroundColor: '#FFFFFF',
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
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingTxt: { fontSize: 13, fontWeight: '600', color: COLORS.muted },
  scroll: { padding: 14, gap: 14, paddingBottom: 36 },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 14,
    gap: 12,
    ...SHADOWS.card,
  },
  companyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1.5,
    borderBottomColor: '#CBD5E1',
    paddingBottom: 10,
    gap: 8,
  },
  bizName: { fontSize: 15, fontWeight: '800', color: COLORS.text, textTransform: 'uppercase' },
  metaTxt: { fontSize: 10.5, color: COLORS.muted, marginTop: 1 },
  metaTxtBold: { fontSize: 10.5, fontWeight: '700', color: COLORS.textSecondary, marginTop: 1 },
  docBadge: {
    borderWidth: 1,
    borderColor: COLORS.primarySoft,
    backgroundColor: COLORS.primarySoft,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  docBadgeTxt: { fontSize: 9.5, fontWeight: '800', color: COLORS.primary },
  partyBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 10,
  },
  miniLbl: { fontSize: 9.5, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  partyName: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginTop: 1 },
  summaryStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    backgroundColor: '#F8FAFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 8,
  },
  sumCell: { width: '48%', paddingHorizontal: 4, paddingVertical: 2 },
  sumCellHighlight: { backgroundColor: '#EEF2FF', borderRadius: 8, paddingHorizontal: 6 },
  sumLbl: { fontSize: 9.5, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  sumVal: { fontSize: 12, fontWeight: '800', color: COLORS.text, marginTop: 1 },
  tblScroll: { borderRadius: 10, borderWidth: 1, borderColor: '#CBD5E1' },
  tableBox: { minWidth: 660, backgroundColor: '#FFFFFF' },
  tr: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  thRow: { backgroundColor: '#F1F5F9', borderBottomWidth: 1.5, borderBottomColor: '#94A3B8' },
  trMuted: { backgroundColor: '#F8FAFC' },
  trTotal: { backgroundColor: '#F8FAFC', borderTopWidth: 1.5, borderTopColor: '#94A3B8' },
  trClosing: { backgroundColor: '#FFFFFF' },
  trGrand: { backgroundColor: '#EEF2FF', borderTopWidth: 1.5, borderTopColor: '#4F46E5' },
  th: {
    paddingHorizontal: 8,
    paddingVertical: 8,
    fontSize: 10,
    fontWeight: '800',
    color: '#1E293B',
    textTransform: 'uppercase',
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  tdCell: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRightWidth: 1,
    borderRightColor: '#E2E8F0',
    justifyContent: 'center',
  },
  td: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    fontSize: 11,
    color: '#334155',
    borderRightWidth: 1,
    borderRightColor: '#E2E8F0',
  },
  tdBold: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    fontSize: 11,
    fontWeight: '700',
    color: '#0F172A',
    borderRightWidth: 1,
    borderRightColor: '#E2E8F0',
  },
  tdGrand: {
    paddingHorizontal: 8,
    paddingVertical: 8,
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0F172A',
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  tdNote: { fontSize: 9.5, color: COLORS.muted, fontStyle: 'italic', marginTop: 1 },
  wDate: { width: 82 },
  wPart: { width: 175 },
  wType: { width: 82 },
  wNo: { width: 92 },
  wAmt: { width: 88 },
  wBal: { width: 112, borderRightWidth: 0 },
  num: { textAlign: 'right' },
  emptyRow: { padding: 14, alignItems: 'center' },
  sheetFooter: { fontSize: 10, color: COLORS.muted, textAlign: 'center', marginTop: 2 },
  actionRow: { flexDirection: 'row', gap: 10 },
  actBtn: {
    flex: 1,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.card,
  },
  printBtn: { backgroundColor: COLORS.primary },
  waBtn: { backgroundColor: '#16A34A' },
  actTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});
