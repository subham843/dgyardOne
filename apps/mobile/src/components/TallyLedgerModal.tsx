import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import * as Print from 'expo-print';
import { formatMobileCompanySignature, openMobileFormalEmail } from '../lib/email-share';
import { SegmentedControl } from './IosUi';
import { getCachedBusinessProfile } from '../lib/offline-db';
import { COLORS, RADIUS, SHADOWS, formatShortDate } from '../lib/theme';
import type { MobileBusinessProfile } from '../lib/types';

export type MobileTallySide = 'DR' | 'CR';
type LedgerPagePreset = 'A4' | 'A5' | 'THERMAL_80' | 'THERMAL_58' | 'CUSTOM';
type LedgerOrientation = 'portrait' | 'landscape';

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

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatLedgerTextStatement(
  ledger: MobileTallyLedger,
  business?: MobileBusinessProfile | null,
): string {
  const company = business?.name?.trim() || 'D.G.Yard One';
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
  lines.push('Generated via D.G.Yard One • Universal Business ERP');
  return lines.join('\n');
}

function buildMobileLedgerPrintHtml(
  ledger: MobileTallyLedger,
  business: MobileBusinessProfile | null,
  opts: {
    pageSize: LedgerPagePreset;
    customWidthMm: number;
    customHeightMm: number;
    orientation: LedgerOrientation;
    showLogo: boolean;
  },
): string {
  const isThermal =
    opts.pageSize === 'THERMAL_80' ||
    opts.pageSize === 'THERMAL_58' ||
    (opts.pageSize === 'CUSTOM' && opts.customWidthMm < 120);

  let cssSize = `A4 ${opts.orientation}`;
  let marginCss = '12mm';
  if (opts.pageSize === 'A5') cssSize = `A5 ${opts.orientation}`;
  else if (opts.pageSize === 'THERMAL_80') {
    cssSize = '80mm auto';
    marginCss = '3mm';
  } else if (opts.pageSize === 'THERMAL_58') {
    cssSize = '58mm auto';
    marginCss = '2mm';
  } else if (opts.pageSize === 'CUSTOM') {
    const w = Math.max(48, Math.min(450, opts.customWidthMm || 210));
    const h = Math.max(80, Math.min(600, opts.customHeightMm || 297));
    cssSize = `${w}mm ${h}mm`;
    marginCss = w < 120 ? '3mm' : '12mm';
  }

  const company = business?.name?.trim() || 'D.G.Yard One';
  const addrParts = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter((p) => Boolean(p && String(p).trim()))
    .join(', ');
  const logoHtml =
    opts.showLogo && business?.logoDataUrl
      ? `<div class="logo-box"><img src="${escapeHtml(business.logoDataUrl)}" alt="${escapeHtml(company)}" /></div>`
      : '';

  const totalDebit = ledger.entries.reduce((s, e) => s + Number(e.debit || 0), 0);
  const totalCredit = ledger.entries.reduce((s, e) => s + Number(e.credit || 0), 0);
  const openSide = getBalSide(ledger.openingBalance, ledger.normalSide);
  const closeSide = getBalSide(ledger.closingBalance, ledger.normalSide);
  const openAbs = Math.abs(ledger.openingBalance);
  const closeAbs = Math.abs(ledger.closingBalance);
  const drWithOpen = totalDebit + (openSide === 'Dr' ? openAbs : 0);
  const crWithOpen = totalCredit + (openSide === 'Cr' ? openAbs : 0);
  const closingOnDr = closeSide === 'Cr' ? closeAbs : 0;
  const closingOnCr = closeSide === 'Dr' ? closeAbs : 0;
  const grandTotal = Math.max(drWithOpen + closingOnDr, crWithOpen + closingOnCr);

  if (isThermal) {
    const entriesHtml = ledger.entries
      .map((row) => {
        const amtStr = row.debit > 0 ? `Dr ₹${fmtAmt(row.debit)}` : `Cr ₹${fmtAmt(row.credit)}`;
        return `
          <div class="th-entry">
            <div class="th-row"><span>${escapeHtml(formatShortDate(row.date))} • ${escapeHtml(row.vchNo)}</span><strong>${escapeHtml(amtStr)}</strong></div>
            <div>${escapeHtml(row.particulars)} (${escapeHtml(row.vchType)})</div>
            <div class="th-bal">Bal: ${escapeHtml(fmtBal(row.runningBalance, ledger.normalSide))}</div>
          </div>`;
      })
      .join('');
    return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><style>
  @page { size: ${cssSize}; margin: ${marginCss}; }
  body { font-family: monospace; font-size: 10px; color: #0f172a; margin: 0; padding: 4px; }
  .head { text-align: center; border-bottom: 1px dashed #64748b; padding-bottom: 6px; margin-bottom: 6px; }
  .logo-box img { max-height: 44px; max-width: 120px; object-fit: contain; margin-bottom: 4px; }
  .co-name { font-size: 13px; font-weight: 800; text-transform: uppercase; }
  .sec { border-bottom: 1px dashed #64748b; padding: 5px 0; }
  .th-row { display: flex; justify-content: space-between; }
  .th-entry { border-bottom: 1px dotted #cbd5e1; padding: 4px 0; }
  .th-bal { text-align: right; font-weight: 700; }
</style></head>
<body>
  <div class="head">
    ${logoHtml}
    <div class="co-name">${escapeHtml(company)}</div>
    ${addrParts ? `<div>${escapeHtml(addrParts)}</div>` : ''}
    ${business?.gstin ? `<div><strong>GSTIN: ${escapeHtml(business.gstin)}</strong></div>` : ''}
    ${business?.phone ? `<div>Ph: ${escapeHtml(business.phone)}</div>` : ''}
    <div><strong>${escapeHtml(ledger.title)}</strong></div>
  </div>
  <div class="sec">
    <div><strong>${escapeHtml(ledger.accountName)}</strong></div>
    ${ledger.accountMeta ? `<div>${escapeHtml(ledger.accountMeta)}</div>` : ''}
    <div class="th-row"><span>Opening:</span><strong>${escapeHtml(fmtBal(ledger.openingBalance, ledger.normalSide))}</strong></div>
  </div>
  <div>${entriesHtml || '<div class="sec">No vouchers.</div>'}</div>
  <div class="sec">
    <div class="th-row"><span>Debit:</span><span>₹${fmtAmt(totalDebit)}</span></div>
    <div class="th-row"><span>Credit:</span><span>₹${fmtAmt(totalCredit)}</span></div>
    <div class="th-row"><strong>Closing Balance:</strong><strong>${escapeHtml(fmtBal(ledger.closingBalance, ledger.normalSide))}</strong></div>
  </div>
</body>
</html>`;
  }

  const rowsHtml = ledger.entries
    .map(
      (row) => `
      <tr>
        <td>${escapeHtml(formatShortDate(row.date))}</td>
        <td><div style="font-weight:600;">${escapeHtml(row.particulars)}</div>${row.narration ? `<div style="font-size:9px;color:#475569;font-style:italic;">${escapeHtml(row.narration)}</div>` : ''}</td>
        <td>${escapeHtml(row.vchType)}</td>
        <td style="font-weight:600;">${escapeHtml(row.vchNo)}</td>
        <td class="num">${row.debit > 0 ? fmtAmt(row.debit) : ''}</td>
        <td class="num">${row.credit > 0 ? fmtAmt(row.credit) : ''}</td>
        <td class="num" style="font-weight:700;">${escapeHtml(fmtBal(row.runningBalance, ledger.normalSide))}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><style>
  @page { size: ${cssSize}; margin: ${marginCss}; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #0f172a; margin: 0; }
  .sheet { border: 1.5px solid #1e293b; padding: 12px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1.5px solid #1e293b; padding-bottom: 8px; margin-bottom: 8px; gap: 10px; }
  .brand { display: flex; gap: 10px; align-items: flex-start; flex: 1; }
  .logo-box { width: 72px; height: 58px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 3px; display: flex; align-items: center; justify-content: center; }
  .logo-box img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .co-name { font-size: 16px; font-weight: 800; text-transform: uppercase; }
  .meta { font-size: 10px; color: #334155; margin-top: 2px; }
  .badge { border: 1px solid #334155; padding: 4px 8px; font-size: 10px; font-weight: 800; background: #f8fafc; }
  .party { display: flex; justify-content: space-between; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; margin-bottom: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th, td { border: 1px solid #94a3b8; padding: 5px 6px; vertical-align: top; }
  th { background: #f1f5f9; text-align: left; font-weight: 800; text-transform: uppercase; }
  .num { text-align: right; white-space: nowrap; }
  .tot td { background: #f8fafc; font-weight: 700; }
  .grand td { background: #eef2ff; font-weight: 800; border-top: 1.5px solid #1e293b; }
</style></head>
<body>
  <div class="sheet">
    <div class="head">
      <div class="brand">
        ${logoHtml}
        <div>
          <div class="co-name">${escapeHtml(company)}</div>
          ${business?.tagline ? `<div class="meta">${escapeHtml(business.tagline)}</div>` : ''}
          ${addrParts ? `<div class="meta">${escapeHtml(addrParts)}</div>` : ''}
          <div class="meta">${business?.gstin ? `GSTIN: <strong>${escapeHtml(business.gstin)}</strong> ` : ''}${business?.phone ? `Ph: ${escapeHtml(business.phone)}` : ''}</div>
        </div>
      </div>
      <div class="badge">${escapeHtml(ledger.title)}</div>
    </div>
    <div class="party">
      <div><div style="font-size:9px;color:#64748b;font-weight:700;">LEDGER ACCOUNT</div><div style="font-size:13px;font-weight:800;">${escapeHtml(ledger.accountName)}</div>${ledger.accountMeta ? `<div class="meta">${escapeHtml(ledger.accountMeta)}</div>` : ''}</div>
      <div class="meta" style="text-align:right;"><div><strong>Period:</strong> ${escapeHtml(ledger.periodLabel || 'All Transactions')}</div><div><strong>Printed:</strong> ${escapeHtml(formatShortDate(new Date().toISOString()))}</div></div>
    </div>
    <table>
      <thead><tr><th>Date</th><th>Particulars</th><th>Vch Type</th><th>Vch No.</th><th class="num">Debit (₹)</th><th class="num">Credit (₹)</th><th class="num">Balance</th></tr></thead>
      <tbody>
        <tr class="tot">
          <td>Opening</td><td>${openSide === 'Dr' ? 'To Opening Balance' : 'By Opening Balance'}</td><td>—</td><td>—</td>
          <td class="num">${openSide === 'Dr' && openAbs > 0 ? fmtAmt(openAbs) : ''}</td>
          <td class="num">${openSide === 'Cr' && openAbs > 0 ? fmtAmt(openAbs) : ''}</td>
          <td class="num">${escapeHtml(fmtBal(ledger.openingBalance, ledger.normalSide))}</td>
        </tr>
        ${rowsHtml || '<tr><td colspan="7" style="text-align:center;">No voucher entries recorded.</td></tr>'}
        <tr class="tot">
          <td></td><td>Current Total</td><td></td><td></td>
          <td class="num">${fmtAmt(totalDebit)}</td><td class="num">${fmtAmt(totalCredit)}</td><td></td>
        </tr>
        <tr class="tot">
          <td>Closing</td><td>${closeSide === 'Dr' ? 'By Closing Balance c/f' : 'To Closing Balance c/f'}</td><td></td><td></td>
          <td class="num">${closingOnDr > 0 ? fmtAmt(closingOnDr) : ''}</td>
          <td class="num">${closingOnCr > 0 ? fmtAmt(closingOnCr) : ''}</td>
          <td class="num">${escapeHtml(fmtBal(ledger.closingBalance, ledger.normalSide))}</td>
        </tr>
        <tr class="grand">
          <td></td><td>Grand Total</td><td></td><td></td>
          <td class="num">${fmtAmt(grandTotal)}</td><td class="num">${fmtAmt(grandTotal)}</td>
          <td class="num">${escapeHtml(fmtBal(ledger.closingBalance, ledger.normalSide))}</td>
        </tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;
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
  const [pageSize, setPageSize] = useState<LedgerPagePreset>('A4');
  const [orientation, setOrientation] = useState<LedgerOrientation>('portrait');
  const [customWidthMm, setCustomWidthMm] = useState('210');
  const [customHeightMm, setCustomHeightMm] = useState('297');
  const [showLogo, setShowLogo] = useState(true);
  const [datePreset, setDatePreset] = useState<'all' | 'today' | '7d' | 'month' | 'last_month' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [printing, setPrinting] = useState(false);

  function applyMobileDatePreset(preset: 'all' | 'today' | '7d' | 'month' | 'last_month') {
    setDatePreset(preset);
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
    } else if (preset === 'today') {
      const s = iso(now);
      setFromDate(s);
      setToDate(s);
    } else if (preset === '7d') {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      setFromDate(iso(start));
      setToDate(iso(now));
    } else if (preset === 'month') {
      setFromDate(iso(new Date(now.getFullYear(), now.getMonth(), 1)));
      setToDate(iso(now));
    } else {
      setFromDate(iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      setToDate(iso(new Date(now.getFullYear(), now.getMonth(), 0)));
    }
  }

  const filteredLedger = useMemo(() => {
    if (!ledger) return null;
    const f = fromDate.trim();
    const t = toDate.trim();
    if (!f && !t) return ledger;

    const fromMs = /^\d{4}-\d{2}-\d{2}$/.test(f) ? new Date(`${f}T00:00:00.000`).getTime() : null;
    const toMs = /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T23:59:59.999`).getTime() : null;
    if (fromMs === null && toMs === null) return ledger;

    let periodOpening = ledger.openingBalance;
    const kept: MobileTallyLedgerEntry[] = [];
    for (const entry of ledger.entries) {
      const ms = new Date(entry.date).getTime();
      if (Number.isNaN(ms)) {
        kept.push(entry);
        continue;
      }
      if (fromMs !== null && ms < fromMs) {
        periodOpening = entry.runningBalance;
        continue;
      }
      if (toMs !== null && ms > toMs) {
        continue;
      }
      kept.push(entry);
    }
    const periodClosing = kept.length > 0 ? kept[kept.length - 1].runningBalance : periodOpening;
    return {
      ...ledger,
      openingBalance: periodOpening,
      closingBalance: periodClosing,
      entries: kept,
      periodLabel: `${fromMs !== null ? formatShortDate(`${f}T00:00:00.000`) : 'Start'} to ${toMs !== null ? formatShortDate(`${t}T00:00:00.000`) : 'Today'}`,
    };
  }, [ledger, fromDate, toDate]);

  useEffect(() => {
    if (!visible) return;
    void getCachedBusinessProfile()
      .then((b) => {
        setBusiness(b);
        const stored = b?.invoicePageSize?.trim().toUpperCase();
        if (stored === 'A4' || stored === 'A5' || stored === 'THERMAL_80' || stored === 'THERMAL_58') {
          setPageSize(stored);
        } else if (stored?.startsWith('CUSTOM:')) {
          const [w, h] = stored.slice(7).split('X');
          if (w && h) {
            setPageSize('CUSTOM');
            setCustomWidthMm(w);
            setCustomHeightMm(h);
          }
        }
      })
      .catch(() => undefined);
  }, [visible]);

  const isThermal = useMemo(() => {
    if (pageSize === 'THERMAL_80' || pageSize === 'THERMAL_58') return true;
    if (pageSize === 'CUSTOM') return Number(customWidthMm) > 0 && Number(customWidthMm) < 120;
    return false;
  }, [pageSize, customWidthMm]);

  const activeLedger = filteredLedger ?? ledger;
  const entries = activeLedger?.entries ?? [];
  const totalDebit = entries.reduce((s, e) => s + Number(e.debit || 0), 0);
  const totalCredit = entries.reduce((s, e) => s + Number(e.credit || 0), 0);
  const normalSide: MobileTallySide = activeLedger?.normalSide ?? 'DR';
  const openingBal = activeLedger?.openingBalance ?? 0;
  const closingBal = activeLedger?.closingBalance ?? openingBal;
  const openSide = getBalSide(openingBal, normalSide);
  const closeSide = getBalSide(closingBal, normalSide);

  const openingAbs = Math.abs(openingBal);
  const closingAbs = Math.abs(closingBal);
  const drWithOpen = totalDebit + (openSide === 'Dr' ? openingAbs : 0);
  const crWithOpen = totalCredit + (openSide === 'Cr' ? openingAbs : 0);
  const closingOnDr = closeSide === 'Cr' ? closingAbs : 0;
  const closingOnCr = closeSide === 'Dr' ? closingAbs : 0;
  const grandTotal = Math.max(drWithOpen + closingOnDr, crWithOpen + closingOnCr);

  async function handlePrintPdf() {
    if (!activeLedger) return;
    setPrinting(true);
    try {
      const html = buildMobileLedgerPrintHtml(activeLedger, business, {
        pageSize,
        customWidthMm: Number(customWidthMm) || 210,
        customHeightMm: Number(customHeightMm) || 297,
        orientation,
        showLogo,
      });
      await Print.printAsync({ html });
    } catch (err) {
      Alert.alert('Print Error', err instanceof Error ? err.message : 'Unable to open print preview');
    } finally {
      setPrinting(false);
    }
  }

  async function handleShareText() {
    if (!activeLedger) return;
    try {
      const message = formatLedgerTextStatement(activeLedger, business);
      await Share.share({
        title: `${activeLedger.accountName} - ${activeLedger.title}`,
        message,
      });
    } catch (err) {
      Alert.alert('Share Failed', err instanceof Error ? err.message : 'Unable to share ledger');
    }
  }

  async function handleWhatsApp() {
    if (!activeLedger) return;
    const raw = (activeLedger.partyPhone || '').replace(/[^0-9]/g, '');
    if (!raw) {
      Alert.alert('No Mobile Number', 'Use Print / Save PDF or Share Statement.');
      return;
    }
    const phone = raw.length === 10 ? `91${raw}` : raw;
    const text = formatLedgerTextStatement(activeLedger, business);
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      Alert.alert('WhatsApp Unavailable', 'Install WhatsApp or use Share Statement.');
      return;
    }
    await Linking.openURL(url);
  }

  async function handleEmail() {
    if (!activeLedger) return;
    const company = business?.name?.trim() || 'D.G.Yard One';
    const subject = `${activeLedger.title} (${activeLedger.accountName}) - ${company}`;
    const body = [
      `Dear ${activeLedger.accountName},`,
      `Please find attached your ${activeLedger.title.toLowerCase()} for ${activeLedger.periodLabel || 'All Transactions'} from ${company}.`,
      [
        'Statement Summary:',
        `- Account: ${activeLedger.accountName}`,
        `- Period: ${activeLedger.periodLabel || 'All Transactions'}`,
        `- Opening Balance: ${fmtBal(openingBal, normalSide)}`,
        `- Total Debit: Rs. ${fmtAmt(totalDebit)}`,
        `- Total Credit: Rs. ${fmtAmt(totalCredit)}`,
        `- Closing Balance: ${fmtBal(closingBal, normalSide)}`,
      ].join('\n'),
      'Please find the attached ledger PDF for your records. Kindly reach out if you need any clarification.',
      formatMobileCompanySignature(business),
    ].join('\n\n');
    await openMobileFormalEmail({ subject, body });
  }

  const companyAddr = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter((p) => Boolean(p && String(p).trim()))
    .join(', ');

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.topTitle}>Ledger Statement</Text>
            <Text numberOfLines={1} style={styles.topSub}>
              {activeLedger?.accountName || 'Loading Ledger...'} • {pageSize === 'CUSTOM' ? `${customWidthMm}×${customHeightMm}mm` : pageSize.replace('_', ' ')}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.doneBtn}>
            <Text style={styles.doneText}>Close</Text>
          </TouchableOpacity>
        </View>

        {loading || !activeLedger ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.loadingTxt}>Loading Ledger Statement...</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="always">
            {/* Date Range Filter Card */}
            <View style={styles.setupCard}>
              <Text style={styles.setupTitle}>Date Range (From – To)</Text>
              <SegmentedControl
                value={datePreset}
                onChange={(k) => {
                  if (k === 'custom') setDatePreset('custom');
                  else applyMobileDatePreset(k);
                }}
                options={[
                  { key: 'all', label: 'All Dates' },
                  { key: 'today', label: 'Today' },
                  { key: '7d', label: '7 Days' },
                  { key: 'month', label: 'This Month' },
                  { key: 'last_month', label: 'Last Month' },
                  { key: 'custom', label: 'Custom' },
                ]}
              />
              <View style={styles.customRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.miniLbl}>From (YYYY-MM-DD)</Text>
                  <TextInput
                    value={fromDate}
                    onChangeText={(txt) => {
                      setDatePreset('custom');
                      setFromDate(txt);
                    }}
                    placeholder="2026-11-01"
                    placeholderTextColor="#94A3B8"
                    style={styles.miniInput}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.miniLbl}>To (YYYY-MM-DD)</Text>
                  <TextInput
                    value={toDate}
                    onChangeText={(txt) => {
                      setDatePreset('custom');
                      setToDate(txt);
                    }}
                    placeholder="2026-12-02"
                    placeholderTextColor="#94A3B8"
                    style={styles.miniInput}
                  />
                </View>
              </View>
            </View>

            {/* Page Setup & Layout Configurator (Matches Bill / Invoice Format) */}
            <View style={styles.setupCard}>
              <Text style={styles.setupTitle}>Page Setup &amp; Layout</Text>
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
                {!isThermal && (
                  <TouchableOpacity
                    onPress={() =>
                      setOrientation((o) => (o === 'portrait' ? 'landscape' : 'portrait'))
                    }
                    style={[styles.chipToggle, orientation === 'landscape' && styles.chipToggleOn]}
                  >
                    <Text
                      style={[
                        styles.chipTxt,
                        orientation === 'landscape' && styles.chipTxtOn,
                      ]}
                    >
                      {orientation === 'portrait' ? 'Portrait' : '✓ Landscape'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Paper Statement Sheet */}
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
              {/* Company Branding Header Matching Bill / Invoice Format */}
              <View style={styles.companyHeader}>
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
                  {companyAddr ? <Text style={styles.metaTxt}>{companyAddr}</Text> : null}
                  {business?.gstin ? (
                    <Text style={styles.metaTxtBold}>GSTIN: {business.gstin}</Text>
                  ) : null}
                  {business?.phone ? <Text style={styles.metaTxt}>Ph: {business.phone}</Text> : null}
                </View>
                <View style={styles.docBadge}>
                  <Text style={styles.docBadgeTxt}>{activeLedger.title}</Text>
                </View>
              </View>

              {/* Party / Account Bar */}
              <View style={styles.partyBox}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.miniLbl}>Ledger Account</Text>
                  <Text style={styles.partyName}>{activeLedger.accountName}</Text>
                  {activeLedger.accountMeta ? <Text style={styles.metaTxt}>{activeLedger.accountMeta}</Text> : null}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.miniLbl}>Period</Text>
                  <Text style={styles.metaTxtBold}>{activeLedger.periodLabel || 'All Transactions'}</Text>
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

              {/* Standard Tabular Ledger (Horizontally scrollable for crisp columns) */}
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

                  <View style={[styles.tr, styles.trTotal]}>
                    <Text style={[styles.td, styles.wDate]} />
                    <Text style={[styles.tdBold, styles.wPart]}>Current Total</Text>
                    <Text style={[styles.td, styles.wType]} />
                    <Text style={[styles.td, styles.wNo]} />
                    <Text style={[styles.tdBold, styles.wAmt, styles.num]}>{fmtAmt(totalDebit)}</Text>
                    <Text style={[styles.tdBold, styles.wAmt, styles.num]}>{fmtAmt(totalCredit)}</Text>
                    <Text style={[styles.td, styles.wBal]} />
                  </View>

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

                  <View style={[styles.tr, styles.trGrand]}>
                    <Text style={[styles.td, styles.wDate]} />
                    <Text style={[styles.tdGrand, styles.wPart]}>Grand Total</Text>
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
                Swipe table sideways to view full Dr/Cr columns • D.G.Yard One
              </Text>
            </View>

            {/* Action Buttons */}
            <View style={styles.actionRow}>
              <TouchableOpacity
                onPress={() => void handlePrintPdf()}
                disabled={printing}
                style={[styles.actBtn, styles.printBtn]}
              >
                {printing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.actTxt}>Print / Save PDF</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void handleShareText()}
                style={[styles.actBtn, styles.shareBtn]}
              >
                <Text style={styles.actTxt}>Share Text</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.actionRow}>
              <TouchableOpacity
                onPress={() => void handleEmail()}
                style={[styles.actBtn, { flex: 1, backgroundColor: '#0284C7' }]}
              >
                <Text style={styles.actTxt}>Email Ledger</Text>
              </TouchableOpacity>
              {activeLedger.partyPhone ? (
                <TouchableOpacity
                  onPress={() => void handleWhatsApp()}
                  style={[styles.actBtn, styles.waBtn, { flex: 1 }]}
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
  setupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
  },
  setupTitle: { fontSize: 12, fontWeight: '800', color: COLORS.muted, textTransform: 'uppercase' },
  customRow: { flexDirection: 'row', gap: 10 },
  miniInput: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 10,
    backgroundColor: COLORS.inputBg,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    color: COLORS.text,
  },
  toggleRow: { flexDirection: 'row', gap: 8 },
  chipToggle: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.cardMuted,
  },
  chipToggleOn: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
  },
  chipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.muted },
  chipTxtOn: { color: COLORS.primary },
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
    gap: 10,
  },
  logo: {
    width: 54,
    height: 44,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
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
  shareBtn: { backgroundColor: '#0284C7' },
  waBtn: { backgroundColor: '#16A34A' },
  actTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});
