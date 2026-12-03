import { sessionFetch } from '@/components/session-request';
import { credentialRequestError } from './credential-client';

/** Never log request bodies or render raw server errors. No retries on mutations. */
export async function credentialApi(path: string, init: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await sessionFetch(`${process.env.NEXT_PUBLIC_API_URL}${path}`, {
      ...init, cache: 'no-store', redirect: 'error',
      headers: { ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch { throw new Error('Unable to contact the API.'); }
  if (response.status === 401) {
    window.location.replace('/login');
  }
  if (!response.ok) throw new Error(credentialRequestError(response.status));
  try { return await response.json(); } catch { throw new Error('Invalid API response.'); }
}
