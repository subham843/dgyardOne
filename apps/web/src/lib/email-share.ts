import { apiFetch } from './api-client';
import type { InvoiceBusinessProfile, InvoicePageSetup, PrintableInvoice } from './invoice-print';
import {
  type LedgerPageSetup,
  type TallyLedgerData,
  computeTallyTotals,
  formatTallyAmount,
  formatTallyDate,
} from './ledger-print';
import type { GeneratedPdfResult, PrintableVoucherPdfInput } from './pdf-generator';
import {
  generateInvoicePrintPdf,
  generateLedgerPrintPdf,
  generateVoucherPrintPdf,
} from './print-pdf';

export function formatCompanyEmailSignature(business?: InvoiceBusinessProfile | null): string {
  const company = business?.legalName?.trim() || business?.name?.trim() || 'Our Company';
  const displayName = business?.name?.trim();
  const nameLine =
    displayName && business?.legalName?.trim() && displayName !== business.legalName.trim()
      ? `${business.legalName.trim()} (${displayName})`
      : company;

  const addressLine = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(', ');

  const contactParts = [
    business?.phone ? `Phone: ${business.phone}` : null,
    business?.email ? `Email: ${business.email}` : null,
  ].filter(Boolean);

  return [
    'Warm regards,',
    nameLine,
    ...(business?.gstin ? [`GSTIN: ${business.gstin}`] : []),
    ...(contactParts.length > 0 ? [contactParts.join(' | ')] : []),
    ...(addressLine ? [`Address: ${addressLine}`] : []),
  ].join('\n');
}

function showPdfShareToast(message: string): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('dgyard-pdf-share-toast');
  if (existing) existing.remove();

  const el = document.createElement('div');
  el.id = 'dgyard-pdf-share-toast';
  el.textContent = message;
  el.style.cssText = [
    'position:fixed',
    'bottom:24px',
    'right:24px',
    'z-index:99999',
    'max-width:420px',
    'background:#0f172a',
    'color:#ffffff',
    'padding:12px 16px',
    'border-radius:14px',
    'font-size:13px',
    'font-weight:600',
    'line-height:1.4',
    'box-shadow:0 18px 40px rgba(15,23,42,0.28)',
    'border:1px solid rgba(255,255,255,0.14)',
  ].join(';');
  document.body.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, 6500);
}

async function preparePrintPdf(
  generate: () => Promise<GeneratedPdfResult>,
): Promise<GeneratedPdfResult | null> {
  try {
    return await generate();
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown PDF rendering error.';
    showPdfShareToast(`Could not create the print-format PDF. ${detail}`);
    return null;
  }
}

function downloadGeneratedPdf(pdf: GeneratedPdfResult): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const url = URL.createObjectURL(pdf.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = pdf.filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function formatWaPhone(phone?: string | null): string {
  const digits = (phone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  return digits.length === 10 ? `91${digits}` : digits;
}

export async function sharePdfViaWhatsApp(params: {
  pdf: GeneratedPdfResult;
  phone?: string | null;
  title: string;
}): Promise<void> {
  if (typeof window === 'undefined') return;

  // Mobile Chrome / Safari / supported OS Share directly attaches the PDF file to WhatsApp
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [params.pdf.file] })
  ) {
    try {
      await navigator.share({
        files: [params.pdf.file],
        title: params.title,
      });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }

  let copiedOnDesktop = false;
  if (window.dgyardDesktop?.pdf?.prepareShare) {
    const res = await window.dgyardDesktop.pdf.prepareShare({
      filename: params.pdf.filename,
      pdfBase64: params.pdf.base64,
    });
    copiedOnDesktop = Boolean(res.ok && res.copiedToClipboard);
  } else {
    downloadGeneratedPdf(params.pdf);
  }

  const waPhone = formatWaPhone(params.phone);
  const waUrl = waPhone ? `https://wa.me/${waPhone}` : 'https://wa.me/';
  window.open(waUrl, '_blank', 'noopener,noreferrer');

  showPdfShareToast(
    copiedOnDesktop
      ? `${params.pdf.filename} saved & copied! Press Ctrl+V inside WhatsApp chat to send the PDF.`
      : `${params.pdf.filename} downloaded! Attach or drag the downloaded PDF inside WhatsApp chat.`,
  );
}

