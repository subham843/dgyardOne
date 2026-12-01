import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeScannerDate,
  parseProductOcrText,
  parsePurchaseBillText,
  matchProductCandidate,
  matchSupplierCandidate,
} from './smart-scanner';

describe('smart-scanner local OCR & invoice parser', () => {
  it('parses cosmetic product OCR text for brand, category, HSN, MRP, GST, barcode, and pack size', () => {
    const sample = [
      'LAKME',
      '9to5 Primer Matte Lipstick Rosy Sunday 3.6g',
      'Net Wt: 3.6g',
      'Batch No: LM928  Mfg: 06/2026  Exp: 05/2029',
      'M.R.P. Rs. 550.00 (Incl. of all taxes)',
      'HSN 3304  GST 18%',
      '8901030712345',
    ].join('\n');

    const res = parseProductOcrText(sample);
    assert.equal(res.brandName, 'Lakme');
    assert.equal(res.companyName, 'Hindustan Unilever');
    assert.equal(res.categoryName, 'Makeup');
    assert.equal(res.mrp, 550);
    assert.equal(res.hsnCode, '3304');
    assert.equal(res.taxPercent, 18);
    assert.equal(res.barcode, '8901030712345');
    assert.ok(res.name.toLowerCase().includes('lipstick'));
  });

  it('parses Indian GST purchase invoice text with header and multi-format item rows', () => {
    const bill = [
      'TAX INVOICE',
      'Supplier: M/s Radiance Cosmetic Agency',
      'GSTIN: 10AABCR9999R1Z5   Mobile: 9988776655',
      'Invoice No: INV-2026-901   Bill Date: 30/11/2026',
      'S.No  Particulars                         HSN   Batch    Exp         Qty  Rate    GST%   Amount',
      '1     Radiance Vitamin C Serum 30ml       3304  RC2611   30-11-2028  10   240.00  18%    2832.00',
      '2     Radiance Aloe Gel 200ml             3304  AG2611   31-10-2028  5    110.00  12%    616.00',
      'Grand Total: Rs. 3448.00',
    ].join('\n');

    const res = parsePurchaseBillText(bill);
    assert.equal(res.supplierName, 'M/s Radiance Cosmetic Agency');
    assert.equal(res.supplierGstin, '10AABCR9999R1Z5');
    assert.equal(res.supplierMobile, '9988776655');
    assert.equal(res.supplierInvoiceNumber, 'INV-2026-901');
    assert.equal(res.purchaseDate, '2026-11-30');
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].productName, 'Radiance Vitamin C Serum 30ml');
    assert.equal(res.items[0].hsnCode, '3304');
    assert.equal(res.items[0].batchNumber, 'RC2611');
    assert.equal(res.items[0].quantity, 10);
    assert.equal(res.items[0].purchaseRate, 240);
    assert.equal(res.items[0].taxPercent, 18);
    assert.equal(res.items[1].quantity, 5);
    assert.equal(res.items[1].purchaseRate, 110);
    assert.equal(res.items[1].taxPercent, 12);

    const singleSpaceBill = [
      'Supplier: Beauty Care Distributors',
      'Invoice No: BC-441   Date: 30/11/2026',
      'Item  HSN  Batch  Exp  Qty  Rate  GST%  Amount',
      '1  Loreal UV Fluid 50ml  3304  LR2611  30-11-2028 6  420.00  18%  2973.60',
    ].join('\n');
    const res2 = parsePurchaseBillText(singleSpaceBill);
    assert.equal(res2.items.length, 1);
    assert.equal(res2.items[0].expiryDate, '2028-11-30');
    assert.equal(res2.items[0].quantity, 6);
    assert.equal(res2.items[0].purchaseRate, 420);
    assert.equal(res2.items[0].taxPercent, 18);
  });

  it('strips serial numbers 1, 2, 3, 4 cleanly from Tally and single-space PDF/OCR bills without breaking numbered product names', () => {
    const tallyBill = [
      'TAX INVOICE',
      'M/s Shree Balaji Cosmetic Distributors',
      'GSTIN: 09AABCS1234F1Z2   Inv No: TLY/26-27/108   Dated: 01-Dec-2026',
      'Sl No.  Description of Goods               HSN/SAC    GST Rate  Quantity  Rate     per  Disc. %  Amount',
      '1 Lakme Eyeconic Kajal Black               33042000   18 %      10 Nos    180.00   Nos  5 %      1,710.00',
      '2 Ponds Super Light Gel 73g                33049910   18 %      12 Nos    210.00   Nos  0 %      2,520.00',
      '3. Garnier Micellar Water 125ml 3304 18 % 6 Pcs 175.00 Pcs 1,050.00',
      '4 5 in 1 Matte Lipstick Combo              33049910   18 %      8 Nos     240.00   Nos           1,920.00',
      '5 24K Gold Facial Kit 250g                 33049990   18 %      4 Nos     450.00   Nos           1,800.00',
      'Total                                                           40 Nos                            9,000.00',
    ].join('\n');

    const res = parsePurchaseBillText(tallyBill);
    assert.equal(res.supplierInvoiceNumber, 'TLY/26-27/108');
    assert.equal(res.purchaseDate, '2026-12-01');
    assert.equal(res.items.length, 5);
    assert.equal(res.items[0].productName, 'Lakme Eyeconic Kajal Black');
    assert.equal(res.items[0].hsnCode, '33042000');
    assert.equal(res.items[0].quantity, 10);
    assert.equal(res.items[0].purchaseRate, 180);
    assert.equal(res.items[0].discountPercent, 5);
    assert.equal(res.items[0].taxPercent, 18);

    assert.equal(res.items[1].productName, 'Ponds Super Light Gel 73g');
    assert.equal(res.items[1].quantity, 12);
    assert.equal(res.items[1].purchaseRate, 210);

    assert.equal(res.items[2].productName, 'Garnier Micellar Water 125ml');
    assert.equal(res.items[2].quantity, 6);
    assert.equal(res.items[2].purchaseRate, 175);
    assert.equal(res.items[2].taxPercent, 18);

    assert.equal(res.items[3].productName, '5 in 1 Matte Lipstick Combo');
    assert.equal(res.items[3].quantity, 8);

    assert.equal(res.items[4].productName, '24K Gold Facial Kit 250g');
    assert.equal(res.items[4].quantity, 4);
  });

  it('normalizes common Indian date formats cleanly', () => {
    assert.equal(normalizeScannerDate('30/11/2026'), '2026-11-30');
    assert.equal(normalizeScannerDate('30-Nov-26'), '2026-11-30');
    assert.equal(normalizeScannerDate('12/2028'), '2028-12-01');
  });

  it('matches suppliers and products accurately without false variant collisions', () => {
    const suppliers = [
      { id: 's1', name: 'Glow Cosmetics Agency', gstin: '10AABCU9603R1ZM', mobile: '9123456789' },
    ];
    assert.equal(matchSupplierCandidate('Glow Cosmetics', null, suppliers)?.id, 's1');

    const products = [
      { id: 'p1', name: 'Himalaya Purifying Neem Face Wash 150ml', sku: 'HIM-150', barcode: '8901138511500' },
    ];
    assert.equal(matchProductCandidate(null, '8901138511500', products)?.id, 'p1');
    assert.equal(matchProductCandidate('Himalaya Neem Face Wash 100ml', null, products), null);
  });
});
