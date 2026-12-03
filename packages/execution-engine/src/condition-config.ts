import { parseDataTemplate } from './data-reference';
import type { DataReference } from './data-reference';

/** V1 compares JSON scalars without JavaScript coercion or arbitrary code. */
export type ConditionScalar = string | number | boolean | null;
export type ConditionOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte';
export type ConditionOperand =
  | { kind: 'literal'; value: ConditionScalar }
  | { kind: 'reference'; value: string };
export type ConditionConfig = {
  left: ConditionOperand;
  operator: ConditionOperator;
  right: ConditionOperand;
};
/** These identifiers will also be the outgoing React Flow handle IDs. */
export type ConditionBranch = 'true' | 'false';
export type ConditionOutput = {
  result: boolean;
  branch: ConditionBranch;
  operator: ConditionOperator;
};
export type ConditionReference = { field: 'left' | 'right'; reference: DataReference };

export class ConditionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConditionConfigError';
  }
}

const MAX_LITERAL_LENGTH = 4096;
const MAX_TEMPLATE_LENGTH = 1028; // parser's 1024-character expression + delimiters
const OPERATORS = new Set<ConditionOperator>(['eq', 'neq', 'gt', 'gte', 'lt', 'lte']);
const own = (value: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

function fail(message: string): never {
  throw new ConditionConfigError(message);
}

function record(value: unknown, fields: readonly string[], label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    fail(`${label} must be a plain object.`);
  }
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) fail(`${label} contains unsupported field ${key}.`);
  }
  for (const key of fields) {
    if (!own(value, key)) fail(`${label}.${key} is required.`);
  }
  return value as Record<string, unknown>;
}

export function isConditionScalar(value: unknown): value is ConditionScalar {
  return value === null || typeof value === 'string' || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value));
}

function exactReference(value: unknown, field: string): DataReference {
  if (typeof value !== 'string' || value.length > MAX_TEMPLATE_LENGTH) {
    fail(`${field} must be a reference string of at most ${MAX_TEMPLATE_LENGTH} characters.`);
  }
  try {
    const tokens = parseDataTemplate(value);
    const token = tokens[0];
    if (tokens.length !== 1 || token?.kind !== 'reference') {
      fail(`${field} must contain exactly one output reference without surrounding text.`);
    }
    return token.reference;
  } catch (error) {
    if (error instanceof ConditionConfigError) throw error;
    fail(`${field}: ${error instanceof Error ? error.message : 'Invalid output reference.'}`);
  }
}

function normalizeOperand(value: unknown, field: string): ConditionOperand {
  const operand = record(value, ['kind', 'value'], field);
  if (operand.kind === 'literal') {
    if (!isConditionScalar(operand.value)) fail(`${field}.value must be a JSON scalar.`);
    if (typeof operand.value === 'string' && operand.value.length > MAX_LITERAL_LENGTH) {
      fail(`${field}.value exceeds the ${MAX_LITERAL_LENGTH}-character limit.`);
    }
    return { kind: 'literal', value: operand.value };
  }
  if (operand.kind === 'reference') {
    exactReference(operand.value, `${field}.value`);
    return { kind: 'reference', value: operand.value as string };
  }
  return fail(`${field}.kind must be literal or reference.`);
}

/** Validates complete executable configurations; draft handling belongs to the editor/API. */
export function normalizeConditionConfig(value: unknown): ConditionConfig {
  const config = record(value, ['left', 'operator', 'right'], 'conditionConfig');
  if (typeof config.operator !== 'string' || !OPERATORS.has(config.operator as ConditionOperator)) {
    fail('conditionConfig.operator is unsupported.');
  }
  const operator = config.operator as ConditionOperator;
  const left = normalizeOperand(config.left, 'left');
  const right = normalizeOperand(config.right, 'right');
  if (operator !== 'eq' && operator !== 'neq') {
    for (const [field, operand] of [['left', left], ['right', right]] as const) {
      if (operand.kind === 'literal' && typeof operand.value !== 'number') {
        fail(`${field}.value must be numeric for operator ${operator}.`);
      }
    }
  }
  return { left, operator, right };
}

/** Extract references for later graph/dependency validation. Does not read runtime data. */
export function getConditionReferences(value: unknown): ConditionReference[] {
  const config = normalizeConditionConfig(value);
  const references: ConditionReference[] = [];
  for (const field of ['left', 'right'] as const) {
    const operand = config[field];
    if (operand.kind === 'reference') {
      references.push({ field, reference: exactReference(operand.value, `${field}.value`) });
    }
  }
  return references;
}
