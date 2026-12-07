'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Edge, Node } from '@xyflow/react';
import { ExecutionContext, getConditionReferences, normalizeConditionConfig, parseDataReference,
  type ConditionConfig, type ConditionOperand, type ConditionOperator } from '@nexus/execution-engine';
import { CONDITION_OPERATORS } from './condition-node';

const field = 'w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none';
const secondary = 'rounded-md border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40';
const message = (error: unknown) => error instanceof Error ? error.message : 'Invalid condition configuration.';
const labelOf = (node: Node) => typeof node.data.label === 'string' ? node.data.label : node.type || 'Node';

type OperandKind = 'reference' | 'number' | 'string' | 'boolean' | 'null';
type DraftOperand = { kind: OperandKind; text: string };
function toDraft(operand: ConditionOperand): DraftOperand {
  if (operand.kind === 'reference') return { kind: 'reference', text: operand.value };
  if (operand.value === null) return { kind: 'null', text: '' };
  if (typeof operand.value === 'number') return { kind: 'number', text: String(operand.value) };
  if (typeof operand.value === 'boolean') return { kind: 'boolean', text: String(operand.value) };
  return { kind: 'string', text: operand.value };
}
function toOperand(draft: DraftOperand, name: string): ConditionOperand {
  switch (draft.kind) {
    case 'reference': return { kind: 'reference', value: draft.text };
    case 'string': return { kind: 'literal', value: draft.text };
    case 'boolean': return { kind: 'literal', value: draft.text === 'true' };
    case 'null': return { kind: 'literal', value: null };
    case 'number': {
      const raw = draft.text.trim();
      if (!/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(raw) || !Number.isFinite(Number(raw))) {
        throw new Error(`${name} must be a finite JSON number.`);
      }
      return { kind: 'literal', value: Number(raw) };
    }
  }
}

