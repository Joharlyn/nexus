'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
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
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState('');
  return <form className="space-y-2 border-b border-zinc-800 py-3" onSubmit={event => {
    event.preventDefault();
    if (disabled) return;
    try {
      const normalized = normalizeDisplayName(draft);
      setError('');
      if (normalized !== name) void onSave(normalized);
    } catch (e) { setError(e instanceof Error ? e.message : 'Invalid name.'); }
  }}>
    <label className="block text-xs text-zinc-400">{label}
      <input value={draft} onChange={event => setDraft(event.target.value)} disabled={disabled} required
        className="mt-2 w-full rounded-lg border border-zinc-700 bg-black p-2 text-sm disabled:opacity-50" />
    </label>
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    <div className="flex gap-2">
      <button type="submit" disabled={disabled || draft.trim() === name} className="rounded-lg bg-white px-3 py-2 text-sm text-black disabled:opacity-50">Save name</button>
      <button type="button" disabled={disabled || draft === name} onClick={() => { setDraft(name); setError(''); }} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm disabled:opacity-50">Reset</button>
    </div>
  </form>;
}

export default function SettingsPage() {
  const router = useRouter();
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
  return <section className="max-w-5xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="mb-2 text-sm font-medium uppercase tracking-widest text-zinc-500">Configuration</p>
        <h2 className="text-3xl font-semibold">Settings</h2>
        <p className="mt-3 text-zinc-400">Manage your account and current workspace information.</p>
      </div>
      <button type="button" onClick={refresh} disabled={view.kind === 'loading' || saving} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm disabled:opacity-50">Refresh</button>
    </header>
    {notice && <p role="status" className="rounded-lg border border-zinc-700 p-3 text-sm">{notice}</p>}
    {saving && <p role="status" className="text-sm text-zinc-400">Saving settings...</p>}
    {view.kind === 'loading'  && <p role="status" className="text-sm text-zinc-400">Loading settings...</p>}
    {view.kind === 'error' && <div role="alert" className="rounded-xl border border-red-900 p-4 text-sm text-red-300">{view.message}</div>}
    {view.kind === 'ready' && <div className="grid gap-4 lg:grid-cols-2">
      <article className="min-w-0 rounded-xl border border-zinc-800 bg-zinc-950 p-6">
        <h3 className="text-lg font-semibold">Account</h3>
        <p className="mt-1 text-sm text-zinc-400">Your authenticated profile.</p>
        <dl className="mt-4">
          <NameEditor key={`${view.profile.user.id}:${view.profile.user.name}`} label="Account name" name={view.profile.user.name} disabled={saving || mustRefresh} onSave={name => saveName('account', name)} />
          <Field label="Email" value={view.profile.user.email} />
          <Field label="Member since" value={formatAccountDate(view.profile.user.createdAt)} />
          <Field label="Account ID" value={view.profile.user.id} />
        </dl>
      </article>
      <article className="min-w-0 rounded-xl border border-zinc-800 bg-zinc-950 p-6">
        <h3 className="text-lg font-semibold">Workspace</h3>
        {view.profile.workspace ? <>
          <p className="mt-1 text-sm text-zinc-400">Your current workspace membership.</p>
          <dl className="mt-4">
            {mayEditWorkspace(view.profile) ? <NameEditor key={`${view.profile.workspace.id}:${view.profile.workspace.name}`} label="Workspace name" name={view.profile.workspace.name} disabled={saving || mustRefresh} onSave={name => saveName('workspace', name)} /> : <Field label="Name" value={view.profile.workspace.name} />}
            <Field label="Slug" value={view.profile.workspace.slug} />
            <Field label="Role" value={view.profile.workspace.role} />
            <Field label="Workspace ID" value={view.profile.workspace.id} />
          </dl>
        </> : <p className="mt-4 text-sm text-zinc-400">No workspace membership is available for this account.</p>}
      </article>
      <p className="text-sm text-zinc-400 lg:col-span-2">Only display names can be changed. Workspace names require an OWNER membership. IDs, slug, email and role remain unchanged.</p>
    </div>}
  </section>;
}
