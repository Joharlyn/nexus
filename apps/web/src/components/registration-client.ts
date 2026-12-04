export interface RegistrationDraft {
  name: string;
  email: string;
  workspaceName: string;
  password: string;
  confirmPassword: string;
}
export type RegistrationPayload = Omit<RegistrationDraft, 'confirmPassword'>;
export type RegistrationErrors = Partial<Record<keyof RegistrationDraft, string>>;
export type RegistrationResult = 'created' | 'invalid' | 'conflict' | 'limited' | 'denied' | 'unconfirmed';

/** UX validation only. The backend remains authoritative. Passwords are never trimmed. */
export function validateRegistration(draft: RegistrationDraft): RegistrationErrors {
  const errors: RegistrationErrors = {};
  for (const field of ['name', 'workspaceName'] as const) {
    const value = draft[field].trim();
    const length = Array.from(value).length;
    if (length < 2 || length > 100) errors[field] = 'Enter 2–100 characters.';
  }
  const email = draft.email.trim();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email address.';
  if (Array.from(draft.password).length < 8 || new TextEncoder().encode(draft.password).length > 72) {
    errors.password = 'Use at least 8 characters and at most 72 UTF-8 bytes.';
  }
  if (draft.confirmPassword !== draft.password) errors.confirmPassword = 'Passwords do not match.';
  return errors;
}
export function buildRegistrationPayload(draft: RegistrationDraft): RegistrationPayload {
  if (Object.keys(validateRegistration(draft)).length) throw new Error('Invalid registration form.');
  return { name: draft.name.trim(), email: draft.email.trim().toLowerCase(),
    workspaceName: draft.workspaceName.trim(), password: draft.password };
}
export function registrationMessage(result: Exclude<RegistrationResult, 'created'>): string {
  switch (result) {
    case 'invalid': return 'Check your registration details and password requirements.';
    case 'conflict': return 'An account may already exist for this email. Try signing in.';
    case 'limited': return 'Too many registration attempts. Please try again later.';
    case 'denied': return 'Registration was denied. Check your connection and try again.';
    default: return 'Registration could not be confirmed. Try signing in before submitting again.';
  }
}
/** The page passes the existing sessionFetch implementation. No token or error body is read. */
export async function registerAccount(
  draft: RegistrationDraft, base: string | undefined,
  request: (url: string, init: RequestInit) => Promise<Pick<Response, 'status'>>,
  signal?: AbortSignal,
): Promise<RegistrationResult> {
  let payload: RegistrationPayload;
  try { payload = buildRegistrationPayload(draft); } catch { return 'invalid'; }
  if (!base || signal?.aborted) return 'unconfirmed';
  try {
    const response = await request(`${base.replace(/\/$/, '')}/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal,
    });
    switch (response.status) {
      case 201: return 'created';
      case 400: case 413: case 415: return 'invalid';
      case 409: return 'conflict';
      case 429: return 'limited';
      case 401: case 403: return 'denied';
      default: return 'unconfirmed';
    }
  } catch { return 'unconfirmed'; }
}
