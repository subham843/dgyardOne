import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLoginAllowed,
  clearFailedLogins,
  recordFailedLogin,
} from './login-rate-limiter';

describe('login-rate-limiter', () => {
  it('blocks login after 15 failed attempts and resets on success', () => {
    const key = `test-key-${Date.now()}`;
    const base = 1_700_000_000_000;
    for (let i = 0; i < 15; i += 1) {
      assertLoginAllowed(key, base + i * 100);
      recordFailedLogin(key, base + i * 100);
    }
    assert.throws(() => assertLoginAllowed(key, base + 2000), /Too many failed login attempts/);
    clearFailedLogins(key);
    assert.doesNotThrow(() => assertLoginAllowed(key, base + 2500));
  });
});
