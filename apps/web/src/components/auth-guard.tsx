'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clearLegacySession, sessionFetch } from '@/components/session-request';

export function AuthGuard({ children }: Readonly<{ children: React.ReactNode }>) {
  const router = useRouter();
  const [state, setState] = useState<'checking' | 'ready' | 'error'>('checking');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    clearLegacySession();
    const controller = new AbortController();
    async function validateSession() {
      try {
        const response = await sessionFetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/me`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) { router.replace('/login'); return; }
        if (!response.ok) throw new Error('Session check failed.');
        setState('ready');
      } catch {
        if (!controller.signal.aborted) setState('error');
      }
    }
    void validateSession();
    return () => controller.abort();
  }, [router, revision]);

  if (state !== 'ready') return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-black text-sm text-zinc-400">
      {state === 'checking' ? <p role="status">Checking session...</p> : <>
        <p role="alert">Unable to verify your session. Please try again.</p>
        <button type="button" className="rounded-lg border border-zinc-700 px-3 py-2" onClick={() => { setState('checking'); setRevision(v => v + 1); }}>Try again</button>
        <button type="button" onClick={() => router.replace('/login')}>Return to sign in</button>
      </>}
    </div>
  );
  return children;
}
