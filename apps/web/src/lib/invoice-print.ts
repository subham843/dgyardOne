export type InvoicePagePreset = 'A4' | 'A5' | 'LETTER' | 'THERMAL_80' | 'THERMAL_58' | 'CUSTOM';
export type InvoiceOrientation = 'portrait' | 'landscape';
export type InvoiceMarginPreset = 'compact' | 'normal' | 'wide';
export type PrintFormatTemplate = 'CLASSIC' | 'MODERN' | 'COMPACT';

export const PRINT_FORMAT_OPTIONS: Array<{
  value: PrintFormatTemplate;
  label: string;
  description: string;
}> = [
  { value: 'CLASSIC', label: 'Format 1 • Classic GST', description: 'Traditional bordered commercial layout' },
  { value: 'MODERN', label: 'Format 2 • Modern Executive', description: 'Clean indigo minimal corporate design' },
  { value: 'COMPACT', label: 'Format 3 • Compact / Thermal', description: 'Condensed single-column fast receipt' },
];

export interface InvoicePageSetup {
  preset: InvoicePagePreset;
  customWidthMm: number;
  customHeightMm: number;
  orientation: InvoiceOrientation;
  margin: InvoiceMarginPreset;
  template?: PrintFormatTemplate;
  showLogo: boolean;
  showHsn: boolean;
  showFreeQty: boolean;
  showGstSplit: boolean;
  showTerms: boolean;
  showSignature?: boolean;
  showDigitalSignature?: boolean;
  showStamp?: boolean;
  copyLabel: string;
}

export interface InvoiceBusinessProfile {
  name: string;
  legalName?: string | null;
  tagline?: string | null;
  gstin?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pinCode?: string | null;
  logoDataUrl?: string | null;
  invoicePageSize?: string | null;
  invoiceFooterNote?: string | null;
  upiId?: string | null;
  upiPayeeName?: string | null;
  paymentQrDataUrl?: string | null;
  signatureDataUrl?: string | null;
  stampDataUrl?: string | null;
  digitalSignatureEnabled?: boolean;
  signatoryName?: string | null;
  signatoryDesignation?: string | null;
  defaultPrintFormat?: PrintFormatTemplate;
}

/**
 * Triggers window.print() while clearing document.title so browsers/PDF exporters
 * never stamp an app brand name or URL at the top of printed vouchers.
 */
export function triggerCleanPrint(fallbackTitle = '\u00A0'): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const prevTitle = document.title;
  document.title = fallbackTitle || '\u00A0';
  const restore = () => {
    document.title = prevTitle;
    window.removeEventListener('afterprint', restore);
  };
  window.addEventListener('afterprint', restore);
  window.print();
}

export interface PrintableInvoiceItem {
  id: string;
  productId: string;
  quantity: number;
  freeQuantity: number;
  unitPrice: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  serialNumbers?: string | null;
  variantLabel?: string | null;
  product: {
    name: string;
    sku: string;
    hsnCode: string | null;
    sacCode?: string | null;
    isService?: boolean;
  };
}

export interface PrintableInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate?: string | null;
  isGstInvoice: boolean;
  isTaxInclusive?: boolean;
  currencyCode?: string;
  exchangeRate?: number;
  foreignTotalAmount?: number;
  couponCode?: string | null;
  couponDiscount?: number;
  loyaltyDiscount?: number;
  isReverseCharge?: boolean;
  irn?: string | null;
  ackNumber?: string | null;
  signedQrCode?: string | null;
  ewayBillNumber?: string | null;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  tdsAmount?: number;
  tcsAmount?: number;
  totalAmount: number;
  paidAmount: number;
  returnedAmount?: number;
  balanceAmount: number;
  status: string;
  godown?: { name: string; code?: string } | null;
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
  salesOrder: { orderNumber: string } | null;
  items: PrintableInvoiceItem[];
}