function OperandEditor({ name, value, onChange, sources }: {
  name: string; value: DraftOperand; onChange: (value: DraftOperand) => void; sources: Node[];
}) {
  const [sourceId, setSourceId] = useState('');
  const [suffix, setSuffix] = useState('');
  const source = sources.find(item => item.id === sourceId);
  let expression = ''; let error = '';
  if (source) {
    try {
      const candidate = `nodes.${source.id}.output${suffix.trim()}`;
      if (parseDataReference(candidate).nodeId !== source.id) throw new Error('Invalid output path.');
      expression = `{{${candidate}}}`;
    } catch (caught) { error = message(caught); }
  }
  return (
    <section className="min-w-0 space-y-3 rounded-lg border border-zinc-800 p-4">
      <h3 className="text-sm font-semibold text-white">{name}</h3>
      <label className="block space-y-1 text-xs text-zinc-300">
        <span>Value type</span>
        <select className={field} value={value.kind} onChange={event => {
          const kind = event.target.value as OperandKind;
          onChange({ kind, text: kind === 'number' ? '0' : kind === 'boolean' ? 'false' : '' });
        }}>
          <option value="reference">Output reference</option>
          <option value="number">Number</option><option value="string">String</option>
          <option value="boolean">Boolean</option><option value="null">Null</option>
        </select>
      </label>
      {value.kind === 'boolean' ? (
        <label className="block space-y-1 text-xs text-zinc-300"><span>Boolean value</span>
          <select className={field} value={value.text} onChange={event => onChange({ ...value, text: event.target.value })}>
            <option value="false">false</option><option value="true">true</option>
          </select>
        </label>
      ) : value.kind === 'null' ? <p className="rounded-md bg-zinc-900 p-3 font-mono text-sm text-zinc-400">null</p> : (
        <label className="block space-y-1 text-xs text-zinc-300"><span>{value.kind === 'reference' ? 'Reference expression' : 'Literal value'}</span>
          {value.kind === 'reference' ? <textarea className={`${field} font-mono`} rows={3} value={value.text} maxLength={1028} spellCheck={false} placeholder="{{nodes.node-id.output.body.stock}}" onChange={event => onChange({ ...value, text: event.target.value })} /> :
            <input className={field} value={value.text} inputMode={value.kind === 'number' ? 'decimal' : 'text'} maxLength={4096} onChange={event => onChange({ ...value, text: event.target.value })} />}
        </label>
      )}
      {value.kind === 'reference' && <div className="space-y-2 rounded-md border border-amber-900/60 bg-amber-950/10 p-3">
        <p className="text-xs font-semibold text-amber-300">Build a reference</p>
        <label className="block space-y-1 text-xs text-zinc-300"><span>Source node</span>
          <select className={field} value={source ? sourceId : ''} onChange={event => {
            const id = event.target.value; setSourceId(id);
            const type = sources.find(item => item.id === id)?.type;
            setSuffix(type === 'httpRequest' ? '.body.stock' : type === 'condition' ? '.result' : '.nodeId');
          }}><option value="">Select an ancestor</option>
            {sources.map(item => <option key={item.id} value={item.id}>{labelOf(item)} — {item.id}</option>)}
          </select>
        </label>
        {!sources.length && <p className="text-xs text-zinc-400">Connect a preceding node first, or paste an exact reference manually.</p>}
        {source && <>
          <label className="block space-y-1 text-xs text-zinc-300"><span>Output property path</span>
            <input className={`${field} font-mono`} value={suffix} spellCheck={false} placeholder=".body.stock" onChange={event => setSuffix(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-1">
            {(source.type === 'httpRequest' ? ['.body.stock', '.body.id', '.body.price', '.statusCode'] : source.type === 'condition' ? ['.result', '.branch', '.operator'] : ['.nodeId', '.started']).map(path => <button type="button" key={path} className={secondary} onClick={() => setSuffix(path)}>{path}</button>)}
          </div>
          {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}
          <button type="button" className={`${secondary} w-full`} disabled={!expression} onClick={() => onChange({ kind: 'reference', text: expression })}>Use reference</button>
        </>}
        <p className="text-xs leading-relaxed text-zinc-500">Use one exact reference. Example paths are not a schema; actual values and availability are checked at runtime.</p>
      </div>}
    </section>
  );
}

type InspectorProps = { node: Node; nodes: Node[]; edges: Edge[]; onChange: (nodeId: string, label: string, config: ConditionConfig) => void };
function ConditionDialog({ node, nodes, edges, onApply, onCancel }: Omit<InspectorProps, 'onChange'> & {
  onApply: (label: string, config: ConditionConfig) => void; onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [initial] = useState(() => {
    const fallback: ConditionConfig = { left: { kind: 'literal', value: 0 }, operator: 'gt', right: { kind: 'literal', value: 0 } };
    if (node.data.conditionConfig === undefined) return { config: fallback, error: '' };
    try { return { config: normalizeConditionConfig(node.data.conditionConfig), error: '' }; }
    catch (error) { return { config: fallback, error: message(error) }; }
  });
  const [name, setName] = useState(labelOf(node));
  const [left, setLeft] = useState(() => toDraft(initial.config.left));
  const [right, setRight] = useState(() => toDraft(initial.config.right));
  const [operator, setOperator] = useState<ConditionOperator>(initial.config.operator);
  const graph = useMemo(() => {
    try {
      const context = new ExecutionContext({ nodes, edges });
      const sources = nodes.filter(item => {
        if (!context.isAncestor(item.id, node.id)) return false;
        try { return parseDataReference(`nodes.${item.id}.output`).nodeId === item.id; } catch { return false; }
      });
      return { context, sources, error: '' };
    } catch (error) { return { context: null, sources: [], error: message(error) }; }
  }, [node.id, nodes, edges]);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);
  let config: ConditionConfig | undefined;
  let configError = ''; let graphWarning = '';
  try {
    if (!name.trim()) throw new Error('Enter a condition name.');
    config = normalizeConditionConfig({ left: toOperand(left, 'Left operand'), operator, right: toOperand(right, 'Right operand') });
  } catch (error) { configError = message(error); }
  if (config) {
    try {
      const refs = getConditionReferences(config);
      if (refs.length && !graph.context) throw new Error(graph.error);
      for (const { field, reference } of refs) {
        if (!graph.context?.isAncestor(reference.nodeId, node.id)) throw new Error(`${field}: reference must point to an ancestor of this Condition.`);
      }
    } catch (error) { graphWarning = message(error); }
  }
  return (
    <dialog ref={dialog} aria-labelledby="condition-dialog-title" onCancel={event => { event.preventDefault(); onCancel(); }} className="m-auto max-h-[90vh] w-[min(780px,94vw)] overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-950 p-0 text-zinc-100 shadow-2xl backdrop:bg-black/75">
      <div className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950 px-6 py-4">
        <p className="text-xs uppercase tracking-widest text-amber-400">Control flow</p>
        <h2 id="condition-dialog-title" className="mt-1 text-xl font-semibold">Configure condition</h2>
        <p className="mt-1 text-xs text-zinc-400">Compare two values and select exactly one outgoing branch.</p>
      </div>
      <div className="space-y-5 p-6">
        {initial.error && <p role="alert" className="text-sm text-amber-300">Stored configuration could not be read: {initial.error}. Applying replaces it.</p>}
        <label className="block space-y-1 text-xs text-zinc-300"><span>Condition name</span>
          <input className={field} value={name} maxLength={120} onChange={event => setName(event.target.value)} />
        </label>
        <label className="block space-y-1 text-xs text-zinc-300"><span>Comparison operator</span>
          <select className={field} value={operator} onChange={event => setOperator(event.target.value as ConditionOperator)}>
            {CONDITION_OPERATORS.map(item => <option key={item.value} value={item.value}>{item.label} ({item.symbol})</option>)}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <OperandEditor name="Left operand" value={left} onChange={setLeft} sources={graph.sources} />
          <OperandEditor name="Right operand" value={right} onChange={setRight} sources={graph.sources} />
        </div>
        <section className="space-y-2 rounded-lg border border-zinc-800 p-4 text-xs leading-relaxed">
          <p className="font-semibold text-zinc-200">Validation</p>
          {configError ? <p role="alert" className="text-red-300">{configError}</p> : graphWarning ? <p role="status" className="text-amber-300">{graphWarning} You can apply this draft, but Validate must pass before Run.</p> : <p className="text-emerald-300">Configuration is valid. Branches and runtime values are checked separately.</p>}
          <p className="text-zinc-400">Equality is strict: number 84 is not string &quot;84&quot;. Ordering operators require numbers. Objects and arrays are not supported; missing values fail rather than selecting FALSE.</p>
        </section>
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-950 px-6 py-4">
        <p className="text-xs text-zinc-500">Apply changes, then Save and Validate.</p>
        <div className="flex gap-2">
          <button type="button" className={secondary} onClick={onCancel}>Cancel</button>
          <button type="button" disabled={!config} className="rounded-md bg-amber-400 px-4 py-2 text-sm font-semibold text-black hover:bg-amber-300 disabled:opacity-40" onClick={() => { if (config) onApply(name.trim(), config); }}>Apply changes</button>
        </div>
      </div>
    </dialog>
  );
}

export function ConditionInspector({ node, nodes, edges, onChange }: InspectorProps) {
  const [open, setOpen] = useState(false);
  let summary = 'Not configured';
  try {
    const config = normalizeConditionConfig(node.data.conditionConfig);
    summary = CONDITION_OPERATORS.find(item => item.value === config.operator)?.label ?? 'Configured';
  } catch { /* Draft or invalid config. */ }
  return (
    <aside className="w-72 shrink-0 space-y-5 border-l border-zinc-800 bg-zinc-950 p-5">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">Inspector</p>
      <div><p className="text-xs uppercase tracking-widest text-amber-400">Control flow</p><h3 className="mt-1 text-lg font-semibold text-zinc-100">{labelOf(node)}</h3><p className="mt-2 text-xs leading-relaxed text-zinc-400">Evaluate two values and choose a branch.</p></div>
      <div className="space-y-2 rounded-lg border border-zinc-800 p-3">
        <p className="text-xs text-zinc-400">Condition</p><p className="text-sm text-zinc-200">{summary}</p>
        <button type="button" className={`${secondary} w-full`} onClick={() => setOpen(true)}>Configure condition</button>
      </div>
      <div className="space-y-2 rounded-lg border border-zinc-800 p-3 text-xs">
        <p className="font-semibold text-zinc-200">Outgoing branches</p>
        {(['true', 'false'] as const).map(branch => {
          const connections = edges.filter(edge => edge.source === node.id && edge.sourceHandle === branch);
          const target = nodes.find(item => item.id === connections[0]?.target);
          return <div key={branch} className="flex items-start justify-between gap-2"><span className={branch === 'true' ? 'text-emerald-300' : 'text-rose-300'}>{branch.toUpperCase()}</span><span className="min-w-0 break-all text-right text-zinc-400">{connections.length > 1 ? 'Multiple connections' : target ? labelOf(target) : 'Not connected'}</span></div>;
        })}
        <p className="leading-relaxed text-zinc-500">Connect each output to a different node. Paths may join again later.</p>
      </div>
      {open && <ConditionDialog node={node} nodes={nodes} edges={edges} onCancel={() => setOpen(false)} onApply={(label, config) => { onChange(node.id, label, config); setOpen(false); }} />}
    </aside>
  );
}
