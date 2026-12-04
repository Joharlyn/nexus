'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { clearLegacySession, sessionFetch } from '@/components/session-request';
import { registerAccount, registrationMessage, validateRegistration } from '@/components/registration-client';
import type { RegistrationDraft, RegistrationErrors } from '@/components/registration-client';

const initial: RegistrationDraft = { name: '', email: '', workspaceName: '', password: '', confirmPassword: '' };
const fields = [
  { key: 'name', label: 'Full name', type: 'text', autoComplete: 'name', hint: '' },
  { key: 'email', label: 'Email', type: 'email', autoComplete: 'email', hint: '' },
  { key: 'workspaceName', label: 'Workspace name', type: 'text', autoComplete: 'organization', hint: 'Your first workspace is created automatically.' },
  { key: 'password', label: 'Password', type: 'password', autoComplete: 'new-password', hint: 'At least 8 characters, maximum 72 UTF-8 bytes.' },
  { key: 'confirmPassword', label: 'Confirm password', type: 'password', autoComplete: 'new-password', hint: '' },
] as const;

export default function RegisterPage() {
  const [draft, setDraft] = useState<RegistrationDraft>({ ...initial });
  const [errors, setErrors] = useState<RegistrationErrors>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    clearLegacySession();
    return () => { pending.current?.abort(); pending.current = null; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || created) return;
    const nextErrors = validateRegistration(draft);
    setErrors(nextErrors); setMessage('');
    const first = fields.find(field => nextErrors[field.key]);
    if (first) { document.getElementById(`register-${first.key}`)?.focus(); return; }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const result = await registerAccount(draft, process.env.NEXT_PUBLIC_API_URL, sessionFetch, controller.signal);
      if (controller.signal.aborted) return;
      if (result === 'created') { setDraft({ ...initial }); setCreated(true); }
      else {
        setDraft(previous => ({ ...previous, password: '', confirmPassword: '' }));
        setMessage(registrationMessage(result));
      }
    } finally {
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-6 py-12 text-white">
      <div className="w-full max-w-md">
        <div className="mb-8">
          <p className="mb-3 text-sm font-medium uppercase tracking-[0.3em] text-zinc-500">Nexus</p>
          <h1 className="text-4xl font-semibold tracking-tight">{created ? 'Account created' : 'Create your account'}</h1>
          <p className="mt-3 text-sm leading-6 text-zinc-400">{created ? 'Your workspace is ready. Sign in to get started.' : 'Create your first workspace and start connecting APIs.'}</p>
        </div>
        {created ? (
          <div className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-950 p-7">
            <p role="status" className="text-sm text-emerald-300">Registration successful. Sign in with the email and password you just registered.</p>
            <Link href="/login" className="block rounded-lg bg-white px-4 py-3 text-center text-sm font-medium text-black hover:bg-zinc-200">Continue to sign in</Link>
          </div>
        ) : (
          <form noValidate onSubmit={submit} aria-busy={busy} className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-950 p-7">
            {fields.map(field => {
              const id = `register-${field.key}`;
              const error = errors[field.key];
              return <div key={field.key}>
                <label htmlFor={id} className="mb-2 block text-sm font-medium text-zinc-300">{field.label}</label>
                <input id={id} name={field.key} type={field.type} autoComplete={field.autoComplete} required disabled={busy}
                  value={draft[field.key]} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : field.hint ? `${id}-hint` : undefined}
                  onChange={event => { const value = event.target.value; setDraft(previous => ({ ...previous, [field.key]: value })); setErrors(previous => ({ ...previous, [field.key]: undefined, ...(field.key === 'password' ? { confirmPassword: undefined } : {}) })); }}
                  className="w-full rounded-lg border border-zinc-800 bg-black px-4 py-3 text-sm outline-none focus:border-zinc-500 disabled:opacity-60" />
                {field.hint && <p id={`${id}-hint`} className="mt-1 text-xs text-zinc-400">{field.hint}</p>}
                {error && <p id={`${id}-error`} className="mt-1 text-xs text-red-300">{error}</p>}
              </div>;
            })}
            {message && <p role="alert" className="rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">{message}</p>}
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-white px-4 py-3 text-sm font-medium text-black hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60">{busy ? 'Creating account...' : 'Create account'}</button>
          </form>
        )}
        {!created && <p className="mt-6 text-center text-sm text-zinc-400">Already registered? <Link href="/login" className="font-medium text-white underline underline-offset-4">Sign in</Link></p>}
        <p className="mt-6 text-center text-xs text-zinc-600">Nexus API Integration & Workflow Orchestration Platform</p>
      </div>
    </main>
  );
}
