import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS } from '@dgyard/shared';
import { PermissionsGuard } from './permissions.guard';

function mockContext(user?: { permissions: string[] }): ExecutionContext {
  return {
    getHandler: () => (() => {}),
    getClass: () => class Dummy {},
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard', () => {
  it('allows access when no permissions metadata is defined', () => {
    const reflector = {
      getAllAndOverride: () => undefined,
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    assert.equal(guard.canActivate(mockContext({ permissions: [] })), true);
  });

  it('denies TELECALLER from accessing accounting', () => {
    const reflector = {
      getAllAndOverride: () => [PERMISSIONS.ACCOUNTING_VIEW],
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    assert.throws(
      () => guard.canActivate(mockContext({ permissions: DEFAULT_ROLE_PERMISSIONS.TELECALLER })),
      ForbiddenException,
    );
  });

  it('allows ACCOUNTANT to access accounting', () => {
    const reflector = {
      getAllAndOverride: () => [PERMISSIONS.ACCOUNTING_VIEW],
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    assert.equal(
      guard.canActivate(mockContext({ permissions: DEFAULT_ROLE_PERMISSIONS.ACCOUNTANT })),
      true,
    );
  });
});
