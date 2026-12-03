import { normalizeCredentialSecret, type CredentialSecret } from './credential-config';
import type { JsonValue } from './types';

/** Only the execution engine calls this after the server authorizes the destination. */
export function buildCredentialHeader(value: CredentialSecret): { name: string; value: string; sensitive: string[] } {
  const secret = normalizeCredentialSecret(value);
  if (secret.kind === 'apiKey') return { name: secret.headerName, value: secret.value, sensitive: [secret.value] };
  if (secret.kind === 'bearerToken') return { name: 'authorization', value: `Bearer ${secret.token}`, sensitive: [secret.token, `Bearer ${secret.token}`] };
  const pair = `${secret.username}:${secret.password}`;
  const encoded = btoa(pair);
  return { name: 'authorization', value: `Basic ${encoded}`, sensitive: [secret.username, secret.password, pair, encoded, `Basic ${encoded}`] };
}
/** Conservative known-value filtering, not a guarantee against arbitrary transformations by a remote server. */
export function credentialSensitiveVariants(values: string[]): string[] {
  return [...new Set(values.flatMap(value => {
    const base64 = btoa(value);
    const base64url = base64.replace(/\+/g, '-').replace(/\//g, '_');
    return [value, encodeURIComponent(value), new URLSearchParams([['v', value]]).toString().slice(2),
      base64, base64.replace(/=+$/, ''), base64url, base64url.replace(/=+$/, ''),
      JSON.stringify(value).slice(1, -1)];
  }))].filter(Boolean);
}
/** Percent escapes are case-insensitive; preserve the case of all other characters. */
export function containsCredentialValue(text: string, sensitive: readonly string[]): boolean {
  const canonical = (value: string) => value.replace(/%[0-9a-f]{2}/gi, match => match.toUpperCase());
  const normalized = canonical(text);
  return sensitive.some(value => text.includes(value) || normalized.includes(canonical(value)));
}
export function sanitizeCredentialBody(value: JsonValue, sensitive: readonly string[], depth = 0): JsonValue {
  if (depth > 64) return null;
  const contains = (text: string) => containsCredentialValue(text, sensitive);
  if (typeof value === 'string') return contains(value) ? null : value;
  if (typeof value === 'number' || typeof value === 'boolean') return contains(String(value)) ? null : value;
  if (value === null) return null;
  if (Array.isArray(value)) return value.map(item => sanitizeCredentialBody(item, sensitive, depth + 1));
  return Object.fromEntries(Object.entries(value).filter(([key]) => !contains(key)).map(([key,item]) => [key,sanitizeCredentialBody(item,sensitive,depth+1)]));
}
