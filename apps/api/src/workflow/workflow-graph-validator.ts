import { ConditionalGraphError, validateConditionalGraph } from '@nexus/execution-engine';

export type WorkflowValidationIssueCode =
  | 'MISSING_START'
  | 'MISSING_END'
  | 'UNREACHABLE_NODE'
  | 'NO_PATH_TO_END'
  | 'CYCLE_DETECTED'
  | 'INVALID_CONDITIONAL_GRAPH';

export type WorkflowValidationIssue = {
  code: WorkflowValidationIssueCode;
  message: string;
  nodeId?: string;
};

export type WorkflowValidationResult = {
  valid: boolean;
  issues: WorkflowValidationIssue[];
};

type ValidationNode = {
  id: string;
  type: string;
  data?: unknown;
};

type ValidationEdge = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
};

export function validateWorkflowGraph(
  nodes: ValidationNode[],
  edges: ValidationEdge[],
): WorkflowValidationResult {
  const issues: WorkflowValidationIssue[] = [];

  const startNode =
    nodes.find(
      (node) => node.type === 'start',
    ) ?? null;

  const endNodes = nodes.filter(
    (node) => node.type === 'end',
  );

  if (!startNode) {
    issues.push({
      code: 'MISSING_START',
      message:
        'The workflow must contain exactly one Start node.',
    });
  }

  if (endNodes.length === 0) {
    issues.push({
      code: 'MISSING_END',
      message:
        'The workflow must contain at least one End node.',
    });
  }

  const outgoing = new Map<
    string,
    string[]
  >();

  const incoming = new Map<
    string,
    string[]
  >();

  for (const node of nodes) {
    outgoing.set(node.id, []);
    incoming.set(node.id, []);
  }

  for (const edge of edges) {
    outgoing
      .get(edge.source)
      ?.push(edge.target);

    incoming
      .get(edge.target)
      ?.push(edge.source);
  }

  const reachableFromStart =
    new Set<string>();

  if (startNode) {
    const queue = [startNode.id];

    while (queue.length > 0) {
      const current =
        queue.shift();

      if (
        !current ||
        reachableFromStart.has(current)
      ) {
        continue;
      }

      reachableFromStart.add(current);

      for (
        const target of
        outgoing.get(current) ?? []
      ) {
        if (
          !reachableFromStart.has(target)
        ) {
          queue.push(target);
        }
      }
    }

    for (const node of nodes) {
      if (
        !reachableFromStart.has(
          node.id,
        )
      ) {
        issues.push({
          code: 'UNREACHABLE_NODE',
          nodeId: node.id,
          message:
            `Node ${node.id} cannot be reached from the Start node.`,
        });
      }
    }
  }

  if (endNodes.length > 0) {
    const canReachEnd =
      new Set<string>();

    const queue = endNodes.map(
      (node) => node.id,
    );

    while (queue.length > 0) {
      const current =
        queue.shift();

      if (
        !current ||
        canReachEnd.has(current)
      ) {
        continue;
      }

      canReachEnd.add(current);

      for (
        const source of
        incoming.get(current) ?? []
      ) {
        if (
          !canReachEnd.has(source)
        ) {
          queue.push(source);
        }
      }
    }

    for (const node of nodes) {
      if (node.type === 'end') {
        continue;
      }

      /*
       * If there is a Start node, report
       * NO_PATH_TO_END only for nodes that
       * participate in the executable graph.
       *
       * Disconnected nodes already receive
       * UNREACHABLE_NODE.
       */
      if (
        startNode &&
        !reachableFromStart.has(
          node.id,
        )
      ) {
        continue;
      }

      if (!canReachEnd.has(node.id)) {
        issues.push({
          code: 'NO_PATH_TO_END',
          nodeId: node.id,
          message:
            `Node ${node.id} does not have a path to an End node.`,
        });
      }
    }
  }

  if (
    containsDirectedCycle(
      nodes,
      outgoing,
    )
  ) {
    issues.push({
      code: 'CYCLE_DETECTED',
      message:
        'The workflow contains a cycle. Cycles are not supported in the current Nexus workflow model.',
    });
  }

  // Preserve existing structural diagnostics. Only inspect conditional rules
  // once the general graph is valid, using the same validator as the worker.
  if (issues.length === 0) {
    try {
      validateConditionalGraph({ nodes, edges });
    } catch (error) {
      if (!(error instanceof ConditionalGraphError)) throw error;
      issues.push({ code: 'INVALID_CONDITIONAL_GRAPH', message: error.message });
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

function containsDirectedCycle(
  nodes: ValidationNode[],
  outgoing: Map<
    string,
    string[]
  >,
) {
  const indegree =
    new Map<string, number>();

  for (const node of nodes) {
    indegree.set(node.id, 0);
  }

  for (const targets of outgoing.values()) {
    for (const target of targets) {
      indegree.set(
        target,
        (indegree.get(target) ?? 0) +
          1,
      );
    }
  }

  const queue = nodes
    .filter(
      (node) =>
        (indegree.get(node.id) ?? 0) ===
        0,
    )
    .map((node) => node.id);

  let visitedCount = 0;

  while (queue.length > 0) {
    const current =
      queue.shift();

    if (!current) {
      continue;
    }

    visitedCount += 1;

    for (
      const target of
      outgoing.get(current) ?? []
    ) {
      const nextIndegree =
        (indegree.get(target) ?? 0) -
        1;

      indegree.set(
        target,
        nextIndegree,
      );

      if (nextIndegree === 0) {
        queue.push(target);
      }
    }
  }

  return visitedCount !== nodes.length;
}