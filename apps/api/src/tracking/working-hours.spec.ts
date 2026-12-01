import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isCheckInLate, isWithinWorkingHours } from './working-hours';

describe('working-hours helpers', () => {
  it('accepts timestamps inside 09:00-20:00 IST and rejects outside', () => {
    // 10:00 IST = 04:30 UTC
    assert.equal(
      isWithinWorkingHours(new Date('2026-11-30T04:30:00Z'), '09:00', '20:00'),
      true,
    );
    // 21:30 IST = 16:00 UTC
    assert.equal(
      isWithinWorkingHours(new Date('2026-11-30T16:00:00Z'), '09:00', '20:00'),
      false,
    );
  });

  it('marks check-in late after 15-minute grace period', () => {
    // 09:10 IST = 03:40 UTC -> on time
    assert.equal(isCheckInLate(new Date('2026-11-30T03:40:00Z'), '09:00'), false);
    // 09:30 IST = 04:00 UTC -> late
    assert.equal(isCheckInLate(new Date('2026-11-30T04:00:00Z'), '09:00'), true);
  });
});
