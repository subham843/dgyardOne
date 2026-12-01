import { HttpException, HttpStatus } from '@nestjs/common';

interface AttemptBucket {
  count: number;
  resetAt: number;
}

const WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 15;
const buckets = new Map<string, AttemptBucket>();

export function assertLoginAllowed(key: string, nowMs = Date.now()): void {
  const entry = buckets.get(key);
  if (!entry) return;
  if (nowMs >= entry.resetAt) {
    buckets.delete(key);
    return;
  }
  if (entry.count >= MAX_ATTEMPTS) {
    throw new HttpException(
      'Too many failed login attempts. Please try again after 5 minutes.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export function recordFailedLogin(key: string, nowMs = Date.now()): number {
  const existing = buckets.get(key);
  if (!existing || nowMs >= existing.resetAt) {
    buckets.set(key, { count: 1, resetAt: nowMs + WINDOW_MS });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

export function clearFailedLogins(key: string): void {
  buckets.delete(key);
}
