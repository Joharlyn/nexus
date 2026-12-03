/** Presentation-only interpretation of persisted execution records. */
export type ObservedStep = {
  nodeId: string;
  nodeType: string;
  nodeLabel: string | null;
  status: string;
  output: unknown;
};
const operators = { eq: 'Equals (==)', neq: 'Not equal (!=)', gt: 'Greater than (>)', gte: 'Greater than or equal (>=)', lt: 'Less than (<)', lte: 'Less than or equal (<=)' } as const;
type Branch = 'true' | 'false';
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
export function readConditionDecision(step: ObservedStep) {
  if (step.nodeType !== 'condition' || step.status !== 'SUCCESS') return null;
  const output = record(step.output);
  if (!output || typeof output.result !== 'boolean' || output.branch !== (output.result ? 'true' : 'false') ||
      typeof output.operator !== 'string' || !Object.hasOwn(operators, output.operator)) return null;
  return { result: output.result, branch: output.branch as Branch, operatorLabel: operators[output.operator as keyof typeof operators] };
}
export function isBranchOmission(step: ObservedStep): boolean {
  return step.status === 'SKIPPED' && record(step.output)?.reason === 'CONDITION_BRANCH_NOT_SELECTED';
}
export function getSkipExplanation(step: ObservedStep, executionStatus: string): string | null {
  if (step.status !== 'SKIPPED') return null;
  if (isBranchOmission(step)) return 'Branch not selected — no active incoming connection. This step did not run.';
  if (executionStatus === 'FAILED') return 'Execution stopped before this step ran.';
  return 'Step not executed. No specific skip reason was recorded.';
}
export function summarizeControlFlow(steps: readonly ObservedStep[]) {
  let trueCount = 0, falseCount = 0, skippedCount = 0, branchSkippedCount = 0;
  for (const step of steps) {
    const decision = readConditionDecision(step);
    if (decision?.result === true) trueCount++;
    if (decision?.result === false) falseCount++;
    if (step.status === 'SKIPPED') skippedCount++;
    if (isBranchOmission(step)) branchSkippedCount++;
  }
  return { trueCount, falseCount, skippedCount, branchSkippedCount };
}
/** Targets are labels from the historical snapshot/step records, never current workflow state.
 * An inactive edge does not imply its target was skipped: another incoming edge may activate it.
 */
export function branchTargets(definition: unknown, steps: readonly ObservedStep[], nodeId: string, branch: Branch): string[] {
  const snapshot = record(definition);
  if (!Array.isArray(snapshot?.edges)) return [];
  const targets = new Set<string>();
  for (const value of snapshot.edges) {
    const edge = record(value);
    if (edge?.source === nodeId && edge.sourceHandle === branch && typeof edge.target === 'string') targets.add(edge.target);
  }
  const labels = new Map(steps.map(step => [step.nodeId, step.nodeLabel || step.nodeId]));
  return Array.from(targets, id => labels.get(id) ?? id);
}
