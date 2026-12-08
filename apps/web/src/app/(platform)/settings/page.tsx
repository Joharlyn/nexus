'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { navigatePanel } from '@/components/panel-navigation';
import { SettingsParticleField } from '@/components/settings-particle-field';
import { sessionFetch } from '@/components/session-request';
import { formatAccountDate, loadSettings, SettingsRequestError, normalizeDisplayName, mayEditWorkspace, saveSettingsName, settingsSaveMessage, type SettingsTarget, type SettingsProfile } from '@/components/settings-client';

type View = { kind: 'loading' } | { kind: 'ready'; profile: SettingsProfile } | { kind: 'error'; message: string };

function Field({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 border-b border-zinc-800 py-3 last:border-b-0">
    <dt className="text-xs text-zinc-400">{label}</dt>
    <dd className="mt-1 break-words text-sm text-zinc-100">{value}</dd>
  </div>;
}

function NameEditor({ label, name, disabled, onSave }: { label: string; name: string; disabled: boolean; onSave: (name: string) => Promise<void> }) {
  const fieldId = useId();
  const [draft, setDraft] = useState(name);
  let normalized: string | null = null;
  let validationError = '';
  try { normalized = normalizeDisplayName(draft); }
  catch (error) { validationError = error instanceof Error ? error.message : 'Invalid name.'; }
  const error = draft === name ? '' : validationError;
  const canSave = !disabled && normalized !== null && normalized !== name;
  return <form noValidate className="space-y-2 border-b border-zinc-800 py-3" onSubmit={event => {
    event.preventDefault();
    if (canSave && normalized !== null) void onSave(normalized);
  }}>
    <label htmlFor={fieldId} className="block text-sm text-zinc-300">{label}
      <input id={fieldId} name={label === 'Account name' ? 'accountName' : 'workspaceName'} autoComplete={label === 'Account name' ? 'name' : 'organization'} aria-invalid={!!error} aria-describedby={error ? `${fieldId}-error` : undefined} value={draft} onChange={event => setDraft(event.target.value)} disabled={disabled} required
        className="mt-2 w-full rounded-lg border border-zinc-700 bg-black p-2 text-sm disabled:opacity-50" />
    </label>
    {error && <p id={`${fieldId}-error`} role="alert" className="text-xs text-red-300">{error}</p>}
    <div className="flex gap-2">
      <button type="submit" disabled={!canSave} className="nexus-primary-action nexus-settings-save">Save name</button>
      <button type="button" disabled={disabled || draft === name} onClick={() => { setDraft(name); }} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm disabled:opacity-50">Reset</button>
    </div>
  </form>;
}

export default function SettingsPage() {
  const router = useRouter();
  const [section, setSection] = useState<'account' | 'workspace'>('account');
  const sectionContent = useRef<HTMLDivElement>(null);
  const previousSection = useRef(section);
  useLayoutEffect(() => {
    if (previousSection.current === section) return;
    previousSection.current = section;
    const node = sectionContent.current;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    if (!node || motion.matches || typeof node.animate !== 'function') return;
    const animation = node.animate([{opacity:.20},{opacity:1}], {duration:300,easing:'cubic-bezier(.22,.61,.36,1)'});
    const stop = () => { if (motion.matches) animation.cancel(); };
    motion.addEventListener('change',stop);
    return () => { animation.cancel(); motion.removeEventListener('change',stop); };
  }, [section]);
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [mustRefresh, setMustRefresh] = useState(false);
  const mutation = useRef<AbortController | null>(null);
  useEffect(() => () => { mutation.current?.abort(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const profile = await loadSettings(process.env.NEXT_PUBLIC_API_URL, controller.signal, sessionFetch);
        if (!controller.signal.aborted) setView({ kind: 'ready', profile });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof SettingsRequestError && error.status === 401) {
          router.replace('/login');
          return;
        }
        setView({ kind: 'error', message: error instanceof SettingsRequestError ? error.message : 'Unable to load settings. Try again.' });
      }
    }
    void read();
    return () => controller.abort();
  }, [router, reload]);
  function refresh() {
    if (mutation.current) return;
    setNotice(''); setMustRefresh(false); setView({ kind: 'loading' }); setReload(v => v + 1);
  }
  async function saveName(target: SettingsTarget, name: string) {
    if (mutation.current || mustRefresh || view.kind !== 'ready' || (target === 'workspace' && !mayEditWorkspace(view.profile))) return;
    const controller = new AbortController();
    mutation.current = controller;
    setSaving(true); setNotice('');
    try {
      await saveSettingsName(process.env.NEXT_PUBLIC_API_URL, target, name, controller.signal, sessionFetch);
      if (controller.signal.aborted) return;
      const profile = await loadSettings(process.env.NEXT_PUBLIC_API_URL, controller.signal, sessionFetch);
      if (controller.signal.aborted) return;
      if (profile.user.id !== view.profile.user.id || (target === 'workspace' && profile.workspace?.id !== view.profile.workspace?.id)) {
        setView({ kind: 'error', message: 'Account or workspace changed. Refresh settings.' });
        return;
      }
      setView({ kind: 'ready', profile });
      window.dispatchEvent(new Event('nexus:profile-changed'));
      setNotice((target === 'account' ? profile.user.name : profile.workspace?.name) === name
        ? 'Name updated.' : 'Settings changed. Current saved values are shown.');
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = error instanceof SettingsRequestError ? error.status : 0;
      if (status === 401) { router.replace('/login'); return; }
      setNotice(settingsSaveMessage(status));
      setMustRefresh(true);
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  const closeSettings = useCallback(() => {
    if (mutation.current) return;
    const target = new URLSearchParams(window.location.search).get('returnTo') ?? '';
    const safe = /^\/(dashboard|apis|credentials|workflows|executions)$/.test(target) || /^\/(apis|workflows|executions)\/[a-zA-Z0-9_-]+$/.test(target);
    navigatePanel(safe ? target : '/dashboard', href => router.replace(href));
  }, [router]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if(event.key==='Escape'&&!event.defaultPrevented&&!mutation.current){event.preventDefault();closeSettings();} };
    document.addEventListener('keydown',key);
    return () => document.removeEventListener('keydown',key);
  }, [closeSettings]);
  return <section className="nexus-settings-scene nexus-resource">
    <SettingsParticleField />
    <div className="nexus-settings-window">
      <aside className="nexus-settings-navigation">
        <div className="mb-6"><p className="text-xs font-semibold tracking-[.18em] text-cyan-200 uppercase">Nexus / Preferences</p><h1 className="mt-2 text-2xl font-semibold tracking-tight">Settings</h1></div>
        {view.kind==='ready' && <div className="mb-6 flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl border border-cyan-900 bg-cyan-950 text-cyan-200 font-semibold">{view.profile.user.name.slice(0,1).toUpperCase()}</span><div className="min-w-0"><p className="truncate text-sm font-medium">{view.profile.user.name}</p><p className="truncate text-xs text-zinc-400">{view.profile.user.email}</p></div></div>}
        <nav aria-label="Settings sections" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
          <button type="button" aria-current={section==='account'?'page':undefined} className="nexus-settings-nav" onClick={()=>setSection('account')}><span aria-hidden="true">01</span> My account</button>
          <button type="button" aria-current={section==='workspace'?'page':undefined} className="nexus-settings-nav" onClick={()=>setSection('workspace')}><span aria-hidden="true">02</span> Workspace</button>
        </nav>
        <p className="mt-auto hidden pt-8 text-xs leading-relaxed text-zinc-400 lg:block">Your profile and workspace preferences. Changes apply only after saving.</p>
      </aside>
      <div ref={sectionContent} className="nexus-settings-content">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-widest text-cyan-200">{section==='account'?'Personal profile':'Workspace membership'}</p><h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{section==='account'?'My account':'Workspace'}</h2><p className="mt-2 text-sm text-zinc-400">{section==='account'?'Manage your personal information.':'Manage the workspace you belong to.'}</p></div><div className="flex items-center gap-2"><button type="button" onClick={refresh} disabled={view.kind==='loading'||saving} className="nexus-secondary-action">Refresh</button><button type="button" onClick={closeSettings} disabled={saving} className="nexus-settings-close" aria-label="Close settings" title="Close settings (Escape)"><span aria-hidden="true">×</span></button></div></header>
    {notice && <p role="status" className="rounded-lg border border-zinc-700 p-3 text-sm">{notice}</p>}
    {mustRefresh && <p role="alert" className="rounded-lg border border-amber-700/60 bg-amber-950/20 p-3 text-sm text-amber-200">Refresh settings before making another change. Your previous update could not be confirmed.</p>}
    {saving && <p role="status" className="text-sm text-zinc-400">Saving settings...</p>}
    {view.kind === 'loading'  && <p role="status" className="text-sm text-zinc-400">Loading settings...</p>}
    {view.kind === 'error' && <div role="alert" className="rounded-xl border border-red-900 p-4 text-sm text-red-300">{view.message}</div>}
    {view.kind === 'ready' && <div className="space-y-4">
      <article hidden={section!=='account'} className="min-w-0 nexus-resource-surface rounded-xl border p-5 sm:p-6">
        <p className="mb-2 text-[11px] uppercase tracking-widest text-cyan-200">01 / Personal profile</p><h2 className="text-lg font-semibold">Account</h2>
        <p className="mt-1 text-sm text-zinc-400">Your authenticated profile.</p>
        <div className="mt-4">
          <NameEditor key={`${view.profile.user.id}:${view.profile.user.name}`} label="Account name" name={view.profile.user.name} disabled={saving || mustRefresh} onSave={name => saveName('account', name)} />
          <dl><Field label="Email" value={view.profile.user.email} />
          <Field label="Member since" value={formatAccountDate(view.profile.user.createdAt)} />
          <Field label="Account ID" value={view.profile.user.id} />
        </dl></div>
      </article>
      <article hidden={section!=='workspace'} className="min-w-0 nexus-resource-surface rounded-xl border p-5 sm:p-6">
        <p className="mb-2 text-[11px] uppercase tracking-widest text-cyan-200">02 / Membership</p><h2 className="text-lg font-semibold">Workspace</h2>
        {view.profile.workspace ? <>
          <p className="mt-1 text-sm text-zinc-400">Your current workspace membership.</p>
          <div className="mt-4">
            {mayEditWorkspace(view.profile) ? <NameEditor key={`${view.profile.workspace.id}:${view.profile.workspace.name}`} label="Workspace name" name={view.profile.workspace.name} disabled={saving || mustRefresh} onSave={name => saveName('workspace', name)} /> : <dl><Field label="Name" value={view.profile.workspace.name} /></dl>}
            <dl><Field label="Slug" value={view.profile.workspace.slug} />
            <Field label="Role" value={view.profile.workspace.role} />
            <Field label="Workspace ID" value={view.profile.workspace.id} />
          </dl></div>
        </> : <p className="mt-4 text-sm text-zinc-400">No workspace membership is available for this account.</p>}
      </article>
      <p className="text-sm text-zinc-400">Only display names can be changed. Workspace names require an OWNER membership. IDs, slug, email and role remain unchanged.</p>
    </div>}
      </div>
    </div>
  </section>;
}
