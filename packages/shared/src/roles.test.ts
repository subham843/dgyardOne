import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  WEB_SIDEBAR_ITEMS,
  calculateLineTotals,
  hasAllPermissions,
  hasAnyPermission,
} from './index';

describe('RBAC permissions matrix', () => {
  it('gives OWNER all permissions', () => {
    assert.equal(DEFAULT_ROLE_PERMISSIONS.OWNER.length, ALL_PERMISSIONS.length);
  });

  it('prevents TELECALLER from accessing accounting or staff management', () => {
    const perms = DEFAULT_ROLE_PERMISSIONS.TELECALLER;
    assert.equal(hasAllPermissions(perms, [PERMISSIONS.ACCOUNTING_VIEW]), false);
    assert.equal(hasAllPermissions(perms, [PERMISSIONS.STAFF_MANAGE]), false);
    assert.equal(hasAllPermissions(perms, [PERMISSIONS.ORDERS_BOOK]), true);
  });

  it('prevents SALES_REP from editing attendance or viewing all dealers', () => {
    const perms = DEFAULT_ROLE_PERMISSIONS.SALES_REP;
    assert.equal(hasAllPermissions(perms, [PERMISSIONS.ATTENDANCE_CORRECT]), false);
    assert.equal(hasAllPermissions(perms, [PERMISSIONS.DEALERS_VIEW]), false);
    assert.equal(
      hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]),
      true,
    );
  });

  it('prevents non-Owner staff roles from seeing team attendance, staff map, or HR monitoring', () => {
    for (const role of ['ACCOUNTANT', 'SALES_MANAGER', 'TELECALLER', 'SALES_REP', 'STORE_MANAGER'] as const) {
      const perms = DEFAULT_ROLE_PERMISSIONS[role];
      assert.equal(perms.includes(PERMISSIONS.STAFF_VIEW), false, `${role} should not view staff`);
      assert.equal(perms.includes(PERMISSIONS.ATTENDANCE_VIEW_ALL), false, `${role} should not view all attendance`);
      assert.equal(perms.includes(PERMISSIONS.LOCATION_VIEW_TEAM), false, `${role} should not view team map`);
      assert.equal(perms.includes(PERMISSIONS.VISITS_VIEW_ALL), false, `${role} should not view all visits`);
    }

    const attNav = WEB_SIDEBAR_ITEMS.find((item) => item.key === 'attendance');
    assert.deepEqual(attNav?.anyOfPermissions, [PERMISSIONS.ATTENDANCE_VIEW_ALL]);
    const mapNav = WEB_SIDEBAR_ITEMS.find((item) => item.key === 'live-tracking');
    assert.deepEqual(mapNav?.anyOfPermissions, [PERMISSIONS.LOCATION_VIEW_TEAM]);
  });
});

describe('calculateLineTotals', () => {
  it('computes discount and GST accurately', () => {
    const res = calculateLineTotals({
      quantity: 10,
      unitPrice: 120,
      discountPercent: 10,
      taxPercent: 18,
      isGstApplicable: true,
    });
    assert.deepEqual(res, {
      grossAmount: 1200,
      discountAmount: 120,
      taxableAmount: 1080,
      taxAmount: 194.4,
      netAmount: 1274.4,
    });
  });

  it('skips GST when isGstApplicable is false', () => {
    const res = calculateLineTotals({
      quantity: 5,
      unitPrice: 100,
      discountPercent: 0,
      taxPercent: 18,
      isGstApplicable: false,
    });
    assert.equal(res.taxAmount, 0);
    assert.equal(res.netAmount, 500);
  });
});
