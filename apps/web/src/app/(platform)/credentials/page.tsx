'use client';

import Link from 'next/link';
import { ResourceDialog } from '@/components/resource-dialog';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CREDENTIAL_API_KEY_HEADERS, type CredentialKind, type CredentialMetadata } from '@nexus/execution-engine';
import { credentialApi } from '@/components/credentials/credential-api';
import { createInputFromFields, credentialKindLabels, readCredentialList, readCredentialMetadata, secretFromFields } from '@/components/credentials/credential-client';

type Api = { id: string; name: string; baseUrl: string };
const field = 'w-full rounded-lg border border-[#354650] bg-[#101820] px-3 py-2.5 text-sm focus:border-cyan-500 focus:outline-none disabled:opacity-50';
const button = 'rounded-lg border border-[#354650] px-3 py-2 text-sm hover:bg-zinc-900 disabled:opacity-40';
const primary = 'w-full rounded-lg bg-cyan-200 px-4 py-3 text-sm font-semibold text-cyan-950 hover:bg-cyan-100 disabled:opacity-40';
function errorText(error: unknown) { return error instanceof Error ? error.message : 'Credential operation failed.'; }
function readApis(value: unknown): Api[] {
  if (!Array.isArray(value)) throw new Error('Invalid API registry response.');
  return value.map(row => {
    if (!row || typeof row.id !== 'string' || typeof row.name !== 'string' || typeof row.baseUrl !== 'string') throw new Error('Invalid API registry response.');
    return { id: row.id, name: row.name, baseUrl: row.baseUrl };
  });
}
function SecretFields({ kind }: { kind: CredentialKind }) {
  return <div className="space-y-4" key={kind}>
    {kind === 'apiKey' && <>
      <label className="block space-y-1 text-sm text-zinc-300"><span>Header name</span><select className={field} name="headerName">{CREDENTIAL_API_KEY_HEADERS.map(header => <option key={header}>{header}</option>)}</select></label>
      <label className="block space-y-1 text-sm text-zinc-300"><span>API key</span><input name="value" type="password" required maxLength={4096} autoComplete="new-password" spellCheck={false} className={field}/></label>
    </>}
    {kind === 'bearerToken' && <label className="block space-y-1 text-sm text-zinc-300"><span>Bearer token (without Bearer prefix)</span><input name="token" type="password" required maxLength={4096} autoComplete="new-password" spellCheck={false} className={field}/></label>}
    {kind === 'basicAuth' && <>
      <label className="block space-y-1 text-sm text-zinc-300"><span>Username</span><input name="username" type="password" required maxLength={1024} autoComplete="off" spellCheck={false} className={field}/></label>
      <label className="block space-y-1 text-sm text-zinc-300"><span>Password</span><input name="password" type="password" required maxLength={1024} autoComplete="new-password" spellCheck={false} className={field}/></label>
    </>}
  </div>;
}
function CredentialForm({ apis, replacement, busy, onBusy, onDone, onCancel }: {
  apis: Api[]; replacement: CredentialMetadata | null; busy: boolean; onBusy: (value: boolean) => void;
  onDone: (row: CredentialMetadata) => void; onCancel: () => void;
}) {
  const [kind, setKind] = useState<CredentialKind>(replacement?.kind ?? 'bearerToken');
  const [apiId, setApiId] = useState('');
  const [error, setError] = useState('');
  const pending = useRef(false);
  const api = apis.find(row => row.id === apiId);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || busy) return;
    const form = event.currentTarget;
    setError('');
    let body: string;
    try {
      const fields = new FormData(form);
      body = JSON.stringify(replacement ? secretFromFields(kind, fields) : createInputFromFields(kind, fields));
    } catch (error) { form.reset(); setError(errorText(error)); return; }
    // Uncontrolled secret fields are cleared before awaiting any network request.
    form.reset();
    pending.current = true;
    onBusy(true);
    try {
      const result = await credentialApi(replacement ? `/credentials/${encodeURIComponent(replacement.id)}/secret` : '/credentials', {
        method: replacement ? 'PATCH' : 'POST', body,
      });
      onDone(readCredentialMetadata(result));
      if (!replacement) setApiId('');
    } catch (error) { setError(errorText(error)); }
    finally { body = ''; pending.current = false; onBusy(false); }
  }
  return <section className="space-y-2">
    <p className="mt-2 text-sm text-zinc-400">{replacement ? `Replace the secret for ${replacement.name}. The ID and destination stay unchanged.` : 'Store authentication separately from workflows.'}</p>
    {replacement && <p className="mt-2 break-all font-mono text-xs text-zinc-400">{replacement.origin} · {credentialKindLabels[kind]}</p>}
    <form method="post" autoComplete="off" onSubmit={submit} className="mt-6 space-y-4">
      <fieldset disabled={busy} className="space-y-4">
        {!replacement && <>
          <label className="block space-y-1 text-sm text-zinc-300"><span>Name (not a secret)</span><input name="name" required maxLength={100} className={field} placeholder="Inventory access"/></label>
          <label className="block space-y-1 text-sm text-zinc-300"><span>Registered API</span><select name="apiId" required value={apiId} onChange={e => setApiId(e.target.value)} className={field}><option value="">Select an API</option>{apis.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
          {api && <p className="break-all font-mono text-xs text-zinc-400">{api.baseUrl}</p>}
          <label className="block space-y-1 text-sm text-zinc-300"><span>Authentication type</span><select className={field} value={kind} onChange={e => { const value = e.target.value; if (value === 'apiKey' || value === 'bearerToken' || value === 'basicAuth') setKind(value); }}>{Object.entries(credentialKindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </>}
        <SecretFields key={kind} kind={kind}/>
      </fieldset>
      <p className="text-xs leading-relaxed text-zinc-400">Secrets are write-only and cannot be revealed after saving. HTTPS is required for authenticated destinations, except the explicitly enabled local test server. Use synthetic credentials during development.</p>
      {error && <p role="alert" className="rounded-lg border border-red-900/60 p-3 text-sm text-red-300">{error} Re-enter the secret to try again.</p>}
      <button className={primary} disabled={busy || (!replacement && !apis.length)} type="submit">{busy ? 'Working…' : replacement ? 'Replace secret' : 'Create credential'}</button>
      <button type="button" className={`${button} w-full`} disabled={busy} onClick={onCancel}>Cancel</button>
    </form>
  </section>;
}
export default function CredentialsPage() {
  const [apis, setApis] = useState<Api[]>([]);
  const [rows, setRows] = useState<CredentialMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [replacement, setReplacement] = useState<CredentialMetadata | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      try {
        const [apiResult, credentialResult] = await Promise.all([credentialApi('/apis', { signal: abort.signal }), credentialApi('/credentials', { signal: abort.signal })]);
        const nextApis = readApis(apiResult); const nextRows = readCredentialList(credentialResult);
        if (!abort.signal.aborted) { setApis(nextApis); setRows(nextRows); }
      } catch (error) { if (!abort.signal.aborted) setError(errorText(error)); }
      finally { if (!abort.signal.aborted) setLoading(false); }
    })();
    return () => abort.abort();
  }, [refresh]);
  function refreshCredentials() {
    if (busy || createOpen || replacement) return;
    setNotice(''); setLoading(true); setError(''); setRows([]); setApis([]);
    setRefresh(n => n + 1);
  }
  async function remove(row: CredentialMetadata) {
    if (busy || !window.confirm(`Delete ${row.name}? Workflows referencing it will need another credential before they can run.`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await credentialApi(`/credentials/${encodeURIComponent(row.id)}`, { method: 'DELETE' });
      setRows(current => current.filter(item => item.id !== row.id));
      setReplacement(current => current?.id === row.id ? null : current);
      setNotice('Credential deleted. Existing references are not automatically removed.');
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }
  const visible = rows.filter(row => !filter || row.apiId === filter);
  return <div className="nexus-resource mx-auto max-w-7xl">
    <header className="nexus-section-header mb-7"><div><p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-200">Workspace security</p><h1 className="text-3xl font-semibold tracking-tight">Credentials</h1><p className="mt-3 text-zinc-400">Manage encrypted authentication for registered APIs. Workspace owners only.</p></div><div className="nexus-header-actions"><button type="button" className="nexus-secondary-action" disabled={busy || loading || createOpen || Boolean(replacement)} onClick={refreshCredentials}>↻ Refresh</button><button type="button" className="nexus-primary-action" disabled={busy || loading || !apis.length || Boolean(replacement)} onClick={() => setCreateOpen(true)}>+ Create credential</button></div></header>
    {error && <p role="alert" className="mb-5 rounded-lg border border-red-900/50 bg-red-950/20 p-4 text-sm text-red-300">{error}</p>}
    {notice && <p role="status" className="mb-5 text-sm text-emerald-300">{notice}</p>}
    <div className="mb-5 nexus-resource-banner"><div><p className="text-xs uppercase tracking-widest text-cyan-200">Secret vault</p><p className="mt-2 text-sm text-zinc-300">Stored secrets remain write-only. Authentication is scoped to its registered API.</p></div><Link href="/apis" className="nexus-quick-link">API Registry ↗</Link></div>
    {loading ? <p role="status" className="rounded-xl border border-[#293740] p-6 text-zinc-400">Loading credentials…</p> : <div className="space-y-5">
      {!apis.length && <section className="rounded-xl border border-[#293740] p-6 text-sm text-zinc-400">{error ? 'Credential management is unavailable until the list loads successfully.' : 'Register an API before creating a credential.'}</section>}
      {(createOpen || replacement) && <ResourceDialog title={replacement ? 'Replace secret' : 'Create credential'} busy={busy} onClose={()=>{setReplacement(null);setCreateOpen(false);}}><CredentialForm key={replacement?.id ?? 'create'} apis={apis} replacement={replacement} busy={busy} onBusy={setBusy} onCancel={() => {setReplacement(null);setCreateOpen(false);}} onDone={row => { setRows(current => [row, ...current.filter(item => item.id !== row.id)]); setNotice(replacement ? 'Secret replaced.' : 'Credential created.'); setReplacement(null); setCreateOpen(false); setError(''); }}/></ResourceDialog>}
      <section className="space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Stored credentials ({visible.length})</h2><select aria-label="Filter credentials by API" className={`${field} max-w-56`} value={filter} onChange={e => setFilter(e.target.value)}><option value="">All APIs</option>{apis.map(api => <option key={api.id} value={api.id}>{api.name}</option>)}</select></div>
        {!visible.length && <p className="rounded-xl border border-dashed border-[#293740] p-6 text-sm text-zinc-400">{error ? 'No credential list available.' : filter ? 'No credentials for this API.' : 'No credentials yet. Create one to authenticate requests to a registered API.'}</p>}
        {visible.map(row => <article key={row.id} className="space-y-3 nexus-resource-surface rounded-xl border p-5">
          <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="break-all text-lg font-semibold">{row.name}</h3><span className="rounded border border-[#354650] px-2 py-1 text-xs text-zinc-400">{credentialKindLabels[row.kind]}</span></div>
          <p className="text-sm text-zinc-300">{apis.find(api => api.id === row.apiId)?.name ?? 'Registered API'}</p><p className="break-all font-mono text-xs text-zinc-400">{row.origin}</p>
          <p className="text-xs text-zinc-400">Updated {new Date(row.updatedAt).toLocaleString()} · Secret hidden</p>
          <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={() => { setCreateOpen(false); setReplacement(row); setNotice(''); }}>Replace secret</button><button type="button" className={`${button} text-red-300`} disabled={busy} onClick={() => void remove(row)}>Delete</button></div>
        </article>)}
      </section>
    </div>}
  </div>;
}
