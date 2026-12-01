import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatSequenceNumber } from './sequence.service';

describe('formatSequenceNumber', () => {
  it('pads sequence numbers to 5 digits with prefix', () => {
    assert.equal(formatSequenceNumber('PO-', 1), 'PO-00001');
    assert.equal(formatSequenceNumber('GRN-', 42), 'GRN-00042');
    assert.equal(formatSequenceNumber('PB-', 123456), 'PB-123456');
  });
});
