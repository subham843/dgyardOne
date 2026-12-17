import { Alert } from 'react-native';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as MailComposer from 'expo-mail-composer';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { MobileBusinessProfile } from './types';
import { formatShortDate } from './theme';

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

export async function createNamedMobilePdf(html: string, baseFilename: string): Promise<string> {
  const { uri } = await Print.printToFileAsync({ html });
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
}): Promise<void> {
  const pdfUri = await createNamedMobilePdf(params.html, params.filename);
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
}): Promise<void> {
  const pdfUri = await createNamedMobilePdf(params.html, params.filename);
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
    // Fallback to PDF system share sheet below (so Gmail still receives the PDF attachment)
  }

  await shareMobilePdfFile({
    html: params.html,
    filename: params.filename,
    dialogTitle: params.subject,
  });
}

export function buildMobileVoucherPdfHtml(params: {
  docHeading: string;
  docNumber: string;
  docDate: string;
  validUntil?: string | null;
  extraMeta?: Array<{ label: string; value: string }>;
  partyLabel?: string;
  partyName: string;
  partyMeta?: string | null;
  items: Array<{ name: string; sublabel?: string | null; quantity: number; unitPrice: number; totalAmount: number }>;
  totalAmount: number;
  notesText?: string | null;
  business?: MobileBusinessProfile | null;
}): string {
  const company = params.business?.name?.trim() || 'Authorized Company';
  const addrParts = [
    params.business?.address,
    params.business?.city,
    params.business?.state,
    params.business?.pinCode,
  ]
    .filter((v): v is string => Boolean(v && String(v).trim()))
    .join(', ');
  const logoHtml = params.business?.logoDataUrl
    ? `<img src="${esc(params.business.logoDataUrl)}" style="max-height:48px;max-width:130px;object-fit:contain;margin-bottom:4px" />`
    : '';

  const rowsHtml = params.items
    .map(
      (it, idx) => `
      <tr>
        <td style="text-align:center">${idx + 1}</td>
        <td><strong>${esc(it.name)}</strong>${it.sublabel ? `<div style="font-size:10px;color:#64748b;overflow-wrap:anywhere">${esc(it.sublabel.replace(/,\s*/g, ', '))}</div>` : ''}</td>
        <td style="text-align:right">${it.quantity}</td>
        <td style="text-align:right">${fmtRs(it.unitPrice)}</td>
        <td style="text-align:right"><strong>${fmtRs(it.totalAmount)}</strong></td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, Arial, sans-serif; color: #0f172a; margin: 0; font-size: 12px; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1e293b; padding-bottom: 10px; margin-bottom: 12px; }
    .co { font-size: 18px; font-weight: 800; }
    .meta { font-size: 10.5px; color: #475569; margin-top: 2px; }
    .docbox { text-align: right; }
    .badge { display: inline-block; background: #4338ca; color: #fff; padding: 3px 9px; border-radius: 5px; font-size: 10px; font-weight: 700; text-transform: uppercase; }
    .party { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; }
    table { width: 100%; table-layout: fixed; border-collapse: collapse; margin-top: 6px; }
    th { background: #eef2ff; color: #1e1b4b; text-align: left; padding: 7px 6px; border: 1px solid #cbd5e1; font-size: 10.5px; text-transform: uppercase; overflow-wrap: anywhere; }
    td { padding: 7px 6px; border: 1px solid #e2e8f0; font-size: 11px; vertical-align: top; overflow-wrap: anywhere; word-break: break-word; }
    .tot { margin-top: 14px; text-align: right; font-size: 15px; font-weight: 800; }
    .ftr { margin-top: 22px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 10.5px; color: #475569; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      ${logoHtml}
      <div class="co">${esc(company)}</div>
      ${addrParts ? `<div class="meta">${esc(addrParts)}</div>` : ''}
      ${params.business?.gstin ? `<div class="meta"><strong>GSTIN:</strong> ${esc(params.business.gstin)}</div>` : ''}
      ${params.business?.phone || params.business?.email ? `<div class="meta">${[params.business?.phone ? `Ph: ${params.business.phone}` : null, params.business?.email ? `Email: ${params.business.email}` : null].filter(Boolean).map(esc).join(' | ')}</div>` : ''}
    </div>
    <div class="docbox">
      <div class="badge">${esc(params.docHeading)}</div>
      <div style="font-size:14px;font-weight:800;margin-top:6px">${esc(params.docNumber)}</div>
      <div class="meta">Date: ${esc(formatShortDate(params.docDate))}</div>
      ${params.validUntil ? `<div class="meta">Valid Till: ${esc(formatShortDate(params.validUntil))}</div>` : ''}
      ${(params.extraMeta || []).map((m) => `<div class="meta">${esc(m.label)}: ${esc(m.value)}</div>`).join('')}
    </div>
  </div>
  <div class="party">
    <div>
      <div style="font-size:9.5px;color:#64748b;font-weight:700;text-transform:uppercase">${esc(params.partyLabel || 'Party')}</div>
      <div style="font-size:14px;font-weight:800;margin-top:2px">${esc(params.partyName)}</div>
      ${params.partyMeta ? `<div class="meta">${esc(params.partyMeta)}</div>` : ''}
    </div>
  </div>
  <table>
    <thead>
      <tr><th style="width:28px;text-align:center">#</th><th>Item Description</th><th style="text-align:right;width:54px">Qty</th><th style="text-align:right;width:80px">Rate</th><th style="text-align:right;width:90px">Amount</th></tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="tot">Total Amount: ${fmtRs(params.totalAmount)}</div>
  <div class="ftr">
    <div style="max-width:60%">${params.notesText ? `<strong>Notes:</strong> ${esc(params.notesText)}` : ''}</div>
    <div style="text-align:right"><strong>For ${esc(company)}</strong><div style="margin-top:28px;border-top:1px solid #94a3b8;padding-top:3px">Authorised Signatory</div></div>
  </div>
</body>
</html>`;
}
