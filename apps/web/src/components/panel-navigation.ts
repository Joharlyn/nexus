// Coordinate the browser snapshot with the actual App Router pathname commit.
// Unsupported browsers navigate normally and use WorkspaceShell's entry fade.
type PanelTransition = { finished: Promise<void>; ready: Promise<void>; skipTransition(): void };
type TransitionDocument = Document & { startViewTransition?: (update: () => Promise<void>) => PanelTransition };
type PendingPanel = { target: string; cancelled: boolean; finish: () => void; transition?: PanelTransition };
let pending: PendingPanel | null = null;

export function navigatePanel(href: string, navigate: (href: string) => void) {
  const doc = document as TransitionDocument;
  if (new URL(href, location.href).pathname === location.pathname || matchMedia('(prefers-reduced-motion: reduce)').matches || typeof doc.startViewTransition !== 'function') { navigate(href); return; }
  if (pending) { pending.cancelled = true; pending.transition?.skipTransition(); pending.finish(); navigate(href); return; }
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let resolveCommit: () => void = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  const entry: PendingPanel = {target: new URL(href, location.href).pathname, cancelled: false, finish: () => { if (timer) clearTimeout(timer); resolveCommit(); }};
  pending = entry;
  doc.documentElement.classList.add('nexus-panel-transition');
  const stop = () => { if (motion.matches) { entry.transition?.skipTransition(); if (started) entry.finish(); } };
  const cleanup = () => { entry.finish(); if (pending === entry) { pending = null; doc.documentElement.classList.remove('nexus-panel-transition'); } motion.removeEventListener('change',stop); };
  try {
    entry.transition = doc.startViewTransition(() => new Promise<void>(resolve => {
      resolveCommit = resolve;
      if (entry.cancelled) { resolve(); return; }
      timer = setTimeout(() => { entry.cancelled = true; entry.transition?.skipTransition(); entry.finish(); }, 500);
      started = true;
      navigate(href);
    }));
    motion.addEventListener('change',stop);
    void entry.transition.ready.catch(() => {});
    void entry.transition.finished.then(cleanup,cleanup);
  } catch { cleanup(); if (!started) navigate(href); }
}

export function completePanelNavigation(pathname: string): boolean {
  if (!pending) return false;
  const matched = !pending.cancelled && pending.target === pathname;
  if (!matched) { pending.cancelled = true; pending.transition?.skipTransition(); }
  pending.finish();
  return matched;
}
