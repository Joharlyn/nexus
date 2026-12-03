import { normalizeCredentialReference, type CredentialReference } from './credential-config';
import type { JsonObject, JsonValue } from './types';
import { normalizeRetryPolicyConfig, validateRetryPolicyForMethod, RetryPolicyConfigError, type RetryPolicyConfig } from './retry-policy-config';

export const DEFAULT_HTTP_TIMEOUT_MS = 15_000;
export const MIN_HTTP_TIMEOUT_MS = 1_000;
export const MAX_HTTP_TIMEOUT_MS = 120_000;

const MAX_PARAMETERS = 100;
const MAX_VALUE_LENGTH = 8_192;
const MAX_JSON_DEPTH = 32;
const MAX_BODY_BYTES = 262_144;

export type HttpRequestParameter = {
  key: string;
  value: string;
  enabled: boolean;
};

export type HttpRequestConfig = {
  pathParameters: Record<string, string>;
  queryParameters: HttpRequestParameter[];
  headers: HttpRequestParameter[];
  body?: JsonValue;
  timeoutMs: number;
  dynamicReferences?: boolean;
  retryPolicy?: RetryPolicyConfig;
  credentialReference?: CredentialReference;
};

export class HttpRequestConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HttpRequestConfigError';
  }
}

export function createDefaultHttpRequestConfig(): HttpRequestConfig {
  return {
    pathParameters: {},
    queryParameters: [],
    headers: [],
    timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

function fail(message: string): never {
  throw new HttpRequestConfigError(message);
}

function readString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length > MAX_VALUE_LENGTH) {
    fail(`${field} must be a string of at most ${MAX_VALUE_LENGTH} characters.`);
  }
  return value;
}

function normalizePathParameters(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (!isRecord(value)) fail('pathParameters must be an object.');

  const entries = Object.entries(value);
  if (entries.length > MAX_PARAMETERS) fail('Too many path parameters.');

  return Object.fromEntries(entries.map(([key, item]) => {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key) || key.length > 128) {
      fail('A path parameter has an invalid name.');
    }
    if (['__proto__', 'prototype', 'constructor'].includes(key)) {
      fail('A path parameter uses a reserved name.');
    }
    // An empty value may be saved in a draft. Execution validation
    // will check which parameters are actually required by the route.
    return [key, readString(item, `pathParameters.${key}`)];
  }));
}

// Defense in depth only: real secrets must live outside workflow JSON.
const blockedHeaders = new Set([
  'authorization', 'proxy-authorization', 'cookie', 'set-cookie',
  'x-api-key', 'api-key', 'x-auth-token', 'x-access-token', 'x-amz-security-token',
  'host', 'content-length', 'transfer-encoding', 'connection', 'upgrade',
  'keep-alive', 'te', 'trailer', 'expect', 'proxy-connection',
]);

function normalizeRows(
  value: unknown,
  field: 'queryParameters' | 'headers',
): HttpRequestParameter[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_PARAMETERS) {
    fail(`${field} must be an array of at most ${MAX_PARAMETERS} items.`);
  }
  const seenHeaders = new Set<string>();
  return Array.from(value, (row: unknown, index: number) => {
    const prefix = `${field}[${index}]`;
    if (!isRecord(row)) fail(`${prefix} must be an object.`);
    const key = readString(row.key, `${prefix}.key`).trim();
    const itemValue = readString(row.value, `${prefix}.value`);
    const enabled = row.enabled === undefined ? true : row.enabled;
    if (typeof enabled !== 'boolean') fail(`${prefix}.enabled must be a boolean.`);
    if (key.length === 0 || key.length > 256 || /[\x00-\x1F\x7F]/.test(key)) {
      fail(`${prefix}.key must contain a valid name.`);
    }
    if (field === 'headers') {
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key)) {
        fail(`${prefix} has an invalid HTTP header name.`);
      }
      const lower = key.toLowerCase();
      if (blockedHeaders.has(lower) || lower.startsWith('proxy-') || lower.startsWith('sec-')) {
        fail(`${prefix} uses a restricted HTTP header.`);
      }
      // Fetch header values use ByteString; reject control characters
      // (except horizontal tab) and non-Latin-1 characters.
      if (/[^\t\x20-\x7E\x80-\xFF]/.test(itemValue)) {
        fail(`${prefix} has an invalid HTTP header value.`);
      }
      if (enabled) {
        if (seenHeaders.has(lower)) fail(`${prefix} duplicates an enabled HTTP header.`);
        seenHeaders.add(lower);
      }
    }
    // Query parameters may repeat; their order is preserved.
    return { key, value: itemValue, enabled };
  });
}