export const INVOICE_PAGE_SIZE_OPTIONS: Array<{
  value: InvoicePagePreset;
  label: string;
  dimensions: string;
}> = [
  { value: 'A4', label: 'A4 Standard', dimensions: '210 × 297 mm' },
  { value: 'A5', label: 'A5 Half Page', dimensions: '148 × 210 mm' },
  { value: 'LETTER', label: 'US Letter', dimensions: '216 × 279 mm' },
  { value: 'THERMAL_80', label: 'Thermal Roll 80mm', dimensions: '80 × Auto mm' },
  { value: 'THERMAL_58', label: 'Thermal Roll 58mm', dimensions: '58 × Auto mm' },
  { value: 'CUSTOM', label: 'Custom Size (mm)', dimensions: 'Custom W × H' },
];

export function parseStoredPageSize(raw?: string | null): {
  preset: InvoicePagePreset;
  customWidthMm: number;
  customHeightMm: number;
} {
  if (!raw) return { preset: 'A4', customWidthMm: 210, customHeightMm: 297 };
  const trimmed = raw.trim().toUpperCase();
  if (trimmed.startsWith('CUSTOM:')) {
    const dims = trimmed.slice('CUSTOM:'.length).split('X');
    const w = Number(dims[0]);
    const h = Number(dims[1]);
    return {
      preset: 'CUSTOM',
      customWidthMm: Number.isFinite(w) && w >= 48 && w <= 450 ? w : 210,
      customHeightMm: Number.isFinite(h) && h >= 80 && h <= 600 ? h : 297,
    };
  }
  if (
    trimmed === 'A4' ||
    trimmed === 'A5' ||
    trimmed === 'LETTER' ||
    trimmed === 'THERMAL_80' ||
    trimmed === 'THERMAL_58'
  ) {
    return { preset: trimmed, customWidthMm: 210, customHeightMm: 297 };
  }
  return { preset: 'A4', customWidthMm: 210, customHeightMm: 297 };
}

export function serializePageSizeSetting(
  preset: InvoicePagePreset,
  customWidthMm: number,
  customHeightMm: number,
): string {
  if (preset !== 'CUSTOM') return preset;
  const w = Math.max(48, Math.min(450, Math.round(customWidthMm || 210)));
  const h = Math.max(80, Math.min(600, Math.round(customHeightMm || 297)));
  return `CUSTOM:${w}x${h}`;
}

export function resolvePageCssDimensions(setup: InvoicePageSetup): {
  cssSize: string;
  marginCss: string;
  previewWidthCss: string;
  isThermal: boolean;
} {
  const marginMap: Record<InvoiceMarginPreset, string> = {
    compact: '6mm',
    normal: '12mm',
    wide: '18mm',
  };

  if (setup.preset === 'THERMAL_80') {
    return {
      cssSize: '80mm auto',
      marginCss: '3mm',
      previewWidthCss: '302px',
      isThermal: true,
    };
  }
  if (setup.preset === 'THERMAL_58') {
    return {
      cssSize: '58mm auto',
      marginCss: '2mm',
      previewWidthCss: '220px',
      isThermal: true,
    };
  }

  if (setup.preset === 'CUSTOM') {
    const w = Math.max(48, Math.min(450, setup.customWidthMm || 210));
    const h = Math.max(80, Math.min(600, setup.customHeightMm || 297));
    const finalW = setup.orientation === 'landscape' ? Math.max(w, h) : w;
    const finalH = setup.orientation === 'landscape' ? Math.min(w, h) : h;
    return {
      cssSize: `${finalW}mm ${finalH}mm`,
      marginCss: finalW < 120 ? '3mm' : marginMap[setup.margin],
      previewWidthCss: `${Math.round(finalW * 3.78)}px`,
      isThermal: finalW < 120,
    };
  }

  const baseDims: Record<'A4' | 'A5' | 'LETTER', [number, number]> = {
    A4: [210, 297],
    A5: [148, 210],
    LETTER: [216, 279],
  };
  const [bw, bh] = baseDims[setup.preset];
  const widthMm = setup.orientation === 'landscape' ? bh : bw;

  return {
    cssSize: `${setup.preset === 'LETTER' ? 'letter' : setup.preset} ${setup.orientation}`,
    marginCss: marginMap[setup.margin],
    previewWidthCss: `${Math.round(widthMm * 3.78)}px`,
    isThermal: false,
  };
}

