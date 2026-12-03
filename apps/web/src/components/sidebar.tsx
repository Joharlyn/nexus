'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { endBrowserSession } from '@/components/session-request';

const navigation = [
  {
    name: 'Dashboard',
    href: '/dashboard',
  },
  {
    name: 'APIs',
    href: '/apis',
  },
  {
    name: 'Credentials',
    href: '/credentials',
  },
  {
    name: 'Workflows',
    href: '/workflows',
  },
  {
    name: 'Executions',
    href: '/executions',
  },
  {
    name: 'Settings',
    href: '/settings',
  },
];

export function Sidebar() {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function handleSignOut() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await endBrowserSession();
      window.location.replace('/login');
    } catch {
      setError('Sign out could not be confirmed. Try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <aside className="flex min-h-screen w-64 flex-col border-r border-zinc-800 bg-zinc-950 p-6">
      <div className="mb-10">
        <h1 className="text-xl font-semibold tracking-tight">
          NEXUS
        </h1>

        <p className="mt-1 text-sm text-zinc-500">
          API Orchestration Platform
        </p>
      </div>

      <nav className="flex flex-1 flex-col gap-2">
        {navigation.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="rounded-lg px-3 py-2 text-sm text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
          >
            {item.name}
          </Link>
        ))}
      </nav>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={busy}
            className="mt-6 flex items-center gap-2 px-3 py-2 text-sm text-zinc-500 transition hover:text-white"
          >
            {busy ? 'Signing out...' : 'Sign out'}
          </button>
          {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </aside>
  );
}