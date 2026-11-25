import { DataReferenceError, parseDataTemplate } from './data-reference';
import type { DataReference } from './data-reference';
import { ExecutionContext } from './execution-context';
import type { JsonValue } from './types';

const RESERVED = new Set(['__proto__', 'prototype', 'constructor']);
const own = (value: object, key: string | number): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

/** A syntactically valid reference may still fail against execution data. */
export class DataReferenceResolutionError extends DataReferenceError {
  constructor(message: string) {
    super(message);
    this.name = 'DataReferenceResolutionError';
  }
}

/** Resolves only explicitly dynamic fields. No evaluation or implicit traversal. */
export class DataReferenceResolver {
  constructor(private readonly context: ExecutionContext) {}

  resolveReference(consumerNodeId: string, reference: DataReference): JsonValue {
    const { nodeId, path } = reference;
    // Defend the public parsed-reference entry point as well as the parser.
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(nodeId) || RESERVED.has(nodeId) || !Array.isArray(path) || path.length > 32) {
      throw new DataReferenceResolutionError('Invalid parsed data reference.');
    }
    for (const segment of path) {
      if (typeof segment === 'string' ? RESERVED.has(segment) :
        typeof segment !== 'number' || !Number.isInteger(segment) || segment < 0 || segment > 4_294_967_294) {
        throw new DataReferenceResolutionError('Invalid or reserved data reference path segment.');
      }
    }
    let value: JsonValue;
    try {
      value = this.context.getOutputFor(consumerNodeId, nodeId);
    } catch (error) {
      throw new DataReferenceResolutionError(error instanceof Error ? error.message : 'Unable to read referenced output.');
    }
    for (let i = 0; i < path.length; i++) {
      const segment = path[i]!;
      if (typeof segment === 'number') {
        if (!Array.isArray(value) || !own(value, segment)) {
          throw new DataReferenceResolutionError(`Reference to node ${nodeId}: array index unavailable at path segment ${i + 1}.`);
        }
        value = value[segment]!;
      } else {
        if (value === null || typeof value !== 'object' || Array.isArray(value) || !own(value, segment)) {
          throw new DataReferenceResolutionError(`Reference to node ${nodeId}: object property unavailable at path segment ${i + 1}.`);
        }
        value = value[segment]!;
      }
      if (value === undefined) throw new DataReferenceResolutionError(`Reference to node ${nodeId}: undefined value at path segment ${i + 1}.`);
    }
    return value;
  }

  /** An exact reference preserves its JSON type; mixed templates produce text. */
  resolveTemplate(consumerNodeId: string, template: string): JsonValue {
    const tokens = parseDataTemplate(template);
    const first = tokens[0];
    if (tokens.length === 1 && first?.kind === 'reference') {
      return this.resolveReference(consumerNodeId, first.reference);
    }
    return tokens.map(token => token.kind === 'literal' ? token.value :
      this.toText(this.resolveReference(consumerNodeId, token.reference))).join('');
  }

  /** For text-only destinations, accept strings, numbers and booleans. */
  resolveText(consumerNodeId: string, template: string): string {
    return this.toText(this.resolveTemplate(consumerNodeId, template));
  }

  private toText(value: JsonValue): string {
    if (typeof value === 'string' || typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))) return String(value);
    throw new DataReferenceResolutionError('Text interpolation requires a string, finite number or boolean; null, objects and arrays are not allowed.');
  }
}