export function amountToIndianWords(amount: number): string {
  const rounded = Math.round(Math.abs(amount));
  if (rounded === 0) return 'Rupees Zero Only';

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
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  // Fix index 14 cleanly
  ones.splice(14, 0, 'Fourteen');

  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
  };

  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return `${h ? `${ones[h]} Hundred${rem ? ' ' : ''}` : ''}${twoDigits(rem)}`;
  };

  const crore = Math.floor(rounded / 10_000_000);
  const lakh = Math.floor((rounded % 10_000_000) / 100_000);
  const thousand = Math.floor((rounded % 100_000) / 1_000);
  const rest = rounded % 1_000;

  const parts: string[] = [];
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));

  return `Rupees ${parts.join(' ').trim()} Only`;
}

export function formatInvoiceShareMessage(
  inv: PrintableInvoice,
  business?: InvoiceBusinessProfile | null,
): string {
  const company = business?.name?.trim() || 'Authorized Seller';
  const dateStr = new Date(inv.invoiceDate).toLocaleDateString('en-IN');
  const lines: string[] = [
    `*${company}*`,
    ...(business?.gstin ? [`GSTIN: ${business.gstin}`] : []),
    ...(business?.phone ? [`Phone: ${business.phone}`] : []),
    '--------------------------------',
    `*${inv.isGstInvoice ? 'TAX INVOICE (GST)' : 'BILL OF SUPPLY'}*`,
    `Invoice No: *${inv.invoiceNumber}*`,
    `Date: ${dateStr}`,
    `Billed To: *${inv.dealer.shopName}* (${inv.dealer.name})`,
    ...(inv.dealer.gstin ? [`Party GSTIN: ${inv.dealer.gstin}`] : []),
    '--------------------------------',
    '*Items:*',
  ];

  inv.items.forEach((it, idx) => {
    const freeTxt = it.freeQuantity > 0 ? ` + ${it.freeQuantity} Free` : '';
    lines.push(
      `${idx + 1}. ${it.product.name} — ${it.quantity}${freeTxt} × ₹${it.unitPrice.toFixed(2)} = *₹${it.totalAmount.toFixed(2)}*`,
    );
  });

  lines.push('--------------------------------');
  lines.push(`Subtotal: ₹${inv.subtotal.toFixed(2)}`);
  if (inv.discountAmount > 0) {
    lines.push(`Discount: -₹${inv.discountAmount.toFixed(2)}`);
  }
  if (inv.isGstInvoice || inv.taxAmount > 0) {
    lines.push(`GST Tax: ₹${inv.taxAmount.toFixed(2)}`);
  }
  lines.push(`*Grand Total: ₹${inv.totalAmount.toFixed(2)}*`);
  lines.push(`Paid: ₹${inv.paidAmount.toFixed(2)} | *Balance Due: ₹${inv.balanceAmount.toFixed(2)}*`);

  if (business?.invoiceFooterNote?.trim()) {
    lines.push('--------------------------------');
    lines.push(business.invoiceFooterNote.trim());
  }
  lines.push('Thank you for your business!');
  return lines.join('\n');
}

export function buildFormattedWhatsAppShareUrl(
  inv: PrintableInvoice,
  business?: InvoiceBusinessProfile | null,
): string {
  const cleanPhone = inv.dealer.mobile.replace(/[^0-9]/g, '');
  const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const text = formatInvoiceShareMessage(inv, business);
  return `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`;
}
