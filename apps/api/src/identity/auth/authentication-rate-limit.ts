import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { performance } from 'node:perf_hooks';

export type AuthenticationScope = 'login' | 'register';
export const AUTH_RATE_LIMITS = Object.freeze({
  windowMs: 15 * 60_000, loginIp: 30, loginAccount: 10, registerIp: 10,
  maxBuckets: 10_000, sweepMs: 60_000,
});

type Bucket = { count: number; expiresAt: number };
type Decision = { allowed: true } | { allowed: false; retryAfter: number };

/** One process, synchronous reservation before any password hashing or database read. */
export class AuthenticationRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private nextSweep = 0;

  constructor(private readonly clock: () => number = () => performance.now(),
    private readonly capacity: number = AUTH_RATE_LIMITS.maxBuckets) {
    if (!Number.isSafeInteger(capacity) || capacity < 2 || capacity > AUTH_RATE_LIMITS.maxBuckets) {
      throw new Error('Invalid authentication rate limit capacity.');
    }
  }

  reserve(scope: AuthenticationScope, address: string, email: unknown): Decision {
    const now = this.clock();
    if (!isIP(address) || (scope !== 'login' && scope !== 'register')) {
      throw new Error('Invalid authentication rate limit context.');
    }
    if (now >= this.nextSweep) {
      for (const [key, bucket] of this.buckets) {
        if (bucket.expiresAt <= now) this.buckets.delete(key);
      }
      this.nextSweep = now + AUTH_RATE_LIMITS.sweepMs;
    }
    const ip = address.toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');
    const rules = [{key: `${scope}:ip:${ip}`, limit: scope === 'login' ? AUTH_RATE_LIMITS.loginIp : AUTH_RATE_LIMITS.registerIp}];
    // Same normalization as IdentityService. Do not store passwords, tokens or raw email addresses.
    if (scope === 'login' && typeof email === 'string' && email.length <= 1024) {
      const normalized = email.trim().toLowerCase();
      if (normalized.length > 0 && normalized.length <= 254) {
        const digest = createHash('sha256').update(normalized).digest('hex');
        rules.push({key: `login:account:${digest}`, limit: AUTH_RATE_LIMITS.loginAccount});
      }
    }
    let retryAfter = 0;
    let missing = 0;
    for (const rule of rules) {
      let bucket = this.buckets.get(rule.key);
      if (bucket && bucket.expiresAt <= now) {
        this.buckets.delete(rule.key);
        bucket = undefined;
      }
      if (!bucket) missing++;
      else if (bucket.count >= rule.limit) retryAfter = Math.max(retryAfter, Math.ceil((bucket.expiresAt - now) / 1000));
    }
    if (retryAfter > 0) return {allowed: false, retryAfter};
    // Never evict a live bucket to admit an attacker-controlled new key.
    if (this.buckets.size + missing > this.capacity) {
      return {allowed: false, retryAfter: Math.max(1, Math.ceil((this.nextSweep - now) / 1000))};
    }
    for (const rule of rules) {
      const bucket = this.buckets.get(rule.key);
      if (bucket) bucket.count++;
      else this.buckets.set(rule.key, {count: 1, expiresAt: now + AUTH_RATE_LIMITS.windowMs});
    }
    return {allowed: true};
  }
}
