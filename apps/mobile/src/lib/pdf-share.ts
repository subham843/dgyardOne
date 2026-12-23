import { Alert } from 'react-native';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as MailComposer from 'expo-mail-composer';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { MobileBusinessProfile } from './types';
import { formatShortDate } from './theme';

export type MobilePrintFormat = 'CLASSIC' | 'MODERN' | 'COMPACT';

export const MOBILE_PRINT_FORMAT_OPTIONS: Array<{
  value: MobilePrintFormat;
  shortLabel: string;
  label: string;
}> = [
  { value: 'CLASSIC', shortLabel: '01 Classic', label: 'Format 1 • Classic GST' },
  { value: 'MODERN', shortLabel: '02 Modern', label: 'Format 2 • Modern Executive' },
  { value: 'COMPACT', shortLabel: '03 Compact', label: 'Format 3 • Compact / Thermal' },
];

let sessionPrintFormat: MobilePrintFormat | null = null;

export function setMobileSessionPrintFormat(format: MobilePrintFormat): void {
  sessionPrintFormat = format;
}

export function resolveMobilePrintFormat(
  business?: MobileBusinessProfile | null,
  explicit?: MobilePrintFormat | null,
): MobilePrintFormat {
  if (explicit === 'CLASSIC' || explicit === 'MODERN' || explicit === 'COMPACT') return explicit;
  if (sessionPrintFormat) return sessionPrintFormat;
  const bizFormat = business?.defaultPrintFormat;
  if (bizFormat === 'CLASSIC' || bizFormat === 'MODERN' || bizFormat === 'COMPACT') {
    return bizFormat;
  }
  return 'CLASSIC';
}

