import type { ConditionalGraph } from './conditional-graph';
import type { ConditionBranch } from './condition-config';
import type { ExecutableStep } from './types';

type Outcome = { status: 'skipped' } | { status: 'success'; branch?: ConditionBranch };

/** One runtime plan per conditional execution. All incoming structural parents
 * must be settled before a node is considered. Any active edge activates a join,
 * but a successful condition activates only the selected handle. No parallelism.
 */
export class ConditionalExecutionPlan {
  private readonly types = new Map<string, string>();
  private readonly incoming = new Map<string, ConditionalGraph['edges'][number][]>();
  private readonly outcomes = new Map<string, Outcome>();

  constructor(graph: ConditionalGraph, steps: readonly ExecutableStep[]) {
    for (const node of graph.nodes) {
      if (!['start', 'httpRequest', 'condition', 'end'].includes(node.type)) {
        throw new Error(`Unsupported execution node type: ${node.type}.`);
      }
      this.types.set(node.id, node.type);
      this.incoming.set(node.id, []);
    }
    // Graph already validated by the caller. Copy edges to protect this plan.
    for (const edge of graph.edges) this.incoming.get(edge.target)!.push({ ...edge });
    const seen = new Set<string>();
    const stepIds = new Set<string>();
    let sequence = 0;
    for (const step of steps) {
      if (!this.types.has(step.nodeId) || seen.has(step.nodeId) || stepIds.has(step.id) ||
          step.nodeType !== this.types.get(step.nodeId) || !Number.isInteger(step.sequence) || step.sequence <= sequence) {
        throw new Error(`Invalid conditional execution step plan at node ${step.nodeId}.`);
      }
      if (this.incoming.get(step.nodeId)!.some(edge => !seen.has(edge.source))) {
        throw new Error(`Conditional execution step plan is not in topological order at node ${step.nodeId}.`);
      }
      seen.add(step.nodeId);
      stepIds.add(step.id);
      sequence = step.sequence;
    }
    if (seen.size !== this.types.size) throw new Error('Conditional execution step plan is incomplete.');
  }

  activeSources(nodeId: string): ReadonlySet<string> {
    const edges = this.incoming.get(nodeId);
    if (!edges) throw new Error(`Unknown conditional execution node ${nodeId}.`);
    const active = new Set<string>();
    for (const edge of edges) {
      const outcome = this.outcomes.get(edge.source);
      if (!outcome) throw new Error(`Unsettled predecessor ${edge.source} for node ${nodeId}.`);
      if (outcome.status === 'success' &&
          (this.types.get(edge.source) !== 'condition' || edge.sourceHandle === outcome.branch)) {
        active.add(edge.source);
      }
    }
    return active;
  }

  succeed(nodeId: string, branch?: ConditionBranch): void {
    const type = this.types.get(nodeId);
    if (!type || this.outcomes.has(nodeId)) throw new Error(`Invalid outcome for node ${nodeId}.`);
    if (type === 'condition' ? branch !== 'true' && branch !== 'false' : branch !== undefined) {
      throw new Error(`Invalid branch decision for node ${nodeId}.`);
    }
    this.outcomes.set(nodeId, { status: 'success', branch });
  }

  skip(nodeId: string): void {
    if (!this.types.has(nodeId) || this.outcomes.has(nodeId) || this.types.get(nodeId) === 'start') {
      throw new Error(`Invalid skipped outcome for node ${nodeId}.`);
    }
    this.outcomes.set(nodeId, { status: 'skipped' });
  }
}
