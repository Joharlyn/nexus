export class SettingsRequestError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(status === 401 ? 'Session expired.' : status === 403 ? 'Access to settings is denied.' : 'Unable to load settings. Try again.');
    this.name = 'SettingsRequestError';
    this.status = status;
  }
}
function invalid(): never { throw new SettingsRequestError(502); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return invalid();
  return value;
}
function iso(value: unknown): string {
  const s = text(value), date = new Date(s);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== s) return invalid();
  return s;
}
function role(value: unknown): 'OWNER' | 'MEMBER' {
  if (value !== 'OWNER' && value !== 'MEMBER') return invalid();
  return value;
}
export function readSettingsProfile(value: unknown) {
  const o = object(value), u = object(o.user);
  const user = { id: text(u.id), name: text(u.name), email: text(u.email), createdAt: iso(u.createdAt) };
  if (o.workspace === null) return { user, workspace: null };
  const w = object(o.workspace);
  return { user, workspace: { id: text(w.id), name: text(w.name), slug: text(w.slug), role: role(w.role) } };
}
export type SettingsProfile = ReturnType<typeof readSettingsProfile>;
export async function loadSettings(
  baseUrl: string | undefined, signal: AbortSignal,
  request: (url: string, init: RequestInit) => Promise<Response>,
): Promise<SettingsProfile> {
  if (!baseUrl || signal.aborted) throw new SettingsRequestError(0);
  try {
    const response = await request(`${baseUrl.replace(/\/$/, '')}/auth/me`, { method: 'GET', cache: 'no-store', redirect: 'error', signal });
    if (signal.aborted) throw new SettingsRequestError(0);
    if (response.status !== 200) throw new SettingsRequestError(response.status);
    const profile = readSettingsProfile(await response.json());
    if (signal.aborted) throw new SettingsRequestError(0);
    return profile;
  } catch (error) {
    if (error instanceof SettingsRequestError) throw error;
    throw new SettingsRequestError(0);
  }
}
export function formatAccountDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value)) + ' UTC';
}

export type SettingsTarget = 'account' | 'workspace';
export function normalizeDisplayName(value: string): string {
  const name = value.trim();
  if (Array.from(value).length > 100 || Array.from(name).length < 2 || /[\u0000-\u001f\u007f-\u009f]/u.test(value)) {
    throw new Error('Enter a name containing 2–100 characters, without control characters.');
  }
  return name;
}
export function mayEditWorkspace(profile: SettingsProfile): boolean {
  return profile.workspace?.role === 'OWNER';
}
export async function saveSettingsName(
  baseUrl: string | undefined, target: SettingsTarget, value: string, signal: AbortSignal,
  request: (url: string, init: RequestInit) => Promise<Response>,
): Promise<void> {
  const name = normalizeDisplayName(value);
  if (!baseUrl || signal.aborted || (target !== 'account' && target !== 'workspace')) throw new SettingsRequestError(0);
  try {
    const response = await request(`${baseUrl.replace(/\/$/, '')}/settings/${target}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
      cache: 'no-store', redirect: 'error', signal,
    });
    if (signal.aborted) throw new SettingsRequestError(0);
    if (response.status !== 204) throw new SettingsRequestError(response.status);
  } catch (error) {
    if (error instanceof SettingsRequestError) throw error;
    throw new SettingsRequestError(0);
  }
}
export function settingsSaveMessage(status: number): string {
  if (status === 400) return 'The name is invalid. Correct it and try again.';
  if (status === 403) return 'You do not have permission to make this change. Refresh settings.';
  if (status === 409) return 'Settings changed concurrently. Refresh before saving.';
  return 'The update could not be confirmed. Refresh settings before trying again.';
}
