import { ExecutionContext } from './execution-context';
import { getConditionReferences } from './condition-config';
import type { ConditionBranch } from './condition-config';

export type ConditionalGraph = {
  nodes: readonly { id: string; type: string; data?: unknown }[];
  edges: readonly { source: string; target: string; sourceHandle?: string | null }[];
};

export class ConditionalGraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConditionalGraphError';
  }
}

function fail(message: string): never { throw new ConditionalGraphError(message); }

function isBranch(value: unknown): value is ConditionBranch {
  return value === 'true' || value === 'false';
}

/** Executable graph validation, not draft validation. Ordinary edges keep their
 * existing handle semantics, except for the reserved true/false handles.
 * The API's general graph validator remains responsible for other node rules.
 * A structural ancestor may still be skipped at runtime; the resolver must
 * reject unavailable outputs rather than silently selecting a branch.
 */
export function validateConditionalGraph(graph: ConditionalGraph): void {
  let context: ExecutionContext;
  try { context = new ExecutionContext(graph); }
  catch (error) { fail(error instanceof Error ? error.message : 'Invalid graph.'); }
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const outgoing = new Map(graph.nodes.map(node => [node.id, [] as ConditionalGraph['edges'][number][]]));
  const incoming = new Map(graph.nodes.map(node => [node.id, [] as string[]]));
  for (const edge of graph.edges) {
    const source = nodes.get(edge.source)!;
    outgoing.get(edge.source)!.push(edge);
    incoming.get(edge.target)!.push(edge.source);
    if (source.type === 'condition') {
      if (!isBranch(edge.sourceHandle)) {
        fail(`Condition ${source.id} requires sourceHandle true or false for every outgoing edge.`);
      }
    } else if (isBranch(edge.sourceHandle)) {
      fail(`Node ${source.id} is not a condition and cannot use branch handle ${edge.sourceHandle}.`);
    }
  }
  const conditions = graph.nodes.filter(node => node.type === 'condition');
  if (conditions.length === 0) return;
  const starts = graph.nodes.filter(node => node.type === 'start');
  const ends = graph.nodes.filter(node => node.type === 'end');
  if (starts.length !== 1 || ends.length === 0) fail('Conditional workflows require exactly one Start and at least one End.');
  const reachable = (roots: string[], neighbors: (id: string) => readonly string[]): Set<string> => {
    const seen = new Set<string>();
    const queue = [...roots];
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const next of neighbors(id)) if (!seen.has(next)) queue.push(next);
    }
    return seen;
  };
  const fromStart = reachable(starts.map(n => n.id), id => outgoing.get(id)!.map(e => e.target));
  const toEnd = reachable(ends.map(n => n.id), id => incoming.get(id)!);
  if (incoming.get(starts[0]!.id)!.length) fail('Start cannot have incoming edges.');
  for (const end of ends) if (outgoing.get(end.id)!.length) fail(`End ${end.id} cannot have outgoing edges.`);
  for (const node of graph.nodes) {
    if (!fromStart.has(node.id)) fail(`Node ${node.id} is not reachable from Start.`);
    if (!toEnd.has(node.id)) fail(`Node ${node.id} has no path to End.`);
  }
  for (const node of conditions) {
    const edges = outgoing.get(node.id)!;
    const trueEdges = edges.filter(e => e.sourceHandle === 'true');
    const falseEdges = edges.filter(e => e.sourceHandle === 'false');
    if (trueEdges.length !== 1 || falseEdges.length !== 1) {
      fail(`Condition ${node.id} requires exactly one TRUE and one FALSE outgoing edge.`);
    }
    if (trueEdges[0]!.target === falseEdges[0]!.target) {
      fail(`Condition ${node.id} requires distinct immediate targets for TRUE and FALSE.`);
    }
    try {
      const data = node.data;
      const config = data !== null && typeof data === 'object' && !Array.isArray(data) &&
        Object.prototype.hasOwnProperty.call(data, 'conditionConfig')
        ? (data as Record<string, unknown>).conditionConfig : undefined;
      for (const {field, reference} of getConditionReferences(config)) {
        if (!context.isAncestor(reference.nodeId, node.id)) {
          fail(`${field}.value references node ${reference.nodeId}, which is not an ancestor.`);
        }
      }
    } catch (error) {
      fail(`Condition ${node.id}: ${error instanceof Error ? error.message : 'Invalid configuration.'}`);
    }
  }
}
