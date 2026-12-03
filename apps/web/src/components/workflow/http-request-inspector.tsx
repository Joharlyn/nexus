'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Edge, Node } from '@xyflow/react';
import {
  buildHttpRequestOptions,
  buildHttpRequestUrl,
  ExecutionContext,
  parseDataReference,
  validateHttpRequestForExecution,
  createDefaultHttpRequestConfig,
  getHttpPathParameterNames,
  normalizeHttpRequestConfig,
  type HttpRequestConfig,
  type HttpRequestParameter,
} from '@nexus/execution-engine';
import {
  buildRetryPolicyFromDraft,
  createRetryPolicyDraft,
  previewRetryPolicy,
  type RetryPolicyDraft,
} from './retry-policy-draft';

import { CredentialSelector, useCredentialOptions } from '../credentials/credential-selector';
import { credentialSelectionError, withCredentialSelection } from '../credentials/credential-client';

const field = 'w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-500 focus:outline-none';
const secondary = 'rounded-md border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40';
const message = (error: unknown) => error instanceof Error ? error.message : 'Invalid request configuration.';
const string = (value: unknown) => typeof value === 'string' ? value : '';

function Rows({ title, rows, onChange }: {
  title: string;
  rows: HttpRequestParameter[];
  onChange: (rows: HttpRequestParameter[]) => void;
}) {
  function edit(index: number, patch: Partial<HttpRequestParameter>) {
    onChange(rows.map((row, i) => i === index ? { ...row, ...patch } : row));
  }
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        <button type="button" className={secondary} disabled={rows.length >= 100}
          onClick={() => onChange([...rows, { key: '', value: '', enabled: true }])}>+ Add row</button>
      </div>
      {rows.length === 0 && <p className="text-xs text-zinc-500">No entries configured.</p>}
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
          <input type="checkbox" checked={row.enabled} aria-label={`${title} row ${index + 1} enabled`}
            onChange={(event) => edit(index, { enabled: event.target.checked })} />
          <input className={field} value={row.key} maxLength={256} placeholder="Name" aria-label={`${title} ${index + 1} name`}
            onChange={(event) => edit(index, { key: event.target.value })} />
          <input className={field} value={row.value} maxLength={8192} placeholder="Value" aria-label={`${title} ${index + 1} value`}
            onChange={(event) => edit(index, { value: event.target.value })} />
          <button type="button" className={secondary} aria-label={`Remove ${title} row ${index + 1}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}>Remove</button>
        </div>
      ))}
    </section>
  );
}

type ReferenceGraph = { nodes: Node[]; edges: Edge[] };

function ReferencePicker({ sources }: { sources: Node[] }) {
  const [sourceId, setSourceId] = useState('');
  const [suffix, setSuffix] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const source = sources.find(item => item.id === sourceId);
  let expression = '';
  let error = '';
  if (source) {
    try {
      const candidate = `nodes.${source.id}.output${suffix.trim()}`;
      const parsed = parseDataReference(candidate);
      if (parsed.nodeId !== source.id) throw new Error('Invalid output path.');
      expression = `{{${candidate}}}`;
    } catch (caught) { error = message(caught); }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus('Copied. Paste the reference into a value field.');
    } catch {
      setCopyStatus('Clipboard unavailable. Select and copy the reference manually.');
    }
  }
  return (
    <section className="space-y-3 rounded-lg border border-cyan-900/60 bg-cyan-950/10 p-4">
      <h3 className="text-sm font-semibold text-cyan-300">Build a data reference</h3>
      {sources.length === 0 ? <p className="text-xs text-zinc-400">No available ancestor nodes. Connect a preceding node first.</p> : <>
        <label className="block space-y-1 text-xs text-zinc-300">
          <span>Source node</span>
          <select className={field} value={source ? sourceId : ''} onChange={event => {
            const id = event.target.value;
            setSourceId(id);
            const type = sources.find(item => item.id === id)?.type;
            setSuffix(type === 'httpRequest' ? '.body' : type === 'condition' ? '.result' : '');
            setCopyStatus('');
          }}>
            <option value="">Select an ancestor node</option>
            {sources.map(item => <option key={item.id} value={item.id}>{string(item.data.label) || item.type || 'Node'} — {item.id}</option>)}
          </select>
        </label>
        {source && <>
          <label className="block space-y-1 text-xs text-zinc-300">
            <span>Output property path</span>
            <input className={`${field} font-mono`} value={suffix} onChange={event => { setSuffix(event.target.value); setCopyStatus(''); }} placeholder=".body.id" spellCheck={false} />
          </label>
          <div className="flex flex-wrap gap-2">
            {(source.type === 'httpRequest' ? ['', '.body', '.statusCode', '.body.id', '.body.products[0]'] : source.type === 'condition' ? ['', '.result', '.branch', '.operator'] : ['', '.nodeId']).map(value =>
              <button type="button" key={value} className={secondary} onClick={() => { setSuffix(value); setCopyStatus(''); }}>{value || 'Entire output'}</button>)}
          </div>
          {error ? <p role="alert" className="text-xs text-amber-300">{error}</p> : <>
            <input className={`${field} font-mono`} aria-label="Generated data reference" readOnly value={expression} onFocus={event => event.currentTarget.select()} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondary} onClick={() => void copy(expression)}>Copy reference</button>
              <button type="button" className={secondary} onClick={() => void copy(JSON.stringify(expression))}>Copy JSON string</button>
            </div>
          </>}
          {copyStatus && <p role="status" className="text-xs text-zinc-400">{copyStatus}</p>}
        </>}
      </>}
      <p className="text-xs leading-relaxed text-zinc-400">Paste references into path, query or header values. In JSON, use a quoted reference as a value (Copy JSON string) to preserve its original type. Property paths are examples; actual fields depend on the source response.</p>
    </section>
  );
}

function RequestDialog({ node, nodes, edges, onApply, onCancel }: ReferenceGraph & {
  node: Node;
  onApply: (config: HttpRequestConfig) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [initial] = useState(() => {
    try { return { config: normalizeHttpRequestConfig(node.data.requestConfig), error: '' }; }
    catch (error) { return { config: createDefaultHttpRequestConfig(), error: message(error) }; }
  });
  const [dynamicReferences, setDynamicReferences] = useState(initial.config.dynamicReferences === true);
  const [pathParameters, setPathParameters] = useState(initial.config.pathParameters);
  const [queryParameters, setQueryParameters] = useState(initial.config.queryParameters);
  const [headers, setHeaders] = useState(initial.config.headers);
  const [timeout, setTimeoutValue] = useState(String(initial.config.timeoutMs));
  const [retryDraft, setRetryDraft] = useState(() => createRetryPolicyDraft(initial.config.retryPolicy));
  const [hasBody, setHasBody] = useState(Object.prototype.hasOwnProperty.call(initial.config, 'body'));
  const [bodyText, setBodyText] = useState(JSON.stringify(initial.config.body, null, 2) ?? '{}');
  const [applyError, setApplyError] = useState('');
  const method = string(node.data.method);
  const baseUrl = string(node.data.baseUrl);
  const path = string(node.data.path);
  const [credentialId, setCredentialId] = useState(initial.config.credentialReference?.credentialId ?? '');
  const credentialOptions = useCredentialOptions(string(node.data.apiId), baseUrl);
  const credentialError = credentialSelectionError(credentialId, credentialOptions.rows, credentialOptions.loading, credentialOptions.error);
  let retryError = '';
  let retryPreview = previewRetryPolicy(undefined);
  try {
    retryPreview = previewRetryPolicy(buildRetryPolicyFromDraft(method, retryDraft));
  } catch (error) { retryError = message(error); }
  function editRetry(patch: Partial<RetryPolicyDraft>) {
    setRetryDraft(current => ({ ...current, ...patch }));
    setApplyError('');
  }
  const graph = useMemo(() => {
    try {
      const context = new ExecutionContext({ nodes, edges });
      const sources = nodes.filter(item => {
        if (!context.isAncestor(item.id, node.id)) return false;
        try { return parseDataReference(`nodes.${item.id}.output`).nodeId === item.id; }
        catch { return false; }
      });
      return { context, sources, error: '' };
    } catch (error) { return { context: null, sources: [], error: message(error) }; }
  }, [nodes, edges, node.id]);
  let names: string[] = [];
  let routeError = '';
  try { names = getHttpPathParameterNames(path); }
  catch (error) { routeError = message(error); }

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  function configuration(): HttpRequestConfig {
    if (routeError) throw new Error(routeError);
    if (!/^\d+$/.test(timeout)) throw new Error('Timeout must be an integer in milliseconds.');
    const retryPolicy = buildRetryPolicyFromDraft(method, retryDraft);
    if (credentialError) throw new Error(credentialError);
    const config = withCredentialSelection(normalizeHttpRequestConfig({
      ...(retryPolicy ? { retryPolicy } : {}),
      pathParameters: Object.fromEntries(names.map(name => [name, Object.prototype.hasOwnProperty.call(pathParameters, name) ? pathParameters[name] : ''])),
      queryParameters, headers, timeoutMs: Number(timeout),
      ...(dynamicReferences ? { dynamicReferences: true } : {}),
      ...(hasBody ? { body: JSON.parse(bodyText) as unknown } : {}),
    }), credentialId);
    buildHttpRequestOptions(method, config);
    return config;
  }

  let preview = '';
  let deferred = false;
  let previewError = '';
  try {
    const config = configuration();
    if (dynamicReferences) {
      if (!graph.context) throw new Error(graph.error);
      const result = validateHttpRequestForExecution(baseUrl, path, method, config, node.id, graph.context);
      if (result === null) deferred = true;
      else preview = result;
    } else preview = buildHttpRequestUrl(baseUrl, path, config);
  } catch (error) { previewError = message(error); }

  function apply() {
    try { onApply(configuration()); }
    catch (error) { setApplyError(message(error)); }
  }

  return (
    <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); onCancel(); }}
      className="m-auto max-h-[90vh] w-[min(760px,94vw)] overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-950 p-0 text-zinc-100 shadow-2xl backdrop:bg-black/75">
      <div className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950 px-6 py-4">
        <p className="text-xs uppercase tracking-widest text-cyan-400">HTTP Request</p>
        <h2 className="mt-1 text-xl font-semibold">Configure request</h2>
        <p className="mt-1 break-all font-mono text-xs text-zinc-400">{method} {baseUrl}{path}</p>
      </div>
      <div className="space-y-6 p-6">
        {initial.error && <p role="alert" className="text-sm text-amber-300">Stored configuration could not be read: {initial.error}. Applying replaces it with the values below.</p>}
        <section className="space-y-2 rounded-lg border border-zinc-800 p-4">
          <label className="flex items-center gap-2 text-sm font-semibold text-white">
            <input type="checkbox" checked={dynamicReferences} onChange={event => { setDynamicReferences(event.target.checked); setApplyError(''); }} /> Enable dynamic references
          </label>
          <p className="text-xs leading-relaxed text-zinc-400">When enabled, references in request values are resolved at runtime using successful outputs of ancestor nodes. When disabled, all values are literal.</p>
          {dynamicReferences && graph.error && <p role="alert" className="text-xs text-amber-300">{graph.error}</p>}
          {dynamicReferences && !graph.error && <ReferencePicker sources={graph.sources} />}
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-white">Path parameters</h3>
          {routeError ? <p className="text-xs text-red-400">{routeError}</p> : names.length === 0 ? <p className="text-xs text-zinc-500">This endpoint has no path parameters.</p> : names.map(name => (
            <label key={name} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-2 text-sm text-zinc-300">
              <span className="break-all">{name} <span className="text-amber-400">*</span></span>
              <input className={field} value={Object.prototype.hasOwnProperty.call(pathParameters, name) ? pathParameters[name] : ''} maxLength={8192} placeholder="Required before execution"
                onChange={(event) => setPathParameters(current => ({ ...current, [name]: event.target.value }))} />
            </label>
          ))}
        </section>
        <Rows title="Query parameters" rows={queryParameters} onChange={setQueryParameters} />
        <CredentialSelector value={credentialId} options={credentialOptions} selectionError={credentialError} onChange={id => { setCredentialId(id); setApplyError(''); }} />
        <Rows title="Headers" rows={headers} onChange={setHeaders} />
        <p className="-mt-4 text-xs text-zinc-500">Do not enter secrets or authentication credentials. Sensitive headers are restricted.</p>
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-white">JSON body</h3>
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" checked={hasBody} disabled={method === 'GET' && !hasBody} onChange={(event) => setHasBody(event.target.checked)} /> Send JSON body
          </label>
          {method === 'GET' && <p className="text-xs text-zinc-500">GET requests cannot contain a body.</p>}
          {hasBody && <textarea className={`${field} min-h-32 font-mono`} rows={7} spellCheck={false} aria-label="JSON body"
            value={bodyText} onChange={(event) => setBodyText(event.target.value)} />}
          {hasBody && <p className="text-xs text-zinc-500">Use valid JSON. The value null is different from no body.</p>}
        </section>
        <label className="block space-y-2 text-sm font-semibold text-white">
          <span>Timeout (ms)</span>
          <input className={field} type="number" min={1000} max={120000} step={1} value={timeout} onChange={(event) => setTimeoutValue(event.target.value)} />
          <span className="block text-xs font-normal text-zinc-500">1,000–120,000 ms per attempt. Default: 15,000 ms.</span>
        </label>
        <section className="space-y-3 rounded-lg border border-zinc-800 p-4" aria-label="Retry policy">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-white">Retry policy</h3>
            <span className="rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-400">{retryDraft.maxAttempts === '1' ? 'Disabled' : 'Enabled'}</span>
          </div>
          <p className="text-xs leading-relaxed text-zinc-400">Retry temporary failures without restarting the workflow. The initial request counts as one attempt.</p>
          <label className="block space-y-1 text-xs text-zinc-300">
            <span>Maximum attempts</span>
            <select className={field} value={retryDraft.maxAttempts} onChange={event => editRetry({ maxAttempts: event.target.value })}>
              <option value="1">1 — No automatic retries</option>
              {[2, 3, 4].map(count => <option key={count} value={String(count)} disabled={method !== 'GET'}>{count} total ({count - 1} {count === 2 ? 'retry' : 'retries'})</option>)}
            </select>
          </label>
          {method !== 'GET' && <p className="text-xs leading-relaxed text-amber-300">Automatic retries are only supported for GET requests in V1. Select one attempt to remove an existing retry policy.</p>}
          {retryDraft.maxAttempts !== '1' && <>
            <label className="block space-y-1 text-xs text-zinc-300">
              <span>Backoff strategy</span>
              <select className={field} value={retryDraft.backoff} onChange={event => editRetry({ backoff: event.target.value === 'fixed' ? 'fixed' : 'exponential' })}>
                <option value="exponential">Exponential — double each wait</option>
                <option value="fixed">Fixed — constant wait</option>
              </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs text-zinc-300">
                <span>Initial delay (ms)</span>
                <input className={field} type="number" min={250} max={30000} step={1} value={retryDraft.initialDelayMs} onChange={event => editRetry({ initialDelayMs: event.target.value })} />
                <span className="block text-zinc-500">250–30,000 ms</span>
              </label>
              <label className="block space-y-1 text-xs text-zinc-300">
                <span>Maximum delay (ms)</span>
                <input className={field} type="number" min={250} max={60000} step={1} value={retryDraft.maxDelayMs} onChange={event => editRetry({ maxDelayMs: event.target.value })} />
                <span className="block text-zinc-500">250–60,000 ms; at least the initial delay</span>
              </label>
            </div>
            {!retryError && <div className="space-y-1 rounded-md border border-zinc-800 bg-zinc-900/50 p-3 text-xs text-zinc-300">
              <p className="font-semibold text-zinc-200">Planned retry delays</p>
              <p className="font-mono text-cyan-300">{retryPreview.delaysMs.map((delay, index) => `#${index + 2}: ${delay.toLocaleString('en-US')} ms`).join(' · ')}</p>
              <p>Total backoff: {retryPreview.totalDelayMs.toLocaleString('en-US')} ms (excluding request durations).</p>
              <p className="leading-relaxed text-zinc-500">Only recoverable errors qualify. Retry-After may extend a wait or stop retries if it is invalid or exceeds the configured maximum.</p>
            </div>}
          </>}
          {retryError && <p role="alert" className="text-xs text-red-400">{retryError}</p>}
        </section>
        <section className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">URL preview</h3>
          {deferred ? <p className="text-sm text-cyan-300">Resolved at runtime — reference syntax and dependencies are valid.</p> : preview ? <p className="break-all font-mono text-sm text-cyan-300">{preview}</p> : <p className="text-sm text-amber-300">{previewError}</p>}
          {dynamicReferences && <p className="text-xs text-zinc-400">Output properties and final values are checked during execution. Drafts with incomplete references may be saved, but Validate must pass before Run.</p>}
          <p className="text-xs text-zinc-500">A draft may have missing path parameters, but validation and execution require a complete URL.</p>
        </section>
        {applyError && <p role="alert" className="text-sm text-red-400">{applyError}</p>}
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-950 px-6 py-4">
        <p className="text-xs text-zinc-500">Apply changes to the graph, then Save and Validate.</p>
        <div className="flex gap-2">
          <button type="button" className={secondary} onClick={onCancel}>Cancel</button>
          <button type="button" className="rounded-md bg-cyan-500 px-4 py-2 text-sm font-semibold text-black hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50" disabled={Boolean(retryError || credentialError)} onClick={apply}>Apply changes</button>
        </div>
      </div>
    </dialog>
  );
}

