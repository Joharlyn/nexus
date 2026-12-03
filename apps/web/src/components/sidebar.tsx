'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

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
  const router = useRouter();

  function handleSignOut() {
    localStorage.removeItem('nexus_access_token');

    router.replace('/login');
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
            className="mt-6 flex items-center gap-2 px-3 py-2 text-sm text-zinc-500 transition hover:text-white"
          >
            Sign out
          </button>
    </aside>
  );
}