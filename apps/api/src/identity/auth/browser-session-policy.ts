import { ACCESS_TOKEN_TTL_SECONDS, extractAccessToken } from './access-token-policy';

export const BROWSER_SESSION_HEADER = 'x-nexus-session';
const LOCAL_ORIGIN = 'http://localhost:3000';
export interface BrowserSessionPolicy {
  readonly origin: string;
  readonly secure: boolean;
  readonly cookieName: string;
}

// Only explicitly selected development/test may use HTTP, and only the existing localhost UI.
export function readBrowserSessionPolicy(
  env: { NODE_ENV?: string; NEXUS_WEB_ORIGIN?: string } = process.env,
): BrowserSessionPolicy {
  const local = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  const origin = env.NEXUS_WEB_ORIGIN ?? (local ? LOCAL_ORIGIN : undefined);
  let url: URL;
  try {
    if (!origin) throw new Error();
    url = new URL(origin);
    if (url.origin !== origin || url.username || url.password ||
        (url.protocol !== 'https:' && !(local && origin === LOCAL_ORIGIN))) throw new Error();
  } catch {
    throw new Error('NEXUS_WEB_ORIGIN must be an exact HTTPS origin; local development/test may use http://localhost:3000.');
  }
  const secure = url.protocol === 'https:';
  return Object.freeze({ origin, secure, cookieName: secure ? '__Host-nexus_session' : 'nexus_session' });
}

export function allowsBrowserSessionRequest(
  policy: BrowserSessionPolicy, method: unknown, origin: unknown, header: unknown,
): boolean {
  if (header !== '1' || typeof method !== 'string') return false;
  // Same-origin GET/HEAD may omit Origin. Non-simple header still prevents browser CSRF.
  if (method === 'GET' || method === 'HEAD') return origin === undefined || origin === policy.origin;
  return origin === policy.origin;
}

export function readSessionCookie(raw: unknown, policy: BrowserSessionPolicy): {present: boolean; token?: string} {
  if (raw === undefined) return { present: false };
  if (typeof raw !== 'string' || raw.length > 8192) return { present: true };
  const values: string[] = [];
  for (const item of raw.split(';')) {
    const part = item.trim();
    const equal = part.indexOf('=');
    if (equal === -1) {
      if (part === policy.cookieName) return { present: true };
      continue;
    }
    if (part.slice(0, equal).trim() === policy.cookieName) values.push(part.slice(equal + 1));
  }
  if (values.length === 0) return { present: false };
  if (values.length !== 1) return { present: true };
  return { present: true, token: extractAccessToken(`Bearer ${values[0]}`) };
}

export function serializeSessionCookie(policy: BrowserSessionPolicy, token?: string): string {
  if (token !== undefined && !extractAccessToken(`Bearer ${token}`)) throw new Error('Invalid session token.');
  const age = token === undefined ? 0 : ACCESS_TOKEN_TTL_SECONDS;
  return `${policy.cookieName}=${token ?? ''}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${policy.secure ? '; Secure' : ''}`;
}
