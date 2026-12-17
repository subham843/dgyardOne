import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  amountToIndianWords,
  type InvoiceBusinessProfile,
  type PrintableInvoice,
} from './invoice-print';
import {
  type TallyLedgerData,
  computeTallyTotals,
  formatTallyBalance,
  formatTallyDate,
} from './ledger-print';

export interface GeneratedPdfResult {
  blob: Blob;
  file: File;
  base64: string;
  filename: string;
}

export interface PrintableVoucherPdfInput {
  docCategory?: 'QUOTATION' | 'CHALLAN' | 'SALES_RETURN' | 'PURCHASE_RETURN';
  docHeading: string;
  docNumber: string;
  docDate: string;
  validUntil?: string | null;
  extraMeta?: Array<{ label: string; value: string }>;
  partyLabel?: string;
  partyName: string;
  partyEmail?: string | null;
  partyPhone?: string | null;
  partySublabel?: string | null;
  partyGstin?: string | null;
  partyAddress?: string | null;
  items: Array<{
    id?: string;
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
  totalAmount: number;
  notesLabel?: string;
  notesText?: string | null;
  showReceiverSignature?: boolean;
  hidePriceInChallan?: boolean;
}

function fmtRs(val: number): string {
  const num = Math.abs(Number(val) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `Rs. ${num}`;
}

function fmtDateIn(raw?: string | null): string {
  if (!raw) return '-';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function sanitizeFilename(base: string): string {
  const clean = base.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 72);
  return `${clean || 'Document'}.pdf`;
}

function finalizePdf(doc: jsPDF, baseName: string): GeneratedPdfResult {
  const filename = sanitizeFilename(baseName);
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.includes('base64,') ? dataUri.split('base64,')[1] : '';
  return { blob, file, base64, filename };
}

function drawBusinessHeader(
  doc: jsPDF,
  heading: string,
  docNumber: string,
  docDate: string,
  business?: InvoiceBusinessProfile | null,
): number {
  const pageW = doc.internal.pageSize.getWidth();
  let leftX = 14;

  const logo = business?.logoDataUrl;
  if (logo && /^data:image\/(png|jpeg|jpg);base64,/i.test(logo)) {
    try {
      const fmt = /image\/png/i.test(logo) ? 'PNG' : 'JPEG';
      doc.addImage(logo, fmt, 14, 12, 22, 16);
      leftX = 40;
    } catch {
      leftX = 14;
    }
  }

  const companyName = business?.name?.trim() || 'Authorized Company';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(companyName, leftX, 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  let yCursor = 21.5;

  const addr = [business?.address, business?.city, business?.state, business?.pinCode]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(', ');
  if (addr) {
    const wrappedAddr = doc.splitTextToSize(addr, pageW - leftX - 64);
    doc.text(wrappedAddr, leftX, yCursor);
    yCursor += wrappedAddr.length * 3.8;
  }

  const contactParts = [
    business?.gstin ? `GSTIN: ${business.gstin}` : null,
    business?.phone ? `Ph: ${business.phone}` : null,
    business?.email ? `Email: ${business.email}` : null,
  ].filter(Boolean);
  if (contactParts.length > 0) {
    doc.text(contactParts.join('  |  '), leftX, yCursor);
    yCursor += 4;
  }

  // Right Document Info Box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(67, 56, 202);
  doc.text(heading.toUpperCase(), pageW - 14, 16, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`No: ${docNumber}`, pageW - 14, 21.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Date: ${fmtDateIn(docDate)}`, pageW - 14, 26, { align: 'right' });

  const dividerY = Math.max(yCursor + 2, 32);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.line(14, dividerY, pageW - 14, dividerY);
  return dividerY + 5;
}

function drawFooterSignatory(
  doc: jsPDF,
  startY: number,
  business?: InvoiceBusinessProfile | null,
  notesText?: string | null,
) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  let y = startY;
  if (y > pageH - 42) {
    doc.addPage();
    y = 20;
  }

  if (notesText?.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text('Terms & Notes:', 14, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const wrapped = doc.splitTextToSize(notesText.trim(), pageW - 85);
    doc.text(wrapped, 14, y + 4);
  }

  const companyName = business?.name?.trim() || 'Authorized Signatory';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`For ${companyName}`, pageW - 14, y, { align: 'right' });

  const sig = business?.signatureDataUrl;
  if (sig && /^data:image\/(png|jpeg|jpg);base64,/i.test(sig)) {
    try {
      const fmt = /image\/png/i.test(sig) ? 'PNG' : 'JPEG';
      doc.addImage(sig, fmt, pageW - 44, y + 2, 30, 11);
    } catch {
      // ignore invalid signature image
    }
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    business?.signatoryName?.trim() || 'Authorised Signatory',
    pageW - 14,
    y + 17,
    { align: 'right' },
  );
}

export function generateInvoicePdf(
  invoice: PrintableInvoice,
  business?: InvoiceBusinessProfile | null,
): GeneratedPdfResult {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  let y = drawBusinessHeader(
    doc,
    invoice.isGstInvoice ? 'Tax Invoice' : 'Bill of Supply',
    invoice.invoiceNumber,
    invoice.invoiceDate,
    business,
  );

  // Party block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('BILLED TO:', 14, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(invoice.dealer.shopName || invoice.dealer.name, 14, y + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const partyLine = [
    invoice.dealer.name !== invoice.dealer.shopName ? invoice.dealer.name : null,
    invoice.dealer.mobile ? `Ph: ${invoice.dealer.mobile}` : null,
    invoice.dealer.gstin ? `GSTIN: ${invoice.dealer.gstin}` : null,
  ]
    .filter(Boolean)
    .join('  |  ');
  if (partyLine) doc.text(partyLine, 14, y + 9);

  const dAddr = invoice.dealer.addresses?.[0];
  const dAddrText = dAddr
    ? [dAddr.addressLine, dAddr.city, dAddr.state, dAddr.pinCode].filter(Boolean).join(', ')
    : '';
  if (dAddrText) doc.text(dAddrText, 14, y + 13);

  y += dAddrText ? 18 : 14;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    showHead: 'everyPage',
    showFoot: 'everyPage',
    pageBreak: 'auto',
    rowPageBreak: 'avoid',
    headStyles: { fillColor: [67, 56, 202], textColor: 255, fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 55, overflow: 'linebreak' },
      2: { cellWidth: 20, overflow: 'linebreak' },
      3: { halign: 'right', cellWidth: 16 },
      4: { halign: 'right', cellWidth: 24 },
      5: { halign: 'right', cellWidth: 20 },
      6: { halign: 'right', cellWidth: 20 },
      7: { halign: 'right', cellWidth: 26 },
    },
    head: [['#', 'Description of Goods', 'HSN', 'Qty', 'Rate', 'Disc', 'Tax', 'Amount']],
    body: invoice.items.map((it, idx) => [
      String(idx + 1),
      [it.product.name, it.variantLabel ? `(${it.variantLabel})` : ''].filter(Boolean).join(' '),
      it.product.hsnCode || '-',
      it.freeQuantity > 0 ? `${it.quantity}+${it.freeQuantity}` : String(it.quantity),
      fmtRs(it.unitPrice),
      it.discountAmount > 0 ? fmtRs(it.discountAmount) : '-',
      it.taxAmount > 0 ? fmtRs(it.taxAmount) : '-',
      fmtRs(it.totalAmount),
    ]),
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 30) + 6;
  const pageH = doc.internal.pageSize.getHeight();
  let totalsStartY = finalY;
  if (totalsStartY > pageH - 62) {
    doc.addPage();
    totalsStartY = 20;
  }

  // Totals block
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Amount in Words: ${amountToIndianWords(invoice.totalAmount)}`, 14, totalsStartY);

  const totalsX = pageW - 14;
  let ty = totalsStartY;
  doc.text(`Subtotal: ${fmtRs(invoice.subtotal)}`, totalsX, ty, { align: 'right' });
  ty += 4.5;
  if (invoice.discountAmount > 0) {
    doc.text(`Discount: -${fmtRs(invoice.discountAmount)}`, totalsX, ty, { align: 'right' });
    ty += 4.5;
  }
  if (invoice.isGstInvoice || invoice.taxAmount > 0) {
    doc.text(`GST Tax: ${fmtRs(invoice.taxAmount)}`, totalsX, ty, { align: 'right' });
    ty += 4.5;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Grand Total: ${fmtRs(invoice.totalAmount)}`, totalsX, ty + 1, { align: 'right' });
  ty += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Paid: ${fmtRs(invoice.paidAmount)}   |   Balance Due: ${fmtRs(invoice.balanceAmount)}`,
    totalsX,
    ty,
    { align: 'right' },
  );

  drawFooterSignatory(doc, Math.max(totalsStartY + 18, ty + 10), business, business?.invoiceFooterNote);
  return finalizePdf(doc, `Invoice-${invoice.invoiceNumber}`);
}

export function generateVoucherPdf(
  voucher: PrintableVoucherPdfInput,
  business?: InvoiceBusinessProfile | null,
): GeneratedPdfResult {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  let y = drawBusinessHeader(
    doc,
    voucher.docHeading,
    voucher.docNumber,
    voucher.docDate,
    business,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text((voucher.partyLabel || 'PARTY').toUpperCase() + ':', 14, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(voucher.partyName, 14, y + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const metaLeft = [voucher.partySublabel, voucher.partyGstin ? `GSTIN: ${voucher.partyGstin}` : null]
    .filter(Boolean)
    .join('  |  ');
  if (metaLeft) doc.text(metaLeft, 14, y + 9);
  if (voucher.partyAddress) doc.text(voucher.partyAddress, 14, y + 13);

  const rightMeta = [
    ...(voucher.validUntil ? [{ label: 'Valid Until', value: fmtDateIn(voucher.validUntil) }] : []),
    ...(voucher.extraMeta || []),
  ];
  let rY = y;
  rightMeta.slice(0, 4).forEach((m) => {
    doc.text(`${m.label}: ${m.value}`, pageW - 14, rY, { align: 'right' });
    rY += 4.2;
  });

  y = Math.max(y + (voucher.partyAddress ? 18 : 14), rY + 2);

  const hidePrice = Boolean(voucher.hidePriceInChallan);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    headStyles: { fillColor: [67, 56, 202], textColor: 255, fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    head: hidePrice
      ? [['#', 'Particulars', 'HSN', 'Qty']]
      : [['#', 'Particulars', 'HSN', 'Qty', 'Rate', 'Amount']],
    body: voucher.items.map((it, idx) =>
      hidePrice
        ? [String(idx + 1), it.name, it.hsnCode || '-', String(it.quantity)]
        : [
            String(idx + 1),
            it.name,
            it.hsnCode || '-',
            String(it.quantity),
            fmtRs(it.unitPrice),
            fmtRs(it.totalAmount),
          ],
    ),
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 30) + 6;
  if (!hidePrice) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`Total Amount: ${fmtRs(voucher.totalAmount)}`, pageW - 14, finalY, { align: 'right' });
  }

  drawFooterSignatory(doc, finalY + 12, business, voucher.notesText);
  return finalizePdf(doc, `${voucher.docNumber}`);
}

export function generateLedgerPdf(
  ledger: TallyLedgerData,
  business?: InvoiceBusinessProfile | null,
  fromDate?: string,
  toDate?: string,
): GeneratedPdfResult {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  const periodText =
    fromDate || toDate
      ? `${fromDate ? formatTallyDate(fromDate) : 'Start'} to ${toDate ? formatTallyDate(toDate) : 'Today'}`
      : ledger.periodLabel || 'All Dates';

  let y = drawBusinessHeader(
    doc,
    ledger.title,
    ledger.accountName,
    new Date().toISOString(),
    business,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Account: ${ledger.accountName}`, 14, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (ledger.accountMeta) doc.text(ledger.accountMeta, 14, y + 4.5);
  doc.text(`Period: ${periodText}`, pageW - 14, y, { align: 'right' });

  const totals = computeTallyTotals(ledger);
  const openStr = formatTallyBalance(ledger.openingBalance, ledger.normalSide).replace('₹', 'Rs. ');
  const closeStr = formatTallyBalance(ledger.closingBalance, ledger.normalSide).replace('₹', 'Rs. ');
  doc.text(`Opening: ${openStr}`, pageW - 14, y + 4.5, { align: 'right' });

  y += 10;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
    head: [['Date', 'Particulars', 'Vch Type', 'Vch No', 'Debit', 'Credit', 'Balance']],
    body: [
      ['-', 'Opening Balance', 'Opening', '-', '-', '-', openStr],
      ...ledger.entries.map((row) => [
        formatTallyDate(row.date),
        row.particulars,
        row.vchType,
        row.vchNo,
        row.debit > 0 ? fmtRs(row.debit) : '-',
        row.credit > 0 ? fmtRs(row.credit) : '-',
        formatTallyBalance(row.runningBalance, ledger.normalSide).replace('₹', 'Rs. '),
      ]),
      [
        '-',
        'Current Period Total',
        '-',
        `${ledger.entries.length} entries`,
        fmtRs(totals.totalDebit),
        fmtRs(totals.totalCredit),
        closeStr,
      ],
    ],
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 30) + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Closing Balance: ${closeStr}`, pageW - 14, finalY, { align: 'right' });

  return finalizePdf(doc, `Ledger-${ledger.accountName}`);
}