function esc(raw?: string | null): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtRs(val: number): string {
  return `₹${Math.abs(Number(val) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function mobileAmountToIndianWords(amount: number): string {
  const num = Math.round(Math.abs(amount));
  if (num === 0) return 'Zero Rupees Only';

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string =>
    n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;

  const threeDigits = (n: number): string =>
    n >= 100
      ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${twoDigits(n % 100)}` : ''}`
      : twoDigits(n);

  const parts: string[] = [];
  const crore = Math.floor(num / 10000000);
  const lakh = Math.floor((num % 10000000) / 100000);
  const thousand = Math.floor((num % 100000) / 1000);
  const remainder = num % 1000;

  if (crore > 0) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
  if (remainder > 0) parts.push(threeDigits(remainder));

  return `Rupees ${parts.join(' ').trim()} Only`;
}

export function resolveMobilePrintPageDimensions(
  pageSize?: string | null,
  customWidthMm?: number,
  customHeightMm?: number,
): {
  preset: string;
  widthMm: number;
  heightMm: number;
  widthPt: number;
  heightPt?: number;
  cssSize: string;
  marginCss: string;
  isThermal: boolean;
} {
  const mmToPt = (mm: number) => Math.round((mm * 72) / 25.4);
  const raw = (pageSize || 'A4').trim().toUpperCase();

  if (raw === 'THERMAL_80') {
    return {
      preset: 'THERMAL_80',
      widthMm: 80,
      heightMm: 297,
      widthPt: mmToPt(80),
      cssSize: '80mm auto',
      marginCss: '3mm',
      isThermal: true,
    };
  }
  if (raw === 'THERMAL_58') {
    return {
      preset: 'THERMAL_58',
      widthMm: 58,
      heightMm: 297,
      widthPt: mmToPt(58),
      cssSize: '58mm auto',
      marginCss: '2mm',
      isThermal: true,
    };
  }
  if (raw === 'A5') {
    return {
      preset: 'A5',
      widthMm: 148,
      heightMm: 210,
      widthPt: mmToPt(148),
      heightPt: mmToPt(210),
      cssSize: 'A5 portrait',
      marginCss: '8mm',
      isThermal: false,
    };
  }
  if (raw === 'LETTER') {
    return {
      preset: 'LETTER',
      widthMm: 216,
      heightMm: 279,
      widthPt: mmToPt(216),
      heightPt: mmToPt(279),
      cssSize: 'letter portrait',
      marginCss: '10mm',
      isThermal: false,
    };
  }
  if (raw.startsWith('CUSTOM')) {
    let w = Number(customWidthMm) || 210;
    let h = Number(customHeightMm) || 297;
    if (raw.startsWith('CUSTOM:')) {
      const dims = raw.slice(7).split('X').map(Number);
      if (Number.isFinite(dims[0])) w = dims[0];
      if (Number.isFinite(dims[1])) h = dims[1];
    }
    w = Math.max(48, Math.min(450, w));
    h = Math.max(80, Math.min(600, h));
    const isThermal = w < 120;
    return {
      preset: 'CUSTOM',
      widthMm: w,
      heightMm: h,
      widthPt: mmToPt(w),
      heightPt: isThermal ? undefined : mmToPt(h),
      cssSize: `${w}mm ${h}mm`,
      marginCss: isThermal ? '3mm' : '10mm',
      isThermal,
    };
  }

  return {
    preset: 'A4',
    widthMm: 210,
    heightMm: 297,
    widthPt: mmToPt(210),
    heightPt: mmToPt(297),
    cssSize: 'A4 portrait',
    marginCss: '10mm',
    isThermal: false,
  };
}

export async function createNamedMobilePdf(
  html: string,
  baseFilename: string,
  pageOpts?: { pageSize?: string | null; customWidthMm?: number; customHeightMm?: number },
): Promise<string> {
  const dims = resolveMobilePrintPageDimensions(
    pageOpts?.pageSize,
    pageOpts?.customWidthMm,
    pageOpts?.customHeightMm,
  );
  const { uri } = await Print.printToFileAsync({
    html,
    width: dims.widthPt,
    ...(dims.heightPt ? { height: dims.heightPt } : {}),
  });
  const safeName =
    baseFilename
      .replace(/[^a-z0-9._-]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .replace(/\.pdf$/i, '')
      .slice(0, 72) || 'Document';
  if (!LegacyFileSystem.cacheDirectory) return uri;

  const targetUri = `${LegacyFileSystem.cacheDirectory}${safeName}.pdf`;
  try {
    const info = await LegacyFileSystem.getInfoAsync(targetUri);
    if (info.exists) {
      await LegacyFileSystem.deleteAsync(targetUri, { idempotent: true });
    }
    await LegacyFileSystem.moveAsync({ from: uri, to: targetUri });
    return targetUri;
  } catch {
    return uri;
  }
}

export async function shareMobilePdfFile(params: {
  html: string;
  filename: string;
  dialogTitle?: string;
  pageSize?: string | null;
  customWidthMm?: number;
  customHeightMm?: number;
}): Promise<void> {
  const pdfUri = await createNamedMobilePdf(params.html, params.filename, {
    pageSize: params.pageSize,
    customWidthMm: params.customWidthMm,
    customHeightMm: params.customHeightMm,
  });
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    Alert.alert('PDF Ready', `PDF saved at ${pdfUri}, but system file sharing is unavailable on this device.`);
    return;
  }
  await Sharing.shareAsync(pdfUri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: params.dialogTitle || `Send ${params.filename}.pdf`,
  });
}

export async function emailMobilePdfFile(params: {
  html: string;
  filename: string;
  toEmail?: string | null;
  subject: string;
  body: string;
  pageSize?: string | null;
  customWidthMm?: number;
  customHeightMm?: number;
}): Promise<void> {
  const pdfUri = await createNamedMobilePdf(params.html, params.filename, {
    pageSize: params.pageSize,
    customWidthMm: params.customWidthMm,
    customHeightMm: params.customHeightMm,
  });
  try {
    const mailOk = await MailComposer.isAvailableAsync();
    if (mailOk) {
      await MailComposer.composeAsync({
        recipients: params.toEmail?.trim() ? [params.toEmail.trim()] : undefined,
        subject: params.subject,
        body: params.body,
        attachments: [pdfUri],
      });
      return;
    }
  } catch {
    // Fallback to PDF system share sheet below
  }

  await shareMobilePdfFile({
    html: params.html,
    filename: params.filename,
    dialogTitle: params.subject,
    pageSize: params.pageSize,
    customWidthMm: params.customWidthMm,
    customHeightMm: params.customHeightMm,
  });
}

export interface MobileVoucherPdfInput {
  docHeading: string;
  docNumber: string;
  docDate: string;
  validUntil?: string | null;
  copyLabel?: string | null;
  extraMeta?: Array<{ label: string; value: string }>;
  partyLabel?: string;
  partyName: string;
  partyMeta?: string | null;
  partyGstin?: string | null;
  partyAddress?: string | null;
  items: Array<{
    name: string;
    sublabel?: string | null;
    hsnCode?: string | null;
    quantity: number;
    freeQuantity?: number;
    unitPrice: number;
    discountPercent?: number;
    taxPercent?: number;
    totalAmount: number;
  }>;
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  totalAmount: number;
  paidAmount?: number;
  balanceAmount?: number;
  notesLabel?: string;
  notesText?: string | null;
  showReceiverSignature?: boolean;
  hidePriceInChallan?: boolean;
  business?: MobileBusinessProfile | null;
  template?: MobilePrintFormat;
  pageSize?: string | null;
  customWidthMm?: number;
  customHeightMm?: number;
  showLogo?: boolean;
  showHsn?: boolean;
  showGstSplit?: boolean;
  showSignature?: boolean;
  showStamp?: boolean;
}

function buildSignatoryHtml(
  business: MobileBusinessProfile | null | undefined,
  company: string,
  showSignature: boolean,
  showStamp: boolean,
): string {
  const sigImg =
    showSignature && business?.signatureDataUrl
      ? `<img src="${esc(business.signatureDataUrl)}" style="max-height:42px;max-width:130px;object-fit:contain" />`
      : '';
  const stampImg =
    showStamp && business?.stampDataUrl
      ? `<img src="${esc(business.stampDataUrl)}" style="max-height:52px;max-width:72px;object-fit:contain" />`
      : '';
  const signerName = business?.signatoryName?.trim() || 'Authorised Signatory';
  const signerRole = business?.signatoryDesignation?.trim();

  return `
    <div style="text-align:right">
      <div style="font-size:10px;font-weight:700;color:#1e293b">For ${esc(company)}</div>
      <div style="min-height:46px;display:flex;align-items:flex-end;justify-content:flex-end;gap:10px;margin:4px 0">
        ${stampImg}
        ${sigImg}
      </div>
      <div style="border-top:1px solid #64748b;padding-top:3px;display:inline-block;min-width:130px;font-size:10px;font-weight:600;color:#334155">
        ${esc(signerName)}${signerRole ? `<div style="font-size:9px;font-weight:400;color:#64748b">${esc(signerRole)}</div>` : ''}
      </div>
    </div>`;
}

function buildTotalsRowsHtml(params: MobileVoucherPdfInput): string {
  if (params.hidePriceInChallan) return '';
  const rows: string[] = [];
  if (params.subtotal !== undefined && params.subtotal > 0) {
    rows.push(`<div class="tot-row"><span>Taxable Subtotal</span><span>${fmtRs(params.subtotal)}</span></div>`);
  }
  if (params.discountAmount !== undefined && params.discountAmount > 0) {
    rows.push(`<div class="tot-row" style="color:#be123c"><span>Discount</span><span>-${fmtRs(params.discountAmount)}</span></div>`);
  }
  const hasGst = (params.taxAmount ?? 0) > 0;
  if (hasGst && params.showGstSplit) {
    if ((params.igstAmount ?? 0) > 0) {
      rows.push(`<div class="tot-row"><span>IGST</span><span>${fmtRs(params.igstAmount || 0)}</span></div>`);
    } else {
      const cgst = params.cgstAmount ?? (params.taxAmount || 0) / 2;
      const sgst = params.sgstAmount ?? (params.taxAmount || 0) - cgst;
      rows.push(`<div class="tot-row"><span>CGST</span><span>${fmtRs(cgst)}</span></div>`);
      rows.push(`<div class="tot-row"><span>SGST</span><span>${fmtRs(sgst)}</span></div>`);
    }
  } else if (hasGst) {
    rows.push(`<div class="tot-row"><span>GST Tax</span><span>${fmtRs(params.taxAmount || 0)}</span></div>`);
  }
  rows.push(
    `<div class="tot-grand"><span>Grand Total</span><span>${fmtRs(params.totalAmount)}</span></div>`,
  );
  if (params.paidAmount !== undefined && params.paidAmount > 0) {
    rows.push(
      `<div class="tot-row" style="color:#047857;font-size:10.5px"><span>Paid Amount</span><span>${fmtRs(params.paidAmount)}</span></div>`,
    );
  }
  if (params.balanceAmount !== undefined) {
    rows.push(
      `<div class="tot-row" style="color:#b45309;font-size:10.5px;font-weight:700"><span>Balance Due</span><span>${fmtRs(params.balanceAmount)}</span></div>`,
    );
  }
  return rows.join('');
}

export function buildMobileVoucherPdfHtml(params: MobileVoucherPdfInput): string {
  const format = resolveMobilePrintFormat(params.business, params.template);
  const pageDims = resolveMobilePrintPageDimensions(
    params.pageSize ?? params.business?.invoicePageSize,
    params.customWidthMm,
    params.customHeightMm,
  );
  const isCompactMode = format === 'COMPACT' || pageDims.isThermal;
  const company = params.business?.legalName?.trim() || params.business?.name?.trim() || 'Authorized Company';
  const tradeName =
    params.business?.legalName?.trim() &&
    params.business?.name?.trim() &&
    params.business.legalName.trim() !== params.business.name.trim()
      ? params.business.name.trim()
      : null;
  const addrParts = [
    params.business?.address,
    params.business?.city,
    params.business?.state,
    params.business?.pinCode,
  ]
    .filter((v): v is string => Boolean(v && String(v).trim()))
    .join(', ');
  const showLogo = params.showLogo !== false;
  const showHsn = Boolean(params.showHsn || params.items.some((it) => Boolean(it.hsnCode)));
  const logoHtml =
    showLogo && params.business?.logoDataUrl
      ? `<img src="${esc(params.business.logoDataUrl)}" style="max-height:54px;max-width:96px;object-fit:contain;border:1px solid #e2e8f0;border-radius:4px;padding:3px;background:#fff" />`
      : '';
  const signatoryHtml = buildSignatoryHtml(
    params.business,
    company,
    params.showSignature !== false,
    params.showStamp !== false,
  );
  const dateText = formatShortDate(params.docDate);

  /* ==============================================================
   * FORMAT 3: COMPACT / THERMAL RECEIPT
   * ============================================================== */
  if (isCompactMode) {
    const compactRows = params.items
      .map(
        (it, idx) => `
      <tr>
        <td style="padding:4px 0;vertical-align:top">
          <div style="font-weight:700">${idx + 1}. ${esc(it.name)}</div>
          ${it.sublabel ? `<div style="font-size:9px;color:#475569">${esc(it.sublabel)}</div>` : ''}
          <div style="font-size:9.5px;color:#475569">
            ${it.quantity}${it.freeQuantity ? `+${it.freeQuantity}F` : ''} x ${fmtRs(it.unitPrice)}
            ${it.taxPercent ? ` • GST ${it.taxPercent}%` : ''}
          </div>
        </td>
        <td style="padding:4px 0;text-align:right;font-weight:700;vertical-align:top;white-space:nowrap">
          ${params.hidePriceInChallan ? `${it.quantity} Nos` : fmtRs(it.totalAmount)}
        </td>
      </tr>`,
      )
      .join('');

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${pageDims.cssSize}; margin: ${pageDims.marginCss}; }
    body { font-family: 'Courier New', Courier, monospace; color: #0f172a; margin: 0; font-size: 11px; line-height: 1.35; }
    .center { text-align: center; }
    .dash { border-top: 1px dashed #64748b; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    .tot-row, .tot-grand { display: flex; justify-content: space-between; margin: 2px 0; font-size: 10.5px; }
    .tot-grand { border-top: 1px dashed #0f172a; border-bottom: 1px dashed #0f172a; padding: 4px 0; margin-top: 4px; font-size: 13px; font-weight: 800; }
  </style>
</head>
<body>
  <div class="center">
    ${showLogo && params.business?.logoDataUrl ? `<img src="${esc(params.business.logoDataUrl)}" style="max-height:38px;max-width:100px;object-fit:contain;margin-bottom:4px" /><br/>` : ''}
    <div style="font-size:14px;font-weight:800;text-transform:uppercase">${esc(company)}</div>
    ${addrParts ? `<div style="font-size:9.5px">${esc(addrParts)}</div>` : ''}
    ${params.business?.gstin ? `<div style="font-size:9.5px">GSTIN: ${esc(params.business.gstin)}</div>` : ''}
    ${params.business?.phone ? `<div style="font-size:9.5px">Ph: ${esc(params.business.phone)}</div>` : ''}
  </div>
  <div class="dash"></div>
  <div class="center" style="font-weight:800;text-transform:uppercase;font-size:11px">${esc(params.docHeading)}</div>
  <div style="display:flex;justify-content:space-between;font-size:10px;margin-top:3px">
    <span><strong>No:</strong> ${esc(params.docNumber)}</span>
    <span><strong>Date:</strong> ${esc(dateText)}</span>
  </div>
  ${params.validUntil ? `<div style="font-size:9.5px">Valid Till: ${esc(formatShortDate(params.validUntil))}</div>` : ''}
  <div class="dash"></div>
  <div style="font-size:10px">
    <strong>${esc(params.partyLabel || 'Party')}:</strong> ${esc(params.partyName)}
    ${params.partyMeta ? `<div style="font-size:9.5px;color:#334155">${esc(params.partyMeta)}</div>` : ''}
  </div>
  <div class="dash"></div>
  <table>
    <thead>
      <tr style="border-bottom:1px dashed #64748b;font-size:9.5px;text-transform:uppercase">
        <th style="text-align:left;padding-bottom:3px">Item</th>
        <th style="text-align:right;padding-bottom:3px">${params.hidePriceInChallan ? 'Qty' : 'Amt'}</th>
      </tr>
    </thead>
    <tbody>${compactRows}</tbody>
  </table>
  <div class="dash"></div>
  ${buildTotalsRowsHtml(params)}
  ${params.notesText ? `<div class="dash"></div><div style="font-size:9px;color:#334155">${esc(params.notesText)}</div>` : ''}
  <div class="dash"></div>
  <div class="center" style="font-size:9.5px;margin-top:6px">Thank you for your business!</div>
</body>
</html>`;
  }

  /* ==============================================================
   * FORMAT 2: MODERN EXECUTIVE (Indigo Banner & Rounded Cards)
   * ============================================================== */
  if (format === 'MODERN') {
    const modernRows = params.items
      .map(
        (it, idx) => `
      <tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'}">
        <td style="text-align:center;color:#64748b">${idx + 1}</td>
        <td>
          <div style="font-weight:700;color:#0f172a">${esc(it.name)}</div>
          ${it.sublabel ? `<div style="font-size:9.5px;color:#64748b">${esc(it.sublabel.replace(/,\s*/g, ', '))}</div>` : ''}
        </td>
        ${showHsn ? `<td style="text-align:center;color:#475569">${esc(it.hsnCode || '-')}</td>` : ''}
        <td style="text-align:right;white-space:nowrap">${it.quantity}${it.freeQuantity ? ` <span style="font-size:9px;color:#047857">+${it.freeQuantity}F</span>` : ''}</td>
        ${
          params.hidePriceInChallan
            ? ''
            : `<td style="text-align:right;white-space:nowrap">${fmtRs(it.unitPrice)}</td>
               <td style="text-align:right">${it.discountPercent ?? 0}%</td>
               <td style="text-align:right">${it.taxPercent ?? 0}%</td>`
        }
        <td style="text-align:right;font-weight:700;white-space:nowrap">${params.hidePriceInChallan ? `${it.quantity} Nos` : fmtRs(it.totalAmount)}</td>
      </tr>`,
      )
      .join('');

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${pageDims.cssSize}; margin: ${pageDims.marginCss}; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11.5px; }
    .accent-bar { height: 6px; background: linear-gradient(90deg, #163a32, #0f766e, #c85a32); border-radius: 3px; margin-bottom: 14px; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 14px; }
    .co { font-size: 18px; font-weight: 800; color: #0f172a; }
    .meta { font-size: 10px; color: #475569; margin-top: 2px; line-height: 1.4; }
    .badge { display: inline-block; background: #163a32; color: #fff; padding: 4px 10px; border-radius: 999px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; }
    .party-grid { display: flex; justify-content: space-between; gap: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 11px 13px; margin-bottom: 14px; }
    table { width: 100%; table-layout: fixed; border-collapse: collapse; margin-top: 6px; border: 1px solid #e2e8f0; }
    th { background: #1e293b; color: #ffffff; text-align: left; padding: 7px 6px; font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; }
    td { padding: 7px 6px; border-bottom: 1px solid #e2e8f0; font-size: 10.5px; vertical-align: top; overflow-wrap: anywhere; }
    .bottom-grid { display: flex; justify-content: space-between; gap: 14px; margin-top: 14px; align-items: flex-start; }
    .words-box { flex: 1.25; font-size: 10.5px; color: #334155; }
    .tot-card { flex: 0.9; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; }
    .tot-row { display: flex; justify-content: space-between; font-size: 10.5px; color: #475569; margin-bottom: 4px; }
    .tot-grand { display: flex; justify-content: space-between; border-top: 1.5px solid #cbd5e1; padding-top: 6px; margin-top: 6px; font-size: 13.5px; font-weight: 800; color: #0f172a; }
    .ftr { margin-top: 18px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 10px; color: #475569; }
  </style>
</head>
<body>
  <div class="accent-bar"></div>
  <div class="hdr">
    <div style="display:flex;align-items:flex-start;gap:10px;flex:1">
      ${logoHtml}
      <div>
        <div class="co">${esc(company)}</div>
        ${tradeName ? `<div class="meta" style="font-weight:600;color:#163a32">${esc(tradeName)}</div>` : ''}
        ${params.business?.tagline ? `<div class="meta">${esc(params.business.tagline)}</div>` : ''}
        ${addrParts ? `<div class="meta">${esc(addrParts)}</div>` : ''}
        ${params.business?.gstin || params.business?.phone ? `<div class="meta">${[params.business?.gstin ? `<strong>GSTIN:</strong> ${esc(params.business.gstin)}` : '', params.business?.phone ? `Ph: ${esc(params.business.phone)}` : ''].filter(Boolean).join(' • ')}</div>` : ''}
      </div>
    </div>
    <div style="text-align:right">
      <div class="badge">${esc(params.docHeading)}</div>
      <div style="font-size:15px;font-weight:800;margin-top:6px;color:#0f172a">${esc(params.docNumber)}</div>
      <div class="meta">Date: <strong>${esc(dateText)}</strong></div>
      ${params.validUntil ? `<div class="meta">Valid Till: <strong>${esc(formatShortDate(params.validUntil))}</strong></div>` : ''}
      ${params.copyLabel ? `<div class="meta" style="color:#163a32;font-weight:600">${esc(params.copyLabel)}</div>` : ''}
    </div>
  </div>

  <div class="party-grid">
    <div style="flex:1">
      <div style="font-size:9px;font-weight:800;text-transform:uppercase;color:#64748b;letter-spacing:0.6px">${esc(params.partyLabel || 'Party')}</div>
      <div style="font-size:13.5px;font-weight:800;margin-top:2px;color:#0f172a">${esc(params.partyName)}</div>
      ${params.partyMeta ? `<div class="meta">${esc(params.partyMeta)}</div>` : ''}
      ${params.partyAddress ? `<div class="meta">${esc(params.partyAddress)}</div>` : ''}
      ${params.partyGstin ? `<div class="meta"><strong>GSTIN:</strong> ${esc(params.partyGstin)}</div>` : ''}
    </div>
    ${
      params.extraMeta && params.extraMeta.length > 0
        ? `<div style="text-align:right;min-width:140px">${params.extraMeta.map((m) => `<div class="meta"><span style="color:#64748b">${esc(m.label)}:</span> <strong>${esc(m.value)}</strong></div>`).join('')}</div>`
        : ''
    }
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:5%;text-align:center">#</th>
        <th style="width:${params.hidePriceInChallan ? (showHsn ? '65%' : '77%') : showHsn ? '35%' : '45%'}">Item Description</th>
        ${showHsn ? '<th style="width:10%;text-align:center">HSN/SAC</th>' : ''}
        <th style="width:8%;text-align:right">Qty</th>
        ${
          params.hidePriceInChallan
            ? ''
            : `<th style="width:11%;text-align:right">Rate</th>
               <th style="width:8%;text-align:right">Disc%</th>
               <th style="width:8%;text-align:right">GST%</th>`
        }
        <th style="width:15%;text-align:right">Amount</th>
      </tr>
    </thead>
    <tbody>${modernRows}</tbody>
  </table>

  <div class="bottom-grid">
    <div class="words-box">
      ${
        !params.hidePriceInChallan
          ? `<div style="font-size:9px;font-weight:800;text-transform:uppercase;color:#64748b">Amount in Words</div>
             <div style="font-weight:700;color:#0f172a;margin-top:2px">${esc(mobileAmountToIndianWords(params.totalAmount))}</div>`
          : ''
      }
      ${
        params.notesText
          ? `<div style="margin-top:10px;font-size:9px;font-weight:800;text-transform:uppercase;color:#64748b">${esc(params.notesLabel || 'Declaration & Terms')}</div>
             <div style="margin-top:2px;white-space:pre-line;color:#475569">${esc(params.notesText)}</div>`
          : ''
      }
    </div>
    <div class="tot-card">${buildTotalsRowsHtml(params)}</div>
  </div>

  <div class="ftr">
    <div>
      ${
        params.showReceiverSignature
          ? `<div style="width:140px;border-top:1px dashed #94a3b8;padding-top:3px;font-weight:600">Receiver's Signature</div>`
          : ''
      }
    </div>
    ${signatoryHtml}
  </div>
</body>
</html>`;
  }

  /* ==============================================================
   * FORMAT 1: CLASSIC GST COMMERCIAL BORDERED GRID (Default)
   * ============================================================== */
  const classicRows = params.items
    .map(
      (it, idx) => `
      <tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'}">
        <td style="text-align:center;color:#64748b">${idx + 1}</td>
        <td>
          <div style="font-weight:700;color:#0f172a">${esc(it.name)}</div>
          ${it.sublabel ? `<div style="font-size:9.5px;color:#64748b">${esc(it.sublabel.replace(/,\s*/g, ', '))}</div>` : ''}
        </td>
        ${showHsn ? `<td style="text-align:center;color:#475569">${esc(it.hsnCode || '-')}</td>` : ''}
        <td style="text-align:right;white-space:nowrap">${it.quantity}${it.freeQuantity ? ` (+${it.freeQuantity}F)` : ''}</td>
        ${
          params.hidePriceInChallan
            ? ''
            : `<td style="text-align:right;white-space:nowrap">${fmtRs(it.unitPrice)}</td>
               <td style="text-align:right">${it.discountPercent ?? 0}%</td>
               <td style="text-align:right">${it.taxPercent ?? 0}%</td>`
        }
        <td style="text-align:right;font-weight:700;white-space:nowrap">${params.hidePriceInChallan ? `${it.quantity} Nos` : fmtRs(it.totalAmount)}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${pageDims.cssSize}; margin: ${pageDims.marginCss}; }
    body { font-family: -apple-system, BlinkMacSystemFont, Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
    .top-strip { display: flex; justify-content: space-between; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #475569; margin-bottom: 5px; }
    .box { border: 1px solid #94a3b8; }
    .hdr-grid { display: flex; border: 1px solid #94a3b8; }
    .hdr-left { flex: 1.35; display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-right: 1px solid #94a3b8; }
    .hdr-right { flex: 0.95; padding: 10px 12px; background: #f8fafc; font-size: 10.5px; }
    .meta-kv { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 3px; }
    .co { font-size: 16px; font-weight: 800; color: #0f172a; }
    .sub { font-size: 10px; color: #475569; margin-top: 2px; line-height: 1.35; }
    .party-strip { border-left: 1px solid #94a3b8; border-right: 1px solid #94a3b8; border-bottom: 1px solid #94a3b8; padding: 9px 12px; }
    table { width: 100%; table-layout: fixed; border-collapse: collapse; }
    th { background: #f1f5f9; color: #334155; text-align: left; padding: 6px 5px; border-left: 1px solid #94a3b8; border-right: 1px solid #94a3b8; border-bottom: 1px solid #94a3b8; font-size: 9.5px; font-weight: 700; text-transform: uppercase; }
    td { padding: 6px 5px; border-left: 1px solid #94a3b8; border-right: 1px solid #94a3b8; border-bottom: 1px solid #cbd5e1; font-size: 10.5px; vertical-align: top; overflow-wrap: anywhere; }
    .ftr-grid { display: flex; border-left: 1px solid #94a3b8; border-right: 1px solid #94a3b8; border-bottom: 1px solid #94a3b8; }
    .ftr-left { flex: 1.35; padding: 10px 12px; border-right: 1px solid #94a3b8; display: flex; flex-direction: column; justify-content: space-between; }
    .ftr-right { flex: 0.95; padding: 10px 12px; background: #f8fafc; display: flex; flex-direction: column; justify-content: space-between; }
    .tot-row { display: flex; justify-content: space-between; font-size: 10.5px; color: #475569; margin-bottom: 3px; }
    .tot-grand { display: flex; justify-content: space-between; border-top: 1px solid #94a3b8; padding-top: 5px; margin-top: 5px; font-size: 13px; font-weight: 800; color: #0f172a; }
  </style>
</head>
<body>
  <div class="top-strip">
    <span>${esc(params.docHeading)}</span>
    <span>${esc(params.copyLabel || params.docNumber)}</span>
  </div>

  <div class="hdr-grid">
    <div class="hdr-left">
      ${logoHtml}
      <div>
        <div class="co">${esc(company)}</div>
        ${tradeName ? `<div class="sub" style="font-weight:700">${esc(tradeName)}</div>` : ''}
        ${addrParts ? `<div class="sub">${esc(addrParts)}</div>` : ''}
        <div class="sub">
          ${params.business?.gstin ? `<strong>GSTIN:</strong> ${esc(params.business.gstin)}` : ''}
          ${params.business?.gstin && params.business?.phone ? ' &nbsp;|&nbsp; ' : ''}
          ${params.business?.phone ? `<strong>Ph:</strong> ${esc(params.business.phone)}` : ''}
        </div>
      </div>
    </div>
    <div class="hdr-right">
      <div class="meta-kv"><span style="color:#64748b">Voucher No.</span><strong>${esc(params.docNumber)}</strong></div>
      <div class="meta-kv"><span style="color:#64748b">Date</span><strong>${esc(dateText)}</strong></div>
      ${params.validUntil ? `<div class="meta-kv"><span style="color:#64748b">Valid Till</span><strong>${esc(formatShortDate(params.validUntil))}</strong></div>` : ''}
      ${(params.extraMeta || []).map((m) => `<div class="meta-kv"><span style="color:#64748b">${esc(m.label)}</span><strong>${esc(m.value)}</strong></div>`).join('')}
    </div>
  </div>

  <div class="party-strip">
    <div style="font-size:9px;font-weight:700;text-transform:uppercase;color:#64748b;letter-spacing:0.5px">${esc(params.partyLabel || 'Billed To / Party')}</div>
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:2px">
      <div style="font-size:13px;font-weight:800">${esc(params.partyName)}</div>
      ${params.partyGstin ? `<div style="font-size:10.5px;font-weight:700">GSTIN: ${esc(params.partyGstin)}</div>` : ''}
    </div>
    ${params.partyMeta ? `<div class="sub">${esc(params.partyMeta)}</div>` : ''}
    ${params.partyAddress ? `<div class="sub">${esc(params.partyAddress)}</div>` : ''}
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:5%;text-align:center">#</th>
        <th style="width:${params.hidePriceInChallan ? (showHsn ? '65%' : '77%') : showHsn ? '35%' : '45%'}">Item Description</th>
        ${showHsn ? '<th style="width:10%;text-align:center">HSN/SAC</th>' : ''}
        <th style="width:8%;text-align:right">Qty</th>
        ${
          params.hidePriceInChallan
            ? ''
            : `<th style="width:11%;text-align:right">Rate</th>
               <th style="width:8%;text-align:right">Disc%</th>
               <th style="width:8%;text-align:right">GST%</th>`
        }
        <th style="width:15%;text-align:right">Amount</th>
      </tr>
    </thead>
    <tbody>${classicRows}</tbody>
  </table>

  <div class="ftr-grid">
    <div class="ftr-left">
      <div>
        ${
          !params.hidePriceInChallan
            ? `<div style="font-size:9px;font-weight:700;text-transform:uppercase;color:#64748b">Amount Chargeable (in words)</div>
               <div style="font-weight:700;color:#0f172a;margin-top:2px">${esc(mobileAmountToIndianWords(params.totalAmount))}</div>`
            : ''
        }
        ${
          params.notesText
            ? `<div style="margin-top:8px;font-size:9px;font-weight:700;text-transform:uppercase;color:#64748b">${esc(params.notesLabel || 'Declaration & Terms')}</div>
               <div style="margin-top:2px;white-space:pre-line;font-size:10px;color:#475569">${esc(params.notesText)}</div>`
            : ''
        }
      </div>
      ${
        params.showReceiverSignature
          ? `<div style="margin-top:16px"><div style="width:140px;border-top:1px dashed #94a3b8;padding-top:3px;font-size:9.5px;color:#475569">Receiver's Signature</div></div>`
          : ''
      }
    </div>
    <div class="ftr-right">
      <div>${buildTotalsRowsHtml(params)}</div>
      <div style="margin-top:12px">${signatoryHtml}</div>
    </div>
  </div>
</body>
</html>`;
}
