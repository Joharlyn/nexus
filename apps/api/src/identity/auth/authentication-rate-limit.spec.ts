import { AUTH_RATE_LIMITS, AuthenticationRateLimiter } from './authentication-rate-limit';

const allow = {allowed: true};
const blocked = {allowed: false, retryAfter: 900};
const ip = '127.0.0.1';
const account = 'qa@example.test';

describe('AuthenticationRateLimiter', () => {
  it('shares a normalized account budget across source addresses', () => {
    const limiter = new AuthenticationRateLimiter(() => 0);
    for (let i=0; i<10; i++) expect(limiter.reserve('login', `192.0.2.${i+1}`, ' QA@Example.Test ')).toEqual(allow);
    expect(limiter.reserve('login', ip, account)).toEqual(blocked);
    expect(limiter.reserve('login', ip, 'other@example.test')).toEqual(allow);
  });
  it('bounds password spraying by IP across distinct accounts', () => {
    const limiter = new AuthenticationRateLimiter(() => 0);
    for (let i=0; i<30; i++) expect(limiter.reserve('login', ip, `qa${i}@example.test`)).toEqual(allow);
    expect(limiter.reserve('login', ip, account)).toEqual(blocked);
    expect(limiter.reserve('login', '192.0.2.1', account)).toEqual(allow);
  });
  it('separates registration and login budgets and limits registration regardless of email', () => {
    const limiter = new AuthenticationRateLimiter(() => 0);
    for (let i=0; i<10; i++) expect(limiter.reserve('register', ip, `qa${i}@example.test`)).toEqual(allow);
    expect(limiter.reserve('register', ip, account)).toEqual(blocked);
    expect(limiter.reserve('login', ip, account)).toEqual(allow);
  });
  it('does not extend the fixed window on rejection; rounds Retry-After up and resets at expiry', () => {
    let now = 0;
    const limiter = new AuthenticationRateLimiter(() => now);
    for (let i=0; i<10; i++) limiter.reserve('login', ip, account);
    now = AUTH_RATE_LIMITS.windowMs-1;
    expect(limiter.reserve('login', ip, account)).toEqual({allowed:false,retryAfter:1});
    now++;
    expect(limiter.reserve('login', ip, account)).toEqual(allow);
  });
  it('counts malformed identity fields against IP without allocating arbitrary account keys', () => {
    const limiter = new AuthenticationRateLimiter(() => 0, 2);
    const malformed = [undefined, null, {}, [], 123, '', 'a'.repeat(1025)];
    for (let i=0; i<30; i++) expect(limiter.reserve('login', ip, malformed[i%malformed.length])).toEqual(allow);
    expect(limiter.reserve('login', ip, null)).toEqual(blocked);
  });
  it('does not partially consume a reservation or evict live keys when capacity is reached', () => {
    let now = 0;
    const limiter = new AuthenticationRateLimiter(() => now, 2);
    for (let i=0; i<9; i++) expect(limiter.reserve('login', ip, account)).toEqual(allow);
    expect(limiter.reserve('login', ip, 'other@example.test')).toEqual({allowed:false,retryAfter:60});
    expect(limiter.reserve('login', ip, account)).toEqual(allow);
    expect(limiter.reserve('login', ip, account)).toEqual(blocked);
    now = AUTH_RATE_LIMITS.windowMs;
    expect(limiter.reserve('login', ip, 'other@example.test')).toEqual(allow);
  });
  it('rejects invalid socket address and capacity; maps IPv4-mapped dotted addresses to same bucket', () => {
    expect(() => new AuthenticationRateLimiter(() => 0, 1)).toThrow();
    const limiter = new AuthenticationRateLimiter(() => 0);
    expect(() => limiter.reserve('login', 'not-an-ip', account)).toThrow();
    for (let i=0; i<10; i++) limiter.reserve('register', ip, account);
    expect(limiter.reserve('register', '::ffff:127.0.0.1', account)).toEqual(blocked);
  });
});
