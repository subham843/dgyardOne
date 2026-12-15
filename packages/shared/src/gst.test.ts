import assert from 'node:assert/strict';
import test from 'node:test';
import { isInterStateSupply, splitGstAmount } from './gst';

test('classifies supply from GSTIN state prefixes and state names', () => {
  assert.equal(isInterStateSupply('27AAAAA0000A1Z5', 'Maharashtra', '29AAAAA0000A1Z5', null), true);
  assert.equal(isInterStateSupply(null, 'Maharashtra', null, 'maharashtra'), false);
  assert.equal(isInterStateSupply('28AAAAA0000A1Z5', null, null, 'Andhra Pradesh'), false);
  assert.deepEqual(splitGstAmount(18, true), {
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 18,
  });
  assert.deepEqual(splitGstAmount(18.01, false), {
    cgstAmount: 9.01,
    sgstAmount: 9,
    igstAmount: 0,
  });
});
