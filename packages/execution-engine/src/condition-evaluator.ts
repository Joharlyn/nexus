import { isConditionScalar, normalizeConditionConfig } from './condition-config';
import type { ConditionOperand, ConditionOutput, ConditionScalar } from './condition-config';
import type { DataReferenceResolver } from './data-reference-resolver';

export class ConditionEvaluationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConditionEvaluationError';
  }
}

function resolveOperand(
  operand: ConditionOperand,
  field: 'left' | 'right',
  consumerNodeId: string,
  resolver: DataReferenceResolver,
): ConditionScalar {
  if (operand.kind === 'literal') return operand.value;
  let value: unknown;
  try {
    value = resolver.resolveTemplate(consumerNodeId, operand.value);
  } catch (error) {
    throw new ConditionEvaluationError(
      `${field}.value: ${error instanceof Error ? error.message : 'Unable to resolve output reference.'}`,
    );
  }
  if (!isConditionScalar(value)) {
    throw new ConditionEvaluationError(`${field}.value must resolve to a JSON scalar.`);
  }
  return value;
}

/** Evaluate one complete condition. No implicit coercion or recursive evaluation.
 * A false result is a valid decision; invalid data throws instead.
 * Only the decision and operator are returned, not copies of source data.
 */
export function evaluateCondition(
  value: unknown,
  consumerNodeId: string,
  resolver: DataReferenceResolver,
): ConditionOutput {
  const config = normalizeConditionConfig(value);
  const left = resolveOperand(config.left, 'left', consumerNodeId, resolver);
  const right = resolveOperand(config.right, 'right', consumerNodeId, resolver);
  const { operator } = config;
  let result: boolean;
  if (operator === 'eq') {
    result = left === right;
  } else if (operator === 'neq') {
    result = left !== right;
  } else {
    if (typeof left !== 'number') {
      throw new ConditionEvaluationError(`left.value must resolve to a number for operator ${operator}.`);
    }
    if (typeof right !== 'number') {
      throw new ConditionEvaluationError(`right.value must resolve to a number for operator ${operator}.`);
    }
    switch (operator) {
      case 'gt': result = left > right; break;
      case 'gte': result = left >= right; break;
      case 'lt': result = left < right; break;
      case 'lte': result = left <= right; break;
      default: throw new ConditionEvaluationError('Unsupported condition operator.');
    }
  }
  return { result, branch: result ? 'true' : 'false', operator };
}
