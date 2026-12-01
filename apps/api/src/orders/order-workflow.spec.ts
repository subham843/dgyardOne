import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canTransitionOrderStatus, getAllowedNextStatuses } from './order-workflow';

describe('order-workflow', () => {
  it('allows valid forward transitions', () => {
    assert.equal(canTransitionOrderStatus('DRAFT', 'SUBMITTED'), true);
    assert.equal(canTransitionOrderStatus('SUBMITTED', 'APPROVED'), true);
    assert.equal(canTransitionOrderStatus('APPROVED', 'DISPATCHED'), true);
    assert.equal(canTransitionOrderStatus('DISPATCHED', 'COMPLETED'), true);
  });

  it('blocks invalid backward or terminal transitions', () => {
    assert.equal(canTransitionOrderStatus('COMPLETED', 'CANCELLED'), false);
    assert.equal(canTransitionOrderStatus('REJECTED', 'APPROVED'), false);
    assert.equal(canTransitionOrderStatus('SUBMITTED', 'COMPLETED'), false);
    assert.deepEqual(getAllowedNextStatuses('CANCELLED'), []);
  });
});
