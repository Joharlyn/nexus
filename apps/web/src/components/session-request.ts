/** Browser API requests never expose or attach the access token to JavaScript. */
export async function sessionFetch(
  url: string,
  init: RequestInit = {},
  request: typeof fetch = fetch,
  baseUrl: string | undefined = process.env.NEXT_PUBLIC_API_URL,
): Promise<Response> {
  if (!baseUrl) throw new Error('API URL is not configured.');
  const base = new URL(baseUrl);
  const target = new URL(url);
  if (base.username || base.password || base.search || base.hash ||
      (base.protocol !== 'https:' && !(base.protocol === 'http:' && base.hostname === 'localhost')) ||
      target.origin !== base.origin || target.username || target.password || target.hash ||
      !target.pathname.startsWith(base.pathname.replace(/\/$/, '') + '/')) {
    throw new Error('Invalid API destination.');
  }
  const headers = new Headers(init.headers);
  if (headers.has('Authorization') || headers.has('Cookie')) {
    throw new Error('Browser session requests cannot supply authentication headers.');
  }
  headers.set('X-Nexus-Session', '1');
  return request(target.href, { ...init, headers, credentials: 'include', cache: 'no-store', redirect: 'error' });
}

/** Remove the obsolete token without ever reading it. Storage may be disabled. */
export function clearLegacySession(): void {
  try { localStorage.removeItem('nexus_access_token'); } catch { /* best effort */ }
}

export class SignInRateLimitError extends Error {
  constructor() { super('Too many sign-in attempts. Please try again later.'); this.name = 'SignInRateLimitError'; }
}

export async function createBrowserSession(email: string, password: string): Promise<void> {
  clearLegacySession();
  const response = await sessionFetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/session`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (response.status === 429) throw new SignInRateLimitError();
  if (response.status !== 204) throw new Error('Unable to sign in. Check your credentials and try again.');
}

export async function endBrowserSession(): Promise<void> {
  const response = await sessionFetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/session`, { method: 'DELETE' });
  if (response.status !== 204) throw new Error('Sign out could not be confirmed. Try again.');
  clearLegacySession();
}