export function HttpRequestInspector({ node, nodes, edges, onChange }: ReferenceGraph & {
  node: Node;
  onChange: (nodeId: string, config: HttpRequestConfig) => void;
}) {
  const [open, setOpen] = useState(false);
  const configured = Boolean(string(node.data.endpointId) && string(node.data.method) && string(node.data.path) && string(node.data.baseUrl));
  let summary = 'Default request options';
  try {
    const config = normalizeHttpRequestConfig(node.data.requestConfig);
    summary = `${config.queryParameters.filter(row => row.enabled).length} query · ${config.headers.filter(row => row.enabled).length} headers · ${config.timeoutMs / 1000}s${config.dynamicReferences ? ' · Dynamic' : ''}${(config.retryPolicy?.maxAttempts ?? 1) > 1 ? ` · ${config.retryPolicy?.maxAttempts} attempts` : ''}${config.credentialReference ? ' · Authenticated' : ''}`;
  } catch (error) { summary = message(error); }
  return (
    <section className="space-y-3 border-t border-zinc-800 p-4">
      <h3 className="text-xs font-semibold uppercase tracking-widest text-zinc-400">Advanced request</h3>
      <p className="break-words text-xs text-zinc-400">{configured ? summary : 'Select an API and endpoint first.'}</p>
      <button type="button" disabled={!configured} className={`${secondary} w-full`} onClick={() => setOpen(true)}>Configure request</button>
      <p className="text-xs leading-relaxed text-zinc-500">Changing the API or endpoint resets advanced options.</p>
      {open && configured && <RequestDialog node={node} nodes={nodes} edges={edges} onCancel={() => setOpen(false)} onApply={config => { onChange(node.id, config); setOpen(false); }} />}
    </section>
  );
}