export async function sharePdfViaEmail(params: {
  pdf: GeneratedPdfResult;
  to?: string | null;
  subject: string;
  body: string;
  business?: InvoiceBusinessProfile | null;
}): Promise<void> {
  if (typeof window === 'undefined') return;
  const cleanTo = (params.to || '').trim();

  // 1. If recipient email is known & server mail is configured, send real PDF attachment directly
  if (cleanTo && typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const res = await apiFetch<{ sent: boolean; provider?: string }>('/notifications/email-pdf', {
        method: 'POST',
        body: JSON.stringify({
          to: cleanTo,
          subject: params.subject,
          textBody: params.body,
          filename: params.pdf.filename,
          pdfBase64: params.pdf.base64,
          replyToEmail: params.business?.email || null,
          fromName: params.business?.name || null,
        }),
      });
      if (res?.sent) {
        showPdfShareToast(`${params.pdf.filename} emailed with PDF attachment to ${cleanTo}.`);
        return;
      }
    } catch {
      // Fall back cleanly to OS / Gmail compose with PDF file ready
    }
  }

  // 2. Mobile / supported OS native Share sheet directly attaches PDF to Gmail app
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [params.pdf.file] })
  ) {
    try {
      await navigator.share({
        files: [params.pdf.file],
        title: params.subject,
      });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }

  // 3. Desktop Windows / Browser: save + copy PDF to clipboard (Desktop) or download, then open Gmail compose
  let copiedOnDesktop = false;
  if (window.dgyardDesktop?.pdf?.prepareShare) {
    const res = await window.dgyardDesktop.pdf.prepareShare({
      filename: params.pdf.filename,
      pdfBase64: params.pdf.base64,
    });
    copiedOnDesktop = Boolean(res.ok && res.copiedToClipboard);
  } else {
    downloadGeneratedPdf(params.pdf);
  }

  const safeBody =
    params.body.length > 1300 ? `${params.body.slice(0, 1260).trim()}\n...` : params.body;
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    cleanTo,
  )}&su=${encodeURIComponent(params.subject)}&body=${encodeURIComponent(safeBody)}`;
  window.open(gmailUrl, '_blank', 'noopener,noreferrer');

  showPdfShareToast(
    copiedOnDesktop
      ? `${params.pdf.filename} copied! Press Ctrl+V inside Gmail compose to attach the PDF.`
      : `${params.pdf.filename} downloaded! Attach it in the opened Gmail compose window.`,
  );
}

function formatDateReadable(value?: string | null): string {
  if (!value) return '-';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildShortVoucherEmailText(input: {
  docHeading: string;
  docNumber: string;
  docDate: string;
  partyName: string;
  totalAmount: number;
  balanceAmount?: number | null;
  business?: InvoiceBusinessProfile | null;
}) {
  const companyName = input.business?.name?.trim() || 'Authorized Company';
  const dateText = formatDateReadable(input.docDate);
  const subject = `${input.docHeading} ${input.docNumber} dated ${dateText} - ${companyName}`;
  const body = [
    `Dear ${input.partyName || 'Sir/Madam'},`,
    `Please find attached the ${input.docHeading} (${input.docNumber}) dated ${dateText} for Rs. ${formatTallyAmount(input.totalAmount)}${
      typeof input.balanceAmount === 'number' && input.balanceAmount > 0
        ? ` (Balance Due: Rs. ${formatTallyAmount(input.balanceAmount)})`
        : ''
    }.`,
    formatCompanyEmailSignature(input.business),
  ].join('\n\n');
  return { subject, body };
}

export async function emailInvoicePdf(
  inv: PrintableInvoice & { dealer: { email?: string | null } },
  business?: InvoiceBusinessProfile | null,
  setup?: Partial<InvoicePageSetup>,
): Promise<void> {
  const pdf = await preparePrintPdf(() => generateInvoicePrintPdf(inv, business, setup));
  if (!pdf) return;
  const { subject, body } = buildShortVoucherEmailText({
    docHeading: inv.isGstInvoice ? 'Tax Invoice' : 'Bill of Supply',
    docNumber: inv.invoiceNumber,
    docDate: inv.invoiceDate,
    partyName: inv.dealer.shopName || inv.dealer.name,
    totalAmount: inv.totalAmount,
    balanceAmount: inv.balanceAmount,
    business,
  });
  await sharePdfViaEmail({
    pdf,
    to: inv.dealer.email,
    subject,
    body,
    business,
  });
}

export async function whatsappInvoicePdf(
  inv: PrintableInvoice,
  business?: InvoiceBusinessProfile | null,
  setup?: Partial<InvoicePageSetup>,
): Promise<void> {
  const pdf = await preparePrintPdf(() => generateInvoicePrintPdf(inv, business, setup));
  if (!pdf) return;
  await sharePdfViaWhatsApp({
    pdf,
    phone: inv.dealer.mobile,
    title: `${inv.isGstInvoice ? 'Tax Invoice' : 'Bill of Supply'} ${inv.invoiceNumber}`,
  });
}

export async function downloadInvoicePdf(
  inv: PrintableInvoice,
  business?: InvoiceBusinessProfile | null,
  setup?: Partial<InvoicePageSetup>,
): Promise<void> {
  const pdf = await preparePrintPdf(() => generateInvoicePrintPdf(inv, business, setup));
  if (!pdf) return;
  downloadGeneratedPdf(pdf);
  showPdfShareToast(`${pdf.filename} downloaded.`);
}

export async function emailVoucherPdf(
  voucher: PrintableVoucherPdfInput & { partyEmail?: string | null },
  business?: InvoiceBusinessProfile | null,
  setup?: Partial<InvoicePageSetup>,
): Promise<void> {
  const pdf = await preparePrintPdf(() => generateVoucherPrintPdf(voucher, business, setup));
  if (!pdf) return;
  const { subject, body } = buildShortVoucherEmailText({
    docHeading: voucher.docHeading,
    docNumber: voucher.docNumber,
    docDate: voucher.docDate,
    partyName: voucher.partyName,
    totalAmount: voucher.totalAmount,
    business,
  });
  await sharePdfViaEmail({
    pdf,
    to: voucher.partyEmail,
    subject,
    body,
    business,
  });
}

export async function whatsappVoucherPdf(
  voucher: PrintableVoucherPdfInput,
  phone?: string | null,
  business?: InvoiceBusinessProfile | null,
  setup?: Partial<InvoicePageSetup>,
): Promise<void> {
  const pdf = await preparePrintPdf(() => generateVoucherPrintPdf(voucher, business, setup));
  if (!pdf) return;
  await sharePdfViaWhatsApp({
    pdf,
    phone,
    title: `${voucher.docHeading} ${voucher.docNumber}`,
  });
}

export async function downloadVoucherPdf(
  voucher: PrintableVoucherPdfInput,
  business?: InvoiceBusinessProfile | null,
  setup?: Partial<InvoicePageSetup>,
): Promise<void> {
  const pdf = await preparePrintPdf(() => generateVoucherPrintPdf(voucher, business, setup));
  if (!pdf) return;
  downloadGeneratedPdf(pdf);
  showPdfShareToast(`${pdf.filename} downloaded.`);
}

export async function emailLedgerPdf(params: {
  ledger: TallyLedgerData;
  business?: InvoiceBusinessProfile | null;
  fromDate?: string;
  toDate?: string;
  setup?: LedgerPageSetup;
}): Promise<void> {
  const { ledger, business, fromDate, toDate, setup } = params;
  const pdf = await preparePrintPdf(() =>
    generateLedgerPrintPdf(ledger, business, fromDate, toDate, setup),
  );
  if (!pdf) return;
  const companyName = business?.name?.trim() || 'Authorized Company';
  const totals = computeTallyTotals(ledger);
  const periodText =
    fromDate || toDate
      ? `${fromDate ? formatTallyDate(fromDate) : 'Beginning'} to ${toDate ? formatTallyDate(toDate) : 'Till Date'}`
      : ledger.periodLabel || 'All Dates';
  const subject = `${ledger.title} (${ledger.accountName}) - ${companyName}`;
  const body = [
    `Dear ${ledger.accountName},`,
    `Please find attached your ${ledger.title.toLowerCase()} for ${periodText} (Closing Balance: Rs. ${formatTallyAmount(ledger.closingBalance)} ${totals.closingSide}).`,
    formatCompanyEmailSignature(business),
  ].join('\n\n');
  await sharePdfViaEmail({
    pdf,
    to: ledger.accountEmail,
    subject,
    body,
    business,
  });
}

export async function whatsappLedgerPdf(params: {
  ledger: TallyLedgerData;
  phone?: string | null;
  business?: InvoiceBusinessProfile | null;
  fromDate?: string;
  toDate?: string;
  setup?: LedgerPageSetup;
}): Promise<void> {
  const pdf = await preparePrintPdf(() =>
    generateLedgerPrintPdf(
      params.ledger,
      params.business,
      params.fromDate,
      params.toDate,
      params.setup,
    ),
  );
  if (!pdf) return;
  await sharePdfViaWhatsApp({
    pdf,
    phone: params.phone,
    title: `${params.ledger.title} - ${params.ledger.accountName}`,
  });
}
