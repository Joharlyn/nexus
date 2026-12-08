'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { navigatePanel } from '@/components/panel-navigation';
import { loadSettings, type SettingsProfile } from '@/components/settings-client';
import { sessionFetch, endBrowserSession } from '@/components/session-request';

const navigation = [
  { name: 'Dashboard', href: '/dashboard', icon: 'dashboard' },
  { name: 'APIs', href: '/apis', icon: 'api' },
  { name: 'Credentials', href: '/credentials', icon: 'key' },
  { name: 'Workflows', href: '/workflows', icon: 'workflow' },
  { name: 'Executions', href: '/executions', icon: 'activity' },
] as const;

const paths = {
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  api: 'M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 4l-4 16',
  key: 'M15 3a6 6 0 0 0-5 9L3 19v2h4v-3h3v-3l2-2a6 6 0 1 0 3-10z M16 8h.01',
  workflow: 'M3 3h6v6H3z M15 15h6v6h-6z M6 9v9h9 M15 3h6v6h-6z M18 9v6',
  activity: 'M2 12h5l3-7 4 14 3-7h5',
  settings: 'M4 7h16 M4 17h16 M8 4v6 M16 14v6',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  logout: 'M10 17l5-5-5-5 M15 12H3 M15 3h5v18h-5',
  chevron: 'M6 9l6 6 6-6',
} as const;

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-[18px] shrink-0"><path d={paths[name]} /></svg>;
}

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const transitionTo = (href: string) => navigatePanel(href, target => router.push(target));
  const pending = useRef(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<SettingsProfile | null>(null);
  useEffect(() => {
    let controller: AbortController | undefined;
    const refresh = () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      void loadSettings(process.env.NEXT_PUBLIC_API_URL, request.signal, sessionFetch).then(value => {
        if (!request.signal.aborted) setProfile(value);
      }).catch(() => { if (!request.signal.aborted) setProfile(null); });
    };
    refresh();
    window.addEventListener('nexus:profile-changed', refresh);
    return () => { controller?.abort(); window.removeEventListener('nexus:profile-changed', refresh); };
  }, []);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && menu.current?.open && !menu.current.contains(event.target)) menu.current.open = false;
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  useEffect(() => { if (menu.current) menu.current.open = false; }, [pathname]);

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
    <aside className="nexus-sidebar sticky top-0 z-40 flex w-full shrink-0 flex-wrap items-center gap-3 border-b border-zinc-800 bg-zinc-950 px-4 py-3 lg:h-dvh lg:w-64 lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-6 lg:border-r lg:border-b-0 lg:px-4 lg:py-6">
      <Link href="/dashboard" onNavigate={event => { event.preventDefault(); transitionTo('/dashboard'); }} onClick={() => { if (menu.current) menu.current.open = false; }} className="flex min-w-0 items-center gap-3 rounded-lg lg:px-2" aria-label="Nexus dashboard">
        <svg aria-hidden="true" viewBox="0 0 40 40" className="size-9 shrink-0" fill="none">
          <rect width="40" height="40" rx="11" fill="#164e63" />
          <path d="M11 29V11l18 18V11M11 11l18 0M11 29h18" stroke="#a5f3fc" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="min-w-0"><span className="block text-lg font-semibold tracking-tight text-zinc-100">Nexus</span><span className="hidden truncate text-xs text-zinc-400 lg:block">API orchestration</span></span>
      </Link>
      {profile?.workspace && <div className="nexus-workspace-label hidden min-w-0 rounded-lg border px-3 py-2.5 lg:block" title={profile.workspace.name}>
        <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">Current workspace</p>
        <p className="mt-1 truncate text-sm font-semibold text-zinc-100">{profile.workspace.name}</p>
        <p className="mt-1 text-[10px] tracking-wider text-cyan-200">{profile.workspace.role}</p>
      </div>}
      <nav aria-label="Main navigation" className="order-3 flex w-full min-w-0 gap-1 overflow-x-auto pb-1 lg:order-none lg:min-h-0 lg:flex-1 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:pb-0">
        <p className="hidden px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500 lg:block">Workspace</p>
        {navigation.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return <Link key={item.href} href={item.href} onNavigate={event => { event.preventDefault(); transitionTo(item.href); }} onClick={() => { if (menu.current) menu.current.open = false; }} aria-current={active ? 'page' : undefined} className={`nexus-nav-item flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg border px-3 py-2.5 text-sm transition-colors ${active ? 'border-cyan-800/70 bg-cyan-950/60 font-medium text-cyan-200' : 'border-transparent text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'}`}><Icon name={item.icon} /><span>{item.name}</span></Link>;
        })}
      </nav>
      <details ref={menu} onKeyDown={event => { if (event.key === 'Escape' && menu.current?.open) { menu.current.open = false; summary.current?.focus(); } }} className="relative ml-auto min-w-0 max-w-[52%] lg:max-w-none lg:ml-0 lg:border-t lg:border-zinc-800 lg:pt-4">
        <summary ref={summary} className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-200 [&::-webkit-details-marker]:hidden">
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-zinc-800 text-cyan-200"><Icon name="user" /></span>
          <span className="min-w-0 flex-1"><span className="block truncate font-medium" title={profile?.user.name}>{profile?.user.name ?? 'Account'}</span>{profile && <span className="hidden truncate text-[11px] text-zinc-400 lg:block" title={profile.user.email}>{profile.user.email}</span>}</span><Icon name="chevron" />
        </summary>
        <div className="absolute right-0 top-full z-50 mt-2 w-56 max-w-[calc(100vw-2rem)] rounded-xl border border-zinc-700 bg-zinc-900 p-2 shadow-xl lg:bottom-full lg:left-0 lg:top-auto lg:mb-2 lg:mt-0 lg:w-full">
          <Link href={`/settings?returnTo=${encodeURIComponent(pathname)}`} onNavigate={event => { event.preventDefault(); transitionTo(`/settings?returnTo=${encodeURIComponent(pathname)}`); }} onClick={() => { if (menu.current) menu.current.open = false; }} className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-zinc-200 hover:bg-zinc-800"><Icon name="settings" />Account settings</Link>
          <button type="button" onClick={handleSignOut} disabled={busy} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-red-300 hover:bg-red-950/40 disabled:opacity-60"><Icon name="logout" />{busy ? 'Signing out...' : 'Sign out'}</button>
          {error && <p role="alert" className="px-3 py-2 text-xs text-red-300">{error}</p>}
        </div>
      </details>
    </aside>
  );
}
