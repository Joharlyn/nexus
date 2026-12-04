import { BlockList, isIP } from 'node:net';

// Conservative V1 policy: reject special-use ranges, even globally reachable
// exceptions in those ranges. This is not a substitute for network egress ACLs.
const blockedV4 = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4], ['168.63.129.16', 32],
] as const) blockedV4.addSubnet(address, prefix, 'ipv4');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new BlockList();
for (const [address, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
] as const) blockedV6.addSubnet(address, prefix, 'ipv6');

import { OutboundPolicyError } from '@nexus/execution-engine';
export { OutboundPolicyError };
function deny(): never { throw new OutboundPolicyError(); }
export type OutboundPolicy = Readonly<{ allowLocalMock: boolean }>;
export type ResolvedAddress = Readonly<{ address: string; family: 4 | 6 }>;
export type DestinationPlan = Readonly<{
  url: string; hostname: string; port: number;
  kind: 'public-ip' | 'public-dns' | 'local-mock';
  literal?: ResolvedAddress;
}>;

/** Only trusted server configuration can enable the exact loopback mock. */
export function readOutboundPolicy(environment: unknown, flag: unknown): OutboundPolicy {
  if (flag === undefined || flag === '' || flag === 'false') return Object.freeze({ allowLocalMock: false });
  if (flag === 'true' && (environment === 'development' || environment === 'test')) {
    return Object.freeze({ allowLocalMock: true });
  }
  throw new Error('Invalid outbound local mock configuration.');
}

export function isPublicAddress(address: unknown): boolean {
  if (typeof address !== 'string' || address.includes('%')) return false;
  try {
    const family = isIP(address);
    if (family === 4) return !blockedV4.check(address, 'ipv4');
    if (family === 6) return globalV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6');
  } catch { /* Invalid input must never be permitted. */ }
  return false;
}

const blockedSuffixes = ['localhost', 'local', 'internal', 'home.arpa', 'onion', 'test', 'invalid', 'example', 'lan', 'corp'];

/** Syntactic plan only. DNS plans MUST be resolved and bound at connection time. */
export function planOutboundDestination(raw: unknown, policy: OutboundPolicy): DestinationPlan {
  if (typeof raw !== 'string' || raw !== raw.trim() || /[\x00-\x20\x7f\\]/.test(raw) || !/^https?:\/\//i.test(raw) || raw.includes('#')) deny();
  const authority = /^https?:\/\/([^/?#]+)/i.exec(raw)?.[1];
  if (!authority || authority.includes('@') || authority.includes('%')) deny();
  let url: URL;
  try { url = new URL(raw); } catch { return deny(); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname) deny();
  const hostname = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  if (port < 1 || port > 65535) deny();
  // Do not widen the exception to aliases, arbitrary ports or other local services.
  if (policy.allowLocalMock === true && url.origin === 'http://127.0.0.1:4100' && authority === '127.0.0.1:4100') {
    return Object.freeze({ url: url.href, hostname, port, kind: 'local-mock', literal: Object.freeze({ address: hostname, family: 4 }) });
  }
  const family = isIP(hostname);
  if (family === 4 || family === 6) {
    if (!isPublicAddress(hostname)) deny();
    if (family === 4 && authority.split(':')[0] !== hostname) deny();
    return Object.freeze({ url: url.href, hostname, port, kind: 'public-ip', literal: Object.freeze({ address: hostname, family }) });
  }
  const labels = hostname.split('.');
  if (hostname.length > 253 || labels.length < 2 || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      blockedSuffixes.some(suffix => hostname === suffix || hostname.endsWith('.' + suffix))) deny();
  return Object.freeze({ url: url.href, hostname, port, kind: 'public-dns' });
}

/** Validate the entire address set from the trusted resolver, not a selected subset.
 * The returned set is for a future pinned connector; no network I/O occurs here.
 */
export function validateResolvedAddresses(records: unknown): readonly ResolvedAddress[] {
  if (!Array.isArray(records) || records.length === 0 || records.length > 64) deny();
  const validated: ResolvedAddress[] = [];
  for (const record of records) {
    if (!record || typeof record !== 'object') deny();
    const { address, family } = record;
    if (typeof address !== 'string' || (family !== 4 && family !== 6) || isIP(address) !== family || !isPublicAddress(address)) deny();
    validated.push(Object.freeze({ address, family }));
  }
  return Object.freeze(validated);
}
