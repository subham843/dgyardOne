import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  matchProductCandidate,
  matchSupplierCandidate,
  stripDataUriBase64,
} from './document-scanner';

describe('document-scanner helpers', () => {
  it('strips data URI prefix and extracts mime type', () => {
    const parsed = stripDataUriBase64('data:image/webp;base64,SGVsbG8=');
    assert.equal(parsed.mimeType, 'image/webp');
    assert.equal(parsed.base64, 'SGVsbG8=');

    const pdfParsed = stripDataUriBase64('JVBERi0xLjQK');
    assert.equal(pdfParsed.mimeType, 'application/pdf');
    assert.equal(pdfParsed.base64, 'JVBERi0xLjQK');
  });

  it('matches supplier by GSTIN, mobile, or fuzzy name without loose false positives', () => {
    const suppliers = [
      { id: 's1', name: 'Beauty Hub Distributors Pvt Ltd', gstin: '10AABCU9603R1ZM', mobile: '9876543210' },
      { id: 's2', name: 'Glow Cosmetics Agency', gstin: null, mobile: '9123456789' },
    ];
    assert.equal(
      matchSupplierCandidate('Different Text', '10aabcu9603r1zm', suppliers)?.id,
      's1',
    );
    assert.equal(matchSupplierCandidate('Glow Cosmetics', null, suppliers)?.id, 's2');
    assert.equal(matchSupplierCandidate('Unknown Vendor', null, suppliers, '+91 9123456789')?.id, 's2');
    assert.equal(matchSupplierCandidate('Sunrise Traders', null, suppliers), null);
  });

  it('matches product by barcode/SKU or strict name + pack size without duplicating variants', () => {
    const products = [
      { id: 'p1', name: 'Lakme 9to5 Primer Matte Lipstick', sku: 'LKM-9501', barcode: '8901030712345' },
      { id: 'p2', name: 'Himalaya Purifying Neem Face Wash 150ml', sku: 'HIM-NFW-150', barcode: null },
    ];
    assert.equal(matchProductCandidate('Lipstick', '8901030712345', products)?.id, 'p1');
    assert.equal(
      matchProductCandidate('Himalaya Neem Face Wash 150 ml', null, products)?.id,
      'p2',
    );
    assert.equal(
      matchProductCandidate('Himalaya Purifying Neem Face Wash 100ml', null, products),
      null,
    );
    assert.equal(
      matchProductCandidate('Lakme 9to5 Primer Foundation', null, products),
      null,
    );
  });
});
