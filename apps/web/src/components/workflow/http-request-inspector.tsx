'use client';

import { useEffect, useRef, useState } from 'react';
import type { Node } from '@xyflow/react';
import {
  buildHttpRequestOptions,
  buildHttpRequestUrl,
  createDefaultHttpRequestConfig,
  getHttpPathParameterNames,
  normalizeHttpRequestConfig,
  type HttpRequestConfig,
  type HttpRequestParameter,
} from '@nexus/execution-engine';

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

function RequestDialog({ node, onApply, onCancel }: {
  node: Node;
  onApply: (config: HttpRequestConfig) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [initial] = useState(() => {
    try { return { config: normalizeHttpRequestConfig(node.data.requestConfig), error: '' }; }
    catch (error) { return { config: createDefaultHttpRequestConfig(), error: message(error) }; }
  });
  const [pathParameters, setPathParameters] = useState(initial.config.pathParameters);
  const [queryParameters, setQueryParameters] = useState(initial.config.queryParameters);
  const [headers, setHeaders] = useState(initial.config.headers);
  const [timeout, setTimeoutValue] = useState(String(initial.config.timeoutMs));
  const [hasBody, setHasBody] = useState(Object.prototype.hasOwnProperty.call(initial.config, 'body'));
  const [bodyText, setBodyText] = useState(JSON.stringify(initial.config.body, null, 2) ?? '{}');
  const [applyError, setApplyError] = useState('');
  const method = string(node.data.method);
  const baseUrl = string(node.data.baseUrl);
  const path = string(node.data.path);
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
    const config = normalizeHttpRequestConfig({
      pathParameters: Object.fromEntries(names.map(name => [name, Object.prototype.hasOwnProperty.call(pathParameters, name) ? pathParameters[name] : ''])),
      queryParameters, headers, timeoutMs: Number(timeout),
      ...(hasBody ? { body: JSON.parse(bodyText) as unknown } : {}),
    });
    buildHttpRequestOptions(method, config);
    return config;
  }

  let preview = '';
  let previewError = '';
  try { preview = buildHttpRequestUrl(baseUrl, path, configuration()); }
  catch (error) { previewError = message(error); }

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
          <span className="block text-xs font-normal text-zinc-500">1,000–120,000 ms. Default: 15,000 ms.</span>
        </label>
        <section className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">URL preview</h3>
          {preview ? <p className="break-all font-mono text-sm text-cyan-300">{preview}</p> : <p className="text-sm text-amber-300">{previewError}</p>}
          <p className="text-xs text-zinc-500">A draft may have missing path parameters, but validation and execution require a complete URL.</p>
        </section>
        {applyError && <p role="alert" className="text-sm text-red-400">{applyError}</p>}
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-950 px-6 py-4">
        <p className="text-xs text-zinc-500">Apply changes to the graph, then Save and Validate.</p>
        <div className="flex gap-2">
          <button type="button" className={secondary} onClick={onCancel}>Cancel</button>
          <button type="button" className="rounded-md bg-cyan-500 px-4 py-2 text-sm font-semibold text-black hover:bg-cyan-400" onClick={apply}>Apply changes</button>
        </div>
      </div>
    </dialog>
  );
}

export function HttpRequestInspector({ node, onChange }: {
  node: Node;
  onChange: (nodeId: string, config: HttpRequestConfig) => void;
}) {
  const [open, setOpen] = useState(false);
  const configured = Boolean(string(node.data.endpointId) && string(node.data.method) && string(node.data.path) && string(node.data.baseUrl));
  let summary = 'Default request options';
  try {
    const config = normalizeHttpRequestConfig(node.data.requestConfig);
    summary = `${config.queryParameters.filter(row => row.enabled).length} query · ${config.headers.filter(row => row.enabled).length} headers · ${config.timeoutMs / 1000}s`;
  } catch (error) { summary = message(error); }
  return (
    <section className="space-y-3 border-t border-zinc-800 p-4">
      <h3 className="text-xs font-semibold uppercase tracking-widest text-zinc-400">Advanced request</h3>
      <p className="break-words text-xs text-zinc-400">{configured ? summary : 'Select an API and endpoint first.'}</p>
      <button type="button" disabled={!configured} className={`${secondary} w-full`} onClick={() => setOpen(true)}>Configure request</button>
      <p className="text-xs leading-relaxed text-zinc-500">Changing the API or endpoint resets advanced options.</p>
      {open && configured && <RequestDialog node={node} onCancel={() => setOpen(false)} onApply={config => { onChange(node.id, config); setOpen(false); }} />}
    </section>
  );
}
