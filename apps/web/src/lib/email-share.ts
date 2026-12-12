import type { InvoiceBusinessProfile, PrintableInvoice } from './invoice-print';
import {
  type TallyLedgerData,
  computeTallyTotals,
  formatTallyAmount,
  formatTallyDate,
} from './ledger-print';

export interface FormalEmailItemSummary {
  name: string;
  quantity: number;
  totalAmount: number;
}

export interface FormalVoucherEmailInput {
  docHeading: string;
  docNumber: string;
  docDate: string;
  partyName: string;
  partyEmail?: string | null;
  totalAmount: number;
  balanceAmount?: number | null;
  validUntil?: string | null;
  currencyCode?: string;
  exchangeRate?: number;
  extraMeta?: Array<{ label: string; value: string }>;
  items?: FormalEmailItemSummary[];
  notesText?: string | null;
  business?: InvoiceBusinessProfile | null;
}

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

export function openFormalEmail(params: {
  to?: string | null;
  subject: string;
  body: string;
}): void {
  if (typeof window === 'undefined') return;
  const to = (params.to || '').trim();
  const safeBody =
    params.body.length > 1400 ? `${params.body.slice(0, 1360).trim()}\n...` : params.body;
  const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(
    params.subject,
  )}&body=${encodeURIComponent(safeBody)}`;

  if (window.dgyardDesktop?.isDesktop) {
    window.open(mailtoUrl, '_blank', 'noopener,noreferrer');
    return;
  }

  const link = document.createElement('a');
  link.href = mailtoUrl;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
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

export function buildVoucherEmailPayload(input: FormalVoucherEmailInput): {
  to: string;
  subject: string;
  body: string;
} {
  const companyName = input.business?.name?.trim() || 'Authorized Company';
  const dateText = formatDateReadable(input.docDate);
  const subject = `${input.docHeading} ${input.docNumber} dated ${dateText} - ${companyName}`;

  const summaryLines: string[] = [
    `- Document: ${input.docHeading}`,
    `- Reference No: ${input.docNumber}`,
    `- Date: ${dateText}`,
  ];

  if (input.validUntil) {
    summaryLines.push(`- Valid Until: ${formatDateReadable(input.validUntil)}`);
  }

  if (input.extraMeta) {
    for (const row of input.extraMeta.slice(0, 3)) {
      if (row.value) summaryLines.push(`- ${row.label}: ${row.value}`);
    }
  }

  const fxLine =
    input.currencyCode && input.currencyCode !== 'INR' && input.exchangeRate
      ? ` (${input.currencyCode} ${(input.totalAmount / input.exchangeRate).toFixed(2)})`
      : '';
  summaryLines.push(`- Total Amount: Rs. ${formatTallyAmount(input.totalAmount)}${fxLine}`);

  if (typeof input.balanceAmount === 'number' && input.balanceAmount > 0) {
    summaryLines.push(`- Balance Due: Rs. ${formatTallyAmount(input.balanceAmount)}`);
  }

  const itemLines: string[] = [];
  if (input.items && input.items.length > 0) {
    const shown = input.items.slice(0, 5);
    shown.forEach((it, idx) => {
      itemLines.push(
        `  ${idx + 1}. ${it.name} (Qty: ${it.quantity}) - Rs. ${formatTallyAmount(it.totalAmount)}`,
      );
    });
    if (input.items.length > shown.length) {
      itemLines.push(`  ...and ${input.items.length - shown.length} more item(s)`);
    }
  }

  const bodyParts = [
    `Dear ${input.partyName || 'Sir/Madam'},`,
    `Please find attached the ${input.docHeading} (${input.docNumber}) dated ${dateText} from ${companyName}.`,
    `Document Summary:\n${summaryLines.join('\n')}`,
    ...(itemLines.length > 0 ? [`Items:\n${itemLines.join('\n')}`] : []),
    'Please find the attached PDF file for complete details and let us know if you need any clarification.',
    ...(input.notesText?.trim() ? [`Note: ${input.notesText.trim().slice(0, 180)}`] : []),
    formatCompanyEmailSignature(input.business),
  ];

  return {
    to: (input.partyEmail || '').trim(),
    subject,
    body: bodyParts.join('\n\n'),
  };
}

export function emailInvoice(
  inv: PrintableInvoice & { dealer: { email?: string | null } },
  business?: InvoiceBusinessProfile | null,
): void {
  const payload = buildVoucherEmailPayload({
    docHeading: inv.isGstInvoice ? 'Tax Invoice' : 'Bill of Supply',
    docNumber: inv.invoiceNumber,
    docDate: inv.invoiceDate,
    partyName: inv.dealer.shopName || inv.dealer.name,
    partyEmail: inv.dealer.email,
    totalAmount: inv.totalAmount,
    balanceAmount: inv.balanceAmount,
    currencyCode: inv.currencyCode,
    exchangeRate: inv.exchangeRate,
    items: inv.items.map((it) => ({
      name: it.product.name,
      quantity: it.quantity,
      totalAmount: it.totalAmount,
    })),
    business,
  });
  openFormalEmail(payload);
}

export function buildLedgerEmailPayload(params: {
  ledger: TallyLedgerData;
  business?: InvoiceBusinessProfile | null;
  fromDate?: string;
  toDate?: string;
}): {
  to: string;
  subject: string;
  body: string;
} {
  const { ledger, business, fromDate, toDate } = params;
  const companyName = business?.name?.trim() || 'Authorized Company';
  const totals = computeTallyTotals(ledger);
  const periodText =
    fromDate || toDate
      ? `${fromDate ? formatTallyDate(fromDate) : 'Beginning'} to ${toDate ? formatTallyDate(toDate) : 'Till Date'}`
      : ledger.periodLabel || 'All Dates';

  const subject = `${ledger.title} (${ledger.accountName}) - ${companyName}`;
  const body = [
    `Dear ${ledger.accountName},`,
    `Please find attached your ${ledger.title.toLowerCase()} for the period ${periodText} from ${companyName}.`,
    [
      'Statement Summary:',
      `- Account: ${ledger.accountName}`,
      `- Period: ${periodText}`,
      `- Opening Balance: Rs. ${formatTallyAmount(ledger.openingBalance)} ${totals.openingSide}`,
      `- Total Debit: Rs. ${formatTallyAmount(totals.totalDebit)}`,
      `- Total Credit: Rs. ${formatTallyAmount(totals.totalCredit)}`,
      `- Closing Balance: Rs. ${formatTallyAmount(ledger.closingBalance)} ${totals.closingSide}`,
      `- Entries: ${ledger.entries.length}`,
    ].join('\n'),
    'Please find the attached ledger PDF for your records and reconciliation. Kindly contact us if there is any discrepancy.',
    formatCompanyEmailSignature(business),
  ].join('\n\n');

  return {
    to: (ledger.accountEmail || '').trim(),
    subject,
    body,
  };
}
