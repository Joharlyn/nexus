import { DataReferenceResolver } from './data-reference-resolver';
import { HttpRequestConfigError, normalizeHttpRequestConfig } from './http-request-config';
import { buildHttpRequestOptions } from './http-request-options';
import type { HttpRequestConfig } from './http-request-config';
import type { JsonValue } from './types';

const MAX_BODY_BYTES = 262_144;
const MAX_BODY_DEPTH = 32;
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);

function fieldError(field: string, error: unknown): never {
  throw new HttpRequestConfigError(`${field}: ${error instanceof Error ? error.message : 'Unable to resolve value.'}`);
}

/** Walk JSON values (not keys). A resolved reference is opaque data, never a new template.
 * Count serialized bytes incrementally to bound expansion before building the whole body.
 */
function resolveBody(body: JsonValue, consumerNodeId: string, resolver: DataReferenceResolver): JsonValue {
  const encoder = new TextEncoder();
  let bytes = 0;
  const charge = (amount: number): void => {
    bytes += amount;
    if (bytes > MAX_BODY_BYTES) throw new HttpRequestConfigError(`Resolved JSON body must not exceed ${MAX_BODY_BYTES} bytes.`);
  };
  const chargeString = (value: string): void => {
    // UTF-8 JSON serialization cannot use fewer bytes than the UTF-16 code-unit count.
    if (value.length > MAX_BODY_BYTES - bytes) throw new HttpRequestConfigError(`Resolved JSON body must not exceed ${MAX_BODY_BYTES} bytes.`);
    charge(encoder.encode(JSON.stringify(value)).byteLength);
  };
  const visit = (value: JsonValue, depth: number, field: string, dynamic: boolean): JsonValue => {
    if (depth > MAX_BODY_DEPTH) throw new HttpRequestConfigError('Resolved JSON body exceeds the maximum nesting depth.');
    if (dynamic && typeof value === 'string') {
      let resolved: JsonValue;
      try { resolved = resolver.resolveTemplate(consumerNodeId, value); }
      catch (error) { return fieldError(field, error); }
      return visit(resolved, depth, field, false);
    }
    if (typeof value === 'string') { chargeString(value); return value; }
    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new HttpRequestConfigError(`${field}: Invalid JSON number.`);
      charge(JSON.stringify(value).length);
      return value;
    }
    if (Array.isArray(value)) {
      charge(2 + Math.max(0, value.length - 1));
      return Array.from(value, (item, i) => visit(item, depth + 1, `${field}[${i}]`, dynamic));
    }
    if (typeof value !== 'object' || value === null ||
        (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
      throw new HttpRequestConfigError(`${field}: Invalid JSON value.`);
    }
    charge(2);
    const entries: [string, JsonValue][] = [];
    for (const [key, item] of Object.entries(value)) {
      if (entries.length) charge(1);
      chargeString(key);
      charge(1);
      entries.push([key, visit(item, depth + 1, `${field}[${JSON.stringify(key)}]`, dynamic)]);
    }
    return Object.fromEntries(entries);
  };
  return visit(body, 0, 'body', true);
}

/** Resolve explicitly dynamic header values and body leaves only, preserving the stored config. */
export function resolveDynamicHttpOptionsConfig(
  requestConfig: unknown,
  consumerNodeId: string,
  resolver: DataReferenceResolver,
): HttpRequestConfig {
  const config = normalizeHttpRequestConfig(requestConfig);
  config.headers = config.headers.map((row, index) => {
    if (!row.enabled) return row;
    try {
      const value = resolver.resolveText(consumerNodeId, row.value);
      if (value.length > 8192) throw new HttpRequestConfigError('Resolved value exceeds 8192 characters.');
      if (/[^\t\x20-\x7E\x80-\xFF]/.test(value)) throw new HttpRequestConfigError('Resolved value is an invalid HTTP header value.');
      return { ...row, value };
    } catch (error) { return fieldError(`headers[${index}].value`, error); }
  });
  if (own(config, 'body')) config.body = resolveBody(config.body!, consumerNodeId, resolver);
  return normalizeHttpRequestConfig(config);
}

/** Reuse the static HTTP options builder; legacy callers can keep using it directly. */
export function buildDynamicHttpRequestOptions(
  method: string,
  requestConfig: unknown,
  consumerNodeId: string,
  resolver: DataReferenceResolver,
): ReturnType<typeof buildHttpRequestOptions> {
  return buildHttpRequestOptions(method, resolveDynamicHttpOptionsConfig(requestConfig, consumerNodeId, resolver));
}
