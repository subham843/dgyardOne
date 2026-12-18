import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PRINT_FORMAT_OPTIONS,
  amountToIndianWords,
  buildFormattedWhatsAppShareUrl,
  formatInvoiceShareMessage,
  parseStoredPageSize,
  resolvePageCssDimensions,
  serializePageSizeSetting,
} from './invoice-print.ts';

test('parseStoredPageSize & serializePageSizeSetting handle presets and custom mm sizes', () => {
  assert.deepEqual(parseStoredPageSize('A4'), {
    preset: 'A4',
    customWidthMm: 210,
    customHeightMm: 297,
  });
  assert.deepEqual(parseStoredPageSize('CUSTOM:148x200'), {
    preset: 'CUSTOM',
    customWidthMm: 148,
    customHeightMm: 200,
  });
  assert.equal(serializePageSizeSetting('THERMAL_80', 210, 297), 'THERMAL_80');
  assert.equal(serializePageSizeSetting('CUSTOM', 90, 180), 'CUSTOM:90x180');
});

test('resolvePageCssDimensions switches between sheet and thermal print layouts', () => {
  const a4 = resolvePageCssDimensions({
    preset: 'A4',
    customWidthMm: 210,
    customHeightMm: 297,
    orientation: 'portrait',
    margin: 'normal',
    showLogo: true,
    showHsn: true,
    showFreeQty: true,
    showGstSplit: true,
    showTerms: true,
    copyLabel: 'Original for Recipient',
  });
  assert.equal(a4.isThermal, false);
  assert.equal(a4.cssSize, 'A4 portrait');
  assert.equal(a4.marginCss, '12mm');

  const thermal = resolvePageCssDimensions({
    preset: 'THERMAL_80',
    customWidthMm: 210,
    customHeightMm: 297,
    orientation: 'portrait',
    margin: 'compact',
    showLogo: true,
    showHsn: false,
    showFreeQty: true,
    showGstSplit: false,
    showTerms: true,
    copyLabel: '',
  });
  assert.equal(thermal.isThermal, true);
  assert.equal(thermal.cssSize, '80mm auto');
});

test('amountToIndianWords formats Indian Rupee values accurately', () => {
  assert.equal(amountToIndianWords(0), 'Rupees Zero Only');
  assert.equal(amountToIndianWords(1245), 'Rupees One Thousand Two Hundred Forty Five Only');
  assert.equal(amountToIndianWords(154320), 'Rupees One Lakh Fifty Four Thousand Three Hundred Twenty Only');
});

test('formatInvoiceShareMessage & buildFormattedWhatsAppShareUrl include seller GSTIN, items, totals, and footer', () => {
  const sampleInvoice = {
    id: 'inv-1',
    invoiceNumber: 'INV-00042',
    invoiceDate: '2026-12-01T00:00:00.000Z',
    isGstInvoice: true,
    subtotal: 1000,
    discountAmount: 50,
    taxAmount: 171,
    totalAmount: 1121,
    paidAmount: 500,
    balanceAmount: 621,
    status: 'PARTIAL',
    dealer: {
      id: 'dlr-1',
      name: 'Ramesh',
      shopName: 'Beauty Palace',
      mobile: '9876543210',
      gstin: '27ABCDE1234F1Z5',
    },
    salesOrder: null,
    items: [
      {
        id: 'it-1',
        productId: 'p-1',
        quantity: 10,
        freeQuantity: 1,
        unitPrice: 100,
        discountAmount: 50,
        taxAmount: 171,
        totalAmount: 1121,
        product: { name: 'Matte Lip Gloss', sku: 'MLG-01', hsnCode: '330499' },
      },
    ],
  };
  const business = {
    name: 'D.G.Yard One Cosmetics',
    gstin: '09XYZAB1234C1Z2',
    phone: '8298955009',
    invoiceFooterNote: 'UPI: dgyard@okaxis',
  };

  const msg = formatInvoiceShareMessage(sampleInvoice, business);
  assert.match(msg, /\*D\.G\.Yard One Cosmetics\*/);
  assert.match(msg, /INV-00042/);
  assert.match(msg, /Matte Lip Gloss — 10 \+ 1 Free × ₹100\.00/);
  assert.match(msg, /Balance Due: ₹621\.00/);
  assert.match(msg, /UPI: dgyard@okaxis/);

  const url = buildFormattedWhatsAppShareUrl(sampleInvoice, business);
  assert.ok(url.startsWith('https://wa.me/919876543210?text='));
});

test('PRINT_FORMAT_OPTIONS exposes Classic 1, Modern 2, and Compact 3 styles', () => {
  assert.deepEqual(
    PRINT_FORMAT_OPTIONS.map((o) => o.value),
    ['CLASSIC', 'MODERN', 'COMPACT'],
  );
});
