import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getBestHsnForItem, suggestHsnForItem } from './hsn-directory';

describe('hsn-directory', () => {
  it('auto-resolves cosmetics and personal care HSN codes and GST%', () => {
    const lip = getBestHsnForItem('Matte Liquid Lipstick 15ml');
    assert.ok(lip);
    assert.equal(lip.code, '33041000');
    assert.equal(lip.gstPercent, 18);

    const wash = getBestHsnForItem('Vitamin C Face Wash 100ml');
    assert.ok(wash);
    assert.equal(wash.code, '330499');

    const oil = getBestHsnForItem('Onion Herbal Hair Oil 200ml');
    assert.ok(oil);
    assert.equal(oil.code, '33059010');

    const soap = getBestHsnForItem('Neem Bath Soap 100g');
    assert.ok(soap);
    assert.equal(soap.code, '340111');
  });

  it('auto-resolves cross-industry HSN codes (electronics, pharma, apparel, food)', () => {
    const charger = getBestHsnForItem('Fast Mobile Charger 33W');
    assert.equal(charger?.code, '8504');

    const tab = getBestHsnForItem('Paracetamol 650mg Tablet');
    assert.equal(tab?.code, '300490');
    assert.equal(tab?.gstPercent, 12);

    const tee = getBestHsnForItem('Cotton Polo T-Shirt');
    assert.equal(tee?.code, '6109');
    assert.equal(tee?.gstPercent, 5);

    const biscuit = getBestHsnForItem('Butter Cookies Biscuit Pack');
    assert.equal(biscuit?.code, '1905');
    assert.equal(biscuit?.gstPercent, 18);
  });

  it('prioritizes existing company catalog HSN matches and supports service SAC codes', () => {
    const ranked = suggestHsnForItem('Glow Face Cream 50g', {
      existingProducts: [
        { name: 'Glow Face Cream 100g', hsnCode: '33049910', taxPercent: 18 },
      ],
    });
    assert.equal(ranked[0]?.source, 'catalog');
    assert.equal(ranked[0]?.code, '33049910');

    const sac = getBestHsnForItem('Bridal Facial Service', { isService: true });
    assert.equal(sac?.isService, true);
    assert.equal(sac?.code, '999722');
  });

  it('supports partial 3-letter typing, brands, HSN digit search, and popular fallback', () => {
    const partial = getBestHsnForItem('Lip');
    assert.equal(partial?.code, '33041000');

    const brand = getBestHsnForItem('Lakme 9to5 Compact');
    assert.ok(brand);
    assert.ok(brand.code.startsWith('3304'));

    const digitSearch = suggestHsnForItem('', { hsnQuery: '3304', limit: 4 });
    assert.ok(digitSearch.length >= 2);
    assert.ok(digitSearch.every((s) => s.code.startsWith('3304')));

    const fallback = suggestHsnForItem('', { includePopularFallback: true, limit: 3 });
    assert.equal(fallback.length, 3);
  });
});
