import { Alert, Linking } from 'react-native';
import type { MobileBusinessProfile } from './types';

export function formatMobileCompanySignature(business?: MobileBusinessProfile | null): string {
  const company = business?.legalName?.trim() || business?.name?.trim() || 'Our Company';
  const addressLine = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter((v): v is string => Boolean(v && String(v).trim()))
    .join(', ');
  const contacts = [
    business?.phone ? `Phone: ${business.phone}` : null,
    business?.email ? `Email: ${business.email}` : null,
  ].filter(Boolean);

  return [
    'Warm regards,',
    company,
    ...(business?.gstin ? [`GSTIN: ${business.gstin}`] : []),
    ...(contacts.length > 0 ? [contacts.join(' | ')] : []),
    ...(addressLine ? [`Address: ${addressLine}`] : []),
  ].join('\n');
}

function fmtDate(val?: string | null): string {
  if (!val) return '-';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return val;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function fmtAmt(val: number): string {
  return Math.abs(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export async function openMobileFormalEmail(params: {
  to?: string | null;
  subject: string;
  body: string;
}): Promise<void> {
  const safeBody =
    params.body.length > 1400 ? `${params.body.slice(0, 1360).trim()}\n...` : params.body;
  const to = (params.to || '').trim();
  const url = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(
    params.subject,
  )}&body=${encodeURIComponent(safeBody)}`;
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Email App Unavailable', 'Please configure an email app on this device to compose emails.');
  }
}

export function buildMobileVoucherEmail(params: {
  docHeading: string;
  docNumber: string;
  docDate: string;
  partyName: string;
  partyEmail?: string | null;
  totalAmount: number;
  balanceAmount?: number | null;
  validUntil?: string | null;
  items?: Array<{ name: string; quantity: number; totalAmount: number }>;
  business?: MobileBusinessProfile | null;
}) {
  const company = params.business?.name?.trim() || 'Authorized Company';
  const dateText = fmtDate(params.docDate);
  const subject = `${params.docHeading} ${params.docNumber} dated ${dateText} - ${company}`;

  const summary = [
    `- Document: ${params.docHeading}`,
    `- Reference No: ${params.docNumber}`,
    `- Date: ${dateText}`,
    ...(params.validUntil ? [`- Valid Until: ${fmtDate(params.validUntil)}`] : []),
    `- Total Amount: Rs. ${fmtAmt(params.totalAmount)}`,
    ...(typeof params.balanceAmount === 'number' && params.balanceAmount > 0
      ? [`- Balance Due: Rs. ${fmtAmt(params.balanceAmount)}`]
      : []),
  ];

  const itemsText =
    params.items && params.items.length > 0
      ? params.items
          .slice(0, 5)
          .map((it, idx) => `  ${idx + 1}. ${it.name} (Qty: ${it.quantity}) - Rs. ${fmtAmt(it.totalAmount)}`)
          .join('\n')
      : '';

  const body = [
    `Dear ${params.partyName || 'Sir/Madam'},`,
    `Please find attached the ${params.docHeading} (${params.docNumber}) dated ${dateText} from ${company}.`,
    `Document Summary:\n${summary.join('\n')}`,
    ...(itemsText ? [`Items:\n${itemsText}`] : []),
    'Please find the PDF file attached with this email for your records. Kindly let us know if you need any clarification.',
    formatMobileCompanySignature(params.business),
  ].join('\n\n');

  return { to: params.partyEmail || '', subject, body };
}
