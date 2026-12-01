import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSyncErrorMessage,
  parseSinceTimestamp,
  remapLocalIdsInPayload,
} from './sync-helpers';

describe('sync helpers', () => {
  it('parses valid ISO timestamps and safely ignores empty or invalid values', () => {
    assert.equal(parseSinceTimestamp(undefined), null);
    assert.equal(parseSinceTimestamp('   '), null);
    assert.equal(parseSinceTimestamp('not-a-date'), null);
    const dt = parseSinceTimestamp('2026-12-01T08:00:00.000Z');
    assert.ok(dt instanceof Date);
    assert.equal(dt?.toISOString(), '2026-12-01T08:00:00.000Z');
  });

  it('remaps temporary local IDs in top-level fields and nested items/allocations', () => {
    const idMap = {
      'local-dealer-1': 'uuid-dealer-99',
      'local-prod-1': 'uuid-prod-77',
      'local-inv-1': 'uuid-inv-55',
    };

    const invoicePayload = remapLocalIdsInPayload(
      {
        dealerId: 'local-dealer-1',
        items: [
          { productId: 'local-prod-1', quantity: 5 },
          { productId: 'uuid-prod-existing', quantity: 2 },
        ],
        allocations: [{ salesInvoiceId: 'local-inv-1', allocatedAmount: 500 }],
      },
      idMap,
    );

    assert.equal(invoicePayload.dealerId, 'uuid-dealer-99');
    assert.equal((invoicePayload.items as Array<{ productId: string }>)[0].productId, 'uuid-prod-77');
    assert.equal(
      (invoicePayload.items as Array<{ productId: string }>)[1].productId,
      'uuid-prod-existing',
    );
    assert.equal(
      (invoicePayload.allocations as Array<{ salesInvoiceId: string }>)[0].salesInvoiceId,
      'uuid-inv-55',
    );
  });

  it('extracts concise error messages cleanly from Nest HTTP exceptions', () => {
    assert.equal(
      normalizeSyncErrorMessage({ response: { message: ['Field A invalid', 'Field B missing'] } }),
      'Field A invalid, Field B missing',
    );
    assert.equal(normalizeSyncErrorMessage(new Error('Insufficient stock')), 'Insufficient stock');
  });
});
