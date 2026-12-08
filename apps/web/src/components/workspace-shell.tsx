'use client';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { completePanelNavigation } from '@/components/panel-navigation';
import { Sidebar } from '@/components/sidebar';

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const settings = pathname === '/settings';
  const main = useRef<HTMLElement>(null);
  const previous = useRef(pathname);
  useLayoutEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (completePanelNavigation(pathname)) return;
    const node = main.current;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    if (!node || motion.matches || typeof node.animate !== 'function') return;
    const animation = node.animate([{opacity:.22},{opacity:1}], {duration:360,easing:'cubic-bezier(.22,.61,.36,1)'});
    const cancel = () => { if (motion.matches) animation.cancel(); };
    motion.addEventListener('change',cancel);
    return () => { animation.cancel(); motion.removeEventListener('change',cancel); };
  }, [pathname]);
  return <>
    <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-lg focus:bg-cyan-200 focus:px-4 focus:py-2 focus:text-zinc-950">Skip to main content</a>
    <div className="nexus-platform nexus-workspace-shell flex min-h-dvh flex-col text-white lg:flex-row">
      {!settings && <Sidebar />}
      <main ref={main} id="main-content" tabIndex={-1} className={settings ? 'min-w-0 flex-1' : 'min-w-0 flex-1 px-4 py-6 sm:px-6 lg:p-10'}>{children}</main>
    </div>
  </>;
}
