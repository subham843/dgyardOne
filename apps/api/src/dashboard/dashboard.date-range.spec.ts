import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { resolveDashboardDateRange } from './dashboard.date-range';

describe('resolveDashboardDateRange', () => {
  const fixedNow = new Date(2026, 10, 30, 14, 30, 0); // Mon Nov 30 2026

  it('resolves today start and end correctly', () => {
    const { from, to } = resolveDashboardDateRange('today', undefined, undefined, fixedNow);
    assert.equal(from.getDate(), 30);
    assert.equal(from.getHours(), 0);
    assert.equal(to.getHours(), 23);
  });

  it('resolves yesterday correctly', () => {
    const { from, to } = resolveDashboardDateRange('yesterday', undefined, undefined, fixedNow);
    assert.equal(from.getDate(), 29);
    assert.equal(to.getDate(), 29);
  });

  it('resolves this_month from 1st of month', () => {
    const { from } = resolveDashboardDateRange('this_month', undefined, undefined, fixedNow);
    assert.equal(from.getDate(), 1);
    assert.equal(from.getMonth(), 10);
  });

  it('throws BadRequestException for invalid custom range', () => {
    assert.throws(
      () => resolveDashboardDateRange('custom', '2026-11-30', '2026-11-01', fixedNow),
      BadRequestException,
    );
  });
});
