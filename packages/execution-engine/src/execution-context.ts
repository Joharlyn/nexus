import type { JsonObject, JsonValue } from './types';

export type ExecutionContextGraph = {
  nodes: readonly { id: string }[];
  edges: readonly { source: string; target: string }[];
};

export class ExecutionContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExecutionContextError';
  }
}

/** In-memory data belonging to exactly one workflow execution.
 * Only successful outputs should be registered by the execution engine.
 * Reference resolution may read transitive ancestors, never unrelated nodes.
 */
export class ExecutionContext {
  private readonly incoming = new Map<string, Set<string>>();
  private readonly outputs = new Map<string, JsonValue>();

  constructor(graph: ExecutionContextGraph) {
    const outgoing = new Map<string, Set<string>>();
    for (const { id } of graph.nodes) {
      if (!id.trim() || this.incoming.has(id)) {
        throw new ExecutionContextError('Execution context contains an empty or duplicate node ID.');
      }
      this.incoming.set(id, new Set());
      outgoing.set(id, new Set());
    }
    for (const { source, target } of graph.edges) {
      this.assertNode(source);
      this.assertNode(target);
      this.incoming.get(target)!.add(source);
      outgoing.get(source)!.add(target);
    }
    // Defensive DAG check; the API also validates the graph before enqueueing.
    const remaining = new Map([...this.incoming].map(([id, sources]) => [id, sources.size]));
    const ready = [...remaining].filter(([, count]) => count === 0).map(([id]) => id);
    for (let i = 0; i < ready.length; i++) {
      for (const target of outgoing.get(ready[i]!)!) {
        const count = remaining.get(target)! - 1;
        remaining.set(target, count);
        if (count === 0) ready.push(target);
      }
    }
    if (ready.length !== this.incoming.size) {
      throw new ExecutionContextError('Execution context requires an acyclic workflow graph.');
    }
  }

  /** Register one successful output. Store a copy to avoid shared mutation. */
  recordOutput(nodeId: string, output: JsonValue): void {
    this.assertNode(nodeId);
    if (this.outputs.has(nodeId)) {
      throw new ExecutionContextError(`Output for node ${nodeId} has already been recorded.`);
    }
    this.outputs.set(nodeId, structuredClone(output));
  }

  /** A declared graph dependency is required, not merely earlier execution order. */
  isAncestor(sourceNodeId: string, consumerNodeId: string): boolean {
    this.assertNode(sourceNodeId);
    this.assertNode(consumerNodeId);
    if (sourceNodeId === consumerNodeId) return false;
    const pending = [...this.incoming.get(consumerNodeId)!];
    const visited = new Set<string>();
    while (pending.length) {
      const current = pending.pop()!;
      if (current === sourceNodeId) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const parent of this.incoming.get(current)!) pending.push(parent);
    }
    return false;
  }

  /** Read the whole output of an ancestor. Null is a valid output. */
  getOutputFor(consumerNodeId: string, sourceNodeId: string): JsonValue {
    if (!this.isAncestor(sourceNodeId, consumerNodeId)) {
      throw new ExecutionContextError(`Node ${sourceNodeId} is not an ancestor of node ${consumerNodeId}.`);
    }
    return this.getRecordedOutput(sourceNodeId);
  }

  /** Engine-internal read, also useful for assembling the final execution output. */
  getRecordedOutput(nodeId: string): JsonValue {
    this.assertNode(nodeId);
    if (!this.outputs.has(nodeId)) {
      throw new ExecutionContextError(`Output for node ${nodeId} is not available.`);
    }
    return structuredClone(this.outputs.get(nodeId)!);
  }

  hasOutput(nodeId: string): boolean {
    this.assertNode(nodeId);
    return this.outputs.has(nodeId);
  }

  /** Retains the existing sourceOutputs shape: immediate predecessors only. */
  buildStepInput(nodeId: string, activeSources?: ReadonlySet<string>): JsonObject {
    this.assertNode(nodeId);
    const entries: [string, JsonValue][] = [];
    for (const source of this.incoming.get(nodeId)!) {
      if ((!activeSources || activeSources.has(source)) && this.outputs.has(source)) entries.push([source, this.getRecordedOutput(source)]);
    }
    // Object.fromEntries defines own data properties, including __proto__ safely.
    return { sourceOutputs: Object.fromEntries(entries) };
  }

  private assertNode(nodeId: string): void {
    if (!this.incoming.has(nodeId)) {
      throw new ExecutionContextError(`Unknown execution context node: ${nodeId}.`);
    }
  }
}
