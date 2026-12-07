'use client';

import { useEffect, useState } from 'react';
import type { CredentialMetadata } from '@nexus/execution-engine';
import { credentialApi } from './credential-api';
import { credentialKindLabels, matchingCredentials, readCredentialList } from './credential-client';

export function useCredentialOptions(apiId: string, baseUrl: string) {
  const [state, setState] = useState<{ apiId: string; rows: CredentialMetadata[]; loading: boolean; error: string }>({ apiId, rows: [], loading: true, error: '' });
  const [revision, setRevision] = useState(0);
  // Invalidate the previous API's options before rendering a different resource.
  if (state.apiId !== apiId) {
    setState({ apiId, rows: [], loading: true, error: '' });
  }
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      try {
        const rows = readCredentialList(await credentialApi(`/credentials?apiId=${encodeURIComponent(apiId)}`, { signal: abort.signal }));
        if (!abort.signal.aborted) setState({ apiId, rows, loading: false, error: '' });
      } catch (error) {
        if (!abort.signal.aborted) setState({ apiId, rows: [], loading: false, error: error instanceof Error ? error.message : 'Unable to load credentials.' });
      }
    })();
    return () => abort.abort();
  }, [apiId, revision]);
  const current = state.apiId === apiId ? state : { rows: [], loading: true, error: '' };
  return { rows: matchingCredentials(current.rows, apiId, baseUrl), loading: current.loading, error: current.error,
    reload: () => { setState({ apiId, rows: [], loading: true, error: '' }); setRevision(v => v + 1); } };
}
export function CredentialSelector({ value, onChange, options, selectionError }: {
  value: string; onChange: (value: string) => void;
  options: ReturnType<typeof useCredentialOptions>; selectionError: string;
}) {
  const available = options.rows.some(row => row.id === value);
  return <section className="space-y-3 rounded-lg border border-zinc-800 p-4" aria-label="Authentication">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-white">Authentication</h3>
      <button type="button" className="rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300 disabled:opacity-50" disabled={options.loading} onClick={options.reload}>Refresh</button>
    </div>
    <label className="block space-y-1 text-xs text-zinc-300">
      <span>Stored credential</span>
      <select className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" value={value} onChange={e => onChange(e.target.value)}>
        <option value="">None — public request</option>
        {value && !available && <option value={value} disabled>Saved credential (not verified)</option>}
        {options.rows.map(row => <option key={row.id} value={row.id}>{row.name} — {credentialKindLabels[row.kind]}</option>)}
      </select>
    </label>
    {options.loading ? <p className="text-xs text-zinc-400">Loading credentials…</p> : options.error ? <p role="status" className="text-xs text-amber-300">{options.error}</p> : options.rows.length === 0 ? <p className="text-xs text-zinc-400">No credentials match this API and origin. Create one in Credentials.</p> : null}
    {selectionError && <p role="alert" className="text-xs text-amber-300">{selectionError}</p>}
    <p className="text-xs leading-relaxed text-zinc-500">Only the credential ID is saved. The worker checks permissions and destination before every attempt. Manage secrets separately in Credentials.</p>
  </section>;
}