function normalizeJson(value: unknown, depth = 0): JsonValue {
  if (depth > MAX_JSON_DEPTH) fail('JSON body exceeds the maximum nesting depth.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    // Array.from also validates sparse entries instead of silently skipping them.
    return Array.from(value, (item) => normalizeJson(item, depth + 1));
  }
  if (isRecord(value)) {
    const result: JsonObject = Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, normalizeJson(item, depth + 1)]),
    );
    return result;
  }
  return fail('body must contain a valid JSON value.');
}

/** Validates untrusted request configuration and produces a JSON-safe copy. */
export function normalizeHttpRequestConfig(value: unknown): HttpRequestConfig {
  if (value === undefined) return createDefaultHttpRequestConfig();
  if (!isRecord(value)) fail('requestConfig must be an object.');

  const allowedFields = new Set([
    'pathParameters', 'queryParameters', 'headers', 'body', 'timeoutMs', 'dynamicReferences', 'retryPolicy', 'credentialReference',
  ]);
  if (Object.keys(value).some((key) => !allowedFields.has(key))) {
    fail('requestConfig contains an unsupported field.');
  }

  const timeoutMs = value.timeoutMs === undefined
    ? DEFAULT_HTTP_TIMEOUT_MS
    : value.timeoutMs;
  if (
    typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs) ||
    timeoutMs < MIN_HTTP_TIMEOUT_MS || timeoutMs > MAX_HTTP_TIMEOUT_MS
  ) {
    fail(`timeoutMs must be an integer between ${MIN_HTTP_TIMEOUT_MS} and ${MAX_HTTP_TIMEOUT_MS}.`);
  }

  const config: HttpRequestConfig = {
    pathParameters: normalizePathParameters(value.pathParameters),
    queryParameters: normalizeRows(value.queryParameters, 'queryParameters'),
    headers: normalizeRows(value.headers, 'headers'),
    timeoutMs,
  };

  if (Object.prototype.hasOwnProperty.call(value, 'retryPolicy')) {
    const descriptor = Object.getOwnPropertyDescriptor(value, 'retryPolicy');
    if (!descriptor || !('value' in descriptor) || descriptor.value === undefined) fail('retryPolicy must be a JSON object.');
    try { config.retryPolicy = normalizeRetryPolicyConfig(descriptor.value); }
    catch (error) { if (error instanceof RetryPolicyConfigError) fail(error.message); throw error; }
  }

  if (Object.prototype.hasOwnProperty.call(value, 'credentialReference')) {
    const descriptor = Object.getOwnPropertyDescriptor(value, 'credentialReference');
    if (!descriptor || !('value' in descriptor)) fail('Invalid credential reference.');
    try { config.credentialReference = normalizeCredentialReference(descriptor.value); }
    catch { fail('Invalid credential reference.'); }
  }

  if (value.dynamicReferences !== undefined) {
    if (typeof value.dynamicReferences !== 'boolean') fail('dynamicReferences must be a boolean.');
    config.dynamicReferences = value.dynamicReferences;
  }

  if (Object.prototype.hasOwnProperty.call(value, 'body')) {
    const body = normalizeJson(value.body);
    if (new TextEncoder().encode(JSON.stringify(body)).byteLength > MAX_BODY_BYTES) {
      fail(`JSON body must not exceed ${MAX_BODY_BYTES} bytes.`);
    }
    config.body = body;
  }

  return config;
}

/** Method validation is shared by draft hydration, readiness and runtime. */
export function validateHttpRetryPolicy(method: string, policy: unknown): RetryPolicyConfig {
  try { return validateRetryPolicyForMethod(method, policy); }
  catch (error) { if (error instanceof RetryPolicyConfigError) fail(error.message); throw error; }
}
